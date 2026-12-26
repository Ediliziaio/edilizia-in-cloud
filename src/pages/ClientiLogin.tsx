import { apriVerifica, chiudiVerifica, useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { useToast } from "@/hooks/use-toast";
import { TwoFactorVerify } from "@/components/auth/TwoFactorVerify";
import { SSOButtons } from "@/components/auth/SSOButtons";
import { GuscioAccesso, AttesaAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, EsitoAccesso, PortaSbagliata, STILE_LINK, TestataAccesso, TornaAccesso } from "@/components/auth/accesso/pezzi";
import { useSEO } from "@/hooks/useSEO";

type ViewMode = "login" | "forgot" | "2fa";

export default function ClientiLogin() {
  const { user, role, isLoading, signIn, signOut } = useAuth();
  useSEO({ title: "Portale Clienti", noindex: true });
  // Password giusta ma codice ancora da dare: niente ingresso.
  const inVerifica = useVerificaInSospeso();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const { toast } = useToast();
  const navigate = useNavigate();

  // Already authenticated as customer — redirect to portal
  if (!isLoading && !inVerifica && user && role === "customer") {
    return <Navigate to="/cliente" replace />;
  }

  // Already authenticated but wrong role — block access
  if (!isLoading && !inVerifica && user && role && role !== "customer") {
    return (
      <GuscioAccesso porta="clienti">
        <PortaSbagliata bottone="Torna al login" onEsci={() => { void signOut(); }}>
          Questo portale è riservato ai clienti. Se hai un account aziendale, accedi da app.ediliziaincloud.com.
        </PortaSbagliata>
      </GuscioAccesso>
    );
  }

  if (isLoading && !inVerifica) return <AttesaAccesso />;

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

      // Check 2FA status. Timeout race 6s: su cold-start free-tier
      // manage-totp può prendere 10-30s, bloccava il login.
      try {
        const totpInvoke = supabase.functions.invoke("manage-totp", {
          body: { action: "status" },
        });
        (totpInvoke as Promise<unknown>).catch(() => {});
        const result = await Promise.race([
          totpInvoke,
          new Promise<{ data: null }>((resolve) =>
            setTimeout(() => resolve({ data: null }), 6_000),
          ),
        ]);
        const totpStatus = (result as { data: { enabled?: boolean } | null }).data;
        if (totpStatus?.enabled) {
          serveCodice = true;
          setView("2fa");
          setIsSubmitting(false);
          return;
        }
      } catch {
        // If TOTP check fails, proceed normally
      }

      // Verify that the logged-in user is actually a customer
      const {
        data: { user: loggedUser },
      } = await supabase.auth.getUser();
      if (loggedUser) {
        const { data: roles } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", loggedUser.id);

        const isCustomer = roles?.some((r) => r.role === "customer");
        if (!isCustomer) {
          await supabase.auth.signOut();
          setFormError("Accesso riservato ai clienti. Contatta l'azienda per assistenza.");
          setIsSubmitting(false);
          return;
        }

        // Cliente bloccato = portale clienti non attivo per la sua azienda (lo
        // impone il database: 20280924110000). Prima questa pagina non lo
        // guardava: con «Password dimenticata» un cliente bloccato entrava in un
        // portale vuoto. Ora esce subito, con il motivo.
        const { data: profiloCliente } = await supabase
          .from("profiles")
          .select("is_blocked")
          .eq("id", loggedUser.id)
          .maybeSingle();
        if ((profiloCliente as { is_blocked?: boolean | null } | null)?.is_blocked) {
          await supabase.auth.signOut();
          setFormError("Il portale clienti non è attivo. Per informazioni contatta l'azienda.");
          setIsSubmitting(false);
          return;
        }
      }

      toast({ title: "Accesso effettuato", description: "Benvenuto nel portale clienti!" });
    } catch {
      setFormError("Si è verificato un errore. Riprova più tardi.");
    } finally {
      if (!serveCodice) chiudiVerifica();
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        setFormError("Impossibile inviare l'email di reset. Riprova.");
      } else {
        setResetSent(true);
      }
    } catch {
      setFormError("Si è verificato un errore. Riprova più tardi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchToForgot = () => {
    setView("forgot");
    setResetSent(false);
    setPassword("");
    setFormError(null);
  };

  const switchToLogin = () => {
    setView("login");
    setResetSent(false);
    setFormError(null);
  };

  const handle2FAVerified = () => {
    chiudiVerifica();
    toast({ title: "Accesso effettuato", description: "Benvenuto nel portale clienti!" });
    // navigate invece di reload: la sessione è già attiva post-2FA,
    // AuthContext ha già emesso SIGNED_IN. Reload causerebbe re-bootstrap
    // completo (5-15s percepiti). navigate("/cliente") <100ms.
    navigate("/cliente", { replace: true });
  };

  const handle2FACancel = async () => {
    await supabase.auth.signOut();
    setView("login");
    toast({ title: "Accesso annullato", description: "Verifica 2FA richiesta." });
  };

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setFormError(null); imposta(v); };

  return (
    <GuscioAccesso porta="clienti">
      {view === "2fa" && <TwoFactorVerify onVerified={handle2FAVerified} onCancel={handle2FACancel} />}

      {view === "login" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Accedi al tuo portale" errore={formError} nota="Usa le credenziali che ti ha dato la tua impresa edile." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="clienti-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="tuanome@email.it" autoFocus />
            <div>
              <CampoPassword id="clienti-password" valore={password} onCambia={scrivi(setPassword)} occupato={isSubmitting} errore={!!formError} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={switchToForgot} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={isSubmitting} testo="Accedi al portale" inCorso="Accesso in corso..." />
          </form>
          {/* Il controllo del ruolo dopo l'accesso ferma chi non è cliente. */}
          <SSOButtons disabled={isSubmitting} onError={(msg) => setFormError(msg)} />
          <p className="text-center text-[13px] leading-relaxed text-muted-foreground">Non hai le credenziali? Chiedile all'impresa che segue i tuoi lavori.</p>
        </div>
      )}

      {view === "forgot" && (
        <div className="space-y-5">
          {resetSent ? (
            <EsitoAccesso titolo="Controlla la tua email">Abbiamo inviato le istruzioni per reimpostare la password. Se non le vedi, guarda anche nello spam.</EsitoAccesso>
          ) : (
            <>
              <TestataAccesso titolo="Password dimenticata?" errore={formError} nota="Scrivi la tua email: ti mandiamo le istruzioni." />
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <CampoEmail id="clienti-reset-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="tuanome@email.it" autoFocus />
                <BottoneAccesso occupato={isSubmitting} testo="Invia istruzioni" inCorso="Invio in corso..." />
              </form>
            </>
          )}
          <TornaAccesso onClick={switchToLogin} testo="Torna al login" />
        </div>
      )}
    </GuscioAccesso>
  );
}
