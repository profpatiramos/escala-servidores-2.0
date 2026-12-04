export function reconcileMonthlyTeamLabel(
  notes: string | null,
  color: "GREEN" | "BLUE" | null
) {
  const match = notes?.match(
    /^Escala mensal\. (Equipe (verde|azul|A|B)\.|Quinto fim de semana: escolher equipe manualmente\.)/i
  );
  if (!notes || !match) return null;
  const before = match[2]?.toLowerCase() ?? "manual";
  const letterStyle =
    match[2]?.toLowerCase() === "a" || match[2]?.toLowerCase() === "b";
  const after =
    color === "GREEN"
      ? letterStyle
        ? "a"
        : "verde"
      : color === "BLUE"
        ? letterStyle
          ? "b"
          : "azul"
        : "manual";
  if (before === after) return null;
  const label =
    after === "manual"
      ? "Quinto fim de semana: escolher equipe manualmente."
      : `Equipe ${letterStyle ? after.toUpperCase() : after}.`;
  return {
    before,
    after,
    notes: `Escala mensal. ${label}${notes.slice(match[0].length)}`,
  };
}
