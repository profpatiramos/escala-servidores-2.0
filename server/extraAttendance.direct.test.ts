import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  attendanceRecords,
  auditLogs,
  scheduleAssignments,
} from "../drizzle/schema";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  validate: vi.fn(),
  points: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/scheduleValidation", () => ({
  validateAssignments: mocks.validate,
}));
vi.mock("./services/gamification", () => ({ grantPoints: mocks.points }));
vi.mock("./services/unassignedRole", () => ({
  ensureUnassignedRole: async () => 99,
}));
import { registerExtraAttendance } from "./services/extraAttendance";
const input = {
  parishId: 7,
  celebrationId: 6,
  serverId: 22,
  parishRoleId: 0,
  reason: "Serviço conferido",
  actor: {
    type: "USER",
    user: { id: 11 },
    role: "RESPONSIBLE",
    parishId: 7,
    attendanceValidator: true,
  } as any,
};
describe("registro direto de participação extra", () => {
  let existing: any,
    presence: any,
    serverStatus: string,
    event: any,
    writes: any[];
  beforeEach(() => {
    vi.clearAllMocks();
    existing = null;
    presence = null;
    serverStatus = "ACTIVE";
    event = { scheduleId: 8, start: Date.now() - 1000 };
    writes = [];
    mocks.validate.mockResolvedValue({ valid: true, blocking: [] });
    mocks.points.mockResolvedValue({
      granted: true,
      transactionId: 1,
      points: 10,
    });
    mocks.db.mockResolvedValue({
      transaction: async (work: any) => {
        const oldAssignment = existing,
          oldPresence = presence,
          pending: any[] = [];
        try {
          const result = await work({
            execute: vi.fn().mockResolvedValue({ rows: event ? [event] : [] }),
            select: () => ({
              from: (table: unknown) => ({
                where: () => ({
                  limit: () => {
                    const rows =
                      table === scheduleAssignments
                        ? existing
                          ? [existing]
                          : []
                        : table === attendanceRecords
                          ? presence
                            ? [presence]
                            : []
                          : [{ status: serverStatus }];
                    return Object.assign(Promise.resolve(rows), {
                      for: async () => rows,
                    });
                  },
                }),
              }),
            }),
            insert: (table: unknown) => ({
              values: (value: any) => {
                if (table === scheduleAssignments)
                  return {
                    returning: async () => {
                      existing = { id: 71, ...value };
                      pending.push({ table, value });
                      return [{ id: 71 }];
                    },
                  };
                if (table === attendanceRecords) presence = value;
                pending.push({ table, value });
                return Promise.resolve();
              },
            }),
          });
          writes.push(...pending);
          return result;
        } catch (error) {
          existing = oldAssignment;
          presence = oldPresence;
          throw error;
        }
      },
    });
  });
  it("registra sem função definida e processa os pontos de presença", async () => {
    await expect(registerExtraAttendance(input)).resolves.toMatchObject({
      success: true,
      assignmentId: 71,
    });
    expect(writes.map(write => write.table)).toEqual([
      scheduleAssignments,
      attendanceRecords,
      auditLogs,
    ]);
    expect(writes[0].value).toMatchObject({
      parishId: 7,
      scheduleId: 8,
      serverId: 22,
      parishRoleId: 99,
      status: "CONFIRMED",
    });
    expect(writes[1].value.status).toBe("PRESENT");
    expect(mocks.points).toHaveBeenCalledWith(
      expect.objectContaining({
        referenceId: 71,
        eventType: "PARTICIPATION_DONE",
      })
    );
  });
  it("repete sem duplicar alocação, presença ou auditoria e recupera pontos que falharam", async () => {
    mocks.points
      .mockResolvedValueOnce({ granted: false, reason: "ERROR" })
      .mockResolvedValueOnce({ granted: true });
    await expect(registerExtraAttendance(input)).resolves.toMatchObject({
      points: { granted: false },
    });
    await expect(registerExtraAttendance(input)).resolves.toMatchObject({
      points: { granted: true },
    });
    expect(writes).toHaveLength(3);
    expect(mocks.points).toHaveBeenCalledTimes(2);
    expect(mocks.points.mock.calls.map(call => call[0].referenceId)).toEqual([
      71, 71,
    ]);
  });
  it("recusa quem já está escalado, servidor inativo e celebração antes da janela", async () => {
    existing = { id: 44, notes: null, status: "PENDING" };
    await expect(registerExtraAttendance(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    existing = null;
    serverStatus = "INACTIVE";
    await expect(registerExtraAttendance(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    serverStatus = "ACTIVE";
    event.start = Date.now() + 16 * 60000;
    await expect(registerExtraAttendance(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(writes).toEqual([]);
    expect(mocks.points).not.toHaveBeenCalled();
  });
  it("não grava se houver impedimento ou se a celebração não estiver publicada", async () => {
    mocks.validate.mockResolvedValue({
      valid: false,
      blocking: [{ message: "Servidor não habilitado" }],
    });
    await expect(registerExtraAttendance(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    event = null;
    await expect(registerExtraAttendance(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(writes).toEqual([]);
    expect(mocks.points).not.toHaveBeenCalled();
  });
});
