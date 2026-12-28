import { useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useEffect, useState, forwardRef } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { LoginForm } from "@/components/auth/LoginForm";
import { AttesaAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { logger } from "@/utils/logger";
import { ADMIN_PLATFORM_ROLES, type AppRole } from "@/types/auth";
import { useToast } from "@/hooks/use-toast";
import { useSEO } from "@/hooks/useSEO";
import { percorsoQrDopoAccesso } from "@/lib/qr/dopoAccesso";

const Login = forwardRef<HTMLDivElement>(function Login(_props, _ref) {
  const { user, role, isLoading } = useAuth();
  const { toast } = useToast();
  // Password giusta ma codice ancora da dare: resta il modulo, che lo sta chiedendo.
  const inVerifica = useVerificaInSospeso();
  useSEO({ title: "Login", noindex: true });
  const [mustChangePassword, setMustChangePassword] = useState<boolean | null>(null);
  const [checkingPassword, setCheckingPassword] = useState(false);
  // Evita doppio toast/signOut in presenza di StrictMode / re-render multipli.
  const [accessDeniedHandled, setAccessDeniedHandled] = useState(false);

  // UX fix: se dopo il login risulta user valido ma role === null (es. super_admin
  // rimosso dall'allowlist e nessun ruolo di fallback), informa l'utente e pulisce
  // la sessione. Senza questo, il redirect default rimandava silenziosamente a /login
  // facendo credere "password sbagliata" quando in realtà è "accesso negato".
  useEffect(() => {
    if (!isLoading && user && role === null && !accessDeniedHandled) {
      setAccessDeniedHandled(true);
      logger.warn("[security] Login: role null post-auth, signOut forzato", {
        email: user.email ?? null,
      });
      toast({
        title: "Accesso non autorizzato",
        description:
          "Questo account non ha i permessi per accedere. Contatta l'amministratore.",
        variant: "destructive",
      });
      void supabase.auth.signOut().catch((err) =>
        logger.error("signOut post-accessDenied fallito:", err),
      );
    }
  }, [isLoading, user, role, accessDeniedHandled, toast]);

  useEffect(() => {
    async function checkPasswordChange() {
      // Only check for company_staff users
      if (["company_staff", "salesperson", "call_center"].includes(role || "") && user) {
        setCheckingPassword(true);
        try {
          // Chi ha accesso a piu' aziende ha una riga staff_permissions per
          // azienda: `.maybeSingle()` da solo dava PGRST116 «multiple rows» e
          // il flag veniva perso in silenzio. Si prende la piu' recente, come
          // gia' fa RoleBasedRedirect.
          const { data, error } = await supabase
            .from("staff_permissions")
            .select("must_change_password, updated_at")
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle();
          
          if (error) {
            logger.error("Error checking password flag:", error);
            setMustChangePassword(false);
          } else {
            setMustChangePassword(data?.must_change_password ?? false);
          }
        } catch (err) {
          logger.error("Error in checkPasswordChange:", err);
          setMustChangePassword(false);
        } finally {
          setCheckingPassword(false);
        }
      } else if (role && role !== "company_staff") {
        // For other roles, no need to check password
        setMustChangePassword(false);
      }
    }
    
    if (user && role) {
      checkPasswordChange();
    }
  }, [role, user]);

  // Show loading while auth is loading
  if (isLoading && !inVerifica) {
    return <AttesaAccesso />;
  }

  // If user is logged in, wait for password check to complete before redirecting
  if (user && role && !inVerifica) {
    // For staff, wait until password check is complete
    if (["company_staff", "salesperson", "call_center"].includes(role || "")) {
      if (checkingPassword || mustChangePassword === null) {
        return <AttesaAccesso testo="Verifica in corso..." />;
      }
      
      // Staff must change password on first login
      if (mustChangePassword === true) {
        return <Navigate to="/cambia-password" replace />;
      }
    }
    
    // Arrivato qui da un QR «solo con accesso»: si torna al QR.
    const qr = percorsoQrDopoAccesso();
    if (qr) return <Navigate to={qr} replace />;

    // Redirect based on role
    if (ADMIN_PLATFORM_ROLES.includes(role as AppRole)) {
      return <Navigate to="/admin" replace />;
    }
    switch (role) {
      case "company_admin":
      case "company_staff":
        // Post-login: prima pagina = /azienda/attivita (centralizza scadenze, task, meteo, timbrature)
        return <Navigate to="/azienda/attivita" replace />;
      case "customer":
        return <Navigate to="/cliente" replace />;
      case "employee":
      case "subcontractor":
        return <Navigate to="/campo" replace />;
      case "salesperson":
        // Portale /venditore eliminato: app azienda normale, permessi alla mano
        return <Navigate to="/azienda/attivita" replace />;
      case "referrer":
        return <Navigate to="/partner" replace />;
      case "produttore_admin":
        // Senza questo caso il produttore appena invitato, dopo aver impostato
        // la password, finiva sul sito pubblico invece che nel suo portale.
        return <Navigate to="/produttore" replace />;
      case "accountant":
        return <Navigate to="/commercialista" replace />;
      case "call_center":
        return <Navigate to="/azienda/attivita" replace />;
      default:
        return <Navigate to="/" replace />;
    }
  }

  return <LoginForm registrazione={import.meta.env.VITE_FREE_SIGNUP === "true"} />;
});

export default Login;
