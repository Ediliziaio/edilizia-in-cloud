import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { saveQuickLoginSession } from "@/components/admin/QuickLoginReturnBanner";
import { navigateToSubdomain, type TargetSubdomain } from "@/utils/subdomainNav";
import { logger } from "@/utils/logger";
import { ADMIN_PLATFORM_ROLES, type AppRole } from "@/types/auth";

// Mappa ruolo → path di atterraggio.
// IMPORTANTE: deve essere coerente con RoleBasedRedirect.tsx.
// Employee/subcontractor atterrano su /campo (area lavori, non /dipendente legacy).
const REDIRECT_MAP: Record<AppRole, string> = {
  super_admin: "/admin",
  company_admin: "/azienda",
  company_staff: "/azienda",
  call_center: "/azienda",
  customer: "/cliente",
  employee: "/campo",
  subcontractor: "/campo",
  salesperson: "/azienda",
  referrer: "/partner",
  accountant: "/commercialista",
  platform_manager: "/admin",
  platform_sales: "/admin",
  platform_support: "/admin",
  platform_marketing: "/admin",
  platform_implementation: "/admin",
  platform_callcenter: "/admin/marketing/opportunita",
  multi_company_user: "/azienda",
  produttore_admin: "/produttore",
};

// Mappa ruolo → subdomain di produzione.
// - admin.ediliziaincloud.com       → super_admin + platform_*
// - clienti.ediliziaincloud.com     → customer
// - lavori.ediliziaincloud.com      → employee + subcontractor
// - app.ediliziaincloud.com         → company_admin, company_staff, call_center,
//                                     salesperson, referrer, multi_company_user
function subdomainForRole(role: AppRole): TargetSubdomain {
  if ((ADMIN_PLATFORM_ROLES as AppRole[]).includes(role)) return "admin";
  if (role === "customer") return "clienti";
  if (role === "employee" || role === "subcontractor") return "lavori";
  if (role === "accountant") return "commercialista";
  return "app";
}

/** Con più ruoli si entra nell'area di lavoro, non nel portale cliente. */
export function ruoloDiIngresso(ruoli: string[]): AppRole | null {
  const noti = ruoli.filter((r): r is AppRole => r in REDIRECT_MAP);
  const peso = (r: AppRole) => (ADMIN_PLATFORM_ROLES as AppRole[]).includes(r) ? 0 : REDIRECT_MAP[r] === "/azienda" ? 1 : r === "customer" ? 3 : 2;
  return noti.sort((a, b) => peso(a) - peso(b))[0] ?? null;
}

/** «Accedi come utente»: una strada sola per la testata e per la finestra Utenti. */
export function useAccediComeUtente() {
  const navigate = useNavigate();
  const { profile, refreshAuth } = useAuth();
  const [inCorso, setInCorso] = useState(false);
  const occupato = useRef(false);

  const accedi = async ({ email, nome, ruolo }: { email: string; nome: string; ruolo: AppRole }): Promise<boolean> => {
    if (occupato.current) return false;
    occupato.current = true;
    setInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke("sign-in-as-user", { body: { email } });
      if (error) throw error;
      if (!data?.hashed_token) throw new Error("Il server non ha dato l’accesso");

      if (profile?.email) {
        const io = `${profile.first_name || ""} ${profile.last_name || ""}`.trim();
        saveQuickLoginSession(profile.email, io || profile.email);
      }
      const { error: otpError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: data.hashed_token });
      if (otpError) throw otpError;

      await refreshAuth();
      toast.success(`Accesso effettuato come ${nome}`);
      navigateToSubdomain(REDIRECT_MAP[ruolo] || "/", subdomainForRole(ruolo), (path) => navigate(path, { replace: true }));
      return true;
    } catch (err) {
      logger.error("Sign in as user error:", err);
      toast.error(`Errore: ${(err as Error)?.message || "Impossibile accedere come utente"}`);
      return false;
    } finally {
      occupato.current = false;
      setInCorso(false);
    }
  };

  return { accedi, inCorso };
}
