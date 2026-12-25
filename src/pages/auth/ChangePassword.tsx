/**
 * La password provvisoria si cambia al primo accesso. Due campi: la provvisoria e la nuova, che si vede mentre si
 * scrive (25/12/2026: prima erano tre, coperti, e l'errore compariva solo in un avviso che spariva da solo).
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { getRoleHomePath } from "@/lib/auth/appHome";
import { motivoPasswordRifiutata } from "@/lib/auth/cambioPassword";
import { credenzialiNonValide, messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { GuscioAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { STILE_BOTTONE } from "@/components/auth/accesso/pezzi";
import { useMarchioAccesso } from "@/components/auth/accesso/useMarchioAccesso";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinguaCampoProvider, useT } from "@/lib/campo/lingua/LinguaCampo";

type Campo = "attuale" | "nuova" | "pagina";

function CampoPassword({ id, etichetta, valore, onCambia, autoComplete, errore, aiuto, mostra, onMostra, occupato, autoFocus }: {
  id: string; etichetta: string; valore: string; onCambia: (v: string) => void; autoComplete: string; errore?: string; aiuto?: ReactNode;
  mostra: boolean; onMostra: () => void; occupato: boolean; autoFocus?: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{etichetta}</Label>
      <div className="relative">
        <Input id={id} type={mostra ? "text" : "password"} value={valore} onChange={(e) => onCambia(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={occupato} aria-invalid={Boolean(errore)} aria-describedby={`${id}-nota`} className="h-12 rounded-lg pr-12 text-base md:text-[15px] focus-visible:border-eic-orange focus-visible:ring-1 focus-visible:ring-eic-orange focus-visible:ring-offset-0" />
        <button type="button" onClick={onMostra} aria-label={mostra ? t("Nascondi password") : t("Mostra password")} aria-pressed={mostra}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-eic-orange">
          {mostra ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
        </button>
      </div>
      {/* Una riga sempre presente: l'errore prende il posto dell'aiuto e il pulsante non si sposta. */}
      <p id={`${id}-nota`} role={errore ? "alert" : undefined} className={errore ? "text-[13px] font-medium text-destructive" : "min-h-5 text-[13px] text-muted-foreground"}>{errore ?? aiuto}</p>
    </div>
  );
}

/** Sta fuori dalle pagine dell'azienda e del campo: la lingua se la porta da sé, così l'operaio straniero la legge nella sua. */
export default function ChangePassword() {
  return <LinguaCampoProvider><SceltaPassword /></LinguaCampoProvider>;
}

function SceltaPassword() {
  const t = useT();
  const { user, role, isLoading: leggeAccesso, signOut } = useAuth();
  const navigate = useNavigate();
  const marchio = useMarchioAccesso();
  const [attuale, setAttuale] = useState("");
  const [nuova, setNuova] = useState("");
  const [vedeAttuale, setVedeAttuale] = useState(false);
  const [vedeNuova, setVedeNuova] = useState(true);
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState<{ campo: Campo; testo: string } | null>(null);
  const di = (campo: Campo) => (errore?.campo === campo ? t(errore.testo) : undefined);

  if (!user) return leggeAccesso ? null : <Navigate to="/login" replace />;

  const salva = async (e: FormEvent) => {
    e.preventDefault();
    if (!attuale) return setErrore({ campo: "attuale", testo: "Scrivi la password che hai ricevuto." });
    if (nuova.length < 8) return setErrore({ campo: "nuova", testo: "La password deve avere almeno 8 caratteri." });
    if (!user.email) return setErrore({ campo: "pagina", testo: "L'accesso è scaduto: esci e rientra con la password ricevuta." });
    setErrore(null);
    setOccupato(true);
    try {
      const { error: accesso } = await supabase.auth.signInWithPassword({ email: user.email, password: attuale });
      if (accesso) {
        return setErrore(credenzialiNonValide(accesso)
          ? { campo: "attuale", testo: "Non è la password che hai ricevuto. Controlla maiuscole e spazi, oppure chiedila di nuovo a chi ti ha invitato." }
          : { campo: "pagina", testo: messaggioErroreLogin(accesso) });
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: nuova });
      // Il motivo vero (password comune o uguale a prima): con «Errore durante il cambio password» si riprovava la stessa all'infinito.
      if (updateError) return setErrore({ campo: "nuova", testo: motivoPasswordRifiutata(updateError) });
      const { error: flagError } = await supabase.rpc("staff_update_own_password_flag", { _must_change: false });
      if (flagError) {
        logger.error("Error clearing must_change_password flag:", flagError);
        // La password è già quella nuova: riprovare con la vecchia non funzionerebbe.
        return setErrore({ campo: "pagina", testo: "La password è cambiata, ma non siamo riusciti a completare l'accesso. Esci e rientra con la password nuova." });
      }
      toast.success(t("Password cambiata"));
      navigate(getRoleHomePath(role), { replace: true });
    } catch (err) {
      logger.error("Error changing password:", err);
      setErrore({ campo: "pagina", testo: "Connessione interrotta. Controlla la rete e riprova." });
    } finally {
      setOccupato(false);
    }
  };

  return (
    <GuscioAccesso porta="azienda" marchio={marchio}>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("Scegli la tua password")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("Quella che hai ricevuto è provvisoria: da adesso entri con la tua.")}</p>
        <form onSubmit={salva} noValidate className="mt-5 space-y-3">
          <input type="email" name="email" autoComplete="username" value={user.email ?? ""} readOnly hidden />
          <CampoPassword id="password-attuale" etichetta={t("Password ricevuta")} valore={attuale} onCambia={(v) => { setAttuale(v); setErrore(null); }} autoComplete="current-password"
            errore={di("attuale")} aiuto={t("Quella con cui sei appena entrato")} mostra={vedeAttuale} onMostra={() => setVedeAttuale((v) => !v)} occupato={occupato} autoFocus />
          <CampoPassword id="password-nuova" etichetta={t("Nuova password")} valore={nuova} onCambia={(v) => { setNuova(v); setErrore(null); }} autoComplete="new-password"
            errore={di("nuova")} aiuto={t("Almeno 8 caratteri")} mostra={vedeNuova} onMostra={() => setVedeNuova((v) => !v)} occupato={occupato} />
          {errore?.campo === "pagina" && (
            <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{di("pagina")}</p>
          )}
          <Button type="submit" className={STILE_BOTTONE} disabled={occupato}>
            {occupato && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />}{occupato ? t("Un momento…") : t("Salva ed entra")}
          </Button>
        </form>
        <button type="button" onClick={() => { void signOut(); }} className="mt-2 flex h-11 w-full items-center justify-center rounded-md text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-eic-orange">
          {t("Non è il tuo account? Esci")}
        </button>
      </div>
    </GuscioAccesso>
  );
}
