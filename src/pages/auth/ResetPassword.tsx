import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Lock, Eye, EyeOff, CheckCircle2 } from "lucide-react";
import { motivoPasswordRifiutata } from "@/lib/auth/cambioPassword";
import { logger } from "@/utils/logger";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

function getLoginPathForCurrentDomain() {
  const hostname = window.location.hostname;
  if (hostname.startsWith("admin.")) return "/admin-login";
  if (hostname.startsWith("commercialista.")) return "/commercialista-login";
  if (hostname.startsWith("referral.")) return "/referral-login";
  return "/login";
}

export default function ResetPassword() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isValidSession, setIsValidSession] = useState<boolean | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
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
  }, []);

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

  if (isValidSession === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isValidSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-6">
        <div className="text-center space-y-4 max-w-sm">
          <img loading="lazy" src={ediliziaLogo} alt="EdiliziaInCloud" className="h-12 mx-auto mb-6" />
          <h2 className="text-xl font-bold text-foreground">Questo link non vale più</h2>
          <p className="text-muted-foreground text-sm">
            È scaduto o è già stato usato. Torna all'accesso, scegli «Password dimenticata?» e te ne mandiamo uno nuovo.
          </p>
          <Button onClick={() => navigate(getLoginPathForCurrentDomain())} className="mt-4">
            Torna all'accesso
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center">
          <img loading="lazy" src={ediliziaLogo} alt="EdiliziaInCloud" className="h-12 mx-auto mb-6" />
          <h2 className="text-2xl font-bold text-foreground">Nuova password</h2>
          <p className="text-muted-foreground mt-2">Scrivila e salvala: la userai dal prossimo accesso.</p>
        </div>

        {isSuccess ? (
          <div className="text-center space-y-4 py-4">
            <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto" />
            <p className="text-foreground font-medium">Password aggiornata!</p>
            <Button className="h-11 w-full" onClick={() => navigate(getLoginPathForCurrentDomain(), { replace: true })}>Continua</Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nuova password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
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
                  className="pl-10 pr-10 h-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showPassword ? "Nascondi password" : "Mostra password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p id="new-password-nota" role={errore ? "alert" : undefined} className={errore ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"}>{errore ?? "Almeno 8 caratteri"}</p>
            </div>

            <Button type="submit" className="w-full h-11" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Aggiornamento...
                </>
              ) : (
                "Aggiorna password"
              )}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
