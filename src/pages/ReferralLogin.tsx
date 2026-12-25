import { apriVerifica, chiudiVerifica, useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Phone, User as UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AttesaAccesso, GuscioAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, CampoTesto, EsitoAccesso, PortaSbagliata, STILE_BOTTONE, STILE_LINK, TestataAccesso, TornaAccesso } from "@/components/auth/accesso/pezzi";
import { TwoFactorVerify } from "@/components/auth/TwoFactorVerify";
import { SSOButtons } from "@/components/auth/SSOButtons";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { useToast } from "@/hooks/use-toast";
import { useSEO } from "@/hooks/useSEO";
import { supabase } from "@/integrations/supabase/client";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import { isSuperAdminEmailAllowed } from "@/config/superAdmin";

type ViewMode = "login" | "forgot" | "2fa" | "signup" | "signup-success";

const PARTNER_TYPE_OPTIONS = [
  { value: "partner", label: "Partner generico" },
  { value: "agency", label: "Agenzia / Studio" },
  { value: "freelancer", label: "Freelancer / Consulente" },
  { value: "consultant", label: "Consulente d'impresa" },
  { value: "influencer", label: "Influencer / Content creator" },
  { value: "company", label: "Azienda / Rete" },
];

const allowedPartnerRoles = new Set(["referrer", "super_admin"]);

async function getLoggedUserHasPartnerAccess() {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return false;

  const { data: roles, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);

  if (error) return false;

  return (roles || []).some((row) => {
    if (row.role === "super_admin") return isSuperAdminEmailAllowed(user.email);
    return row.role === "referrer";
  });
}

