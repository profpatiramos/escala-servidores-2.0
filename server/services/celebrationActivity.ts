import { sql, type SQLWrapper } from "drizzle-orm";
export function celebrationActivitySql(
  parishId: number,
  celebrationId: number | SQLWrapper
) {
  return sql<boolean>`EXISTS (SELECT 1 FROM schedule_assignments a
    WHERE a."celebrationId"=${celebrationId} AND a."parishId"=${parishId}
    AND (a.status NOT IN ('PENDING','CANCELLED')
      OR EXISTS (SELECT 1 FROM confirmations f WHERE f."assignmentId"=a.id)
      OR EXISTS (SELECT 1 FROM attendance_records r WHERE r."assignmentId"=a.id)
      OR EXISTS (SELECT 1 FROM audit_logs l WHERE l."parishId"=${parishId} AND l."entityType"='server_checkin' AND l."entityId"=a.id)
      OR EXISTS (SELECT 1 FROM substitution_requests q WHERE q."assignmentId"=a.id)))`;
}
