/** Parish-local capability. It never grants schedule management. */
export function hasAttendanceAccess(
  settings: unknown,
  userId: number
): boolean {
  if (!settings || typeof settings !== "object") return false;
  const ids = (settings as Record<string, unknown>).attendanceValidatorUserIds;
  return (
    Array.isArray(ids) &&
    ids.some(id => typeof id === "number" && id === userId)
  );
}

export function attendanceValidationOpen(start: number, now = Date.now()) {
  return Number.isFinite(start) && now >= start - 15 * 60 * 1000;
}
