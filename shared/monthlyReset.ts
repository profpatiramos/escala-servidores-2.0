export function monthlyBounds(year: number, month: number) {
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to = `${year}-${String(month).padStart(2, "0")}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
  return { from, to };
}

export function monthlyResetBlock(row: {
  notes: string | null;
  celebrationStatus: string;
  scheduleStatus: string | null;
  publishedAt: unknown;
  hasActivity: boolean;
}) {
  if (!row.notes?.startsWith("Escala mensal."))
    return "Celebração criada fora da geração mensal";
  if (row.celebrationStatus !== "SCHEDULED")
    return "Celebração encerrada ou cancelada";
  if (
    row.publishedAt ||
    !["DRAFT", "PROPOSED"].includes(row.scheduleStatus ?? "")
  )
    return "Escala publicada ou fora de rascunho/proposta";
  if (row.hasActivity)
    return "Já possui respostas ou registros de participação";
  return null;
}
