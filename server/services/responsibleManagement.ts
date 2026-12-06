import { and, eq, sql } from "drizzle-orm";
import {
  familyLinks,
  parishes,
  parishMembers,
  responsibles,
  users,
} from "../../drizzle/schema";
import { getDbOrThrow } from "../db";
import { badRequest, notFound } from "../trpc";

/** Merge only this capability; concurrent monthly configuration is preserved. */
export function validatorSettings(userId: number, enabled: boolean) {
  return sql`jsonb_set(COALESCE(${parishes.settings}::jsonb,'{}'::jsonb),'{attendanceValidatorUserIds}',
    COALESCE((SELECT jsonb_agg(v) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${parishes.settings}::jsonb->'attendanceValidatorUserIds')='array' THEN ${parishes.settings}::jsonb->'attendanceValidatorUserIds' ELSE '[]'::jsonb END) v WHERE v <> to_jsonb(${userId}::int)),'[]'::jsonb)
    || ${JSON.stringify(enabled ? [userId] : [])}::jsonb)::json`;
}

export async function setAttendanceValidator(input: {
  parishId: number;
  responsibleId: number;
  enabled: boolean;
}) {
  const db = await getDbOrThrow();
  return db.transaction(async tx => {
    const [r] = await tx
      .select()
      .from(responsibles)
      .where(
        and(
          eq(responsibles.id, input.responsibleId),
          eq(responsibles.parishId, input.parishId)
        )
      )
      .limit(1)
      .for("update");
    if (!r) throw notFound("Responsável");
    if (!r.userId)
      throw badRequest(
        "Habilite ou vincule o login antes de conceder o acesso à presença."
      );
    if (input.enabled) {
      const [u] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, r.userId))
        .limit(1);
      if (r.status !== "ACTIVE" || u?.status !== "ACTIVE")
        throw badRequest("O cadastro e a conta precisam estar ativos.");
    }
    await tx
      .update(parishes)
      .set({ settings: validatorSettings(r.userId, input.enabled) })
      .where(eq(parishes.id, input.parishId));
    return { success: true as const };
  });
}

/** Explicit admin choice among active accounts already belonging to this parish. */
export async function linkResponsibleAccount(input: {
  parishId: number;
  responsibleId: number;
  userId: number;
}) {
  const db = await getDbOrThrow();
  return db.transaction(async tx => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${input.parishId},${input.userId})`
    );
    const [r] = await tx
      .select()
      .from(responsibles)
      .where(
        and(
          eq(responsibles.id, input.responsibleId),
          eq(responsibles.parishId, input.parishId)
        )
      )
      .limit(1)
      .for("update");
    if (!r) throw notFound("Responsável");
    if (r.status !== "ACTIVE" || r.userId)
      throw badRequest("O responsável precisa estar ativo e ainda sem login.");
    const [u] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    const [membership] = await tx
      .select({ id: parishMembers.id })
      .from(parishMembers)
      .where(
        and(
          eq(parishMembers.parishId, input.parishId),
          eq(parishMembers.userId, input.userId),
          eq(parishMembers.status, "ACTIVE")
        )
      )
      .limit(1);
    if (!u || u.status !== "ACTIVE" || !membership)
      throw badRequest(
        "Selecione uma conta ativa que já pertença a esta paróquia."
      );
    const [linked] = await tx
      .select({ id: responsibles.id })
      .from(responsibles)
      .where(
        and(
          eq(responsibles.parishId, input.parishId),
          eq(responsibles.userId, input.userId)
        )
      )
      .limit(1);
    if (linked)
      throw badRequest(
        "Essa conta já está vinculada a outro cadastro de responsável nesta paróquia."
      );
    await tx
      .insert(parishMembers)
      .values({
        parishId: input.parishId,
        userId: u.id,
        role: "RESPONSIBLE",
        status: "ACTIVE",
      })
      .onConflictDoUpdate({
        target: [
          parishMembers.parishId,
          parishMembers.userId,
          parishMembers.role,
        ],
        set: { status: "ACTIVE" },
      });
    await tx
      .update(responsibles)
      .set({ userId: u.id, email: u.email })
      .where(
        and(
          eq(responsibles.id, r.id),
          eq(responsibles.parishId, input.parishId)
        )
      );
    return { success: true as const };
  });
}

export async function inactivateResponsible(input: {
  parishId: number;
  responsibleId: number;
}) {
  const db = await getDbOrThrow();
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${input.parishId},0)`);
    const [r] = await tx
      .select()
      .from(responsibles)
      .where(
        and(
          eq(responsibles.id, input.responsibleId),
          eq(responsibles.parishId, input.parishId)
        )
      )
      .limit(1)
      .for("update");
    if (!r) throw notFound("Responsável");
    const blocked =
      await tx.execute(sql`SELECT s.id FROM family_links f JOIN altar_servers s ON s.id=f."serverId" AND s."parishId"=${input.parishId} JOIN parishes p ON p.id=f."parishId"
      WHERE f."parishId"=${input.parishId} AND f."responsibleId"=${r.id} AND f.status='ACTIVE' AND s.status<>'INACTIVE'
      AND s."birthDate">((CURRENT_TIMESTAMP AT TIME ZONE p.timezone)::date-INTERVAL '18 years')::date
      AND NOT EXISTS(SELECT 1 FROM family_links other JOIN responsibles guardian ON guardian.id=other."responsibleId" AND guardian."parishId"=${input.parishId}
        WHERE other."parishId"=${input.parishId} AND other."serverId"=s.id AND other."responsibleId"<>${r.id} AND other.status='ACTIVE' AND guardian.status='ACTIVE') LIMIT 1`);
    if (blocked.rows.length)
      throw badRequest(
        "Vincule outro responsável ativo aos dependentes menores antes de inativar este cadastro."
      );
    await tx
      .update(responsibles)
      .set({ status: "INACTIVE" })
      .where(
        and(
          eq(responsibles.id, r.id),
          eq(responsibles.parishId, input.parishId)
        )
      );
    await tx
      .update(familyLinks)
      .set({ status: "ENDED", endedAt: new Date() })
      .where(
        and(
          eq(familyLinks.parishId, input.parishId),
          eq(familyLinks.responsibleId, r.id),
          eq(familyLinks.status, "ACTIVE")
        )
      );
    if (r.userId) {
      await tx
        .update(parishMembers)
        .set({ status: "INACTIVE" })
        .where(
          and(
            eq(parishMembers.parishId, input.parishId),
            eq(parishMembers.userId, r.userId),
            eq(parishMembers.role, "RESPONSIBLE")
          )
        );
      await tx
        .update(parishes)
        .set({ settings: validatorSettings(r.userId, false) })
        .where(eq(parishes.id, input.parishId));
    }
    return { success: true as const };
  });
}
