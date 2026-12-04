import { beforeEach, describe, it, expect, vi } from "vitest";
import { schedules, scheduleAssignments } from "../drizzle/schema";
const fixture = vi.hoisted(() => ({
  status: "PUBLISHED",
  changed: true,
  writes: [] as { table: unknown; value: any }[],
  audit: vi.fn(),
  notify: vi.fn(),
  valid: true,
}));
vi.mock("./services/audit", () => ({ recordAudit: fixture.audit }));
vi.mock("./services/notifications", () => ({
  notifyScheduleParticipants: fixture.notify,
}));
vi.mock("./services/scheduleValidation", () => ({
  validateAssignments: async () => ({
    valid: fixture.valid,
    blocking: fixture.valid ? [] : [{ message: "Servidor indisponível" }],
    warnings: [],
  }),
  listEligibleServers: vi.fn(),
}));
vi.mock("./db", () => ({
  getDbOrThrow: async () => ({
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          const rows =
            table === schedules
              ? [
                  {
                    id: 9,
                    status: fixture.status,
                    version: 3,
                    notes: "Observação",
                    publishedAt: new Date(),
                  },
                ]
              : table === scheduleAssignments
                ? [{ serverId: 2, parishRoleId: 3 }]
                : [{ title: "Missa", date: "2026-12-06" }];
          return Object.assign(Promise.resolve(rows), {
            limit: async () => rows,
          });
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (value: any) => {
        fixture.writes.push({ table, value });
        return {
          where: () => ({
            returning: async () => (fixture.changed ? [{ id: 9 }] : []),
          }),
        };
      },
    }),
  }),
}));
import { schedulesRouter } from "./routers/schedules";
const caller = (role = "COORDINATOR") =>
  schedulesRouter.createCaller({
    actor: { type: "USER", user: { id: 4 }, parishId: 7, role },
    req: { headers: {} },
    res: {},
    user: null,
  } as any);
describe("despublicar escala", () => {
  beforeEach(() => {
    fixture.status = "PUBLISHED";
    fixture.changed = true;
    fixture.valid = true;
    fixture.writes = [];
    vi.clearAllMocks();
  });
  it("publica diretamente um rascunho e mantém a validação dos impedimentos", async () => {
    fixture.status = "DRAFT";
    fixture.valid = false;
    await expect(
      caller().setStatus({ celebrationId: 8, status: "PUBLISHED" })
    ).resolves.toMatchObject({ published: false });
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.notify).not.toHaveBeenCalled();
    fixture.valid = true;
    await expect(
      caller().setStatus({ celebrationId: 8, status: "PUBLISHED" })
    ).resolves.toMatchObject({ published: true });
    expect(fixture.writes[0].value).toMatchObject({
      status: "PUBLISHED",
      version: 4,
    });
    expect(fixture.notify).toHaveBeenCalledTimes(1);
  });
  it("volta a rascunho sem apagar publicação anterior, alocações ou histórico", async () => {
    await caller().setStatus({ celebrationId: 8, status: "DRAFT" });
    expect(fixture.writes).toEqual([
      { table: schedules, value: { status: "DRAFT", notes: "Observação" } },
    ]);
    expect(fixture.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ metadata: { from: "PUBLISHED", to: "DRAFT" } })
    );
    expect(fixture.notify).toHaveBeenCalledWith(
      expect.objectContaining({ celebrationId: 8, type: "SCHEDULE_CHANGED" })
    );
  });
  it("permite propor e republicar, aumentando a versão", async () => {
    fixture.status = "DRAFT";
    await caller().setStatus({ celebrationId: 8, status: "PROPOSED" });
    fixture.status = "PROPOSED";
    await expect(
      caller().setStatus({ celebrationId: 8, status: "PUBLISHED" })
    ).resolves.toMatchObject({ published: true });
    expect(fixture.writes[1].value).toMatchObject({
      status: "PUBLISHED",
      version: 4,
    });
  });
  it("recusa publicação alterada por outra operação sem emitir aviso", async () => {
    fixture.changed = false;
    await expect(
      caller().setStatus({ celebrationId: 8, status: "DRAFT" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fixture.notify).not.toHaveBeenCalled();
    expect(fixture.audit).not.toHaveBeenCalled();
  });
  it("não reabre estados terminais nem permite despublicação por servidor", async () => {
    fixture.status = "CANCELLED";
    await expect(
      caller().setStatus({ celebrationId: 8, status: "DRAFT" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller("SERVER").setStatus({ celebrationId: 8, status: "DRAFT" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(fixture.writes).toHaveLength(0);
  });
});
