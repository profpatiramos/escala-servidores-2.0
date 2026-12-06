import { and, eq, sql } from "drizzle-orm";
import {
  altarServers,
  attendanceRecords,
  auditLogs,
  scheduleAssignments,
} from "../../drizzle/schema";
import { attendanceValidationOpen } from "../../shared/attendanceAccess";
import type { Actor } from "../auth/types";
import { getDbOrThrow } from "../db";
import { badRequest } from "../trpc";
import { grantPoints } from "./gamification";
import { validateAssignments } from "./scheduleValidation";
import { ensureUnassignedRole } from "./unassignedRole";

const marker = "Participação extra registrada pela validação de presenças.";
export async function registerExtraAttendance(input: {
  parishId: number;
  celebrationId: number;
  serverId: number;
  parishRoleId: number;
  reason: string;
  actor: Actor;
}) {
  const db = await getDbOrThrow();
  const roleId =
    input.parishRoleId || (await ensureUnassignedRole(input.parishId));
  const assignmentId = await db.transaction(async tx => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${input.parishId},${input.celebrationId})`
    );
    const event =
      await tx.execute(sql`SELECT e.id,sc.id AS "scheduleId",(extract(epoch FROM ((e.date::date+e."startTime"::time) AT TIME ZONE p.timezone))*1000)::double precision AS start
      FROM celebrations e JOIN schedules sc ON sc."celebrationId"=e.id AND sc."parishId"=${input.parishId} JOIN parishes p ON p.id=e."parishId"
      WHERE e.id=${input.celebrationId} AND e."parishId"=${input.parishId} AND sc.status='PUBLISHED' AND e.status IN ('SCHEDULED','DONE')
      AND e.date>=(CURRENT_TIMESTAMP AT TIME ZONE p.timezone)::date-7 FOR UPDATE OF e,sc`);
    const row = event.rows[0] as unknown as
      { scheduleId: number; start: number } | undefined;
    if (!row || !attendanceValidationOpen(Number(row.start)))
      throw badRequest(
        "Selecione uma celebração publicada dos últimos sete dias, a partir de 15 minutos antes do início."
      );
    const [server] = await tx
      .select({ status: altarServers.status })
      .from(altarServers)
      .where(
        and(
          eq(altarServers.id, input.serverId),
          eq(altarServers.parishId, input.parishId)
        )
      )
      .limit(1);
    if (!server || server.status === "INACTIVE")
      throw badRequest("Selecione um servidor ativo desta paróquia.");
    const [existing] = await tx
      .select()
      .from(scheduleAssignments)
      .where(
        and(
          eq(scheduleAssignments.parishId, input.parishId),
          eq(scheduleAssignments.celebrationId, input.celebrationId),
          eq(scheduleAssignments.serverId, input.serverId)
        )
      )
      .limit(1)
      .for("update");
    if (existing) {
      const [presence] = await tx
        .select({ status: attendanceRecords.status })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.assignmentId, existing.id),
            eq(attendanceRecords.parishId, input.parishId)
          )
        )
        .limit(1);
      if (
        existing.notes === marker &&
        existing.parishRoleId === roleId &&
        existing.status === "CONFIRMED" &&
        presence?.status === "PRESENT"
      )
        return existing.id;
      throw badRequest(
        "Este servidor já tem uma alocação nesta celebração. Confira ou valide a presença existente."
      );
    }
    const valid = await validateAssignments({
      parishId: input.parishId,
      celebrationId: input.celebrationId,
      assignments: [{ serverId: input.serverId, parishRoleId: roleId }],
    });
    if (!valid.valid)
      throw badRequest(valid.blocking.map(issue => issue.message).join(" "));
    const [created] = await tx
      .insert(scheduleAssignments)
      .values({
        parishId: input.parishId,
        scheduleId: row.scheduleId,
        celebrationId: input.celebrationId,
        serverId: input.serverId,
        parishRoleId: roleId,
        status: "CONFIRMED",
        assignmentSource: "MANUAL",
        notes: marker,
        assignedByUserId:
          input.actor.type === "USER" ? input.actor.user.id : null,
      })
      .returning({ id: scheduleAssignments.id });
    await tx.insert(attendanceRecords).values({
      parishId: input.parishId,
      assignmentId: created.id,
      status: "PRESENT",
      registeredByUserId:
        input.actor.type === "USER" ? input.actor.user.id : null,
    });
    await tx.insert(auditLogs).values({
      parishId: input.parishId,
      actorUserId: input.actor.type === "USER" ? input.actor.user.id : null,
      actorRole: input.actor.role,
      action: "EXTRA_SERVICE_APPROVED",
      entityType: "assignment",
      entityId: created.id,
      metadata: {
        reason: input.reason,
        source: "attendance_direct",
        serverId: input.serverId,
      },
    });
    return created.id;
  });
  const points = await grantPoints({
    parishId: input.parishId,
    serverId: input.serverId,
    eventType: "PARTICIPATION_DONE",
    referenceType: "schedule_assignment",
    referenceId: assignmentId,
  });
  return { success: true as const, assignmentId, points };
}
