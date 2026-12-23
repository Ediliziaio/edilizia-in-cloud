import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";

/** Chi può approvare i rapportini, e di chi. Il proprio lo decide un altro dell'ufficio (salvo il titolare): come nel database. */
export function usePuoApprovareRapportini() {
  const { role, user } = useAuth();
  const { canEditOrders } = usePermissions();
  const canApprove = canEditOrders && (role === "company_admin" || role === "company_staff" || role === "super_admin");
  const puoDecidereSu = (autore: string | null | undefined) =>
    canApprove && (role === "company_admin" || role === "super_admin" || !autore || autore !== user?.id);
  return { canApprove, puoDecidereSu };
}
