import { apriVerifica, chiudiVerifica, useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { useToast } from "@/hooks/use-toast";
import { TwoFactorVerify } from "@/components/auth/TwoFactorVerify";
import { EmailOTPLogin } from "@/components/auth/EmailOTPLogin";
import { SSOButtons } from "@/components/auth/SSOButtons";
import { ADMIN_PLATFORM_ROLES, type AppRole } from "@/types/auth";
import { isSuperAdminEmailAllowed } from "@/config/superAdmin";
import { GuscioAccesso, AttesaAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, EsitoAccesso, PortaSbagliata, STILE_LINK, TestataAccesso, TornaAccesso } from "@/components/auth/accesso/pezzi";
import { useSEO } from "@/hooks/useSEO";

type ViewMode = "login" | "2fa" | "forgot-password" | "email-otp";

export default function AdminLogin() {
  const { user, role, isLoading, signIn } = useAuth();
  useSEO({ title: "Admin Login", noindex: true });
  // Password giusta ma codice ancora da dare: niente ingresso.
  const inVerifica = useVerificaInSospeso();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const { toast } = useToast();

  // If already logged in as an admin role, redirect to the panel
  if (!isLoading && !inVerifica && user && role && ADMIN_PLATFORM_ROLES.includes(role as AppRole)) {
    return <Navigate to="/admin" replace />;
  }

  // If logged in but without an admin role, show access denied
  if (!isLoading && !inVerifica && user && role && !ADMIN_PLATFORM_ROLES.includes(role as AppRole)) {
    return (
      <GuscioAccesso porta="admin">
        <PortaSbagliata bottone="Torna al login" onEsci={() => { window.location.href = "/login"; }}>
          Questa pagina è riservata agli amministratori della piattaforma.
        </PortaSbagliata>
      </GuscioAccesso>
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    let serveCodice = false;
    apriVerifica();
    try {
      const { error } = await signIn(email, password);
      if (error) {
        setFormError(messaggioErroreLogin(error));
        setIsSubmitting(false);
        return;
      }

      // Check 2FA — graceful: if edge function unavailable, skip 2FA check.
      // Timeout race 6s: su cold-start free-tier manage-totp può prendere
      // 10-30s, bloccava il login. Fail-open su timeout (= nessun 2FA).
      let twoFaEnabled = false;
      try {
        const totpInvoke = supabase.functions.invoke("manage-totp", {
          body: { action: "status" },
        });
        (totpInvoke as Promise<unknown>).catch(() => {});
        const result = await Promise.race([
          totpInvoke,
          new Promise<{ data: null; error: null }>((resolve) =>
            setTimeout(() => resolve({ data: null, error: null }), 6_000),
          ),
        ]);
        const totpStatus = (result as { data: { enabled?: boolean } | null }).data;
        const totpError = (result as { error: unknown }).error;
        if (!totpError) {
          twoFaEnabled = !!totpStatus?.enabled;
        }
      } catch {
        // Edge function unavailable — proceed without 2FA
      }
      if (twoFaEnabled) {
        serveCodice = true;
        setView("2fa");
        setIsSubmitting(false);
        return;
      }

      // Verify role after login
      const {
        data: { user: loggedUser },
      } = await supabase.auth.getUser();
      if (loggedUser) {
        const { data: roles } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", loggedUser.id);

        // 🛡️  Defense-in-depth: scarta super_admin per email non in allowlist
        // prima di valutare isAdminRole. Così un utente con solo super_admin
        // fraudolento (senza altri platform_*) si vede rifiutato anche qui.
        const effectiveRoles = (roles ?? [])
          .map((r) => r.role as AppRole)
          .filter((r) => {
            if (r === "super_admin" && !isSuperAdminEmailAllowed(loggedUser.email)) {
              return false;
            }
            return true;
          });

        const isAdminRole = effectiveRoles.some((r) => ADMIN_PLATFORM_ROLES.includes(r));
        if (!isAdminRole) {
          await supabase.auth.signOut();
          setFormError("Accesso negato. Questa pagina è riservata agli amministratori.");
          setIsSubmitting(false);
          return;
        }

        // Secondo fattore anche da qui.
        //
        // Il login normale (LoginForm) impone da sempre la verifica via codice
        // email dopo la password. Questa pagina no: chi entrava dall'ingresso
        // amministrativo, con il TOTP non configurato, arrivava alla dashboard
        // con la sola password — proprio l'accesso che apre tutte le aziende.
        // Ora fa lo stesso percorso degli altri.
        serveCodice = true;
        setView("email-otp");
        setIsSubmitting(false);
        return;
      }
    } catch {
      setFormError("Si è verificato un errore. Riprova.");
    } finally {
      if (!serveCodice) chiudiVerifica();
    }
    setIsSubmitting(false);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsResetting(true);
    try {
      await supabase.functions.invoke("reset-password-branded", {
        body: { email: resetEmail, redirect_to: window.location.origin },
      });
      setResetSent(true);
    } catch {
      toast({ variant: "destructive", title: "Errore", description: "Impossibile inviare l'email di reset." });
    } finally {
      setIsResetting(false);
    }
  };

  if (isLoading && !inVerifica && view === "login") return <AttesaAccesso />;

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setFormError(null); imposta(v); };

  const vaiAlLogin = () => { setView("login"); setResetSent(false); setResetEmail(""); };

  return (
    <GuscioAccesso porta="admin">
      {/* Secondo fattore via codice email: stessa verifica del login normale. */}
      {view === "email-otp" && (
        <EmailOTPLogin
          email={email}
          onCancel={async () => {
            await supabase.auth.signOut();
            setView("login");
          }}
          onVerified={() => {
            chiudiVerifica();
            window.location.href = "/admin";
          }}
        />
      )}

      {view === "2fa" && (
        <TwoFactorVerify
          onVerified={() => {
            chiudiVerifica(); // da qui il ruolo porta al pannello
          }}
          onCancel={async () => {
            await supabase.auth.signOut();
            setView("login");
          }}
        />
      )}

      {view === "login" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Accesso amministratori" errore={formError} nota="Solo per chi amministra la piattaforma." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="admin-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="admin@ediliziaincloud.it" autoFocus />
            <div>
              <CampoPassword id="admin-password" valore={password} onCambia={scrivi(setPassword)} occupato={isSubmitting} errore={!!formError} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={() => { setView("forgot-password"); setFormError(null); }} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={isSubmitting} testo="Accedi al pannello" inCorso="Verifica in corso..." />
          </form>
          {/* Il controllo del ruolo dopo l'accesso ferma chi non è amministratore. */}
          <SSOButtons disabled={isSubmitting} onError={(msg) => setFormError(msg)} />
        </div>
      )}

      {view === "forgot-password" && (
        <div className="space-y-5">
          {resetSent ? (
            <EsitoAccesso titolo="Email inviata">Controlla la tua casella e segui il link per reimpostare la password.</EsitoAccesso>
          ) : (
            <>
              <TestataAccesso titolo="Recupera password" errore={formError} nota="Ti mandiamo un link per sceglierne una nuova." />
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <CampoEmail id="reset-email" valore={resetEmail} onCambia={scrivi(setResetEmail)} occupato={isResetting} errore={!!formError} esempio="admin@ediliziaincloud.it" autoFocus />
                <BottoneAccesso occupato={isResetting} testo="Invia link di reset" inCorso="Invio in corso..." />
              </form>
            </>
          )}
          <TornaAccesso onClick={vaiAlLogin} testo="Torna al login" />
        </div>
      )}
    </GuscioAccesso>
  );
}
