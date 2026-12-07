import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditLogs,
  scheduleAssignments,
  schedules,
} from "../../drizzle/schema";
import { getDbOrThrow } from "../db";
import {
  badRequest,
  notFound,
  router,
  coordinatorProcedure,
  serverProcedure,
} from "../trpc";
import { ensureUnassignedRole } from "../services/unassignedRole";
import { validateAssignments } from "../services/scheduleValidation";
import {
  notifyScheduleParticipants,
  enqueueNotification,
} from "../services/notifications";

type Db = Awaited<ReturnType<typeof getDbOrThrow>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const eventInput = z.object({ celebrationId: z.number().int().positive() });
const settingType = "celebration_volunteer_settings";
const requestType = "celebration_volunteer_request";
const resolvedType = "celebration_volunteer_resolved";

async function lockEvent(tx: Tx, parishId: number, celebrationId: number) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(${parishId},${celebrationId})`
  );
  const result =
    await tx.execute(sql`SELECT e.id,e.title,sc.id AS "scheduleId",sc.status AS "scheduleStatus",
    (extract(epoch FROM ((e.date::date+e."startTime"::time) AT TIME ZONE p.timezone))*1000)::double precision AS start
    FROM celebrations e JOIN schedules sc ON sc."celebrationId"=e.id AND sc."parishId"=${parishId}
    JOIN parishes p ON p.id=e."parishId"
    WHERE e.id=${celebrationId} AND e."parishId"=${parishId} AND e.status='SCHEDULED' AND sc.status IN ('DRAFT','PROPOSED','UNDER_REVIEW','PUBLISHED')
    FOR UPDATE OF e,sc`);
  const event = result.rows[0] as
    | {
        id: number;
        title: string;
        scheduleId: number;
        scheduleStatus: string;
        start: number;
      }
    | undefined;
  if (
    !event ||
    !Number.isFinite(Number(event.start)) ||
    Number(event.start) <= Date.now()
  )
    throw badRequest("Escolha uma celebração futura com escala ativa.");
  return event;
}
async function isOpen(tx: Tx | Db, parishId: number, celebrationId: number) {
  const [setting] = await tx
    .select({ metadata: auditLogs.metadata })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.parishId, parishId),
        eq(auditLogs.entityType, settingType),
        eq(auditLogs.entityId, celebrationId)
      )
    )
    .orderBy(desc(auditLogs.id))
    .limit(1);
  return (setting?.metadata as { open?: boolean } | null)?.open === true;
}
export const celebrationVolunteersRouter = router({
  settings: coordinatorProcedure
    .input(eventInput)
    .query(async ({ ctx, input }) => ({
      open: await isOpen(
        await getDbOrThrow(),
        ctx.parishId,
        input.celebrationId
      ),
    })),
  setOpen: coordinatorProcedure
    .input(eventInput.extend({ open: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      await db.transaction(async tx => {
        if (input.open) await lockEvent(tx, ctx.parishId, input.celebrationId);
        else {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(${ctx.parishId},${input.celebrationId})`
          );
          const event = await tx.execute(
            sql`SELECT id FROM celebrations WHERE id=${input.celebrationId} AND "parishId"=${ctx.parishId}`
          );
          if (!event.rows.length) throw notFound("Celebração");
        }
        await tx.insert(auditLogs).values({
          parishId: ctx.parishId,
          actorUserId: ctx.actor.type === "USER" ? ctx.actor.user.id : null,
          actorRole: ctx.actor.role,
          action: "CELEBRATION_UPDATED",
          entityType: settingType,
          entityId: input.celebrationId,
          metadata: { open: input.open },
        });
      });
      return { success: true };
    }),
  opportunities: serverProcedure.query(async ({ ctx }) => {
    const db = await getDbOrThrow();
    const result =
      await db.execute(sql`SELECT e.id,e.title,sc.status AS "scheduleStatus",e.date::text AS date,e."startTime"::text AS time,e.location,
      req.id AS "requestId",CASE WHEN resolved.metadata->>'approved'='true' THEN 'APPROVED' WHEN resolved.id IS NOT NULL THEN 'REJECTED' WHEN req.id IS NOT NULL THEN 'PENDING' ELSE NULL END AS "requestStatus"
      FROM celebrations e JOIN schedules sc ON sc."celebrationId"=e.id AND sc."parishId"=${ctx.parishId} JOIN parishes p ON p.id=e."parishId"
      LEFT JOIN LATERAL (SELECT metadata FROM audit_logs WHERE "parishId"=${ctx.parishId} AND "entityType"=${settingType} AND "entityId"=e.id ORDER BY id DESC LIMIT 1) config ON true
      LEFT JOIN LATERAL (SELECT id FROM audit_logs WHERE "parishId"=${ctx.parishId} AND "entityType"=${requestType} AND "entityId"=e.id AND "actorServerId"=${ctx.actor.server.id} ORDER BY id DESC LIMIT 1) req ON true
      LEFT JOIN LATERAL (SELECT id,metadata FROM audit_logs WHERE "parishId"=${ctx.parishId} AND "entityType"=${resolvedType} AND "entityId"=req.id ORDER BY id DESC LIMIT 1) resolved ON true
      WHERE e."parishId"=${ctx.parishId} AND e.status='SCHEDULED' AND sc.status IN ('DRAFT','PROPOSED','UNDER_REVIEW','PUBLISHED')
      AND ((e.date::date+e."startTime"::time) AT TIME ZONE p.timezone)>CURRENT_TIMESTAMP
      AND (config.metadata->>'open'='true' OR req.id IS NOT NULL)
      AND (req.id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM schedule_assignments a WHERE a."parishId"=${ctx.parishId} AND a."celebrationId"=e.id AND a."serverId"=${ctx.actor.server.id}))
      ORDER BY e.date,e."startTime" LIMIT 200`);
    return result.rows as unknown as {
      id: number;
      title: string;
      date: string;
      time: string;
      location: string | null;
      requestId: number | null;
      scheduleStatus: string;
      requestStatus: "PENDING" | "APPROVED" | "REJECTED" | null;
    }[];
  }),
  request: serverProcedure
    .input(eventInput)
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      await db.transaction(async tx => {
        await lockEvent(tx, ctx.parishId, input.celebrationId);
        if (!(await isOpen(tx, ctx.parishId, input.celebrationId)))
          throw badRequest("As candidaturas desta celebração estão fechadas.");
        const eligible = await tx.execute(
          sql`SELECT id FROM altar_servers WHERE id=${ctx.actor.server.id} AND "parishId"=${ctx.parishId} AND status<>'INACTIVE'`
        );
        if (!eligible.rows.length)
          throw badRequest("O cadastro precisa estar ativo nesta paróquia.");
        const existing = await tx.execute(
          sql`SELECT id FROM schedule_assignments WHERE "parishId"=${ctx.parishId} AND "celebrationId"=${input.celebrationId} AND "serverId"=${ctx.actor.server.id}`
        );
        if (existing.rows.length)
          throw badRequest("Você já possui uma alocação nesta celebração.");
        const duplicate = await tx.execute(
          sql`SELECT id FROM audit_logs WHERE "parishId"=${ctx.parishId} AND "entityType"=${requestType} AND "entityId"=${input.celebrationId} AND "actorServerId"=${ctx.actor.server.id}`
        );
        if (duplicate.rows.length)
          throw badRequest(
            "Sua candidatura já foi enviada. Aguarde a coordenação."
          );
        await tx.insert(auditLogs).values({
          parishId: ctx.parishId,
          actorServerId: ctx.actor.server.id,
          actorLabel: ctx.actor.server.name,
          actorRole: "SERVER",
          action: "EXTRA_SERVICE_REQUESTED",
          entityType: requestType,
          entityId: input.celebrationId,
          metadata: { source: "future_volunteer" },
        });
      });
      return { success: true };
    }),
  pending: coordinatorProcedure
    .input(eventInput.optional())
    .query(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const result =
        await db.execute(sql`SELECT req.id,req."actorServerId" AS "serverId",s.name AS "serverName",e.id AS "celebrationId",e.title,e.date::text AS date,e."startTime"::text AS time
      FROM audit_logs req JOIN altar_servers s ON s.id=req."actorServerId" AND s."parishId"=${ctx.parishId}
      JOIN celebrations e ON e.id=req."entityId" AND e."parishId"=${ctx.parishId}
      WHERE req."parishId"=${ctx.parishId} AND req."entityType"=${requestType}
      AND NOT EXISTS(SELECT 1 FROM audit_logs r WHERE r."parishId"=${ctx.parishId} AND r."entityType"=${resolvedType} AND r."entityId"=req.id)
      ${input ? sql`AND e.id=${input.celebrationId}` : sql``}
      ORDER BY e.date,e."startTime",s.name LIMIT 300`);
      return result.rows as unknown as {
        id: number;
        serverId: number;
        serverName: string;
        celebrationId: number;
        title: string;
        date: string;
        time: string;
      }[];
    }),
  review: coordinatorProcedure
    .input(
      z.object({
        requestId: z.number().int().positive(),
        approve: z.boolean(),
        parishRoleId: z.number().int().nonnegative().default(0),
        reason: z.string().trim().min(3).max(350),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const result = await db.transaction(async tx => {
        const [request] = await tx
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.id, input.requestId),
              eq(auditLogs.parishId, ctx.parishId),
              eq(auditLogs.entityType, requestType)
            )
          )
          .limit(1);
        if (!request?.actorServerId || !request.entityId)
          throw notFound("Candidatura");
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${ctx.parishId},${request.entityId})`
        );
        const resolved = await tx.execute(
          sql`SELECT id FROM audit_logs WHERE "parishId"=${ctx.parishId} AND "entityType"=${resolvedType} AND "entityId"=${request.id}`
        );
        if (resolved.rows.length)
          throw badRequest("Esta candidatura já foi analisada.");
        let assignmentId: number | null = null;
        let published = false;
        if (input.approve) {
          const event = await lockEvent(tx, ctx.parishId, request.entityId);
          published = event.scheduleStatus === "PUBLISHED";
          const existing = await tx.execute(
            sql`SELECT id FROM schedule_assignments WHERE "parishId"=${ctx.parishId} AND "celebrationId"=${request.entityId} AND "serverId"=${request.actorServerId}`
          );
          if (existing.rows.length)
            throw badRequest(
              "Este servidor já foi incluído na escala. Recuse a candidatura duplicada, sem criar outra alocação."
            );
          const roleId =
            input.parishRoleId || (await ensureUnassignedRole(ctx.parishId));
          const validation = await validateAssignments({
            parishId: ctx.parishId,
            celebrationId: request.entityId,
            assignments: [
              { serverId: request.actorServerId, parishRoleId: roleId },
            ],
          });
          if (!validation.valid)
            throw badRequest(validation.blocking.map(v => v.message).join(" "));
          const [created] = await tx
            .insert(scheduleAssignments)
            .values({
              parishId: ctx.parishId,
              celebrationId: request.entityId,
              scheduleId: event.scheduleId,
              serverId: request.actorServerId,
              parishRoleId: roleId,
              status: "CONFIRMED",
              assignmentSource: "MANUAL",
              notes: "Candidatura voluntária aprovada pela coordenação.",
              assignedByUserId:
                ctx.actor.type === "USER" ? ctx.actor.user.id : null,
            })
            .returning({ id: scheduleAssignments.id });
          assignmentId = created.id;
          await tx
            .update(schedules)
            .set({ version: sql`${schedules.version}+1` })
            .where(
              and(
                eq(schedules.id, event.scheduleId),
                eq(schedules.parishId, ctx.parishId)
              )
            );
        }
        await tx.insert(auditLogs).values({
          parishId: ctx.parishId,
          actorUserId: ctx.actor.type === "USER" ? ctx.actor.user.id : null,
          actorRole: ctx.actor.role,
          action: input.approve
            ? "EXTRA_SERVICE_APPROVED"
            : "EXTRA_SERVICE_REJECTED",
          entityType: resolvedType,
          entityId: request.id,
          metadata: {
            approved: input.approve,
            reason: input.reason,
            assignmentId,
          },
        });
        return {
          celebrationId: request.entityId,
          serverId: request.actorServerId,
          published,
        };
      });
      if (input.approve && result.published)
        await notifyScheduleParticipants({
          parishId: ctx.parishId,
          celebrationId: result.celebrationId,
          type: "SCHEDULE_CHANGED",
          title: "Voluntário incluído na escala",
          body: "A coordenação aprovou uma candidatura para esta celebração. Confira a escala atualizada.",
          actionPath: "/minha-escala",
        });
      else
        await enqueueNotification({
          parishId: ctx.parishId,
          serverId: result.serverId,
          type: "SCHEDULE_CHANGED",
          title: input.approve
            ? "Candidatura aprovada"
            : "Candidatura analisada",
          body: input.approve
            ? "Você foi incluído no rascunho. Aguarde a publicação oficial da escala."
            : "A coordenação não aprovou sua candidatura para esta celebração. Em caso de dúvida, fale com a coordenação.",
          actionPath: "/minha-escala",
        });
      // Candidatura e aprovação nunca geram presença nem pontos.
      return { success: true };
    }),
});
