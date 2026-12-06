import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  familyLinks,
  parishes,
  parishMembers,
  responsibles,
  users,
} from "../drizzle/schema";
const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
import {
  inactivateResponsible,
  linkResponsibleAccount,
  setAttendanceValidator,
} from "./services/responsibleManagement";
describe("vínculos e acesso dos responsáveis", () => {
  let responsible: any,
    user: any,
    membership: any,
    duplicate: any,
    blocked: boolean,
    writes: any[];
  beforeEach(() => {
    responsible = {
      id: 17,
      name: "Responsável fictício",
      status: "ACTIVE",
      userId: null,
    };
    user = {
      id: 11,
      email: "existente@example.test",
      status: "ACTIVE",
      passwordHash: "senha-anterior",
    };
    membership = { id: 5 };
    duplicate = null;
    blocked = false;
    writes = [];
    mocks.db.mockResolvedValue({
      transaction: async (work: any) => {
        const pending: any[] = [];
        const tx = {
          execute: async (query: any) => ({
            rows:
              new PgDialect()
                .sqlToQuery(query)
                .sql.includes("FROM family_links") && blocked
                ? [{ id: 22 }]
                : [],
          }),
          select: () => ({
            from: (table: unknown) => ({
              where: (condition: any) => ({
                limit: () => {
                  const params = new PgDialect().sqlToQuery(condition).params;
                  const rows =
                    table === responsibles
                      ? params[0] === 17
                        ? responsible
                          ? [responsible]
                          : []
                        : duplicate
                          ? [duplicate]
                          : []
                      : table === users
                        ? user
                          ? [user]
                          : []
                        : table === parishMembers
                          ? membership
                            ? [membership]
                            : []
                          : [];
                  return Object.assign(Promise.resolve(rows), {
                    for: async () => rows,
                  });
                },
              }),
            }),
          }),
          insert: (table: unknown) => ({
            values: (value: any) => ({
              onConflictDoUpdate: async () => {
                pending.push({ table, value, kind: "insert" });
              },
            }),
          }),
          update: (table: unknown) => ({
            set: (value: any) => ({
              where: async (condition: any) =>
                pending.push({
                  table,
                  value,
                  params: new PgDialect().sqlToQuery(condition).params,
                  kind: "update",
                }),
            }),
          }),
        };
        const result = await work(tx);
        writes.push(...pending);
        return result;
      },
    });
  });
  it("vincula à conta paroquial existente sem alterar a senha ou os outros perfis", async () => {
    await linkResponsibleAccount({
      parishId: 7,
      responsibleId: 17,
      userId: 11,
    });
    expect(writes.map(write => write.table)).toEqual([
      parishMembers,
      responsibles,
    ]);
    expect(writes[0].value).toMatchObject({
      role: "RESPONSIBLE",
      userId: 11,
      parishId: 7,
    });
    expect(writes[1].value).toEqual({
      userId: 11,
      email: "existente@example.test",
    });
    expect(user.passwordHash).toBe("senha-anterior");
  });
  it("recusa conta de outra paróquia, bloqueada ou já vinculada", async () => {
    membership = null;
    await expect(
      linkResponsibleAccount({ parishId: 7, responsibleId: 17, userId: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    membership = { id: 5 };
    user.status = "BLOCKED";
    await expect(
      linkResponsibleAccount({ parishId: 7, responsibleId: 17, userId: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    user.status = "ACTIVE";
    duplicate = { id: 99 };
    await expect(
      linkResponsibleAccount({ parishId: 7, responsibleId: 17, userId: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });
  it("concede e revoga apenas a capacidade de presença, mantendo coordenação completa", async () => {
    responsible.userId = 11;
    await setAttendanceValidator({
      parishId: 7,
      responsibleId: 17,
      enabled: true,
    });
    await setAttendanceValidator({
      parishId: 7,
      responsibleId: 17,
      enabled: false,
    });
    expect(writes.every(write => write.table === parishes)).toBe(true);
    expect(writes.every(write => write.params.includes(7))).toBe(true);
    expect(writes).toHaveLength(2);
  });
  it("não habilita o validador sem conta ativa", async () => {
    await expect(
      setAttendanceValidator({ parishId: 7, responsibleId: 17, enabled: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    responsible.userId = 11;
    user.status = "BLOCKED";
    await expect(
      setAttendanceValidator({ parishId: 7, responsibleId: 17, enabled: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });
  it("impede deixar menor sem outro responsável ativo", async () => {
    blocked = true;
    await expect(
      inactivateResponsible({ parishId: 7, responsibleId: 17 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });
  it("inativa sem apagar histórico nem retirar outros perfis da conta", async () => {
    responsible.userId = 11;
    await inactivateResponsible({ parishId: 7, responsibleId: 17 });
    expect(writes.map(write => write.table)).toEqual([
      responsibles,
      familyLinks,
      parishMembers,
      parishes,
    ]);
    expect(writes[1].value.status).toBe("ENDED");
    expect(writes[2].params).toEqual([7, 11, "RESPONSIBLE"]);
    expect(writes.some(write => write.table === users)).toBe(false);
  });
});