export default function ReferralLogin() {
  const { user, role, isLoading, signIn, signOut } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  useSEO({ title: "Portale Referral", noindex: true });

  // Password giusta ma codice ancora da dare: niente ingresso.
  const inVerifica = useVerificaInSospeso();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Signup state
  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupPartnerType, setSignupPartnerType] = useState<string>("partner");
  const [signupTermsAccepted, setSignupTermsAccepted] = useState(false);
  const [signupSuccessMessage, setSignupSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const refCode = searchParams.get("ref")?.trim();
    if (!refCode) return;

    sessionStorage.setItem("referral_code", refCode);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!supabaseUrl) return;

    fetchWithTimeout(`${supabaseUrl}/functions/v1/track-referral-click`, {
      method: "POST",
      timeoutMs: 5_000,
      context: "referral-login.track-referral",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        referral_code: refCode,
        landing_page: window.location.pathname,
        utm_source: searchParams.get("utm_source") || undefined,
        utm_medium: searchParams.get("utm_medium") || undefined,
        utm_campaign: searchParams.get("utm_campaign") || undefined,
        utm_content: searchParams.get("utm_content") || undefined,
      }),
    })
      .then((response) => response.json())
      .then((payload) => {
        if (payload?.click_id) sessionStorage.setItem("referral_click_id", payload.click_id);
      })
      .catch(() => {});
  }, [searchParams]);

  if (!isLoading && !inVerifica && user && role && allowedPartnerRoles.has(role)) {
    return <Navigate to="/partner" replace />;
  }

  if (!isLoading && !inVerifica && user && role && !allowedPartnerRoles.has(role)) {
    return (
      <GuscioAccesso porta="partner">
        <PortaSbagliata bottone="Torna al login referral" onEsci={() => { void signOut(); }}>
          Questo portale è riservato ai partner referral. Se hai un account aziendale, accedi da app.ediliziaincloud.com.
        </PortaSbagliata>
      </GuscioAccesso>
    );
  }

  if (isLoading && !inVerifica) return <AttesaAccesso />;

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    let serveCodice = false;
    apriVerifica();
    try {
      const { error } = await signIn(email, password);
      if (error) {
        setFormError(messaggioErroreLogin(error));
        return;
      }

      const hasPartnerAccess = await getLoggedUserHasPartnerAccess();
      if (!hasPartnerAccess) {
        await supabase.auth.signOut();
        setFormError("Questo account non è abilitato al portale referral.");
        return;
      }

      try {
        const totpInvoke = supabase.functions.invoke("manage-totp", {
          body: { action: "status" },
        });
        (totpInvoke as Promise<unknown>).catch(() => {});
        const result = await Promise.race([
          totpInvoke,
          new Promise<{ data: null }>((resolve) => {
            window.setTimeout(() => resolve({ data: null }), 6_000);
          }),
        ]);
        const totpStatus = (result as { data: { enabled?: boolean } | null }).data;
        if (totpStatus?.enabled) {
          serveCodice = true;
          setView("2fa");
          return;
        }
      } catch {
        // If the 2FA status check is unavailable, continue without blocking login.
      }

      toast({
        title: "Accesso effettuato",
        description: "Benvenuto nel portale referral.",
      });
      navigate("/partner", { replace: true });
    } catch {
      setFormError("Si è verificato un errore. Riprova tra qualche secondo.");
    } finally {
      if (!serveCodice) chiudiVerifica();
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    try {
      const { error } = await supabase.functions.invoke("reset-password-branded", {
        body: { email, redirect_to: window.location.origin },
      });
      if (error) {
        await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
      }
      setResetSent(true);
    } catch {
      setFormError("Impossibile inviare il reset password. Riprova.");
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
    setSignupSuccessMessage(null);
  };

  const switchToSignup = () => {
    setView("signup");
    setFormError(null);
    setPassword("");
    setSignupSuccessMessage(null);
  };

  const handleSignup = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!signupTermsAccepted) {
      setFormError("Devi accettare i termini per registrarti.");
      return;
    }
    if (password.length < 8) {
      setFormError("Password troppo corta (minimo 8 caratteri).");
      return;
    }

    setIsSubmitting(true);
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      if (!supabaseUrl) {
        setFormError("Configurazione mancante. Contatta il supporto.");
        return;
      }

      const response = await fetchWithTimeout(
        `${supabaseUrl}/functions/v1/referral-self-signup`,
        {
          method: "POST",
          timeoutMs: 15_000,
          context: "referral-login.self-signup",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: signupName.trim(),
            email: email.trim().toLowerCase(),
            password,
            phone: signupPhone.trim() || null,
            partner_type: signupPartnerType,
            accepted_terms: signupTermsAccepted,
          }),
        },
      );

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        error?: string;
      };

      if (!response.ok || !payload.success) {
        setFormError(payload.error || "Registrazione non riuscita. Riprova.");
        return;
      }

      setSignupSuccessMessage(
        payload.message ||
          "Registrazione completata! Controlla la tua email per confermare l'account.",
      );
      setView("signup-success");
      // Mantengo email per facilitare il login successivo
      setPassword("");
      setSignupName("");
      setSignupPhone("");
      setSignupTermsAccepted(false);

      toast({
        title: "Registrazione completata",
        description: "Controlla la tua email per confermare l'account.",
      });
    } catch {
      setFormError("Errore di rete. Verifica la connessione e riprova.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handle2FAVerified = () => {
    chiudiVerifica();
    toast({
      title: "Accesso effettuato",
      description: "Benvenuto nel portale referral.",
    });
    navigate("/partner", { replace: true });
  };

  const handle2FACancel = async () => {
    await supabase.auth.signOut();
    setView("login");
    toast({ title: "Accesso annullato", description: "Verifica 2FA richiesta." });
  };

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setFormError(null); imposta(v); };

  return (
    <GuscioAccesso porta="partner" larga={view === "signup"}>
      {view === "2fa" && <TwoFactorVerify onVerified={handle2FAVerified} onCancel={handle2FACancel} />}

      {view === "login" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Accedi al portale referral" errore={formError} nota="Usa le credenziali del tuo account partner." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="referral-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="partner@azienda.it" />
            <div>
              <CampoPassword id="referral-password" valore={password} onCambia={scrivi(setPassword)} occupato={isSubmitting} errore={!!formError} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={switchToForgot} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={isSubmitting} testo="Accedi" inCorso="Accesso in corso..." />
          </form>
          {/* Il controllo del ruolo dopo l'accesso ferma chi non è partner. */}
          <SSOButtons disabled={isSubmitting} onError={(msg) => setFormError(msg)} />
          <p className="text-center text-sm text-muted-foreground">
            Non hai un account? <button type="button" onClick={switchToSignup} className={`${STILE_LINK} py-1.5`}>Registrati</button>
          </p>
        </div>
      )}

      {view === "signup" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Diventa partner referral" nota="Crea l'account per avere il tuo link e seguire le commissioni." />
          <form onSubmit={handleSignup} className="space-y-4">
            <CampoTesto id="signup-name" etichetta="Nome e cognome" icona={UserIcon} type="text" autoComplete="name" placeholder="Mario Rossi" value={signupName} onChange={(event) => setSignupName(event.target.value)} required minLength={2} maxLength={120} />
            <CampoEmail id="signup-email" valore={email} onCambia={scrivi(setEmail)} esempio="tu@azienda.it" />
            <CampoPassword id="signup-password" etichetta="Password (almeno 8 caratteri)" valore={password} onCambia={scrivi(setPassword)} esempio="Scegli una password" nuova minimo={8} />
            <CampoTesto id="signup-phone" etichetta="Telefono (facoltativo)" icona={Phone} type="tel" autoComplete="tel" inputMode="tel" placeholder="+39 333 1234567" value={signupPhone} onChange={(event) => setSignupPhone(event.target.value)} maxLength={32} />
            <div className="space-y-1.5">
              <Label htmlFor="signup-partner-type">Tipo partner</Label>
              <Select value={signupPartnerType} onValueChange={setSignupPartnerType}>
                <SelectTrigger id="signup-partner-type" className="h-12 rounded-lg">
                  <SelectValue placeholder="Seleziona il tipo" />
                </SelectTrigger>
                <SelectContent>
                  {PARTNER_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex cursor-pointer items-start gap-3 text-sm text-muted-foreground">
              <input type="checkbox" checked={signupTermsAccepted} onChange={(event) => setSignupTermsAccepted(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-input accent-eic-orange" required />
              <span>
                Accetto i{" "}
                <a href="https://www.ediliziaincloud.com/termini-e-condizioni/" target="_blank" rel="noreferrer" className={STILE_LINK}>Termini</a>{" "}
                e la{" "}
                <a href="https://www.ediliziaincloud.com/privacy-policy/" target="_blank" rel="noreferrer" className={STILE_LINK}>Privacy Policy</a>{" "}
                del programma referral.
              </span>
            </label>
            {/* Qui l'errore sta accanto al bottone: il modulo è lungo e in cima non si vedrebbe. */}
            {formError && <p role="alert" className="text-sm font-medium text-destructive">{formError}</p>}
            <BottoneAccesso occupato={isSubmitting} testo="Crea account referral" inCorso="Registrazione in corso..." />
          </form>
          <TornaAccesso onClick={switchToLogin} testo="Torna al login" />
        </div>
      )}

      {view === "signup-success" && (
        <div className="space-y-5">
          <EsitoAccesso titolo="Account creato">
            {signupSuccessMessage || "Controlla la tua email per confermare l'account, poi accedi al portale."}
          </EsitoAccesso>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
            <li>Apri l'email che ti abbiamo mandato a <span className="break-all font-semibold">{email}</span></li>
            <li>Premi il link di conferma</li>
            <li>Torna qui e accedi con la password che hai scelto</li>
          </ol>
          <Button type="button" onClick={switchToLogin} className={STILE_BOTTONE}>Vai al login</Button>
        </div>
      )}

      {view === "forgot" && (
        <div className="space-y-5">
          {resetSent ? (
            <EsitoAccesso titolo="Email inviata">Controlla la posta e segui il link per reimpostare la password.</EsitoAccesso>
          ) : (
            <>
              <TestataAccesso titolo="Recupera password" errore={formError} nota="Inserisci l'email del tuo account referral. Ti invieremo le istruzioni." />
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <CampoEmail id="referral-reset-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="partner@azienda.it" />
                <BottoneAccesso occupato={isSubmitting} testo="Invia link di reset" inCorso="Invio in corso..." />
              </form>
            </>
          )}
          <TornaAccesso onClick={switchToLogin} testo="Torna al login" />
        </div>
      )}
    </GuscioAccesso>
  );
}
