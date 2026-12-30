import { useEffect } from "react";
import { useQueryClient, type Query } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { APERTURA_PAGINA_MS, aperturaSulServer, fermoDaPrima, ripresoDaPrima } from "@/lib/aperturaPagina";
import { isFinancialQuery } from "@/lib/orders/financialRefresh";
import { createFinancialLiveRefresh } from "@/lib/finance/financialLiveRefresh";
import { refreshFinancialQueriesSerially } from "@/lib/finance/financialRefreshLane";
import { shareSubscription } from "@/lib/realtime/shareSubscription";
import { subscribeChannel } from "@/lib/realtime/subscribeChannel";
import { logger } from "@/utils/logger";

let progressivoCanale = 0;
const nuovoSuffissoCanale = () => `${Date.now().toString(36)}-${(progressivoCanale++).toString(36)}`;

export function useFinancialLive() {
  const { effectiveCompany, role } = useAuth();
  // Il portale legge le proprie rate, ma la revisione aziendale è riservata all’ufficio.
  const permessi = usePermissions();
  // Stessi domini di puo_vedere_scadenze. Il controllo definitivo resta sul server.
  const staffAutorizzato = !permessi.isLoading && (
    permessi.canViewBilling || permessi.canViewScadenzario || permessi.canViewTesoreria ||
    permessi.canViewPrimaNota || permessi.canViewForecast || permessi.canViewCruscotto ||
    permessi.canViewControlloGestione || permessi.canManagePayments || permessi.canViewCosts ||
    permessi.canViewFinancialReports || permessi.canViewTickets || permessi.canManageSuppliers ||
    permessi.canEditSettingsSuppliers
  );
  // Le letture operative di Campo non richiedono il canale finanziario di ufficio.
  const accessoCampo = role === "employee" || role === "subcontractor";
  const companyId = !role || role === "customer" || accessoCampo || (role === "company_staff" && !staffAutorizzato)
    ? undefined : effectiveCompany?.id;
  const client = useQueryClient();
  useEffect(() => {
    if (!companyId) return;
    return shareSubscription(client, `finanza-live:${companyId}`, () => {
      const predicate = (q: { queryKey: readonly unknown[] }) => isFinancialQuery(q.queryKey);
      const active = () => client.getQueryCache().findAll({ predicate, type: "active" }).length > 0;
      const refreshOwner = new AbortController();
      // Al primo controllo non c'è un'impronta con cui confrontare: fino al 24/12/2026 ogni apertura
      // rileggeva tutti i conti una seconda volta, in fila. Se l'ultimo movimento è di prima
      // dell'apertura, quello che la pagina ha letto è già aggiornato. Si chiede DOPO l'impronta:
      // così chi ha salvato mentre la pagina leggeva si vede per forza. Nessuna riga vuol dire
      // nessun movimento: chi non ha il permesso di vedere i conti si è già fermato all'impronta.
      const contiFermi = async () => {
        const { data, error } = await supabase.from("finanza_revisioni").select("updated_at")
          .eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
        return !error && (!data || fermoDaPrima(data.updated_at, aperturaSulServer()));
      };
      /** A conti fermi restano da rifare le letture non riuscite e i dati ripresi dalla memoria del browser. */
      const daRifare = (q: Query) => predicate(q)
        && (q.state.status === "error" || ripresoDaPrima(q.state, APERTURA_PAGINA_MS));
      const queue = createFinancialLiveRefresh({
        active,
        busy: () => client.isMutating() > 0 || client.isFetching({ predicate }) > 0,
        visible: () => !document.hidden,
        online: () => navigator.onLine,
        fingerprint: async () => {
          const { data, error } = await supabase.rpc("finanza_revisione", { p_company_id: companyId });
          if (error) throw error;
          return data;
        },
        refresh: async primaVolta => refreshFinancialQueriesSerially(client,
          primaVolta && await contiFermi() ? daRifare : predicate,
          () => active() && !document.hidden && navigator.onLine,
          { signal: refreshOwner.signal }),
      });
      // Nome unico a ogni apertura: supabase.channel() restituisce il canale già esistente con
      // lo stesso nome, e se è ancora iscritto (la chiusura precedente non è finita, es. l'azienda
      // che arriva al ripristino della sessione) `.on()` lancia «cannot add postgres_changes
      // callbacks … after subscribe()» e l'errore abbatte l'app intera (visto il 23/11/2026).
      const channel = supabase.channel(`finanza-live:${companyId}:${nuovoSuffissoCanale()}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "finanza_revisioni", filter: `company_id=eq.${companyId}` }, () => queue.request());
      // Ci si iscrive solo quando il collegamento in diretta ha già il token dell'utente. Questo è il
      // primo ascolto che parte all'apertura dell'app: un'iscrizione partita prima vale come anonima,
      // l'anonimo non legge finanza_revisioni.company_id e il server rifiuta il filtro («invalid column
      // for filter company_id»). Il canale restava muto, senza errori a schermo, fino al rinnovo del token.
      let chiuso = false;
      void supabase.realtime.setAuth()
        .catch(error => logger.warn("finanza-live: token del collegamento in diretta non disponibile", error))
        .then(() => {
          if (!chiuso) subscribeChannel(channel, "finanza-live", { onSubscribed: queue.request, onDead: queue.request });
        });
      // Ritorno, riconnessione ed eventi persi: si rilegge solo il piccolo
      // segnale aziendale. Nessun polling globale delle query finanziarie.
      const resume = () => queue.request();
      const timer = setInterval(resume, 30_000);
      window.addEventListener("focus", resume);
      window.addEventListener("online", resume);
      document.addEventListener("visibilitychange", resume);
      const unsubscribe = client.getQueryCache().subscribe(event => {
        if (event.type === "observerAdded" && predicate(event.query)) queue.request();
      });
      queue.request();
      return () => {
        chiuso = true; queue.dispose(); refreshOwner.abort(); clearInterval(timer); unsubscribe();
        window.removeEventListener("focus", resume);
        window.removeEventListener("online", resume);
        document.removeEventListener("visibilitychange", resume);
        void supabase.removeChannel(channel);
      };
    });
  }, [client, companyId]);
}
