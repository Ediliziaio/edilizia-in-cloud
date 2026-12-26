import { apriVerifica, chiudiVerifica, useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { TwoFactorVerify } from "@/components/auth/TwoFactorVerify";
import { SSOButtons } from "@/components/auth/SSOButtons";
import { RoleBasedRedirect } from "@/components/auth/RoleBasedRedirect";
import { useIsCampo } from "@/hooks/useIsCampo";
import { CAMPO_APP_ROLES } from "@/types/auth";
import { GuscioAccesso, AttesaAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, EsitoAccesso, PortaSbagliata, STILE_LINK, TestataAccesso, TornaAccesso } from "@/components/auth/accesso/pezzi";
import { useSEO } from "@/hooks/useSEO";

type ViewMode = "login" | "forgot" | "2fa";

export default function LavoriLogin() {
  const { user, isLoading, signIn, signOut } = useAuth();
  const { role } = useIsCampo();
  const { toast } = useToast();
  const location = useLocation();
  useSEO({ title: "Area Lavori", noindex: true });
  // Password giusta ma codice ancora da dare: niente ingresso.
  const inVerifica = useVerificaInSospeso();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const autorizzato = !!role && CAMPO_APP_ROLES.includes(role);
  const da = location.state?.from as { pathname?: string; search?: string } | undefined;
  // Solo una pagina campo chiesta davvero (link di notifica, pagina prima del
  // login) è una meta: senza, decide destinazioneAppLavori — l'operaio entra
  // nell'area campo, lo staff d'ufficio e il titolare vanno al gestionale.
  const destinazione = da?.pathname && /^\/campo(?:\/|$)/.test(da.pathname)
    ? `${da.pathname}${da.search || ""}` : undefined;
  if (!isLoading && !inVerifica && !isSubmitting && view !== "2fa" && user && autorizzato) {
    return <RoleBasedRedirect campoDestinazione={destinazione} />;
  }

  // 🚫 Autenticato ma ruolo non autorizzato
  if (!isLoading && !inVerifica && user && role && !autorizzato) {
    return (
      <GuscioAccesso porta="lavori">
        <PortaSbagliata bottone="Torna al login" onEsci={() => { void signOut(); }}>
          Questo portale è riservato a operai, subappaltatori e tecnici.{" "}
          {role === "customer"
            ? "Se sei un cliente, accedi da clienti.ediliziaincloud.com"
            : "Se hai un account aziendale, accedi da app.ediliziaincloud.com"}
        </PortaSbagliata>
      </GuscioAccesso>
    );
  }

  // ⏳ Caricamento
  if (isLoading && !inVerifica) return <AttesaAccesso />;

  // 🔐 Gestione login
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    let serveCodice = false;
    apriVerifica();
    try {
      const { error } = await signIn(email, password);
      if (error) {
        setFormError(messaggioErroreLogin(error, { conGoogle: false }));
        return;
      }
      // Timeout race 6s: su cold-start manage-totp può prendere 10-30s,
      // bloccava il login. Fail-open = "no 2FA" se non risponde in 6s.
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
          return;
        }
      } catch {
        // 2FA non configurato — continua
      }
      // Success: AuthContext rileva la sessione e ridirige via Navigate guard sopra.
      toast({ title: "Accesso effettuato", description: "Benvenuto!" });
    } catch {
      setFormError("Errore di connessione. Riprova tra qualche secondo.");
    } finally {
      if (!serveCodice) chiudiVerifica();
      setIsSubmitting(false);
    }
  };

  const handle2FAVerified = () => {
    chiudiVerifica();
    toast({ title: "Accesso effettuato", description: "Benvenuto!" });
    setView("login");
  };

  const handle2FACancel = async () => {
    await signOut();
    setView("login");
    toast({ title: "Accesso annullato", description: "Verifica 2FA richiesta." });
  };

  // 📧 Gestione reset password
  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        // La rotta e' /reset-password: /auth/reset-password non e' mai
        // esistita, e in produzione rispondeva 404 — chi usava il portale
        // Lavori riceveva un link che non portava da nessuna parte.
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        setFormError("Impossibile inviare l'email. Controlla l'indirizzo inserito.");
      } else {
        setResetSent(true);
      }
    } catch {
      setFormError("Errore di rete. Riprova.");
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

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setFormError(null); imposta(v); };

  return (
    <GuscioAccesso porta="lavori">
      {view === "2fa" && <TwoFactorVerify onVerified={handle2FAVerified} onCancel={handle2FACancel} />}

      {view === "login" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Accedi all'area lavori" errore={formError} nota="Usa le credenziali che ti ha dato la tua azienda." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="lavori-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="tuo@email.it" autoFocus />
            <div>
              <CampoPassword id="lavori-password" valore={password} onCambia={scrivi(setPassword)} occupato={isSubmitting} errore={!!formError} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={switchToForgot} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={isSubmitting} testo="Accedi" inCorso="Accesso in corso..." />
          </form>
          <SSOButtons disabled={isSubmitting} onError={(msg) => setFormError(msg)} />
          <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
            Non hai le credenziali? Chiedile all'azienda per cui lavori.
            <br />
            Sei un titolare? <a href="https://app.ediliziaincloud.com" className={STILE_LINK}>Accedi dall'app aziendale</a>
          </p>
        </div>
      )}

      {view === "forgot" && (
        <div className="space-y-5">
          {resetSent ? (
            <EsitoAccesso titolo="Controlla la tua email">Abbiamo inviato le istruzioni per reimpostare la password. Se non le vedi, guarda anche nello spam.</EsitoAccesso>
          ) : (
            <>
              <TestataAccesso titolo="Password dimenticata?" errore={formError} nota="Scrivi la tua email: ti mandiamo le istruzioni." />
              <form onSubmit={handleForgot} className="space-y-5">
                <CampoEmail id="lavori-reset-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="tuo@email.it" autoFocus />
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
