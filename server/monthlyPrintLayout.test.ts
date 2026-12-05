import { expect, it } from "vitest";
import {
  monthlyPrintEvents,
  monthlyPrintWeekends,
  monthlyPrintInputSchema,
  monthlyPrintBounds,
} from "../shared/monthlyPrintLayout";
it("aceita um único dia e intervalos que atravessam meses e anos", () => {
  for (const [from, to] of [
    ["2026-12-05", "2026-12-05"],
    ["2026-11-28", "2026-12-06"],
    ["2026-12-26", "2027-01-03"],
  ]) {
    const input = monthlyPrintInputSchema.parse({
      year: 2026,
      month: 12,
      from,
      to,
    });
    expect(monthlyPrintBounds(input)).toEqual({ from, to });
  }
  expect(
    monthlyPrintBounds(monthlyPrintInputSchema.parse({ year: 2024, month: 2 }))
  ).toEqual({ from: "2024-02-01", to: "2024-02-29" });
});
it("recusa datas inválidas, incompletas ou invertidas antes da consulta", () => {
  for (const range of [
    { from: "2026-12-13", to: "2026-12-05" },
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "2026-12-05" },
    { to: "2026-12-05" },
    { from: "", to: "" },
  ]) {
    expect(
      monthlyPrintInputSchema.safeParse({ year: 2026, month: 12, ...range })
        .success
    ).toBe(false);
  }
});
it("imprime somente publicadas por padrão, incluindo extras sem vazar rascunhos", () => {
  const events = [
    { id: 1, date: "2026-12-05", time: "19:00", status: "PUBLISHED" },
    { id: 2, date: "2026-12-06", time: "08:00", status: "DRAFT" },
    { id: 3, date: "2026-12-13", time: "10:00", status: "PROPOSED" },
    { id: 4, date: "2026-12-07", time: "19:00", status: "PUBLISHED" },
    { id: 5, date: "2026-12-08", time: "19:00", status: "CANCELLED" },
    { id: 6, date: "2026-12-09", time: "19:00", status: null },
  ];
  const published = monthlyPrintEvents(events);
  expect(published.map(event => event.id)).toEqual([1, 4]);
  const layout = monthlyPrintWeekends(published);
  expect(layout.weekends).toHaveLength(1);
  expect(layout.extras.map(event => event.id)).toEqual([4]);
  expect(monthlyPrintEvents(events, "ALL").map(event => event.id)).toEqual([
    1, 2, 3, 4, 6,
  ]);
  expect(events).toHaveLength(6);
  expect(monthlyPrintEvents([{ status: "DRAFT" }])).toEqual([]);
});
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
