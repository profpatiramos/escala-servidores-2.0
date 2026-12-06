import { and, eq, inArray, sql } from "drizzle-orm";
import {
  parishes,
  parishMembers,
  responsibles,
  users,
} from "../../drizzle/schema";
import { getDbOrThrow } from "../db";
import { badRequest, notFound } from "../trpc";
import { validatorSettings } from "./responsibleManagement";

export async function removeParishMembership(input: {
  parishId: number;
  membershipId: number;
}) {
  const db = await getDbOrThrow();
  return db.transaction(async tx => {
    const [parish] = await tx
      .select({ id: parishes.id })
      .from(parishes)
      .where(eq(parishes.id, input.parishId))
      .limit(1)
      .for("update");
    if (!parish) throw notFound("Paróquia");
    const [membership] = await tx
      .select()
      .from(parishMembers)
      .where(
        and(
          eq(parishMembers.id, input.membershipId),
          eq(parishMembers.parishId, input.parishId)
        )
      )
      .limit(1)
      .for("update");
    if (!membership) throw notFound("Vínculo");
    if (membership.role === "PARISH_ADMIN" && membership.status === "ACTIVE") {
      const other = await tx.execute(
        sql`SELECT pm.id FROM parish_members pm JOIN users u ON u.id=pm."userId" WHERE pm."parishId"=${input.parishId} AND pm.role='PARISH_ADMIN' AND pm.status='ACTIVE' AND u.status='ACTIVE' AND pm."userId"<>${membership.userId} LIMIT 1`
      );
      if (!other.rows.length)
        throw badRequest(
          "A paróquia precisa manter pelo menos um administrador ativo."
        );
    }
    await tx
      .update(parishMembers)
      .set({ status: "INACTIVE" })
      .where(
        and(
          eq(parishMembers.id, membership.id),
          eq(parishMembers.parishId, input.parishId)
        )
      );
    if (membership.role === "RESPONSIBLE")
      await tx
        .update(parishes)
        .set({ settings: validatorSettings(membership.userId, false) })
        .where(eq(parishes.id, input.parishId));
    return membership;
  });
}

export type ParishAccessMode =
  "PARISH_ADMIN" | "COORDINATOR" | "ATTENDANCE" | "RESPONSIBLE";
export async function setParishAccountAccess(input: {
  parishId: number;
  userId: number;
  mode: ParishAccessMode;
}) {
  const db = await getDbOrThrow();
  return db.transaction(async tx => {
    const [parish] = await tx
      .select({ id: parishes.id })
      .from(parishes)
      .where(eq(parishes.id, input.parishId))
      .limit(1)
      .for("update");
    if (!parish) throw notFound("Paróquia");
    const [user] = await tx
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    const memberships = await tx
      .select()
      .from(parishMembers)
      .where(
        and(
          eq(parishMembers.parishId, input.parishId),
          eq(parishMembers.userId, input.userId),
          eq(parishMembers.status, "ACTIVE")
        )
      );
    if (user?.status !== "ACTIVE" || !memberships.length)
      throw badRequest(
        "Selecione uma conta ativa já vinculada a esta paróquia."
      );
    if (
      input.mode !== "PARISH_ADMIN" &&
      memberships.some(member => member.role === "PARISH_ADMIN")
    ) {
      const other = await tx.execute(
        sql`SELECT pm.id FROM parish_members pm JOIN users u ON u.id=pm."userId" WHERE pm."parishId"=${input.parishId} AND pm.role='PARISH_ADMIN' AND pm.status='ACTIVE' AND u.status='ACTIVE' AND pm."userId"<>${input.userId} LIMIT 1`
      );
      if (!other.rows.length)
        throw badRequest(
          "A paróquia precisa manter pelo menos um administrador ativo."
        );
    }
    if (input.mode === "RESPONSIBLE") {
      const [r] = await tx
        .select({ id: responsibles.id })
        .from(responsibles)
        .where(
          and(
            eq(responsibles.parishId, input.parishId),
            eq(responsibles.userId, input.userId),
            eq(responsibles.status, "ACTIVE")
          )
        )
        .limit(1);
      if (!r)
        throw badRequest(
          "Vincule primeiro esta conta a um cadastro ativo de responsável."
        );
    }
    // Only operational memberships change. Family links and unrelated roles survive.
    await tx
      .update(parishMembers)
      .set({ status: "INACTIVE" })
      .where(
        and(
          eq(parishMembers.parishId, input.parishId),
          eq(parishMembers.userId, input.userId),
          inArray(parishMembers.role, ["PARISH_ADMIN", "COORDINATOR"])
        )
      );
    const role = input.mode === "ATTENDANCE" ? "RESPONSIBLE" : input.mode;
    await tx
      .insert(parishMembers)
      .values({
        parishId: input.parishId,
        userId: input.userId,
        role,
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
      .update(parishes)
      .set({
        settings: validatorSettings(input.userId, input.mode === "ATTENDANCE"),
      })
      .where(eq(parishes.id, input.parishId));
    return { success: true as const };
  });
}
