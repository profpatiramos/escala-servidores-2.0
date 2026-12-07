import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  points: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/gamification", () => ({ grantPoints: mocks.points }));
vi.mock("./services/audit", () => ({ recordAudit: mocks.audit }));
import { participationRouter } from "./routers/participation";
const caller = (role = "COORDINATOR", attendanceValidator = false) =>
  participationRouter.createCaller({
    actor: {
      type: "USER",
      user: { id: 11 },
      parishId: 7,
      role,
      attendanceValidator,
    },
    req: { headers: {} },
    res: {},
    user: null,
  } as any);
describe("registro explícito de faltas", () => {
  let row: any, saved: any[], values: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    row = { assignmentId: 10, serverId: 22, end: Date.now() - 60000 };
    saved = [{ id: 1 }];
    values = vi.fn(() => ({
      onConflictDoUpdate: () => ({ returning: async () => saved }),
    }));
    mocks.db.mockResolvedValue({
      execute: async () => ({ rows: row ? [row] : [] }),
      insert: () => ({ values }),
    });
    mocks.points.mockResolvedValue({
      granted: false,
      reason: "PENALTIES_DISABLED",
    });
  });
  it.each(["JUSTIFIED_ABSENCE", "UNJUSTIFIED_ABSENCE"] as const)(
    "registra %s com motivo e regra idempotente de pontos",
    async status => {
      await expect(
        caller().registerAbsence({
          assignmentId: 10,
          status,
          reason: "Conferido pela coordenação",
        })
      ).resolves.toMatchObject({ success: true });
      expect(values).toHaveBeenCalledWith(
        expect.objectContaining({
          parishId: 7,
          assignmentId: 10,
          status,
          justification: "Conferido pela coordenação",
          registeredByUserId: 11,
        })
      );
      expect(mocks.points).toHaveBeenCalledWith(
        expect.objectContaining({
          parishId: 7,
          serverId: 22,
          eventType: status,
          referenceType: "schedule_assignment",
          referenceId: 10,
        })
      );
      expect(mocks.audit).toHaveBeenCalledOnce();
    }
  );
  it("não registra falta antes do término", async () => {
    row.end = Date.now() + 60000;
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        reason: "Avisou",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(values).not.toHaveBeenCalled();
  });
  it("não aceita alocação fora da paróquia ou não publicada", async () => {
    row = null;
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        reason: "Avisou",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(values).not.toHaveBeenCalled();
  });
  it("não pontua quando um resultado diferente já foi registrado", async () => {
    saved = [];
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "UNJUSTIFIED_ABSENCE",
        reason: "Não compareceu",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.points).not.toHaveBeenCalled();
  });
  it("permite validador de presença e bloqueia responsável sem concessão", async () => {
    await expect(
      caller("RESPONSIBLE", true).registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        reason: "Avisou",
      })
    ).resolves.toMatchObject({ success: true });
    await expect(
      caller("RESPONSIBLE").registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        reason: "Avisou",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("exige uma observação", async () => {
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        reason: " ",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(values).not.toHaveBeenCalled();
  });
});
