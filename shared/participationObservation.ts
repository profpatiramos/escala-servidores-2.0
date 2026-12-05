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
  const absent = [
    "COMMUNICATED_ABSENCE",
    "JUSTIFIED_ABSENCE",
    "UNJUSTIFIED_ABSENCE",
  ].includes(state.attendanceStatus ?? "");
  if (
    absent ||
    (state.attendanceStatus !== "PRESENT" &&
      ["DECLINED", "REPLACED"].includes(state.status))
  )
    notes.push("Ausente");
  if (state.hasPendingSubstitution && state.attendanceStatus !== "PRESENT") {
    if (!notes.includes("Ausente")) notes.push("Ausente");
    notes.push("substituição solicitada");
  }
  if (state.status === "REPLACED") notes.push("substituição aprovada");
  if (
    state.status === "PENDING" &&
    !absent &&
    state.attendanceStatus !== "PRESENT" &&
    !state.hasPendingSubstitution
  )
    notes.push("Aguardando confirmação");
  return notes.join(" · ");
}
