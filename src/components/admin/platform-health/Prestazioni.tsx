import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { dataSalute, prestazioniKey } from "./data";

const etichette: Record<string, string> = {
  cg_get_ce_safe: "Conto economico",
  cg_get_ce_mensile: "Grafico mensile",
  cg_get_ce_mensile_dettaglio: "Conto economico per mese",
  cg_get_marginalita_commesse_safe: "Marginalità commesse",
  cg_get_sp_safe: "Stato patrimoniale",
  cg_get_indici_avanzati_safe: "Indici avanzati",
  cg_get_rating_safe: "Rating",
  scadenze_saldi_operativi: "Saldi scadenze",
  pagamenti_segnati_dettagli: "Dettagli pagamenti da sistemare",
  pagamenti_segnati_movimenti_candidati: "Movimenti per pagamenti da sistemare",
  orders_visibili: "Commesse visibili",
  economia_commesse: "Economia commesse",
  appointments: "Appuntamenti",
  purchase_orders: "Ordini di acquisto",
  order_items: "Articoli di commessa",
  whatsapp_messages: "Messaggi WhatsApp",
  fatture_ricevute_saldi: "Saldi fatture ricevute", bank_movimenti_elenco: "Movimenti bancari",
  bank_candidati_movimento: "Suggerimenti bancari", pagamenti_segnati_da_sistemare: "Pagamenti da sistemare",
  search_invoice_documents: "Ricerca fatture", dettaglio_pagamento_costo: "Pagamento del costo",
  scadenzario_fonti: "Scadenze", scadenzario_totali: "Totali scadenzario", cg_get_bep_safe: "Punto di pareggio",
  opportunita_riepilogo: "Riepilogo opportunità", opportunita_kanban: "Bacheca opportunità",
  conversazioni_non_lette: "Chat non lette", tasks: "Attività", tasks_personali_e_aree: "Attività personali",
  attivita_progetti: "Catalogo progetti", documenti_conti_elenco: "Conti dei documenti",
};
const schema = z.object({
  dal: z.string().nullable(),
  letture: z.array(z.object({ operazione: z.string(), chiamate: z.number(), media: z.number(),
    picco: z.number(), secondi: z.number() })).nullable(),
  pagine: z.array(z.object({ sezione: z.string(), campioni: z.number(), mediana: z.number(), p95: z.number() })),
});
const ms = (n: number) => n.toLocaleString("it-IT") + " ms";


export function Prestazioni() {
  const { data, isError, isLoading } = useQuery({
    queryKey: prestazioniKey, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_prestazioni" as never);
      if (error) throw error;
      return schema.parse(data);
    },
  });
  if (isLoading) return <p role="status">Lettura delle prestazioni…</p>;
  return <div className="space-y-4 text-sm">
    {isError && <p role="alert">Lettura non riuscita. Usa Aggiorna per riprovare.{data && " Restano visibili gli ultimi dati disponibili."}</p>}
    {data && <>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Tempi del database · tutte le aziende</h2>
        <p className="text-muted-foreground">Richieste di utenti autenticati, ordinate per tempo cumulato.
          {data.dal && " Statistiche azzerate il " + dataSalute(data.dal) + "."} I tempi escludono rete e interfaccia.</p>
        {!data.letture?.length ? <p>Statistiche SQL non disponibili.</p> :
          <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right tabular-nums [&_td]:p-2 [&_th]:p-2">
            <thead><tr className="text-muted-foreground"><th className="text-left">Operazione</th><th>Chiamate</th><th>Media</th><th>Massimo</th><th>Tempo totale</th></tr></thead>
            <tbody>{data.letture.map(r => <tr key={r.operazione} className="border-t">
              <th scope="row" className="text-left font-medium">{etichette[r.operazione] ?? r.operazione}</th>
              <td>{r.chiamate.toLocaleString("it-IT")}</td>
              <td className={r.media >= 2000 ? "font-bold text-destructive" : ""}>{r.media >= 2000 && "Lenta · "}{ms(r.media)}</td>
              <td>{ms(r.picco)}</td><td>{r.secondi.toLocaleString("it-IT")} s</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Caricamento nel browser · ultime 24 ore</h2>
        <p className="text-muted-foreground">Tempo fino alla visualizzazione del contenuto principale (LCP), per sezione. Il cambio di scheda interno non genera necessariamente un nuovo campione.</p>
        {!data.pagine.length && <p>Nessun campione disponibile.</p>}
        {data.pagine.map(r => <div key={r.sezione} className="flex flex-wrap justify-between gap-2 border-t py-2">
          <strong className="capitalize">{r.sezione.replaceAll("-", " ")}</strong>
          <span>{r.campioni} misure · mediana {ms(r.mediana)} · 95° percentile {ms(r.p95)}</span>
        </div>)}
      </section>
    </>}
  </div>;
}
