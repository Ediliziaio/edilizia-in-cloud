/**
 * «Ricollega» di un proprio calendario Google o Outlook, direttamente dall'elenco: apre la finestra di accesso e
 * aggiorna l'elenco al ritorno. Le scelte già fatte (calendari, verso della sincronizzazione, privacy) restano.
 * Apple vuole una password per app: si rifà dal profilo.
 *
 * L'esito arriva per due strade, `postMessage` e BroadcastChannel: passando da Google o Microsoft il legame tra le due
 * finestre può spezzarsi, e allora `popup.closed` risulta vero anche a finestra aperta. Per questo si continua ad
 * ascoltare dopo la «chiusura», e anche se il popup di Integrazioni viene chiuso nel frattempo.
 */
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

type ProviderOAuth = "google" | "outlook";
type Conto = { id: string; account: string | null };
const FUNZIONE: Record<ProviderOAuth, string> = { google: "google-calendar-auth", outlook: "outlook-calendar-auth?action=start" };
const CANALE: Record<ProviderOAuth, string> = { google: "google-calendar-oauth", outlook: "meta-oauth" };
const NOME: Record<ProviderOAuth, string> = { google: "Google Calendar", outlook: "Outlook" };
const ATTESA_MASSIMA_MS = 5 * 60 * 1000;

/** Un accesso alla volta in tutta la pagina: la finestra è una sola. */
let attesa: { popup: Window; fine: () => void } | null = null;

export function useRicollegaCalendario() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const [inCorso, setInCorso] = useState<ProviderOAuth | null>(null);

  const ricollega = useCallback(async (provider: ProviderOAuth, conto: Conto) => {
    if (attesa && !attesa.popup.closed) { attesa.popup.focus(); return; }
    attesa?.fine();
    // La finestra si apre subito, dentro il clic: aperta dopo la risposta del server, Safari la blocca.
    const w = 600, h = 700;
    const popup = window.open("", "ricollega_calendario", `width=${w},height=${h},left=${(screen.width - w) / 2},top=${(screen.height - h) / 2}`);
    if (!popup) {
      toast.error("Il browser ha bloccato la finestra di accesso. Consenti i popup per questo sito e riprova.");
      return;
    }
    setInCorso(provider);

    const rileggi = () => Promise.all([
      qc.invalidateQueries({ queryKey: ["team-calendars"], refetchType: "all" }),
      qc.invalidateQueries({ queryKey: [`${provider}-calendar-connection`] }),
      qc.invalidateQueries({ queryKey: [`${provider}-calendar-settings`] }),
    ]);
    const canale = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CANALE[provider]);
    let controllo = 0;
    let limite = 0;

    const riuscito = async () => {
      await rileggi();
      const adesso = qc.getQueriesData<{ accounts?: Conto[] }>({ queryKey: ["team-calendars"] })
        .flatMap(([, d]) => d?.accounts ?? []).find((c) => c.id === conto.id)?.account;
      if (adesso && conto.account && adesso.toLowerCase() !== conto.account.toLowerCase()) {
        toast.warning(`Hai collegato ${adesso} al posto di ${conto.account}`, {
          description: "Se non lo volevi, premi «Collega il tuo» e rifai l'accesso con l'altro account.",
        });
      } else {
        toast.success(`${NOME[provider]} ricollegato`);
      }
      if (provider !== "outlook") return;
      // Outlook non parte da solo: senza la prima lettura il calendario resta fermo a prima.
      const { error } = await supabase.functions.invoke("outlook-calendar-sync", { body: { companyId } });
      if (error) toast.error("Outlook è ricollegato, ma la prima lettura non è riuscita: riproviamo da soli.");
      await rileggi();
    };
    const esito = (dati: { type?: string; source?: string; status?: string } | null) => {
      const mio = provider === "google" ? dati?.type === "GOOGLE_OAUTH_RESULT" : dati?.source === "outlook-calendar-oauth";
      if (!mio) return;
      fine();
      if (dati?.status === "success" || dati?.status === "ok") { void riuscito(); return; }
      void rileggi();
      toast.error(`${NOME[provider]} non è stato ricollegato. Riprova e conferma l'accesso.`);
    };
    const ascolta = (ev: MessageEvent) => { if (ev.origin === window.location.origin) esito(ev.data); };
    function fine() {
      window.removeEventListener("message", ascolta);
      canale?.close();
      window.clearInterval(controllo);
      window.clearTimeout(limite);
      if (attesa?.fine === fine) attesa = null;
      setInCorso(null);
    }

    attesa = { popup, fine };
    window.addEventListener("message", ascolta);
    if (canale) canale.onmessage = (ev) => esito(ev.data);
    // Risulta chiusa: il pulsante torna attivo e si rilegge, ma l'esito può ancora arrivare.
    controllo = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(controllo);
      setInCorso(null);
      void rileggi();
    }, 1000);
    limite = window.setTimeout(fine, ATTESA_MASSIMA_MS);

    const { data, error } = await supabase.functions.invoke<{ url?: string }>(FUNZIONE[provider], {
      body: { action: "start", companyId, ...(conto.account ? { loginHint: conto.account } : {}) },
    });
    if (popup.closed) { fine(); return; }
    if (error || !data?.url) {
      fine();
      popup.close();
      toast.error(`Non riusciamo ad aprire l'accesso a ${NOME[provider]}. Riprova tra qualche minuto.`);
      return;
    }
    popup.location.href = data.url;
  }, [companyId, qc]);

  return { ricollega, inCorso };
}
