import { sql } from "drizzle-orm";
import { scheduleAssignments } from "../../drizzle/schema";

/** Correlated reads avoid duplicating people when a request has been retried. */
export function participationObservationFields(parishId: number) {
  return {
    attendanceStatus: sql<
      string | null
    >`(SELECT ar.status FROM attendance_records ar WHERE ar."assignmentId"=${scheduleAssignments.id} AND ar."parishId"=${parishId} LIMIT 1)`,
    hasPendingSubstitution: sql<boolean>`EXISTS (SELECT 1 FROM substitution_requests sr WHERE sr."assignmentId"=${scheduleAssignments.id} AND sr."parishId"=${parishId} AND sr.status='PENDING')`,
  };
}
