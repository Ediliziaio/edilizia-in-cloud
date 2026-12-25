import { useState, useEffect, forwardRef } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { TwoFactorVerify } from "./TwoFactorVerify";
import { SSOButtons } from "./SSOButtons";
import { EmailOTPLogin } from "./EmailOTPLogin";
import { GuscioAccesso } from "./accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, EsitoAccesso, STILE_LINK, TestataAccesso, TornaAccesso } from "./accesso/pezzi";
import { useMarchioAccesso } from "./accesso/useMarchioAccesso";
import { markSessionStarted } from "@/hooks/useSessionTimeout";
import { isMobileAppRuntime } from "@/lib/mobile/platform";
import { COMPANY_APP_HOME } from "@/lib/auth/appHome";
import { submitPublicLeadToCrm } from "@/lib/publicLeadSubmit";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { leggiAccountSenzaAzienda, MESSAGGIO_ACCOUNT_SENZA_AZIENDA, registraContattoSenzaAzienda } from "@/lib/auth/accountSenzaAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type ViewMode = "login" | "forgot" | "2fa" | "email-otp";

function isLocalDevOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
}

/** `registrazione`: la porta per chi non ha ancora un'azienda, solo dove la prova gratuita è accesa. */
export const LoginForm = forwardRef<HTMLDivElement, { registrazione?: boolean }>(function LoginForm({ registrazione = false }, ref) {
  const t = useT();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // Account senza azienda (di solito entrato con Google): messaggio + link demo.
  const [senzaAzienda, setSenzaAzienda] = useState<boolean>(false);
  // Numero lasciato da chi non ha azienda: lo ricontatta il commerciale.
  const [telefonoProva, setTelefonoProva] = useState("");
  const [invioProva, setInvioProva] = useState<"idle" | "invio" | "ok" | "errore">("idle");
  const inviaTelefonoProva = async () => {
    const tel = telefonoProva.trim();
    if (tel.replace(/\D/g, "").length < 6 || invioProva === "invio") return;
    setInvioProva("invio");
    try {
      const em = email.trim().toLowerCase();
      await submitPublicLeadToCrm({
        nome: em.split("@")[0] || "Accesso senza azienda",
        email: em,
        telefono: tel,
        azienda: "da chiedere",
        messaggio: "Ha lasciato il numero dalla pagina di accesso: vuole l'accesso alla prova.",
        source: "accesso_senza_azienda_telefono",
        tags: ["richiesta-demo"],
      });
      setInvioProva("ok");
    } catch {
      setInvioProva("errore");
    }
  };
  const { signIn } = useAuth();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  // Sull'indirizzo web di un'azienda: logo, testi e colori suoi.
  const marchio = useMarchioAccesso();

  // Chi è stato disconnesso perché senza azienda arriva qui: glielo diciamo.
  useEffect(() => {
    const segnalata = leggiAccountSenzaAzienda();
    if (segnalata === null) return;
    if (segnalata) setEmail(segnalata);
    setSenzaAzienda(true);
    setFormError(MESSAGGIO_ACCOUNT_SENZA_AZIENDA);
  }, []);

  // Warmup dell'endpoint /auth/v1/token mentre l'utente digita le credenziali.
  // Su Supabase free tier l'endpoint auth può andare in cold-start (10-20s).
  // Senza warmup: utente preme login → 20s di attesa → timeout → errore "non
  // validi" (sbagliato) → ripreme → questa volta caldo → OK.
  // Con warmup: ping silenzioso a /auth/v1/health al mount → quando l'utente
  // preme login dopo ~3-5s di typing, l'endpoint è già caldo → login istantaneo.
  // Fire-and-forget, errori silenziati, no UI feedback.
  useEffect(() => {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !supabasePublishableKey) return;
    const controller = new AbortController();
    fetch(`${supabaseUrl}/auth/v1/health`, {
      method: "GET",
      headers: { apikey: supabasePublishableKey },
      signal: controller.signal,
      cache: "no-store",
    }).catch(() => { /* silent — è solo un warmup */ });
    return () => controller.abort();
  }, []);

  // Benvenuto → "imposta la password". L'email di benvenuto NON porta un token
  // (scadeva prima che l'utente cliccasse): porta qui, e il link di reset viene
  // generato adesso, quando serve davvero.
  useEffect(() => {
    if (searchParams.get("reset") !== "1") return;
    const mail = searchParams.get("email");
    if (mail) setEmail(mail);
    setView("forgot");
  }, [searchParams]);

  // Capture referral code from URL
  useEffect(() => {
    const refCode = searchParams.get("ref");
    if (refCode) {
      sessionStorage.setItem("referral_code", refCode);
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      fetchWithTimeout(`${supabaseUrl}/functions/v1/track-referral-click`, {
        method: "POST",
        timeoutMs: 5_000,
        context: "login.track-referral",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referral_code: refCode,
          landing_page: window.location.pathname,
          utm_source: searchParams.get("utm_source") || undefined,
          utm_medium: searchParams.get("utm_medium") || undefined,
          utm_campaign: searchParams.get("utm_campaign") || undefined,
        }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.click_id) sessionStorage.setItem("referral_click_id", d.click_id);
        })
        .catch(() => {});
    }
  }, [searchParams]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSenzaAzienda(false);
    setIsLoading(true);
    // Hard-stop: anche se TUTTE le promise sotto pendono indefinitamente
    // (es. iOS Safari + ITP + SW intercept che congela un fetch), questo
    // garantisce che il pulsante esca dallo stato "Accesso in corso..." entro
    // 20 s e l'utente possa riprovare. Senza questo, in produzione mobile il
    // login restava bloccato per sempre dopo un sign-in con credenziali valide.
    const hardStopId = setTimeout(() => setIsLoading(false), 20_000);
    try {
      const { error } = await signIn(email, password);
      if (error) {
        const msg = messaggioErroreLogin(error);
        setFormError(msg);
        toast({ variant: "destructive", title: t("Errore di accesso"), description: msg });
        return;
      }

      // Check if account is blocked by admin — best-effort, with timeout.
      // Se la query pende (storage lock contention su Safari mobile), procediamo
      // comunque al login: il check `is_blocked` è una sanity-check, non l'unico
      // gate (la sessione Supabase è già attiva e RLS protegge l'accesso ai dati).
      try {
        const blockedCheck = supabase
          .from("profiles")
          .select("is_blocked")
          .eq("email", email)
          .maybeSingle();
        // Swallow eventuali rejection dopo il timeout race: senza questo, su
        // WebKit Safari mobile l'errore CORS arriva DOPO il redirect e diventa
        // un unhandled promise rejection → PAGEERROR catturato da ErrorBoundary
        // → "Errore nel pannello di amministrazione" sul dashboard.
        (blockedCheck as unknown as Promise<unknown>).catch(() => {});
        const { data: profile } = await Promise.race([
          blockedCheck,
          new Promise<{ data: null }>((resolve) =>
            setTimeout(() => resolve({ data: null }), 5_000),
          ),
        ]);
        if (profile?.is_blocked) {
          await supabase.auth.signOut();
          setFormError("Il tuo account è stato bloccato dall'amministratore. Contatta il supporto.");
          toast({
            variant: "destructive",
            title: t("Accesso bloccato"),
            description: t("Il tuo account è stato bloccato. Contatta l'amministratore."),
          });
          return;
        }
      } catch {
        // If blocked check fails, proceed normally
      }

      // Account senza azienda (nessun ruolo): niente codice email, che lo
      // farebbe solo girare a vuoto. Si chiude la sessione e si spiega perché.
      // Solo se la lettura riesce davvero: un errore o un timeout non è «nessun ruolo».
      try {
        const { data: sessione } = await supabase.auth.getSession();
        const uid = sessione.session?.user.id;
        if (uid) {
          const ruoliCheck = supabase.from("user_roles").select("role").eq("user_id", uid).limit(1);
          (ruoliCheck as unknown as Promise<unknown>).catch(() => {});
          const esito = await Promise.race([
            ruoliCheck,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
          ]);
          if (esito && !esito.error && Array.isArray(esito.data) && esito.data.length === 0) {
            await registraContattoSenzaAzienda(sessione.session?.user.email);
            await supabase.auth.signOut({ scope: "local" });
            setSenzaAzienda(true);
            setFormError(MESSAGGIO_ACCOUNT_SENZA_AZIENDA);
            return;
          }
        }
      } catch {
        // lettura non riuscita: si prosegue come prima
      }

      // 2FA status — anche questa è una edge function (può andare in cold-start
      // 10-30s su free tier). Timeout: se non risponde in 6s, assumiamo nessun
      // 2FA configurato e procediamo al redirect normale. Se l'utente ha 2FA
      // attivo ma il check è andato in timeout, il route guard lo riporterà
      // alla pagina 2FA al primo accesso protetto.
      try {
        // In locale il frontend punta spesso alle edge function remote:
        // se l'ultima versione CORS non è ancora deployata, il browser stampa
        // un errore rosso anche se il login è riuscito. In produzione il check
        // resta attivo; in dev lo saltiamo per non bloccare/debuggare login.
        if (isLocalDevOrigin()) {
          toast({ title: t("Accesso effettuato"), description: t("Benvenuto!") });
          return;
        }

        const totpInvoke = supabase.functions.invoke("manage-totp", {
          body: { action: "status" },
        });
        // Su WebKit/Safari, il fetch a /functions/v1/* può fallire con errore
        // CORS (preflight non gestito dalla edge). Se il timeout race ha già
        // vinto e questa promise rejecta DOPO, senza un .catch diventa una
        // unhandled rejection — su Safari quella si propaga come PAGEERROR
        // visibile al window e fa scattare l'ErrorBoundary del componente
        // padre (es. AdminLayout dopo il redirect post-login). Risultato:
        // l'utente vedeva "Errore nel pannello di amministrazione" subito
        // dopo aver loggato, anche se il login era andato a buon fine.
        (totpInvoke as Promise<unknown>).catch(() => {});
        const result = await Promise.race([
          totpInvoke,
          new Promise<{ data: null }>((resolve) =>
            setTimeout(() => resolve({ data: null }), 6_000),
          ),
        ]);
        const totpStatus = (result as { data: { enabled?: boolean; require_2fa?: boolean } | null }).data;
        if (totpStatus?.enabled) {
          setView("2fa");
          return;
        }
        // Mandatory 2FA setup if required by company admin
        if (totpStatus?.require_2fa && !totpStatus?.enabled) {
          toast({
            title: t("Autenticazione a due fattori obbligatoria"),
            description: t("Il tuo account richiede la configurazione del 2FA per accedere."),
          });
          window.location.href = "/azienda/impostazioni/mio-profilo?tab=sicurezza";
          return;
        }
      } catch {
        // If TOTP check fails, proceed normally
      }

      // v8.6.99 — Email OTP come 2FA automatico (sostituisce il login finale).
      // L'utente è già signed-in, ma forziamo la verifica via codice email.
      // setView("email-otp") rende montato EmailOTPLogin che invia il codice
      // e blocca l'UI finché non viene verificato.
      setView("email-otp");
      return;
    } catch {
      setFormError("Si è verificato un errore. Riprova più tardi.");
      toast({
        variant: "destructive",
        title: t("Errore"),
        description: t("Si è verificato un errore. Riprova più tardi."),
      });
    } finally {
      clearTimeout(hardStopId);
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsLoading(true);
    try {
      // Item 18: use branded reset email via edge function
      const { error } = await supabase.functions.invoke("reset-password-branded", {
        body: { email, redirect_to: window.location.origin },
      });
      if (error) {
        // Fallback to standard Supabase reset if EF fails
        await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
      }
      setResetSent(true);
    } catch {
      setFormError("Si è verificato un errore. Riprova più tardi.");
      toast({
        variant: "destructive",
        title: t("Errore"),
        description: t("Si è verificato un errore. Riprova più tardi."),
      });
    } finally {
      setIsLoading(false);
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
    toast({ title: t("Accesso effettuato"), description: t("Benvenuto!") });
    // navigate invece di window.location.reload(): il reload forzava
    // re-fetch HTML + re-parse bundle JS + re-init React + re-bootstrap
    // auth (5-15s percepiti). La sessione Supabase è già attiva post-2FA
    // → AuthContext.onAuthStateChange ha già emesso SIGNED_IN → user è
    // nello state → navigate("/") delega a SubdomainRedirect che instrada
    // al dashboard giusto per il ruolo. Tempo: <100ms.
    navigate("/", { replace: true });
  };

  const handle2FACancel = async () => {
    await supabase.auth.signOut();
    setView("login");
    toast({ title: t("Accesso annullato"), description: t("Verifica 2FA richiesta.") });
  };

  const cambia = (scrivi: (v: string) => void) => (v: string) => { setFormError(null); scrivi(v); };

  return (
    <div ref={ref}>
      <GuscioAccesso porta="azienda" marchio={marchio}>
        {view === "2fa" && <TwoFactorVerify onVerified={handle2FAVerified} onCancel={handle2FACancel} />}

        {/* Email OTP MFA view (v8.6.99 — 2-step verification post-login) */}
        {view === "email-otp" && (
          <EmailOTPLogin
            email={email}
            onCancel={async () => {
              await supabase.auth.signOut();
              setView("login");
            }}
            onVerified={() => {
              markSessionStarted(); // v8.6.99 — session TTL 45gg parte da ora
              toast({ title: t("Accesso confermato"), description: t("Benvenuto!") });
              // AuthContext rileva la sessione già attiva e ridirige automaticamente.
              // Forziamo un reload per assicurarsi che la dashboard si carichi pulita.
              window.location.href = COMPANY_APP_HOME;
            }}
          />
        )}

        {view === "login" && (
          <div className="space-y-5">
            <TestataAccesso titolo={t("Accedi al gestionale")} errore={formError}
              nota={t("Imprese, collaboratori e clienti: inserisci le tue credenziali per accedere")} />

            {/* Account senza azienda: lascia il numero, lo ricontattiamo noi. */}
            {senzaAzienda && (
              <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm">
                {invioProva === "ok" ? (
                  <p role="status" className="font-medium text-foreground">Grazie! Ti ricontattiamo a breve per darti l'accesso alla prova.</p>
                ) : (
                  <>
                    <Label htmlFor="telefono-prova">Inserisci qui il tuo numero: verrai ricontattato per ricevere l'accesso alla prova.</Label>
                    <div className="flex gap-2">
                      <Input
                        id="telefono-prova"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="Es. 333 123 4567"
                        className="h-11 text-base md:text-sm"
                        value={telefonoProva}
                        onChange={(e) => { setTelefonoProva(e.target.value); if (invioProva === "errore") setInvioProva("idle"); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void inviaTelefonoProva(); } }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void inviaTelefonoProva()}
                        disabled={invioProva === "invio" || telefonoProva.replace(/\D/g, "").length < 6}
                        className="h-11 shrink-0"
                      >
                        {invioProva === "invio" ? "Invio…" : "Invia"}
                      </Button>
                    </div>
                    {invioProva === "errore" && (
                      <p role="alert" className="text-destructive">Invio non riuscito. Riprova o scrivici dalla pagina della demo.</p>
                    )}
                  </>
                )}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <CampoEmail id="email" valore={email} onCambia={cambia(setEmail)} occupato={isLoading} errore={!!formError} autoFocus />
              <div>
                <CampoPassword id="password" valore={password} onCambia={cambia(setPassword)} occupato={isLoading} errore={!!formError} />
                {/* Dopo il campo: col tasto Tab dall'email si arriva subito alla password. */}
                <div className="mt-1 flex justify-end">
                  <button type="button" onClick={switchToForgot} className={`${STILE_LINK} py-1.5 text-sm`}>{t("Password dimenticata?")}</button>
                </div>
              </div>
              <BottoneAccesso occupato={isLoading} testo={t("Accedi al gestionale")} inCorso={t("Accesso in corso...")} />
            </form>

            {/* SSO providers (v8.6.92) */}
            <SSOButtons disabled={isLoading} onError={(msg) => setFormError(msg)} />

            {/* v8.6.99 — Magic-link rimosso: l'OTP email è 2FA automatico
                dopo signInWithPassword. Niente più login senza password. */}

            {registrazione && (
              <p className="text-center text-sm text-muted-foreground"><Link to="/registrati" className={STILE_LINK}>{t("Crea la tua azienda gratis")}</Link></p>
            )}
            <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
              {t("L'accesso è riservato agli utenti registrati.")}
              {/* App Store Guideline 3.1.1: nell'app mobile (iOS/Android) NON deve
                  comparire alcun link al sito/marketing — Apple lo considera un
                  accesso indiretto a meccanismi di acquisto esterni. Usiamo
                  isMobileAppRuntime, che include il flag BUILD-TIME
                  VITE_APP_MODE=mobile (mobile:build): affidabile a prescindere dal
                  runtime Capacitor — il link non viene MAI renderizzato nell'app.
                  Prima si usava isIOS (rilevamento runtime) → fragile, motivo dei
                  rifiuti ripetuti. Sul WEB il link resta visibile. */}
              {!isMobileAppRuntime && (
                <>
                  <br />
                  <a href="https://www.ediliziaincloud.com" className={STILE_LINK} target="_blank" rel="noopener noreferrer">
                    {t("Scopri Edilizia in Cloud →")}
                  </a>
                </>
              )}
            </p>
          </div>
        )}

        {view === "forgot" && (
          <div className="space-y-5">
            {resetSent ? (
              <EsitoAccesso titolo={t("Controlla la tua email")}>
                {t("Abbiamo inviato le istruzioni per reimpostare la password al tuo indirizzo email.")}
              </EsitoAccesso>
            ) : (
              <>
                <TestataAccesso titolo={t("Reimposta la password")} errore={formError} nota={t("Ti invieremo un link via email per reimpostare la password")} />
                <form onSubmit={handleForgotPassword} className="space-y-5">
                  <CampoEmail id="reset-email" valore={email} onCambia={cambia(setEmail)} occupato={isLoading} errore={!!formError} autoFocus />
                  <BottoneAccesso occupato={isLoading} testo={t("Invia link di reset")} inCorso={t("Invio in corso...")} />
                </form>
              </>
            )}
            <TornaAccesso onClick={switchToLogin} testo={t("Torna al login")} />
          </div>
        )}
      </GuscioAccesso>
    </div>
  );
});
