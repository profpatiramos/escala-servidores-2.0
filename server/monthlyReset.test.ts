import { describe, it, expect, vi, beforeEach } from "vitest";
import { monthlyBounds, monthlyResetBlock } from "../shared/monthlyReset";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  audit: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/audit", () => ({ recordAudit: mocks.audit }));
vi.mock("./services/notifications", () => ({
  notifyScheduleParticipants: mocks.notify,
}));
import { monthlyScheduleRouter } from "./routers/monthlySchedule";
const row = {
  id: 11,
  date: "2026-12-05",
  time: "19:00:00",
  title: "Missa",
  notes: "Escala mensal. Equipe verde.",
  celebrationStatus: "SCHEDULED",
  scheduleStatus: "DRAFT",
  publishedAt: null,
  hasActivity: false,
};
const caller = (role = "COORDINATOR") =>
  monthlyScheduleRouter.createCaller({
    actor: { type: "USER", user: { id: 4 }, parishId: 7, role },
    req: { headers: {} },
    res: {},
    user: null,
  } as any);
describe("refazer geração mensal", () => {
  let update: ReturnType<typeof vi.fn>;
  let rows: (typeof row)[];
  beforeEach(() => {
    vi.clearAllMocks();
    rows = [{ ...row }];
    update = vi.fn(() => ({
      set: () => ({ where: vi.fn().mockResolvedValue([]) }),
    }));
    mocks.db.mockResolvedValue({
      transaction: async (work: any) =>
        work({
          execute: vi.fn(async (query: any) =>
            JSON.stringify(query).includes("SELECT c.id")
              ? { rows }
              : { rows: [] }
          ),
          update,
        }),
    });
  });
  it("usa os limites exatos do mês, inclusive fevereiro bissexto", () => {
    expect(monthlyBounds(2026, 12)).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(monthlyBounds(2028, 2).to).toBe("2028-02-29");
  });
  it("permite publicação sem atividade e protege participação e celebrações manuais", () => {
    expect(monthlyResetBlock(row)).toBeNull();
    expect(
      monthlyResetBlock({ ...row, scheduleStatus: "PROPOSED" })
    ).toBeNull();
    expect(monthlyResetBlock({ ...row, publishedAt: new Date() })).toBeNull();
    expect(
      monthlyResetBlock({ ...row, scheduleStatus: "PUBLISHED" })
    ).toBeNull();
    for (const change of [
      { hasActivity: true },
      { notes: "Manual" },
      { celebrationStatus: "COMPLETED" },
    ])
      expect(monthlyResetBlock({ ...row, ...change })).not.toBeNull();
  });
  it("exige confirmação específica para retirar publicadas e avisa participantes", async () => {
    rows[0].scheduleStatus = "PUBLISHED";
    await expect(
      caller().resetDrafts({ year: 2026, month: 12, ids: [11] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(update).not.toHaveBeenCalled();
    await caller().resetDrafts({
      year: 2026,
      month: 12,
      ids: [11],
      confirmPublished: true,
    });
    expect(update).toHaveBeenCalledTimes(3);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({ celebrationId: 11, type: "SCHEDULE_CHANGED" })
    );
  });
  it("mantém publicadas com participação protegidas mesmo com confirmação", async () => {
    rows[0].scheduleStatus = "PUBLISHED";
    rows[0].hasActivity = true;
    await expect(
      caller().resetDrafts({
        year: 2026,
        month: 12,
        ids: [11],
        confirmPublished: true,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("prévia não altera dados", async () => {
    const result = await caller().resetDrafts({ year: 2026, month: 12 });
    expect(result).toHaveLength(1);
    expect(update).not.toHaveBeenCalled();
  });
  it("cancela apenas a seleção válida e registra auditoria", async () => {
    await caller().resetDrafts({ year: 2026, month: 12, ids: [11] });
    expect(update).toHaveBeenCalledTimes(3);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ entityId: 11, action: "CELEBRATION_CANCELLED" })
    );
  });
  it("recusa seleção desatualizada ou protegida sem alterar dados", async () => {
    await expect(
      caller().resetDrafts({ year: 2026, month: 12, ids: [99] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    rows[0].hasActivity = true;
    await expect(
      caller().resetDrafts({ year: 2026, month: 12, ids: [11] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(update).not.toHaveBeenCalled();
  });
  it("recusa acesso de servidor", async () => {
    await expect(
      caller("SERVER").resetDrafts({ year: 2026, month: 12, ids: [11] })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
});
