import { describe, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ insert: vi.fn(), audit: vi.fn() }));
vi.mock("./services/audit", () => ({ recordAudit: mocks.audit }));
vi.mock("./services/scheduleValidation", () => ({
  validateAssignments: async () => ({
    valid: true,
    blocking: [],
    warnings: [],
  }),
  listEligibleServers: vi.fn(),
}));
vi.mock("./db", () => ({
  getDbOrThrow: async () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ id: 9, status: "DRAFT", version: 1 }],
        }),
      }),
    }),
    transaction: async (work: any) =>
      work({
        execute: vi.fn(),
        update: () => ({
          set: () => ({ where: () => ({ returning: async () => [] }) }),
        }),
        insert: mocks.insert,
      }),
  }),
}));
import { schedulesRouter } from "./routers/schedules";
it("não recria alocações se a escala foi cancelada após a leitura inicial", async () => {
  const caller = schedulesRouter.createCaller({
    actor: { type: "USER", user: { id: 4 }, parishId: 7, role: "COORDINATOR" },
    req: { headers: {} },
    res: {},
    user: null,
  } as any);
  await expect(
    caller.setAssignments({
      celebrationId: 8,
      assignments: [{ serverId: 2, parishRoleId: 3 }],
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.audit).not.toHaveBeenCalled();
});
