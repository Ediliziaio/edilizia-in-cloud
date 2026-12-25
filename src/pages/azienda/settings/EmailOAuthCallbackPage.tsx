/**
 * EmailOAuthCallbackPage — GAP 7b
 *
 * Riceve il redirect OAuth (Google/Microsoft) con `code` + `state` nella URL,
 * chiama email-oauth-callback per scambiare i tokens, mostra esito e
 * redirige alla pagina da cui l'utente ha avviato la connessione.
 *
 * Mounted on /azienda/impostazioni/integrazioni/email-callback
 */
import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Niente parole tecniche per chi collega la casella (founder, 25/09/2026: un
// cliente ha pensato che Gmail non funzionasse per un avviso tecnico). Il
// dettaglio resta visibile solo al super admin, sotto il messaggio.
const RIPROVA = "Riprova tra qualche minuto; se succede ancora, scrivici e lo sistemiamo noi.";

export default function EmailOAuthCallbackPage() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"processing" | "success" | "error">("processing");
  const [message, setMessage] = useState<string>(() => t("Sto completando la connessione…"));
  const [emailAddress, setEmailAddress] = useState<string | null>(null);
  const [dettaglio, setDettaglio] = useState<string | null>(null);
  // Letto una volta sola: pulsante e ritorno automatico devono portare nello stesso posto.
  const [ritorno] = useState(() => sessionStorage.getItem("email_oauth_return_to")
    || (window.location.pathname.startsWith("/admin/") ? "/admin/email" : "/azienda/email"));
  const [attesa] = useState(() => sessionStorage.getItem("email_oauth_attesa"));
  const allaPosta = /^\/(admin|azienda)\/email(\/|\?|$)/.test(ritorno);
  // Ha scelto un altro account: la casella da ricollegare è ancora ferma, e va detto.
  const altraCasella = !!attesa && !!emailAddress && attesa.toLowerCase() !== emailAddress.toLowerCase();
  const { userRoles } = useAuth();
  const isSuperAdmin = userRoles?.includes("super_admin") ?? false;

  useEffect(() => {
    const code = params.get("code");
    const state = params.get("state");
    const errorParam = params.get("error");

    if (errorParam) {
      setStatus("error");
      setMessage(errorParam === "access_denied"
        ? t("Hai annullato l'accesso, quindi la casella non è stata collegata. Puoi riprovare quando vuoi.")
        : t("Non abbiamo ricevuto il permesso di collegare la casella. {riprova}", { riprova: t(RIPROVA) }));
      setDettaglio(`errore dal provider: ${errorParam}`);
      return;
    }

    if (!code || !state) {
      setStatus("error");
      setMessage(t("Il collegamento non si è completato. Torna al tuo profilo e riprova."));
      setDettaglio("parametri code/state mancanti nel ritorno");
      return;
    }

    // CSRF check: state deve matchare quello salvato in sessionStorage
    const expectedState = sessionStorage.getItem("oauth_state");
    if (expectedState && expectedState !== state) {
      setStatus("error");
      setMessage(t("Il collegamento è scaduto o è stato aperto in un'altra finestra. Torna al tuo profilo e riprova da lì."));
      setDettaglio("state diverso da quello salvato all'avvio");
      return;
    }

    // Il redirect_uri dello scambio token DEVE essere identico a quello usato
    // all'avvio, e l'avvio ne usa due: /azienda/... per le aziende e /admin/...
    // per la piattaforma. Questa pagina E' quell'indirizzo: basta leggerlo da
    // se' stessa. Il valore fisso su /azienda/ faceva fallire ogni collegamento
    // partito dall'area admin con "redirect_uri mismatch".
    const redirectUri = `${window.location.origin}${window.location.pathname}`;

    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke<{
          success: boolean;
          connection_id?: string;
          email_address?: string;
          provider?: string;
          error?: string;
        }>("email-oauth-callback", {
          body: { code, state, redirect_uri: redirectUri },
        });

        if (error) throw new Error(error.message);
        if (!data?.success) throw new Error(data?.error ?? "callback_failed");

        sessionStorage.removeItem("oauth_state");
        sessionStorage.removeItem("oauth_provider");
        sessionStorage.removeItem("email_oauth_return_to");
        sessionStorage.removeItem("email_oauth_attesa");
        setStatus("success");
        setEmailAddress(data.email_address ?? null);
        setMessage(t("{email} collegato. Puoi tornare alla tua area email.", { email: data.email_address ?? "" }));
      } catch (e) {
        setStatus("error");
        setMessage(t("Non siamo riusciti a completare il collegamento. {riprova}", { riprova: t(RIPROVA) }));
        setDettaglio(messaggioErrore(e));
        console.error("[email-oauth-callback]", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ritorno automatico dopo 3 secondi, annullato se si esce prima; non quando c'è un avviso da leggere.
  useEffect(() => {
    if (status !== "success" || altraCasella) return;
    const attesaRitorno = window.setTimeout(() => navigate(ritorno), 3000);
    return () => window.clearTimeout(attesaRitorno);
  }, [status, altraCasella, navigate, ritorno]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <Card className="max-w-md w-full">
        <CardContent className="p-8 text-center space-y-4">
          {status === "processing" && (
            <>
              <Loader2 className="h-12 w-12 mx-auto animate-spin text-violet-600" />
              <h2 className="text-lg font-semibold">{t("Sto completando la connessione…")}</h2>
              <p className="text-sm text-muted-foreground">{message}</p>
            </>
          )}
          {status === "success" && (
            <>
              <CheckCircle2 className="h-12 w-12 mx-auto text-emerald-600" />
              <h2 className="text-lg font-semibold">{t("Account collegato")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("{email} è ora collegato.", { email: emailAddress ?? "" })}
              </p>
              {altraCasella ? (
                <p role="alert" className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                  Volevi ricollegare {attesa}: hai scelto un altro account, quindi quella casella è ancora ferma.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {allaPosta
                    ? t("Entro 10 minuti le tue email compaiono nell'area email. Ti riportiamo lì tra un attimo…")
                    : "Entro 10 minuti le tue email compaiono nell'area Email. Ti riportiamo dov'eri tra un attimo…"}
                </p>
              )}
              <Button onClick={() => navigate(ritorno)} className="mt-2">
                {allaPosta ? t("Torna alle email") : t("Continua")}
              </Button>
            </>
          )}
          {status === "error" && (
            <>
              <XCircle className="h-12 w-12 mx-auto text-rose-600" />
              <h2 className="text-lg font-semibold">{t("Casella non collegata")}</h2>
              <p className="text-sm text-muted-foreground">{message}</p>
              {isSuperAdmin && dettaglio && (
                <p className="text-xs text-muted-foreground/80">{t("Dettaglio (lo vedi solo tu): {dettaglio}", { dettaglio: String(dettaglio ?? "") })}</p>
              )}
              <Button onClick={() => navigate(ritorno)} variant="outline">
                {allaPosta ? t("Torna alle email") : t("Continua")}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
