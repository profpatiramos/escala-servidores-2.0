import { z } from "zod";
import { and, eq, inArray, sql, ne, gte, lte } from "drizzle-orm";
import { monthlyBounds, monthlyResetBlock } from "../../shared/monthlyReset";
import {
  monthlyPrintPeople,
  savedMonthlyTeam,
  teamLetter,
} from "../../shared/monthlyTeams";
import { calendarDateSchema } from "../../shared/validation";
import { reconcileMonthlyTeamLabel } from "../../shared/monthlyTeamLabels";
import {
  altarServers,
  celebrations,
  parishes,
  parishRoles,
  schedules,
  scheduleAssignments,
  vacations,
} from "../../drizzle/schema";
import {
  emptyMonthlyConfig,
  monthlyConfigSchema,
  monthlyPlan,
  monthlyGenerationConfig,
} from "../../shared/monthlySchedule";
import { getDbOrThrow } from "../db";
import { badRequest, coordinatorProcedure, router } from "../trpc";
import { schedulesRouter } from "./schedules";
import { recordAudit } from "../services/audit";
import { notifyScheduleParticipants } from "../services/notifications";

import { ensureUnassignedRole } from "../services/unassignedRole";
import { celebrationActivitySql } from "../services/celebrationActivity";
import { participationObservationFields } from "../services/participationObservation";
import { participationObservation } from "../../shared/participationObservation";

