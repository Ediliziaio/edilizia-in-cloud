import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AttesaAccesso, GuscioAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, EsitoAccesso, STILE_BOTTONE } from "@/components/auth/accesso/pezzi";
import type { Porta } from "@/components/auth/accesso/porte";
import { useMarchioAccesso } from "@/components/auth/accesso/useMarchioAccesso";
import { Eye, EyeOff, Lock } from "lucide-react";
import { motivoPasswordRifiutata } from "@/lib/auth/cambioPassword";
import { logger } from "@/utils/logger";

function getLoginPathForCurrentDomain() {
  const hostname = window.location.hostname;
  if (hostname.startsWith("admin.")) return "/admin-login";
  if (hostname.startsWith("commercialista.")) return "/commercialista-login";
  if (hostname.startsWith("referral.")) return "/referral-login";
  return "/login";
}

/** La stessa porta da cui è partita la richiesta: ci si ritrova nella pagina che si conosce. */
function portaDelDominio(): Porta {
  const sotto = window.location.hostname.split(".")[0];
  if (sotto === "referral") return "partner";
  return sotto === "admin" || sotto === "commercialista" || sotto === "lavori" || sotto === "clienti" || sotto === "produttore" ? sotto : "azienda";
}

/** Il codice del link sul dominio proprio dell'azienda: `#token_hash=…&type=recovery`. */
function codiceDalLink(): string | null {
  const dati = new URLSearchParams(window.location.hash.slice(1));
  return dati.get("type") === "recovery" ? dati.get("token_hash") : null;
}

export default function ResetPassword() {
  const marchio = useMarchioAccesso();
  const porta = portaDelDominio();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isValidSession, setIsValidSession] = useState<boolean | null>(null);
  const navigate = useNavigate();
  const [codice] = useState(codiceDalLink);
  // Il codice vale una volta sola: una verifica sola anche se l'effetto riparte.
  const verifica = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    if (codice) {
      let attivo = true;
      verifica.current ??= supabase.auth.verifyOtp({ token_hash: codice, type: "recovery" })
        .then(({ error }) => !error, () => false)
        .finally(() => window.history.replaceState(window.history.state, "", window.location.pathname));
      // Vale solo il codice: con un link scaduto non si cambia la password di chi era già dentro.
      void verifica.current.then((valido) => { if (attivo) setIsValidSession(valido); });
      return () => { attivo = false; };
    }

    // Check if we have a recovery session
    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      setIsValidSession(!!session);
    };

    // Listen for auth events (recovery link sets session)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsValidSession(true);
      }
    });

    checkSession();
    return () => subscription.unsubscribe();
  }, [codice]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (password.length < 8) {
      setErrore("La password deve avere almeno 8 caratteri.");
      return;
    }

    setErrore(null);
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrore(motivoPasswordRifiutata(error));
      } else {
        // La password l'ha scelta lui: non c'è più una password provvisoria da
        // cambiare. Senza, dopo il recupero l'app lo mandava di nuovo a «Cambia
        // Password» (Andrea Urban e Kevin Ortolan di Renova, 23-24/09/2026).
        const { error: erroreObbligo } = await supabase.rpc("staff_update_own_password_flag", { _must_change: false });
        if (erroreObbligo) logger.error("[password] obbligo di cambio non tolto dopo il recupero:", erroreObbligo);
        setIsSuccess(true);
      }
    } catch {
      setErrore("Connessione interrotta. Controlla la rete e riprova.");
    } finally {
      setIsLoading(false);
    }
  };

  if (isValidSession === null) return <AttesaAccesso />;

  if (!isValidSession) {
    return (
      <GuscioAccesso porta={porta} marchio={marchio}>
        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Questo link non vale più</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              È scaduto o è già stato usato. Torna all'accesso, scegli «Password dimenticata?» e te ne mandiamo uno nuovo.
            </p>
          </div>
          <Button onClick={() => navigate(getLoginPathForCurrentDomain())} className={STILE_BOTTONE}>Torna all'accesso</Button>
        </div>
      </GuscioAccesso>
    );
  }

  return (
    <GuscioAccesso porta={porta} marchio={marchio}>
      {isSuccess ? (
        <div className="space-y-6">
          <EsitoAccesso titolo="Password aggiornata">Dal prossimo accesso usi questa.</EsitoAccesso>
          <Button className={STILE_BOTTONE} onClick={() => navigate(getLoginPathForCurrentDomain(), { replace: true })}>Continua</Button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Nuova password</h1>
            <p className="text-sm text-muted-foreground">Scrivila e salvala: la userai dal prossimo accesso.</p>
          </div>
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nuova password</Label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={Boolean(errore)}
                  aria-describedby="new-password-nota"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setErrore(null); }}
                  disabled={isLoading}
                  className="h-12 rounded-lg pl-11 pr-12 text-base md:text-[15px] focus-visible:border-eic-orange focus-visible:ring-1 focus-visible:ring-eic-orange focus-visible:ring-offset-0"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-eic-orange"
                  aria-label={showPassword ? "Nascondi password" : "Mostra password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p id="new-password-nota" role={errore ? "alert" : undefined} className={errore ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>{errore ?? "Almeno 8 caratteri"}</p>
            </div>
            <BottoneAccesso occupato={isLoading} testo="Aggiorna password" inCorso="Aggiornamento..." />
          </form>
        </div>
      )}
    </GuscioAccesso>
  );
}
