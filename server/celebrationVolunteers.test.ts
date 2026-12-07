import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  auditLogs,
  scheduleAssignments,
  attendanceRecords,
  pointTransactions,
} from "../drizzle/schema";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  validate: vi.fn(),
  role: vi.fn(),
  notify: vi.fn(),
  notification: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/scheduleValidation", () => ({
  validateAssignments: mocks.validate,
}));
vi.mock("./services/unassignedRole", () => ({
  ensureUnassignedRole: mocks.role,
}));
vi.mock("./services/notifications", () => ({
  notifyScheduleParticipants: mocks.notify,
  enqueueNotification: mocks.notification,
}));
import { celebrationVolunteersRouter } from "./routers/celebrationVolunteers";
const server = {
  type: "SERVER",
  role: "SERVER",
  parishId: 7,
  server: { id: 22, name: "Servidor teste" },
};
const manager = {
  type: "USER",
  role: "COORDINATOR",
  parishId: 7,
  user: { id: 1 },
};
function caller(actor: any = server) {
  return celebrationVolunteersRouter.createCaller({
    actor,
    user: null,
    req: { headers: {} },
    res: {},
  } as any);
}
describe("candidaturas antecipadas para celebrações extras", () => {
  let open: boolean,
    duplicate: boolean,
    assigned: boolean,
    resolved: boolean,
    active: boolean;
  let event: any, request: any;
  let writes: { table: unknown; value: any }[],
    queries: { sql: string; params: unknown[] }[];
  const input = {
    requestId: 5,
    approve: true,
    reason: "Disponibilidade conferida",
  };
  beforeEach(() => {
    vi.clearAllMocks();
    open = true;
    duplicate = false;
    assigned = false;
    resolved = false;
    active = true;
    event = {
      id: 6,
      title: "Natal",
      scheduleId: 8,
      scheduleStatus: "PUBLISHED",
      start: Date.now() + 3600000,
    };
    request = { id: 5, actorServerId: 22, entityId: 6 };
    writes = [];
    queries = [];
    mocks.role.mockResolvedValue(3);
    mocks.validate.mockResolvedValue({
      valid: true,
      blocking: [],
      warnings: [],
    });
    const execute = async (query: any) => {
      const q = new PgDialect().sqlToQuery(query);
      queries.push(q);
      if (q.sql.includes("pg_advisory")) return { rows: [] };
      if (q.sql.includes("FOR UPDATE OF e,sc"))
        return { rows: event ? [event] : [] };
      if (q.sql.includes("FROM altar_servers"))
        return { rows: active ? [{ id: 22 }] : [] };
      if (q.sql.includes("FROM schedule_assignments"))
        return { rows: assigned ? [{ id: 10 }] : [] };
      if (q.params.includes("celebration_volunteer_resolved"))
        return { rows: resolved ? [{ id: 2 }] : [] };
      if (q.params.includes("celebration_volunteer_request"))
        return { rows: duplicate ? [{ id: 5 }] : [] };
      return { rows: [{ id: 6 }] };
    };
    const tx = {
      execute,
      select: () => ({
        from: () => ({
          where: (query: any) => {
            const q = new PgDialect().sqlToQuery(query);
            queries.push(q);
            const rows = q.params.includes("celebration_volunteer_settings")
              ? [{ metadata: { open } }]
              : q.params.includes(5) && request
                ? [request]
                : [];
            const chain = {
              limit: async () => rows,
              orderBy: (..._args: any[]) => chain,
            };
            return chain;
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (value: any) => {
          writes.push({ table, value });
          if (
            table === auditLogs &&
            value.entityType === "celebration_volunteer_resolved"
          )
            resolved = true;
          return { returning: async () => [{ id: 40 }] };
        },
      }),
      update: () => ({ set: () => ({ where: async () => [] }) }),
    };
    mocks.db.mockResolvedValue({
      ...tx,
      transaction: async (work: any) => work(tx),
    });
  });
  it("candidatura só cria pedido, sem alocação, presença ou pontos", async () => {
    await caller().request({ celebrationId: 6 });
    expect(writes).toEqual([
      {
        table: auditLogs,
        value: expect.objectContaining({
          entityType: "celebration_volunteer_request",
          actorServerId: 22,
          entityId: 6,
          parishId: 7,
        }),
      },
    ]);
    expect(
      queries.some(
        q =>
          q.sql.includes("pg_advisory") &&
          q.params.includes(7) &&
          q.params.includes(6)
      )
    ).toBe(true);
  });
  it.each([
    "closed",
    "past",
    "notPublished",
    "inactive",
    "duplicate",
    "assigned",
  ])("bloqueia candidatura: %s", async scenario => {
    if (scenario === "closed") open = false;
    if (scenario === "past") event.start = Date.now() - 1000;
    if (scenario === "notPublished") event = null;
    if (scenario === "inactive") active = false;
    if (scenario === "duplicate") duplicate = true;
    if (scenario === "assigned") assigned = true;
    await expect(caller().request({ celebrationId: 6 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(writes).toHaveLength(0);
  });
  it("aprovação inclui uma única alocação confirmada sem presença e pontos", async () => {
    await caller(manager).review(input);
    expect(
      writes.find(w => w.table === scheduleAssignments)?.value
    ).toMatchObject({
      parishId: 7,
      scheduleId: 8,
      celebrationId: 6,
      serverId: 22,
      parishRoleId: 3,
      status: "CONFIRMED",
    });
    expect(
      writes.some(
        w => w.table === attendanceRecords || w.table === pointTransactions
      )
    ).toBe(false);
    expect(mocks.validate).toHaveBeenCalledWith({
      parishId: 7,
      celebrationId: 6,
      assignments: [{ serverId: 22, parishRoleId: 3 }],
    });
    expect(mocks.notify).toHaveBeenCalledOnce();
    await expect(caller(manager).review(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(writes.filter(w => w.table === scheduleAssignments)).toHaveLength(1);
  });
  it.each(["vacation", "alreadyAssigned", "past", "cancelled"])(
    "não aprova: %s",
    async scenario => {
      if (scenario === "vacation")
        mocks.validate.mockResolvedValue({
          valid: false,
          blocking: [{ message: "Servidor em férias" }],
        });
      if (scenario === "alreadyAssigned") assigned = true;
      if (scenario === "past") event.start = Date.now() - 1000;
      if (scenario === "cancelled") event = null;
      await expect(caller(manager).review(input)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      expect(writes).toHaveLength(0);
    }
  );
  it("permite recusar pedido antigo sem alterar escala nem pontos", async () => {
    event = null;
    await caller(manager).review({ ...input, approve: false });
    expect(writes).toHaveLength(1);
    expect(writes[0].value).toMatchObject({
      entityType: "celebration_volunteer_resolved",
      metadata: { approved: false },
    });
    expect(mocks.notification).toHaveBeenCalledOnce();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("permite reunir voluntários no rascunho sem anunciar publicação", async () => {
    event.scheduleStatus = "DRAFT";
    await caller(manager).setOpen({ celebrationId: 6, open: true });
    await caller().request({ celebrationId: 6 });
    await caller(manager).review(input);
    expect(
      writes.find(w => w.table === scheduleAssignments)?.value
    ).toMatchObject({ scheduleId: 8, status: "CONFIRMED" });
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.notification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Candidatura aprovada",
        body: expect.stringContaining("Aguarde a publicação"),
      })
    );
    expect(
      writes.some(
        w => w.table === attendanceRecords || w.table === pointTransactions
      )
    ).toBe(false);
  });
  it("não encontra candidatura de outra paróquia", async () => {
    request = null;
    await expect(caller(manager).review(input)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(writes).toHaveLength(0);
    expect(queries[0].params).toContain(7);
  });
  it("só coordenação completa abre vagas e analisa pedidos", async () => {
    const limited = {
      ...manager,
      role: "RESPONSIBLE",
      attendanceValidator: true,
    };
    for (const actor of [server, limited]) {
      await expect(
        caller(actor).setOpen({ celebrationId: 6, open: true })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller(actor).review(input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    await expect(
      caller(manager).request({ celebrationId: 6 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("abertura exige publicação e fechamento preserva os pedidos", async () => {
    await caller(manager).setOpen({ celebrationId: 6, open: false });
    expect(writes[0].value).toMatchObject({
      entityType: "celebration_volunteer_settings",
      metadata: { open: false },
    });
    event = null;
    await expect(
      caller(manager).setOpen({ celebrationId: 6, open: true })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
