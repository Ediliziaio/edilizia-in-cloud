import { useAuth } from "@/contexts/AuthContext";

/** Parte della chiave di cache. Nessun token o dato di sessione segreto. */
export function useAmbitoLettura() {
  const { user, role, userRoles, viewAsUserId, viewAsRole, isImpersonating, selectedMultiCompanyId } = useAuth();
  return {
    utente: user?.id, role, userRoles, viewAsUserId, viewAsRole, isImpersonating, selectedMultiCompanyId,
  };
}
