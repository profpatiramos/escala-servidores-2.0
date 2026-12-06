import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  parishes,
  parishMembers,
  responsibles,
  users,
} from "../drizzle/schema";
const mocks = vi.hoisted(() => ({ db: vi.fn() }));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
import {
  setParishAccountAccess,
  removeParishMembership,
} from "./services/parishAccountAccess";
import { parishesRouter } from "./routers/parishes";
describe("gestão centralizada das funções", () => {
  let membership: any[],
    userActive: boolean,
    parent: any,
    otherAdmin: boolean,
    writes: any[];
  beforeEach(() => {
    vi.clearAllMocks();
    membership = [{ role: "RESPONSIBLE" }];
    userActive = true;
    parent = { id: 17 };
    otherAdmin = false;
    writes = [];
    mocks.db.mockResolvedValue({
      transaction: async (work: any) => {
        const pending: any[] = [];
        const result = await work({
          select: () => ({
            from: (table: unknown) => ({
              where: () => {
                const rows =
                  table === parishes
                    ? [{ id: 7 }]
                    : table === users
                      ? [{ status: userActive ? "ACTIVE" : "BLOCKED" }]
                      : table === responsibles
                        ? parent
                          ? [parent]
                          : []
                        : membership;
                const value: any = Promise.resolve(rows);
                value.limit = () =>
                  Object.assign(Promise.resolve(rows), {
                    for: async () => rows,
                  });
                return value;
              },
            }),
          }),
          execute: async () => ({ rows: otherAdmin ? [{ id: 2 }] : [] }),
          update: (table: unknown) => ({
            set: (value: any) => ({
              where: async (condition: any) =>
                pending.push({
                  table,
                  value,
                  params: new PgDialect().sqlToQuery(condition).params,
                }),
            }),
          }),
          insert: (table: unknown) => ({
            values: (value: any) => ({
              onConflictDoUpdate: async () => pending.push({ table, value }),
            }),
          }),
        });
        writes.push(...pending);
        return result;
      },
    });
  });
  it("concede coordenação completa sem mudar senha ou vínculos familiares", async () => {
    await setParishAccountAccess({
      parishId: 7,
      userId: 11,
      mode: "COORDINATOR",
    });
    expect(writes.map(write => write.table)).toEqual([
      parishMembers,
      parishMembers,
      parishes,
    ]);
    expect(writes[1].value).toMatchObject({
      role: "COORDINATOR",
      status: "ACTIVE",
      userId: 11,
      parishId: 7,
    });
    expect(writes[0].params).toContain(7);
    expect(writes[0].params).toContain(11);
  });
  it("concede apenas presença sem inserir uma função de coordenação", async () => {
    await setParishAccountAccess({
      parishId: 7,
      userId: 11,
      mode: "ATTENDANCE",
    });
    expect(writes[1].value.role).toBe("RESPONSIBLE");
    const patch = new PgDialect().sqlToQuery(writes[2].value.settings);
    expect(patch.params).toContain("[11]");
    expect(
      writes.some(
        write => write.table === users || write.table === responsibles
      )
    ).toBe(false);
  });
  it("impede remover a função do último administrador", async () => {
    membership = [{ role: "PARISH_ADMIN" }];
    await expect(
      setParishAccountAccess({ parishId: 7, userId: 11, mode: "COORDINATOR" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
    otherAdmin = true;
    await expect(
      setParishAccountAccess({ parishId: 7, userId: 11, mode: "COORDINATOR" })
    ).resolves.toEqual({ success: true });
  });
  it("recusa conta de fora, bloqueada ou responsável sem vínculo", async () => {
    membership = [];
    await expect(
      setParishAccountAccess({ parishId: 7, userId: 11, mode: "ATTENDANCE" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    membership = [{ role: "RESPONSIBLE" }];
    userActive = false;
    await expect(
      setParishAccountAccess({ parishId: 7, userId: 11, mode: "ATTENDANCE" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    userActive = true;
    parent = null;
    await expect(
      setParishAccountAccess({ parishId: 7, userId: 11, mode: "RESPONSIBLE" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });
  it("protege o último administrador também na remoção do vínculo", async () => {
    membership = [
      { id: 25, userId: 11, role: "PARISH_ADMIN", status: "ACTIVE" },
    ];
    await expect(
      removeParishMembership({ parishId: 7, membershipId: 25 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
    otherAdmin = true;
    await expect(
      removeParishMembership({ parishId: 7, membershipId: 25 })
    ).resolves.toMatchObject({ id: 25 });
    expect(writes[0].value.status).toBe("INACTIVE");
  });
  it("não permite ao coordenador ou validador conceder funções", async () => {
    for (const role of ["COORDINATOR", "RESPONSIBLE"]) {
      const caller = parishesRouter.createCaller({
        actor: {
          type: "USER",
          user: { id: 11 },
          parishId: 7,
          role,
          attendanceValidator: true,
        },
        req: { headers: {} },
        res: {},
        user: null,
      } as any);
      await expect(
        caller.setAccountAccess({ userId: 11, mode: "PARISH_ADMIN" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(mocks.db).not.toHaveBeenCalled();
  });
});
