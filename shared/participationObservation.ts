/** Labels for display only. No attendance or point transaction is created. */
export function participationObservation(state: {
  status: string;
  attendanceStatus?: string | null;
  hasPendingSubstitution?: boolean;
  replacesAssignmentId?: number | null;
}) {
  if (state.status === "CANCELLED") return "";
  const notes: string[] = [];
  if (state.replacesAssignmentId) notes.push("Substituto(a)");
  if (state.status === "REPLACED") {
    notes.push("Substituído(a)");
    return notes.join(" · ");
  }
  if (state.attendanceStatus === "PENDING_REVIEW") {
    notes.push("Pendente de análise");
    return notes.join(" · ");
  }
  if (state.attendanceStatus === "PRESENT") {
    notes.push("✅ Presença validada");
    return notes.join(" · ");
  }
  const absent = [
    "COMMUNICATED_ABSENCE",
    "JUSTIFIED_ABSENCE",
    "UNJUSTIFIED_ABSENCE",
  ].includes(state.attendanceStatus ?? "");
  if (absent) notes.push("Ausente");
  else if (state.attendanceStatus !== "PRESENT" && state.status === "DECLINED")
    notes.push("Indisponibilidade informada");
  if (state.hasPendingSubstitution && state.attendanceStatus !== "PRESENT") {
    notes.push("🔄 Substituição solicitada");
  }
  if (
    state.status === "PENDING" &&
    !absent &&
    state.attendanceStatus !== "PRESENT" &&
    !state.hasPendingSubstitution
  )
    notes.push("⏳ Aguardando confirmação");
  if (state.status === "CONFIRMED" && !absent && !state.hasPendingSubstitution)
    notes.push("✅ Confirmado");
  return notes.join(" · ");
}
