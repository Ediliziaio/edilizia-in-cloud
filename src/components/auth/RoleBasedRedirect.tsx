import { useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth, COMPANY_CHOSEN_KEY } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { Loader2 } from "lucide-react";
import { getCurrentSubdomain } from "@/hooks/useSubdomainRoute";
import { isSuperAdminEmailAllowed } from "@/config/superAdmin";
import { COMPANY_APP_HOME, destinazioneAppLavori, getRoleHomePath } from "@/lib/auth/appHome";
import { LoadingTimeoutFallback } from "@/components/auth/LoadingTimeoutFallback";
import { resolveRouteAccessRole } from "@/lib/auth/multiCompany";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function LoadingSpinner({ text }: { text: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

export function RoleBasedRedirect({ campoDestinazione }: { campoDestinazione?: string } = {}) {
  const t = useT();
  const inVerifica = useVerificaInSospeso();
  const { user, role, isLoading, multiCompanyAccesses, multiCompanyLoaded, selectedMultiCompanyId, isImpersonating } = useAuth();
  const ruoloArea = resolveRouteAccessRole({ globalRole: role, accesses: multiCompanyAccesses, selectedCompanyId: selectedMultiCompanyId });
  const controllaPassword = ["company_staff", "salesperson", "call_center", "employee", "subcontractor", "multi_company_user"].includes(role || "");
  const [mustChangePassword, setMustChangePassword] = useState<boolean | null>(null);
  const [checkingPassword, setCheckingPassword] = useState(false);

  // Stessa rete di ProtectedRoute: se il caricamento dell'accesso non finisce
  // (database lento, rete che cade), dopo 25 s si offre «Riprova» invece di una
  // rotellina senza fine. Serve da quando l'avvio non manda più al login chi ha
  // la sessione valida ma ruoli non leggibili (14/09/2026, call center BeMade).
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  useEffect(() => {
    if (!isLoading) return;
    const timeoutId = window.setTimeout(() => {
      setLoadingTimedOut(true);
      logger.warn("[auth] RoleBasedRedirect: caricamento dell'accesso oltre 25 s");
    }, 25_000);
    // Finito il caricamento si torna allo stato iniziale: il prossimo
    // caricamento riparte dalla rotellina, non dal «Riprova».
    return () => {
      window.clearTimeout(timeoutId);
      setLoadingTimedOut(false);
    };
  }, [isLoading]);

  useEffect(() => {
    // Cancel flag: evita setState dopo cleanup se role cambia (view-as/impersonation).
    let cancelled = false;

    async function checkPasswordChange() {
      // Multi-company user incluso: anche loro hanno una riga staff_permissions
      // (la baseline usata quando l'access_role corrente è non-admin) e un
      // possibile flag must_change_password al primo login dopo il reset.
      if (controllaPassword && user) {
        setCheckingPassword(true);
        try {
          // 🛠️ Bug fix 2026-05-10: usavamo `.maybeSingle()` ma per
          // multi_company_user esistono N righe staff_permissions (una per
          // company accessibile) → PGRST116 multiple rows. Usiamo limit(1)
          // ordinato per updated_at DESC per prendere l'entry più recente,
          // cosicché se l'admin di una company ha resettato la password,
          // il flag must_change_password si propaga al login successivo.
          const { data, error } = await supabase
            .from("staff_permissions")
            .select("must_change_password, updated_at")
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle();

          if (cancelled) return;

          if (error) {
            logger.error("Error checking password flag:", error);
            setMustChangePassword(false);
          } else {
            setMustChangePassword(data?.must_change_password ?? false);
          }
        } catch (err) {
          if (cancelled) return;
          logger.error("Error in checkPasswordChange:", err);
          setMustChangePassword(false);
        } finally {
          if (!cancelled) setCheckingPassword(false);
        }
      } else {
        // Fallback esplicito per ogni altro role (evita mustChangePassword=null
        // residuo che lascerebbe lo spinner "Verifica in corso" infinito).
        setMustChangePassword(false);
      }
    }

    if (user && role) {
      checkPasswordChange();
    }

    return () => { cancelled = true; };
  }, [role, user, controllaPassword]);

  // Show loading while auth is loading
  if (isLoading) {
    if (loadingTimedOut) {
      return (
        <LoadingTimeoutFallback
          title={t("Accesso ancora in verifica")}
          description={t("La sessione è valida ma i dati del tuo accesso non arrivano: può succedere con rete instabile o database lento. Riprova tra qualche secondo.")}
          detail="Verifica dell'accesso oltre 25 secondi"
          homePath="/login"
        />
      );
    }
    return <LoadingSpinner text="Caricamento..." />;
  }

  // Redirect to the correct login page based on the subdomain when there is no user
  if (!user || inVerifica) {
    const subdomain = getCurrentSubdomain();
    if (subdomain === "admin") {
      return <Navigate to="/admin-login" replace />;
    }
    if (subdomain === "clienti") {
      return <Navigate to="/clienti-login" replace />;
    }
    if (subdomain === "lavori") {
      return <Navigate to="/lavori-login" replace />;
    }
    if (subdomain === "commercialista") {
      return <Navigate to="/commercialista-login" replace />;
    }
    if (subdomain === "referral") {
      return <Navigate to="/referral-login" replace />;
    }
    if (subdomain === "produttore") {
      return <Navigate to="/produttore-login" replace />;
    }
    return <Navigate to="/login" replace />;
  }

  // For staff-type users, wait for password check to complete
  if (controllaPassword) {
    if (checkingPassword || mustChangePassword === null) {
      return <LoadingSpinner text="Verifica in corso..." />;
    }
    
    if (mustChangePassword === true) {
      return <Navigate to="/cambia-password" replace />;
    }
  }

  // 🛡️  Defense-in-depth: blocca dispatch a /admin se qualcuno arriva con
  // super_admin ma email non in allowlist (cache stale, race condition, tampering).
  if (role === "super_admin" && !isSuperAdminEmailAllowed(user.email)) {
    logger.warn("[security] RoleBasedRedirect: super_admin bloccato, dispatch a /azienda/attivita");
    return <Navigate to={COMPANY_APP_HOME} replace />;
  }

  // L'area campo è degli operai: staff e titolari proseguono al gestionale
  // (destinazioneAppLavori), tranne quando una meta /campo/… l'hanno chiesta loro.
  const destinazioneCampo = destinazioneAppLavori({
    ruolo: ruoloArea, meta: campoDestinazione, sottodominio: getCurrentSubdomain(),
  });
  if (destinazioneCampo) {
    return <Navigate to={destinazioneCampo} replace />;
  }

  // Selettore d'ingresso multi-azienda (stile GHL): se l'utente atterrerebbe
  // nell'app azienda ed ha accesso a più aziende, prima gli facciamo scegliere
  // in quale entrare — una sola volta per sessione (flag COMPANY_CHOSEN_KEY).
  const homePath = getRoleHomePath(role);
  if (homePath === COMPANY_APP_HOME && !isImpersonating) {
    if (!multiCompanyLoaded) {
      return <LoadingSpinner text="Caricamento aziende..." />;
    }
    const alreadyChosen = sessionStorage.getItem(COMPANY_CHOSEN_KEY);
    if ((multiCompanyAccesses?.length ?? 0) > 1 && !alreadyChosen) {
      return <Navigate to="/seleziona-azienda" replace />;
    }
  }

  return <Navigate to={homePath} replace />;
}
