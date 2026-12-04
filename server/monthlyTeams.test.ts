import { describe, it, expect } from "vitest";
import { savedMonthlyTeam, monthlyPrintPeople } from "../shared/monthlyTeams";
describe("equipes A/B e férias na impressão", () => {
  it("mantém os integrantes A/B dos rótulos antigos, usando a cor do horário", () => {
    expect(
      savedMonthlyTeam("Escala mensal. Equipe verde.", "2026-12-05", "19:00:00")
    ).toMatchObject({ color: "amarela", group: "A", key: "GREEN" });
    expect(
      savedMonthlyTeam("Escala mensal. Equipe azul.", "2026-12-06", "08:00")
    ).toMatchObject({ color: "verde", group: "B", key: "BLUE" });
    expect(
      savedMonthlyTeam("Escala mensal. Equipe A.", "2026-12-06", "10:00")
    ).toMatchObject({ color: "laranja", group: "A" });
    expect(
      savedMonthlyTeam("Escala mensal. Equipe B.", "2026-12-06", "19:00")
    ).toMatchObject({ color: "azul", group: "B" });
    expect(savedMonthlyTeam("Missa avulsa", "2026-12-06", "19:00")).toBeNull();
  });
  it("inclui o nome em férias na equipe sem criar uma alocação", () => {
    const printed = monthlyPrintPeople(
      [{ serverId: 1, name: "Ana", role: "Velas" }],
      [{ serverId: 1 }, { serverId: 2 }],
      [
        {
          serverId: 2,
          name: "Bruno",
          startDate: "2026-12-05",
          endDate: "2026-12-06",
        },
      ],
      "2026-12-06"
    );
    expect(printed).toEqual([
      {
        serverId: 1,
        name: "Ana",
        role: "Velas",
        onVacation: false,
        isAssigned: true,
      },
      {
        serverId: 2,
        name: "Bruno",
        role: "Não definida",
        onVacation: true,
        isAssigned: false,
      },
    ]);
  });
  it("não duplica férias de quem já está escalado nem inclui alguém de outra equipe ou data", () => {
    const vacation = {
      serverId: 2,
      name: "Bruno",
      startDate: "2026-12-05",
      endDate: "2026-12-06",
    };
    expect(
      monthlyPrintPeople(
        [{ serverId: 2, name: "Bruno", role: "Velas" }],
        [{ serverId: 2 }],
        [vacation],
        "2026-12-06"
      )
    ).toHaveLength(1);
    expect(monthlyPrintPeople([], [], [vacation], "2026-12-06")).toHaveLength(
      0
    );
    expect(
      monthlyPrintPeople([], [{ serverId: 2 }], [vacation], "2026-12-07")
    ).toHaveLength(0);
  });
});
