import { apriVerifica, chiudiVerifica, useVerificaInSospeso } from "@/lib/auth/verificaInSospeso";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Building2, Hash, Phone, User as UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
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

const allowedAccountantRoles = new Set(["accountant", "super_admin"]);

async function getLoggedUserHasAccountantAccess() {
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
    return row.role === "accountant";
  });
}

export default function CommercialistaLogin() {
  const { user, role, userRoles, isLoading, signIn, signOut } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  useSEO({ title: "Portale Commercialista", noindex: true });

  // Password giusta ma codice ancora da dare: niente ingresso.
  const inVerifica = useVerificaInSospeso();
  const [view, setView] = useState<ViewMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Signup state (firm + owner)
  const [signupName, setSignupName] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [signupFirmName, setSignupFirmName] = useState("");
  const [signupFirmVat, setSignupFirmVat] = useState("");
  const [signupFirmFiscalCode, setSignupFirmFiscalCode] = useState("");
  const [signupFirmEmail, setSignupFirmEmail] = useState("");
  const [signupTermsAccepted, setSignupTermsAccepted] = useState(false);
  const [signupSuccessMessage, setSignupSuccessMessage] = useState<string | null>(null);

  if (!isLoading && !inVerifica && user && role && (allowedAccountantRoles.has(role) || userRoles?.includes("accountant"))) {
    return <Navigate to="/commercialista" replace />;
  }

  if (!isLoading && !inVerifica && user && role && !allowedAccountantRoles.has(role)) {
    return (
      <GuscioAccesso porta="commercialista">
        <PortaSbagliata bottone="Torna al login commercialista" onEsci={() => { void signOut(); }}>
          Questo portale è riservato agli studi commercialisti abilitati. Se hai un account aziendale, accedi da app.ediliziaincloud.com.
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

      const hasAccountantAccess = await getLoggedUserHasAccountantAccess();
      if (!hasAccountantAccess) {
        await supabase.auth.signOut();
        setFormError("Questo account non è abilitato al portale commercialista.");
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
        description: "Benvenuto nel portale commercialista.",
      });
      navigate("/commercialista", { replace: true });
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
    if (signupFirmName.trim().length < 2) {
      setFormError("Nome studio richiesto (minimo 2 caratteri).");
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
        `${supabaseUrl}/functions/v1/accountant-self-signup`,
        {
          method: "POST",
          timeoutMs: 15_000,
          context: "commercialista-login.self-signup",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: signupName.trim(),
            email: email.trim().toLowerCase(),
            password,
            phone: signupPhone.trim() || null,
            firm_name: signupFirmName.trim(),
            firm_vat_number: signupFirmVat.trim() || null,
            firm_fiscal_code: signupFirmFiscalCode.trim() || null,
            firm_email: signupFirmEmail.trim() || null,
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
      setPassword("");
      setSignupName("");
      setSignupPhone("");
      setSignupFirmName("");
      setSignupFirmVat("");
      setSignupFirmFiscalCode("");
      setSignupFirmEmail("");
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
      description: "Benvenuto nel portale commercialista.",
    });
    navigate("/commercialista", { replace: true });
  };

  const handle2FACancel = async () => {
    await supabase.auth.signOut();
    setView("login");
    toast({ title: "Accesso annullato", description: "Verifica 2FA richiesta." });
  };

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setFormError(null); imposta(v); };

  return (
    <GuscioAccesso porta="commercialista" larga={view === "signup"}>
      {view === "2fa" && <TwoFactorVerify onVerified={handle2FAVerified} onCancel={handle2FACancel} />}

      {view === "login" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Accedi al portale commercialista" errore={formError} nota="Usa le credenziali dello studio." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="commercialista-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="studio@commercialista.it" />
            <div>
              <CampoPassword id="commercialista-password" valore={password} onCambia={scrivi(setPassword)} occupato={isSubmitting} errore={!!formError} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={switchToForgot} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={isSubmitting} testo="Accedi" inCorso="Accesso in corso..." />
          </form>
          {/* Il controllo del ruolo dopo l'accesso ferma chi non è commercialista. */}
          <SSOButtons disabled={isSubmitting} onError={(msg) => setFormError(msg)} />
          <p className="text-center text-sm text-muted-foreground">
            Non hai un account? <button type="button" onClick={switchToSignup} className={`${STILE_LINK} py-1.5`}>Registra il tuo studio</button>
          </p>
        </div>
      )}

      {view === "signup" && (
        <div className="space-y-5">
          <TestataAccesso titolo="Registra il tuo studio" nota="Crea l'account e lo studio, poi colleghi le imprese che segui." />
          <form onSubmit={handleSignup} className="space-y-4">
            <p className="text-sm font-semibold text-foreground">I tuoi dati</p>
            <CampoTesto id="acc-signup-name" etichetta="Nome e cognome" icona={UserIcon} type="text" autoComplete="name" placeholder="Mario Rossi" value={signupName} onChange={(event) => setSignupName(event.target.value)} required minLength={2} maxLength={120} />
            <CampoEmail id="acc-signup-email" etichetta="Email personale" valore={email} onCambia={scrivi(setEmail)} esempio="mario.rossi@studio.it" />
            <CampoPassword id="acc-signup-password" etichetta="Password (almeno 8 caratteri)" valore={password} onCambia={scrivi(setPassword)} esempio="Scegli una password" nuova minimo={8} />
            <CampoTesto id="acc-signup-phone" etichetta="Telefono (facoltativo)" icona={Phone} type="tel" autoComplete="tel" inputMode="tel" placeholder="+39 333 1234567" value={signupPhone} onChange={(event) => setSignupPhone(event.target.value)} maxLength={32} />
            
            <p className="border-t pt-4 text-sm font-semibold text-foreground">Lo studio</p>
            <CampoTesto id="acc-signup-firm-name" etichetta="Nome studio o ragione sociale" icona={Building2} type="text" placeholder="Studio Rossi & Associati" value={signupFirmName} onChange={(event) => setSignupFirmName(event.target.value)} required minLength={2} maxLength={200} />
            <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
              <CampoTesto id="acc-signup-firm-vat" etichetta="P. IVA (facoltativa)" icona={Hash} type="text" inputMode="numeric" placeholder="12345678901" value={signupFirmVat} onChange={(event) => setSignupFirmVat(event.target.value.replace(/\s/g, ""))} maxLength={11} pattern="\d{11}" />
              <CampoTesto id="acc-signup-firm-cf" etichetta="Codice fiscale (facoltativo)" type="text" placeholder="RSSMRA80A01H501Z" value={signupFirmFiscalCode} onChange={(event) => setSignupFirmFiscalCode(event.target.value.toUpperCase())} maxLength={16} />
            </div>
            <CampoEmail id="acc-signup-firm-email" etichetta="Email dello studio (se diversa)" valore={signupFirmEmail} onCambia={scrivi(setSignupFirmEmail)} esempio="info@studio.it" obbligatorio={false} />
            <label className="flex cursor-pointer items-start gap-3 text-sm text-muted-foreground">
              <input type="checkbox" checked={signupTermsAccepted} onChange={(event) => setSignupTermsAccepted(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-input accent-eic-orange" required />
              <span>
                Accetto i{" "}
                <a href="https://www.ediliziaincloud.com/termini-e-condizioni/" target="_blank" rel="noreferrer" className={STILE_LINK}>Termini</a>{" "}
                e la{" "}
                <a href="https://www.ediliziaincloud.com/privacy-policy/" target="_blank" rel="noreferrer" className={STILE_LINK}>Privacy Policy</a>{" "}
                del portale commercialista.
              </span>
            </label>
            {/* Qui l'errore sta accanto al bottone: il modulo è lungo e in cima non si vedrebbe. */}
            {formError && <p role="alert" className="text-sm font-medium text-destructive">{formError}</p>}
            <BottoneAccesso occupato={isSubmitting} testo="Crea studio e account" inCorso="Registrazione in corso..." />
          </form>
          <TornaAccesso onClick={switchToLogin} testo="Torna al login" />
        </div>
      )}

      {view === "signup-success" && (
        <div className="space-y-5">
          <EsitoAccesso titolo="Studio creato">
            {signupSuccessMessage || "Controlla la tua email per confermare l'account, poi accedi al portale."}
          </EsitoAccesso>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground">
            <li>Apri l'email che ti abbiamo mandato a <span className="break-all font-semibold">{email}</span></li>
            <li>Premi il link di conferma</li>
            <li>Torna qui e accedi con la password che hai scelto</li>
            <li>Invita le imprese clienti dalla pagina dello studio</li>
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
              <TestataAccesso titolo="Recupera password" errore={formError} nota="Inserisci l'email dello studio. Ti invieremo le istruzioni." />
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <CampoEmail id="commercialista-reset-email" valore={email} onCambia={scrivi(setEmail)} occupato={isSubmitting} errore={!!formError} esempio="studio@commercialista.it" />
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
