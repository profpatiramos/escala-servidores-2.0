import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  attendanceValidationOpen,
  hasAttendanceAccess,
} from "../shared/attendanceAccess";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  points: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/gamification", () => ({ grantPoints: mocks.points }));
vi.mock("./services/audit", () => ({ recordAudit: mocks.audit }));
import { participationRouter } from "./routers/participation";
import { schedulesRouter } from "./routers/schedules";
import { monthlyScheduleRouter } from "./routers/monthlySchedule";
import { peopleRouter } from "./routers/people";
function context(role = "RESPONSIBLE", attendanceValidator = true) {
  return {
    actor: {
      type: "USER",
      user: { id: 11 },
      parishId: 7,
      role,
      attendanceValidator,
      responsibleId: 17,
    },
    req: { headers: {} },
    res: {},
    user: null,
  } as any;
}
describe("acesso limitado de presença", () => {
  beforeEach(() => vi.clearAllMocks());
  it("libera exatamente 15 minutos antes, sem exigir check-in", async () => {
    const now = Date.now();
    let start = now + 15 * 60000;
    expect(attendanceValidationOpen(start, now)).toBe(true);
    expect(attendanceValidationOpen(start + 1, now)).toBe(false);
    expect(attendanceValidationOpen(NaN, now)).toBe(false);
    const upsert = vi.fn(() => ({ returning: async () => [{ id: 1 }] }));
    mocks.db.mockResolvedValue({
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              { id: 10, celebrationId: 6, serverId: 22, status: "PENDING" },
            ],
          }),
        }),
      }),
      execute: async () => ({
        rows: [{ assignmentId: 10, start, checkedInAt: null }],
      }),
      insert: () => ({ values: () => ({ onConflictDoUpdate: upsert }) }),
    });
    mocks.points.mockResolvedValue({ granted: true });
    await expect(
      participationRouter
        .createCaller(context())
        .validatePresence({ assignmentId: 10 })
    ).resolves.toMatchObject({ success: true });
    expect(upsert).toHaveBeenCalledOnce();
    start = Date.now() + 16 * 60000;
    await expect(
      participationRouter
        .createCaller(context())
        .validatePresence({ assignmentId: 10 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(upsert).toHaveBeenCalledOnce();
  });
  it("recusa validação sem concessão e bloqueia gestão de escalas mesmo com a concessão", async () => {
    await expect(
      participationRouter
        .createCaller(context("RESPONSIBLE", false))
        .validatePresence({ assignmentId: 10 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const limited = context();
    await expect(
      schedulesRouter
        .createCaller(limited)
        .setStatus({ celebrationId: 6, status: "PUBLISHED" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      schedulesRouter
        .createCaller(limited)
        .setAssignments({ celebrationId: 6, assignments: [] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      schedulesRouter.createCaller(limited).celebrations.remove({ id: 6 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      monthlyScheduleRouter
        .createCaller(limited)
        .generate({ year: 2026, month: 12 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      peopleRouter
        .createCaller(limited)
        .responsibles.setAttendanceAccess({ id: 17, enabled: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      peopleRouter
        .createCaller(context("COORDINATOR"))
        .responsibles.setAttendanceAccess({ id: 17, enabled: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("mantém acesso às presenças para coordenação completa e administração", async () => {
    mocks.db.mockResolvedValue({ execute: async () => ({ rows: [] }) });
    for (const role of ["COORDINATOR", "PARISH_ADMIN", "SUPER_ADMIN"])
      await expect(
        participationRouter
          .createCaller(context(role, false))
          .attendanceCelebrations()
      ).resolves.toEqual([]);
    await expect(
      participationRouter.createCaller(context()).attendanceCelebrations()
    ).resolves.toEqual([]);
  });
  it("considera apenas ids numéricos da configuração da paróquia atual", () => {
    expect(hasAttendanceAccess({ attendanceValidatorUserIds: [11] }, 11)).toBe(
      true
    );
    expect(hasAttendanceAccess({ attendanceValidatorUserIds: [11] }, 12)).toBe(
      false
    );
    expect(
      hasAttendanceAccess({ attendanceValidatorUserIds: ["11"] }, 11)
    ).toBe(false);
    expect(hasAttendanceAccess({}, 11)).toBe(false);
  });
});
