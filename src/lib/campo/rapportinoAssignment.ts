import { loadLegacyCampoAssignments } from "./assignments";
import { fetchReportAssignmentPreflight } from "./reportAssignmentPreflight";

/** Client preflight only: actual read/write authorization remains enforced by RLS. */
export async function hasRapportinoAssignment(orderId: string, userId: string, companyId: string): Promise<boolean> {
  if (!orderId || !userId || !companyId) return false;
  const assigned = await fetchReportAssignmentPreflight(orderId, userId, companyId);
  if (assigned !== null) return assigned;
  const assignments = await loadLegacyCampoAssignments(userId, companyId, { orderId, includeClosed: true });
  return assignments.some(a => a.order_id === orderId);
}
