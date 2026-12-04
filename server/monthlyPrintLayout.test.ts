import { expect, it } from "vitest";
import { monthlyPrintWeekends } from "../shared/monthlyPrintLayout";
it("organiza os horários em quatro quadros por fim de semana, em ordem", () => {
  const data = monthlyPrintWeekends([
    { id: 3, date: "2026-12-13", time: "10:00" },
    { id: 2, date: "2026-12-06", time: "08:00" },
    { id: 1, date: "2026-12-05", time: "19:00" },
  ]);
  expect(data.weekends.map(w => w.saturday)).toEqual([
    "2026-12-05",
    "2026-12-12",
  ]);
  expect(data.weekends[0].cards.map(c => c.slot.id)).toEqual([
    "SAT19",
    "SUN08",
    "SUN10",
    "SUN19",
  ]);
  expect(data.weekends[0].cards.map(c => c.events.length)).toEqual([
    1, 1, 0, 0,
  ]);
});
it("mantém sábado e domingo juntos na virada de mês sem perder extras", () => {
  const data = monthlyPrintWeekends([
    { id: 1, date: "2026-11-01", time: "08:00" },
    { id: 2, date: "2026-11-02", time: "19:00" },
  ]);
  expect(data.weekends[0].saturday).toBe("2026-10-31");
  expect(data.weekends[0].cards[1].date).toBe("2026-11-01");
  expect(data.extras.map(e => e.id)).toEqual([2]);
});
