import { MONTHLY_SLOTS } from "./monthlySchedule";
import { z } from "zod";
import { calendarDateSchema } from "./validation";
import { monthlyBounds } from "./monthlyReset";

export const monthlyPrintInputSchema = z
  .object({
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(1).max(12),
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
  })
  .superRefine((input, ctx) => {
    if (!!input.from !== !!input.to)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Informe a data inicial e a data final.",
      });
    if (input.from && input.to && input.from > input.to)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A data final deve ser igual ou posterior à data inicial.",
      });
  });

export function monthlyPrintBounds(
  input: z.infer<typeof monthlyPrintInputSchema>
) {
  return input.from && input.to
    ? { from: input.from, to: input.to }
    : monthlyBounds(input.year, input.month);
}

export type MonthlyPrintScope = "PUBLISHED" | "ALL";
export function monthlyPrintEvents<T extends { status: string | null }>(
  events: T[],
  scope: MonthlyPrintScope = "PUBLISHED"
) {
  return events.filter(
    event =>
      event.status !== "CANCELLED" &&
      (scope === "ALL" || event.status === "PUBLISHED")
  );
}
function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function monthlyPrintWeekends<
  T extends { id: number; date: string; time: string },
>(events: T[]) {
  const weekends = new Map<string, T[]>();
  const extras: T[] = [];
  for (const event of events) {
    const weekday = new Date(`${event.date}T12:00:00Z`).getUTCDay();
    const slot = MONTHLY_SLOTS.find(
      s => s.weekday === weekday && s.startTime === event.time.slice(0, 5)
    );
    if (!slot) {
      extras.push(event);
      continue;
    }
    const saturday = weekday === 6 ? event.date : addDays(event.date, -1);
    weekends.set(saturday, [...(weekends.get(saturday) ?? []), event]);
  }
  return {
    weekends: [...weekends]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([saturday, items]) => ({
        saturday,
        sunday: addDays(saturday, 1),
        cards: MONTHLY_SLOTS.map(slot => ({
          slot,
          date: slot.weekday === 6 ? saturday : addDays(saturday, 1),
          events: items.filter(
            e =>
              e.time.slice(0, 5) === slot.startTime &&
              new Date(`${e.date}T12:00:00Z`).getUTCDay() === slot.weekday
          ),
        })),
      })),
    extras: extras.sort((a, b) =>
      (a.date + a.time).localeCompare(b.date + b.time)
    ),
  };
}
