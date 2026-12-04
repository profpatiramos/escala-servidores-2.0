import { beforeEach, describe, it, expect, vi } from "vitest";
import {
  celebrations,
  schedules,
  scheduleAssignments,
} from "../drizzle/schema";
const state = vi.hoisted(() => ({
  activity: false,
  published: false,
  missing: false,
  writes: [] as unknown[],
  audit: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("./services/audit", () => ({ recordAudit: state.audit }));
vi.mock("./services/notifications", () => ({
  notifyScheduleParticipants: state.notify,
}));
vi.mock("./db", () => ({
  getDbOrThrow: async () => ({
    transaction: async (work: any) =>
      work({
        execute: vi.fn(),
        select: (projection: any) => ({
          from: (table: unknown) => ({
            where: () => ({
              limit: () => {
                const rows = projection
                  ? [{ hasActivity: state.activity }]
                  : table === celebrations
                    ? state.missing
                      ? []
                      : [
                          {
                            id: 11,
                            title: "Missa",
                            date: "2026-12-05",
                            status: "SCHEDULED",
                          },
                        ]
                    : [
                        {
                          id: 8,
                          status: state.published ? "PUBLISHED" : "DRAFT",
                        },
                      ];
                return Object.assign(Promise.resolve(rows), {
                  for: async () => rows,
                });
              },
            }),
          }),
        }),
        update: (table: unknown) => ({
          set: () => ({
            where: async () => {
              state.writes.push(table);
              return [];
            },
          }),
        }),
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
describe("excluir celebração pela lista", () => {
  beforeEach(() => {
    state.activity = false;
    state.published = false;
    state.missing = false;
    state.writes = [];
    vi.clearAllMocks();
  });
  it("retira rascunho sem apagar histórico e registra auditoria", async () => {
    await caller().celebrations.remove({ id: 11 });
    expect(state.writes).toEqual([
      scheduleAssignments,
      schedules,
      celebrations,
    ]);
    expect(state.audit).toHaveBeenCalled();
    expect(state.notify).not.toHaveBeenCalled();
  });
  it("exige confirmação para uma publicada e avisa depois de retirar", async () => {
    state.published = true;
    await expect(
      caller().celebrations.remove({ id: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.writes).toHaveLength(0);
    await caller().celebrations.remove({ id: 11, confirmPublished: true });
    expect(state.notify).toHaveBeenCalledWith(
      expect.objectContaining({ celebrationId: 11, type: "SCHEDULE_CHANGED" })
    );
  });
  it("não altera registros com participação, fora do escopo ou por perfil de servidor", async () => {
    state.activity = true;
    await expect(
      caller().celebrations.remove({ id: 11 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    state.missing = true;
    await expect(
      caller().celebrations.remove({ id: 11 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller("SERVER").celebrations.remove({ id: 11 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.writes).toHaveLength(0);
  });
});
