import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSEO } from "@/hooks/useSEO";
import { GuscioAccesso, AttesaAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { BottoneAccesso, CampoEmail, CampoPassword, EsitoAccesso, PortaSbagliata, STILE_LINK, TestataAccesso, TornaAccesso } from "@/components/auth/accesso/pezzi";
import { messaggioErroreLogin } from "@/lib/auth/erroriLogin";
import { supabase } from "@/integrations/supabase/client";

const ALLOWED = new Set(["produttore_admin", "super_admin"]);

/** Login portale Produttore (produttore.ediliziaincloud.com) — versione snella. */
export default function ProduttoreLogin() {
  const { user, role, isLoading, signIn, signOut } = useAuth();
  useSEO({ title: "Portale Produttore", noindex: true });

  const [view, setView] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!isLoading && user && role && ALLOWED.has(role)) return <Navigate to="/produttore" replace />;

  if (!isLoading && user && role && !ALLOWED.has(role)) {
    return (
      <GuscioAccesso porta="produttore">
        <PortaSbagliata bottone="Torna al login produttore" onEsci={() => { void signOut(); }}>
          Questo portale è riservato ai produttori. Se hai un account aziendale, accedi da app.ediliziaincloud.com.
        </PortaSbagliata>
      </GuscioAccesso>
    );
  }

  if (isLoading) return <AttesaAccesso />;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSubmitting(true);
    try {
      const { error } = await signIn(email, password);
      if (error) { setErr(messaggioErroreLogin(error, { conGoogle: false })); return; }
      // Autorizzazione + redirect sono gestiti dai gate di render qui sopra
      // (<Navigate> se abilitato / "Accesso non autorizzato" altrimenti) appena il
      // context popola `role`: niente secondo getUser() né navigate manuale → no race.
    } catch {
      setErr("Si è verificato un errore. Riprova tra qualche secondo.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSubmitting(true);
    try {
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
      setResetSent(true);
    } catch {
      setErr("Impossibile inviare il reset password. Riprova.");
    } finally {
      setSubmitting(false);
    }
  };

  const scrivi = (imposta: (v: string) => void) => (v: string) => { setErr(null); imposta(v); };

  const vaiAlLogin = () => { setView("login"); setErr(null); };

  return (
    <GuscioAccesso porta="produttore">
      {view === "login" ? (
        <div className="space-y-5">
          <TestataAccesso titolo="Area produttore" errore={err} nota="Gestisci i tuoi rivenditori, il marchio e gli accessi." />
          <form onSubmit={handleLogin} className="space-y-4">
            <CampoEmail id="pl-email" valore={email} onCambia={scrivi(setEmail)} occupato={submitting} errore={!!err} />
            <div>
              <CampoPassword id="pl-pw" valore={password} onCambia={scrivi(setPassword)} occupato={submitting} errore={!!err} />
              <div className="mt-1 flex justify-end">
                <button type="button" onClick={() => { setView("forgot"); setResetSent(false); setErr(null); }} className={`${STILE_LINK} py-1.5 text-sm`}>Password dimenticata?</button>
              </div>
            </div>
            <BottoneAccesso occupato={submitting} testo="Accedi" inCorso="Accesso in corso..." />
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {resetSent ? (
            <EsitoAccesso titolo="Email inviata">Controlla la posta e segui il link per reimpostare la password.</EsitoAccesso>
          ) : (
            <>
              <TestataAccesso titolo="Recupera password" errore={err} nota="Inserisci l'email del tuo account produttore." />
              <form onSubmit={handleForgot} className="space-y-5">
                <CampoEmail id="pl-rl" valore={email} onCambia={scrivi(setEmail)} occupato={submitting} errore={!!err} autoFocus />
                <BottoneAccesso occupato={submitting} testo="Invia link di reset" inCorso="Invio in corso..." />
              </form>
            </>
          )}
          <TornaAccesso onClick={vaiAlLogin} testo="Torna al login" />
        </div>
      )}
    </GuscioAccesso>
  );
}
