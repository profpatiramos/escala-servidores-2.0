import { beforeEach, describe, expect, it, vi } from "vitest";
import { parishes, vacations } from "../drizzle/schema";
import { emptyMonthlyConfig } from "../shared/monthlySchedule";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  create: vi.fn(),
  assign: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("./db", () => ({ getDbOrThrow: mocks.db }));
vi.mock("./services/audit", () => ({ recordAudit: mocks.audit }));
vi.mock("./services/unassignedRole", () => ({
  ensureUnassignedRole: async () => 99,
}));
vi.mock("./routers/schedules", () => ({
  schedulesRouter: {
    createCaller: () => ({
      celebrations: { create: mocks.create },
      setAssignments: mocks.assign,
    }),
  },
}));
import { monthlyScheduleRouter } from "./routers/monthlySchedule";

function values(node: any): any[] {
  if (!node || typeof node !== "object") return [];
  return [
    ...(Array.isArray(node.queryChunks)
      ? node.queryChunks.flatMap(values)
      : []),
    ...(Object.hasOwn(node, "value") ? [node.value] : []),
  ];
}
function caller(role = "COORDINATOR") {
  return monthlyScheduleRouter.createCaller({
    actor: { type: "USER", user: { id: 4 }, parishId: 7, role },
    req: { headers: {} },
    res: {},
    user: null,
  } as any);
}
describe("API de escala mensal", () => {
  let created: Map<string, number>;
  let away: { serverId: number; startDate: string; endDate: string }[];
  let config: ReturnType<typeof emptyMonthlyConfig>;
  beforeEach(() => {
    vi.clearAllMocks();
    created = new Map();
    away = [];
    config = emptyMonthlyConfig();
    config.teams[0].members = [{ serverId: 12, parishRoleId: 3 }];
    mocks.db.mockResolvedValue({
      select: () => ({
        from: (table: unknown) => ({
          where: (condition: any) =>
            table === vacations
              ? Promise.resolve(away)
              : {
                  limit: async () => {
                    if (table === parishes)
                      return [{ settings: { monthlySchedule: config } }];
                    const v = values(condition);
                    const date = v.find(
                      s =>
                        typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)
                    );
                    const time = v.find(
                      s =>
                        typeof s === "string" && /^\d{2}:\d{2}:\d{2}$/.test(s)
                    );
                    const id = created.get(`${date}:${time}`);
                    return id ? [{ id }] : [];
                  },
                },
        }),
      }),
      transaction: async (work: any) => work({ execute: vi.fn() }),
    });
    mocks.create.mockImplementation(async (input: any) => {
      const id = created.size + 1;
      created.set(`${input.date}:${input.startTime}:00`, id);
      return { id };
    });
    mocks.assign.mockResolvedValue({
      saved: true,
      validation: { valid: true, blocking: [], warnings: [] },
    });
  });
  it("cria o mês em rascunhos e não duplica ao repetir", async () => {
    const first = await caller().generate({ year: 2026, month: 10 });
    expect(first).toHaveLength(17);
    expect(mocks.create).toHaveBeenCalledTimes(17);
    expect(mocks.assign).toHaveBeenCalledTimes(2);
    await caller().generate({ year: 2026, month: 10 });
    expect(mocks.create).toHaveBeenCalledTimes(17);
    expect(mocks.assign).toHaveBeenCalledTimes(2);
  });
  it("gera apenas os horários selecionados e preserva existentes ao repetir", async () => {
    const input = {
      year: 2026,
      month: 12,
      selected: [
        { date: "2026-12-05", slot: "SAT19" as const },
        { date: "2026-12-06", slot: "SUN10" as const },
      ],
      choices: [
        { date: "2026-12-05", slot: "SAT19" as const, color: "BLUE" as const },
      ],
    };
    const rows = await caller().generate(input);
    expect(rows.map(row => `${row.date}:${row.time}`)).toEqual([
      "2026-12-05:19:00",
      "2026-12-06:10:00",
    ]);
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[0][0].notes).toContain("Equipe B.");
    await caller().generate(input);
    expect(mocks.create).toHaveBeenCalledTimes(2);
  });
  it("recusa seleção vazia, repetida ou fora das datas e horários do mês", async () => {
    for (const selected of [
      [],
      [{ date: "2026-11-07", slot: "SAT19" as const }],
      [{ date: "2026-12-05", slot: "SUN08" as const }],
      [
        { date: "2026-12-05", slot: "SAT19" as const },
        { date: "2026-12-05", slot: "SAT19" as const },
      ],
    ]) {
      await expect(
        caller().generate({ year: 2026, month: 12, selected })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.assign).not.toHaveBeenCalled();
  });
  it("gera os integrantes sem função específica quando desabilitada na equipe", async () => {
    config.teams[0].rolesEnabled = false;
    await caller().generate({ year: 2026, month: 10 });
    expect(mocks.assign).toHaveBeenCalledWith(
      expect.objectContaining({
        assignments: [{ serverId: 12, parishRoleId: 99 }],
      })
    );
    expect(config.teams[0].members[0].parishRoleId).toBe(3);
  });
  it("retorna bloqueios da validação em vez de afirmar que salvou a equipe", async () => {
    mocks.assign.mockResolvedValue({
      saved: false,
      validation: {
        valid: false,
        blocking: [{ message: "Servidor em férias" }],
        warnings: [],
      },
    });
    const rows = await caller().generate({ year: 2026, month: 10 });
    expect(
      rows.filter(r => r.message.includes("Servidor em férias"))
    ).toHaveLength(2);
  });
  it("mantém a equipe e não aloca o servidor apenas nas datas de férias", async () => {
    away = [{ serverId: 12, startDate: "2026-10-01", endDate: "2026-10-10" }];
    await caller().generate({ year: 2026, month: 10 });
    expect(mocks.assign).toHaveBeenCalledTimes(1);
    const assignedId = mocks.assign.mock.calls[0][0].celebrationId;
    expect(assignedId).toBe(created.get("2026-10-17:19:00:00"));
    expect(mocks.create).toHaveBeenCalledTimes(17);
  });
  it("impede que um servidor gere escalas ou altere equipes", async () => {
    await expect(
      caller("SERVER").generate({ year: 2026, month: 10 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller("SERVER").save(emptyMonthlyConfig())
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("usa a equipe escolhida para uma data sem alterar o rodízio das demais", async () => {
    await caller().generate({
      year: 2026,
      month: 10,
      choices: [{ date: "2026-10-03", slot: "SAT19", color: "BLUE" }],
    });
    expect(mocks.assign).toHaveBeenCalledTimes(1);
    const october3 = mocks.create.mock.calls
      .map(call => call[0])
      .find(item => item.date === "2026-10-03");
    expect(october3.notes).toContain("Equipe B.");
  });
  it("recusa escolhas de outro mês ou repetidas antes de criar celebrações", async () => {
    await expect(
      caller().generate({
        year: 2026,
        month: 10,
        choices: [{ date: "2026-11-07", slot: "SAT19", color: "BLUE" }],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const choice = {
      date: "2026-10-03",
      slot: "SAT19" as const,
      color: "BLUE" as const,
    };
    await expect(
      caller().generate({ year: 2026, month: 10, choices: [choice, choice] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
