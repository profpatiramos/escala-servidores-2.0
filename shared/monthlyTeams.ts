import { MONTHLY_SLOTS } from "./monthlySchedule";
export function monthlyTeamName(color: string, group?: string | null) {
  return `Equipe ${color.charAt(0).toUpperCase() + color.slice(1)} ${group ?? "a definir"}`;
}

// Existing GREEN/BLUE keys are retained so saved memberships remain intact.
export const teamLetter = (key: string | null) =>
  key === "GREEN" ? "A" : key === "BLUE" ? "B" : null;
export function savedMonthlyTeam(
  notes: string | null,
  date: string,
  time: string
) {
  if (!notes?.startsWith("Escala mensal.")) return null;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const slot = MONTHLY_SLOTS.find(
    s => s.weekday === weekday && s.startTime === time.slice(0, 5)
  );
  if (!slot) return null;
  const label = notes
    .match(/^Escala mensal\. Equipe (verde|azul|A|B)\./i)?.[1]
    .toLowerCase();
  const key =
    label === "verde" || label === "a"
      ? "GREEN"
      : label === "azul" || label === "b"
        ? "BLUE"
        : null;
  return { slot: slot.id, color: slot.printColor, key, group: teamLetter(key) };
}

type Person = {
  serverId: number;
  name: string;
  role: string;
  observation?: string;
};
type Vacation = {
  serverId: number;
  name: string;
  startDate: string;
  endDate: string;
};
export function monthlyPrintPeople(
  assigned: Person[],
  members: { serverId: number }[],
  vacations: Vacation[],
  date: string
) {
  const activeVacation = (id: number) =>
    vacations.find(
      v => v.serverId === id && v.startDate <= date && v.endDate >= date
    );
  const result = assigned.map(p => ({
    ...p,
    onVacation: !!activeVacation(p.serverId),
    isAssigned: true,
  }));
  for (const member of members) {
    const away = activeVacation(member.serverId);
    if (away && !result.some(p => p.serverId === member.serverId))
      result.push({
        serverId: away.serverId,
        name: away.name,
        role: "Não definida",
        onVacation: true,
        isAssigned: false,
      });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export const monthlyPrintColors: Record<
  string,
  { ink: string; border: string; background: string }
> = {
  amarela: { ink: "#854d0e", border: "#facc15", background: "#fef9c3" },
  verde: { ink: "#166534", border: "#22c55e", background: "#dcfce7" },
  laranja: { ink: "#9a3412", border: "#f97316", background: "#ffedd5" },
  azul: { ink: "#1e40af", border: "#3b82f6", background: "#dbeafe" },
};
