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
    "registra %s com motivo, sem descontar pontos",
    async status => {
      await expect(
        caller().registerAbsence({
          assignmentId: 10,
          status,
          criterion:
            status === "JUSTIFIED_ABSENCE" ? "HEALTH" : "NO_EXPLANATION",
          reason: "Conferido pela coordenação",
        })
      ).resolves.toMatchObject({ success: true });
      expect(values).toHaveBeenCalledWith(
        expect.objectContaining({
          parishId: 7,
          assignmentId: 10,
          status,
          justification: expect.stringContaining("Conferido pela coordenação"),
          registeredByUserId: 11,
        })
      );
      expect(mocks.points).not.toHaveBeenCalled();
      expect(mocks.audit).toHaveBeenCalledOnce();
    }
  );
  it("não registra falta antes do término", async () => {
    row.end = Date.now() + 60000;
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        criterion: "HEALTH",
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
        criterion: "HEALTH",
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
        criterion: "NO_EXPLANATION",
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
        criterion: "HEALTH",
        reason: "Avisou",
      })
    ).resolves.toMatchObject({ success: true });
    await expect(
      caller("RESPONSIBLE").registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        criterion: "HEALTH",
        reason: "Avisou",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("exige uma observação", async () => {
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "JUSTIFIED_ABSENCE",
        criterion: "HEALTH",
        reason: " ",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(values).not.toHaveBeenCalled();
  });
  it("mantém pendente sem pontuar enquanto aguarda justificativa", async () => {
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "PENDING_REVIEW",
        criterion: "AWAITING_EXPLANATION",
        reason: "Aguardando contato com responsável",
      })
    ).resolves.toMatchObject({ success: true });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ status: "PENDING_REVIEW" })
    );
    expect(mocks.points).not.toHaveBeenCalled();
  });
  it("recusa motivo de saúde como falta não justificada", async () => {
    await expect(
      caller().registerAbsence({
        assignmentId: 10,
        status: "UNJUSTIFIED_ABSENCE",
        criterion: "HEALTH",
        reason: "Informou mal-estar",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(values).not.toHaveBeenCalled();
  });
});