export const monthlyScheduleRouter = router({
  printMonth: coordinatorProcedure
    .input(
      z.object({
        year: z.number().int().min(2020).max(2100),
        month: z.number().int().min(1).max(12),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const { from, to } = monthlyBounds(input.year, input.month);
      const [parish] = await db
        .select({ settings: parishes.settings })
        .from(parishes)
        .where(eq(parishes.id, ctx.parishId))
        .limit(1);
      const settings = parish?.settings as Record<string, unknown> | null;
      const parsedConfig = monthlyConfigSchema.safeParse(
        settings?.monthlySchedule
      );
      const events = await db
        .select({
          id: celebrations.id,
          date: celebrations.date,
          time: celebrations.startTime,
          title: celebrations.title,
          notes: celebrations.notes,
          status: schedules.status,
        })
        .from(celebrations)
        .leftJoin(
          schedules,
          and(
            eq(schedules.celebrationId, celebrations.id),
            eq(schedules.parishId, ctx.parishId)
          )
        )
        .where(
          and(
            eq(celebrations.parishId, ctx.parishId),
            gte(celebrations.date, from),
            lte(celebrations.date, to),
            ne(celebrations.status, "CANCELLED")
          )
        );
      const people = events.length
        ? await db
            .select({
              celebrationId: scheduleAssignments.celebrationId,
              serverId: altarServers.id,
              name: altarServers.name,
              role: parishRoles.name,
              status: scheduleAssignments.status,
              replacesAssignmentId: scheduleAssignments.replacesAssignmentId,
              ...participationObservationFields(ctx.parishId),
            })
            .from(scheduleAssignments)
            .innerJoin(
              altarServers,
              and(
                eq(altarServers.id, scheduleAssignments.serverId),
                eq(altarServers.parishId, ctx.parishId)
              )
            )
            .innerJoin(
              parishRoles,
              and(
                eq(parishRoles.id, scheduleAssignments.parishRoleId),
                eq(parishRoles.parishId, ctx.parishId)
              )
            )
            .where(
              and(
                eq(scheduleAssignments.parishId, ctx.parishId),
                inArray(
                  scheduleAssignments.celebrationId,
                  events.map(e => e.id)
                ),
                inArray(scheduleAssignments.status, [
                  "PENDING",
                  "CONFIRMED",
                  "DECLINED",
                  "REPLACED",
                ])
              )
            )
        : [];
      const away = await db
        .select({
          id: vacations.id,
          serverId: vacations.serverId,
          name: altarServers.name,
          startDate: vacations.startDate,
          endDate: vacations.endDate,
        })
        .from(vacations)
        .innerJoin(
          altarServers,
          and(
            eq(altarServers.id, vacations.serverId),
            eq(altarServers.parishId, ctx.parishId)
          )
        )
        .where(
          and(
            eq(vacations.parishId, ctx.parishId),
            lte(vacations.startDate, to),
            gte(vacations.endDate, from)
          )
        );
      return {
        events: events
          .map(({ notes, ...event }) => {
            const team = savedMonthlyTeam(notes, event.date, event.time);
            const configuredTeam = parsedConfig.success
              ? parsedConfig.data.teams.find(
                  t => t.slot === team?.slot && t.color === team.key
                )
              : undefined;
            const members = configuredTeam?.members ?? [];
            return {
              ...event,
              color: team?.color ?? null,
              group: team?.group ?? null,
              rolesEnabled: configuredTeam?.rolesEnabled ?? true,
              people: monthlyPrintPeople(
                people
                  .filter(p => p.celebrationId === event.id)
                  .map(person => ({
                    ...person,
                    observation: participationObservation(person),
                  })),
                members,
                away,
                event.date
              ),
            };
          })
          .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
      };
    }),
  resetDrafts: coordinatorProcedure
    .input(
      z.object({
        year: z.number().int().min(2020).max(2100),
        month: z.number().int().min(1).max(12),
        ids: z.array(z.number().int().positive()).min(1).max(31).optional(),
        confirmPublished: z.boolean().default(false),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const { from, to } = monthlyBounds(input.year, input.month);
      const rows = await db.transaction(async tx => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${ctx.parishId}, ${input.year * 100 + input.month})`
        );
        if (input.ids)
          for (const id of [...new Set(input.ids)].sort((a, b) => a - b))
            await tx.execute(
              sql`SELECT pg_advisory_xact_lock(${ctx.parishId}, ${id})`
            );
        const result = await tx.execute(sql`
          SELECT c.id, c.date::text AS date, c."startTime" AS time, c.title, c.notes,
            c.status AS "celebrationStatus", s.status AS "scheduleStatus", s."publishedAt",
            ${celebrationActivitySql(ctx.parishId, sql`c.id`)} AS "hasActivity"
          FROM celebrations c JOIN schedules s ON s."celebrationId"=c.id AND s."parishId"=c."parishId"
          WHERE c."parishId"=${ctx.parishId} AND c.date BETWEEN ${from} AND ${to}
            AND c.status <> 'CANCELLED' AND c.notes LIKE 'Escala mensal.%'
          ORDER BY c.date, c."startTime" FOR UPDATE OF c, s`);
        const candidates = (
          result.rows as unknown as {
            id: number;
            date: string;
            time: string;
            title: string;
            notes: string | null;
            celebrationStatus: string;
            scheduleStatus: string;
            publishedAt: unknown;
            hasActivity: boolean;
          }[]
        ).map(row => ({ ...row, blockedReason: monthlyResetBlock(row) }));
        if (input.ids) {
          const selected = candidates.filter(row =>
            input.ids!.includes(row.id)
          );
          if (
            selected.length !== new Set(input.ids).size ||
            selected.some(row => row.blockedReason)
          )
            throw badRequest(
              "A seleção mudou ou inclui uma escala protegida. Confira a lista novamente."
            );
          if (
            selected.some(row => row.scheduleStatus === "PUBLISHED") &&
            !input.confirmPublished
          )
            throw badRequest(
              "Confirme a retirada das escalas publicadas antes de continuar."
            );
          for (const row of selected) {
            await tx
              .update(schedules)
              .set({ status: "CANCELLED" })
              .where(
                and(
                  eq(schedules.parishId, ctx.parishId),
                  eq(schedules.celebrationId, row.id)
                )
              );
            await tx
              .update(scheduleAssignments)
              .set({ status: "CANCELLED" })
              .where(
                and(
                  eq(scheduleAssignments.parishId, ctx.parishId),
                  eq(scheduleAssignments.celebrationId, row.id),
                  eq(scheduleAssignments.status, "PENDING")
                )
              );
            await tx
              .update(celebrations)
              .set({ status: "CANCELLED" })
              .where(
                and(
                  eq(celebrations.parishId, ctx.parishId),
                  eq(celebrations.id, row.id)
                )
              );
          }
        }
        return candidates.map(
          ({ id, date, time, title, blockedReason, scheduleStatus }) => ({
            id,
            date,
            time,
            title,
            blockedReason,
            published: scheduleStatus === "PUBLISHED",
          })
        );
      });
      if (input.ids)
        for (const id of input.ids)
          await recordAudit(ctx.actor, {
            action: "CELEBRATION_CANCELLED",
            entityType: "celebration",
            entityId: id,
            metadata: {
              reason: "Refazer geração mensal",
              year: input.year,
              month: input.month,
            },
          });
      if (input.ids)
        for (const row of rows.filter(
          row => input.ids!.includes(row.id) && row.published
        ))
          await notifyScheduleParticipants({
            parishId: ctx.parishId,
            celebrationId: row.id,
            type: "SCHEDULE_CHANGED",
            title: "Escala retirada para reorganização",
            body: `A coordenação retirou a escala de ${row.date.split("-").reverse().join("/")} às ${row.time.slice(0, 5)}. Aguarde a nova publicação.`,
          });
      return rows;
    }),
  reviewColors: coordinatorProcedure
    .input(
      z.object({
        year: z.number().int().min(2020).max(2100),
        month: z.number().int().min(1).max(12),
        ids: z.array(z.number().int().positive()).max(30).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const [parish] = await db
        .select({ settings: parishes.settings })
        .from(parishes)
        .where(eq(parishes.id, ctx.parishId))
        .limit(1);
      const settings = parish?.settings as Record<string, unknown> | null;
      const config = monthlyConfigSchema.safeParse(settings?.monthlySchedule);
      const plan = monthlyPlan(
        input.year,
        input.month,
        config.success ? config.data.fifth : "MANUAL"
      );
      const expected = new Map(
        plan.map(item => [`${item.date}/${item.slot.startTime}`, item.color])
      );
      const rows = await db
        .select({
          id: celebrations.id,
          date: celebrations.date,
          time: celebrations.startTime,
          notes: celebrations.notes,
        })
        .from(celebrations)
        .where(
          and(
            eq(celebrations.parishId, ctx.parishId),
            inArray(celebrations.date, [
              ...new Set(plan.map(item => item.date)),
            ])
          )
        );
      const ids = input.ids;
      const changes = rows
        .flatMap(row => {
          const time = row.time.slice(0, 5);
          const color = expected.get(`${row.date}/${time}`);
          if (color === undefined || (ids && !ids.includes(row.id))) return [];
          const change = reconcileMonthlyTeamLabel(row.notes, color);
          return change && row.notes !== null
            ? [
                {
                  id: row.id,
                  date: row.date,
                  time,
                  before: change.before,
                  after: change.after,
                  oldNotes: row.notes,
                  notes: change.notes,
                },
              ]
            : [];
        })
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      if (ids) {
        await db.transaction(async tx => {
          for (const change of changes) {
            const [saved] = await tx
              .update(celebrations)
              .set({ notes: change.notes })
              .where(
                and(
                  eq(celebrations.parishId, ctx.parishId),
                  eq(celebrations.id, change.id),
                  eq(celebrations.notes, change.oldNotes)
                )
              )
              .returning({ id: celebrations.id });
            if (!saved)
              throw badRequest(
                "Uma celebração mudou durante a revisão. Atualize a lista e tente novamente."
              );
          }
        });
        if (changes.length)
          await recordAudit(ctx.actor, {
            action: "CELEBRATION_UPDATED",
            entityType: "celebration",
            entityId: null,
            metadata: {
              teamColors: changes.map(({ id, before, after }) => ({
                id,
                before,
                after,
              })),
            },
          });
      }
      return changes.map(({ id, date, time, before, after }) => ({
        id,
        date,
        time,
        before,
        after,
      }));
    }),
  config: coordinatorProcedure.query(async ({ ctx }) => {
    const db = await getDbOrThrow();
    const [parish] = await db
      .select({ settings: parishes.settings })
      .from(parishes)
      .where(eq(parishes.id, ctx.parishId))
      .limit(1);
    const settings = parish?.settings as Record<string, unknown> | null;
    const parsed = monthlyConfigSchema.safeParse(settings?.monthlySchedule);
    return parsed.success ? parsed.data : emptyMonthlyConfig();
  }),
  save: coordinatorProcedure
    .input(monthlyConfigSchema)
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const serverIds = [
        ...new Set(input.teams.flatMap(t => t.members.map(m => m.serverId))),
      ];
      const roleIds = [
        ...new Set(
          input.teams
            .flatMap(t => t.members.map(m => m.parishRoleId))
            .filter(Boolean)
        ),
      ];
      if (serverIds.length) {
        const servers = await db
          .select({ id: altarServers.id })
          .from(altarServers)
          .where(
            and(
              eq(altarServers.parishId, ctx.parishId),
              inArray(altarServers.id, serverIds)
            )
          );
        if (servers.length !== serverIds.length)
          throw badRequest("Servidor não encontrado nesta paróquia.");
      }
      if (roleIds.length) {
        const roles = await db
          .select({ id: parishRoles.id })
          .from(parishRoles)
          .where(
            and(
              eq(parishRoles.parishId, ctx.parishId),
              inArray(parishRoles.id, roleIds)
            )
          );
        if (roles.length !== roleIds.length)
          throw badRequest("Função não encontrada nesta paróquia.");
      }
      await db
        .update(parishes)
        .set({
          settings: sql`jsonb_set(COALESCE(${parishes.settings}::jsonb, '{}'::jsonb), '{monthlySchedule}', ${JSON.stringify(input)}::jsonb)::json`,
        })
        .where(eq(parishes.id, ctx.parishId));
      await recordAudit(ctx.actor, {
        action: "PARISH_UPDATED",
        entityType: "parish",
        entityId: ctx.parishId,
        metadata: { teams: input.teams.length },
      });
      return { success: true };
    }),
  generate: coordinatorProcedure
    .input(
      z.object({
        year: z.number().int().min(2020).max(2100),
        month: z.number().int().min(1).max(12),
        choices: z
          .array(
            z.object({
              date: calendarDateSchema,
              slot: z.enum(["SAT19", "SUN08", "SUN10", "SUN19"]),
              color: z.enum(["GREEN", "BLUE"]),
            })
          )
          .max(31)
          .default([]),
        selected: z
          .array(
            z.object({
              date: calendarDateSchema,
              slot: z.enum(["SAT19", "SUN08", "SUN10", "SUN19"]),
            })
          )
          .min(1, "Selecione pelo menos uma celebração.")
          .max(31)
          .optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await getDbOrThrow();
      const [parish] = await db
        .select({ settings: parishes.settings })
        .from(parishes)
        .where(eq(parishes.id, ctx.parishId))
        .limit(1);
      const settings = parish?.settings as Record<string, unknown> | null;
      const parsed = monthlyConfigSchema.safeParse(settings?.monthlySchedule);
      if (!parsed.success)
        throw badRequest("Salve as equipes antes de gerar o mês.");
      const config = monthlyGenerationConfig(parsed.data);
      const plan = monthlyPlan(input.year, input.month, config.fifth);
      const validSlots = new Set(
        plan.map(item => `${item.date}:${item.slot.id}`)
      );
      const selected = input.selected
        ? new Set(input.selected.map(item => `${item.date}:${item.slot}`))
        : validSlots;
      if (
        input.selected &&
        (selected.size !== input.selected.length ||
          [...selected].some(key => !validSlots.has(key)))
      )
        throw badRequest(
          "Confira as datas e horários selecionados para o mês."
        );
      const choices = new Map(
        input.choices.map(c => [`${c.date}:${c.slot}`, c.color])
      );
      if (
        choices.size !== input.choices.length ||
        input.choices.some(c => !validSlots.has(`${c.date}:${c.slot}`))
      )
        throw badRequest("Confira as equipes escolhidas para o mês.");
      const bounds = monthlyBounds(input.year, input.month);
      const away = await db
        .select({
          serverId: vacations.serverId,
          startDate: vacations.startDate,
          endDate: vacations.endDate,
        })
        .from(vacations)
        .where(
          and(
            eq(vacations.parishId, ctx.parishId),
            lte(vacations.startDate, bounds.to),
            gte(vacations.endDate, bounds.from)
          )
        );
      if (config.teams.some(t => t.members.some(m => m.parishRoleId === 0))) {
        const fallbackId = await ensureUnassignedRole(ctx.parishId);
        for (const team of config.teams)
          for (const member of team.members)
            if (member.parishRoleId === 0) member.parishRoleId = fallbackId;
      }
      const api = schedulesRouter.createCaller(ctx);
      const results: {
        date: string;
        time: string;
        id: number | null;
        message: string;
      }[] = [];
      // Serialize generation for this parish/month; a retry never replaces an existing celebration.
      await db.transaction(async lock => {
        await lock.execute(
          sql`SELECT pg_advisory_xact_lock(${ctx.parishId}, ${input.year * 100 + input.month})`
        );
        for (const original of plan) {
          if (!selected.has(`${original.date}:${original.slot.id}`)) continue;
          const item = {
            ...original,
            color:
              choices.get(`${original.date}:${original.slot.id}`) ??
              original.color,
          };
          const [existing] = await db
            .select({ id: celebrations.id })
            .from(celebrations)
            .where(
              and(
                eq(celebrations.parishId, ctx.parishId),
                eq(celebrations.date, item.date),
                eq(celebrations.startTime, item.slot.startTime + ":00"),
                ne(celebrations.status, "CANCELLED")
              )
            )
            .limit(1);
          if (existing) {
            results.push({
              date: item.date,
              time: item.slot.startTime,
              id: existing.id,
              message: "Já existente: mantida sem alterações.",
            });
            continue;
          }
          const team = config.teams.find(
            t => t.slot === item.slot.id && t.color === item.color
          );
          const members = (team?.members ?? []).filter(
            member =>
              !away.some(
                v =>
                  v.serverId === member.serverId &&
                  v.startDate <= item.date &&
                  v.endDate >= item.date
              )
          );
          const absentCount = (team?.members.length ?? 0) - members.length;
          const quantities = new Map<number, number>();
          (team?.members ?? []).forEach(m =>
            quantities.set(
              m.parishRoleId,
              (quantities.get(m.parishRoleId) ?? 0) + 1
            )
          );
          let id: number | null = null;
          try {
            const created = await api.celebrations.create({
              title: `Celebração · ${item.slot.label}`,
              celebrationType: "SUNDAY_MASS",
              date: item.date,
              startTime: item.slot.startTime,
              endTime: item.slot.endTime,
              notes: `Escala mensal. ${item.color ? `Equipe ${teamLetter(item.color)}.` : "Quinto fim de semana: escolher equipe manualmente."} Conferir tipo de celebração e horários antes de publicar.`,
              needs: [...quantities].map(([parishRoleId, quantity]) => ({
                parishRoleId,
                quantity,
              })),
            });
            id = created.id;
            if (!members.length) {
              results.push({
                date: item.date,
                time: item.slot.startTime,
                id,
                message: absentCount
                  ? `Rascunho com ${absentCount} servidor(es) em férias: preencha as vagas com substitutos antes de publicar.`
                  : "Rascunho sem integrantes: escolha a equipe manualmente.",
              });
              continue;
            }
            const saved = await api.setAssignments({
              celebrationId: id,
              assignments: members,
              acceptWarnings: true,
            });
            results.push({
              date: item.date,
              time: item.slot.startTime,
              id,
              message: saved.saved
                ? `Rascunho gerado.${absentCount ? ` ${absentCount} servidor(es) em férias não alocado(s).` : ""}${saved.validation.warnings.length ? " Avisos: " + saved.validation.warnings.map(w => w.message).join(" ") : ""}`
                : "Rascunho sem alocações. Corrija: " +
                  saved.validation.blocking.map(b => b.message).join(" "),
            });
          } catch (error) {
            results.push({
              date: item.date,
              time: item.slot.startTime,
              id,
              message: id
                ? "Rascunho criado, mas a montagem falhou. Abra a celebração para revisar."
                : "Não foi possível criar esta celebração. Tente novamente.",
            });
          }
        }
      });
      return results;
    }),
});
