import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { dataSalute, prestazioniKey } from "./data";
import { Tabella } from "./Tabella";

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
const secondi = (n: number) => (n / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " s";
const PRIME = 10;
/** Con pochi caricamenti una sola pagina lenta decide il giudizio: sotto questa soglia non lo diamo. */
const CAMPIONI_MINIMI = 10;

/** Soglie Google per il contenuto principale: entro 2,5 secondi buono, oltre 4 lento. */
function giudizio(campioni: number, p95: number) {
  if (campioni < CAMPIONI_MINIMI) return { testo: "Pochi dati", variante: "outline" as const };
  if (p95 <= 2500) return { testo: "Veloce", variante: "secondary" as const };
  return p95 <= 4000 ? { testo: "Da migliorare", variante: "outline" as const } : { testo: "Lenta", variante: "destructive" as const };
}

export function Prestazioni() {
  const [tutte, mostraTutte] = useState(false);
  const { data, isError, isLoading } = useQuery({
    queryKey: prestazioniKey, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_prestazioni" as never);
      if (error) throw error;
      return schema.parse(data);
    },
  });
  if (isLoading) return <div role="status" aria-label="Lettura della velocità" className="space-y-3"><Skeleton className="h-32 w-full" /><Skeleton className="h-48 w-full" /></div>;
  const letture = data?.letture ?? [];
  return <div className="space-y-3 text-sm">
    {isError && <p role="alert" className="rounded-lg border border-destructive/40 bg-card p-3">Lettura non riuscita. Usa Aggiorna per riprovare.{data && " Restano visibili gli ultimi dati disponibili."}</p>}
    {data && <>
      <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="border-b px-4 py-3 sm:px-5">
          <h2 className="text-lg font-semibold tracking-tight">Quanto aspettano gli utenti</h2>
          <p className="mt-1 text-muted-foreground">Tempo per vedere la pagina, ultime 24 ore. «Quasi tutti entro» è il tempo che copre 95 caricamenti su 100.</p>
        </div>
        {!data.pagine.length && <p className="px-4 py-4 text-muted-foreground sm:px-5">Nessuna pagina misurata nelle ultime 24 ore.</p>}
        {data.pagine.length > 0 && <Tabella
          titolo="Quanto aspettano gli utenti"
          colonne={[{ titolo: "Pagina" }, { titolo: "Giudizio", largo: 125 }, { titolo: "Di solito", largo: 90, da: 440, numero: true }, { titolo: "Quasi tutti entro", largo: 130, da: 440, numero: true }, { titolo: "Misure", largo: 75, da: 620, numero: true }]}
          righe={data.pagine.map((r) => {
            const esito = giudizio(r.campioni, r.p95);
            const nome = r.sezione.charAt(0).toUpperCase() + r.sezione.slice(1).replaceAll("-", " ");
            return { chiave: r.sezione, nome, celle: [nome, <Badge key="g" variant={esito.variante}>{esito.testo}</Badge>, secondi(r.mediana), secondi(r.p95), r.campioni.toLocaleString("it-IT")] };
          })}
        />}
      </section>
      <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="border-b px-4 py-3 sm:px-5">
          <h2 className="text-lg font-semibold tracking-tight">Che cosa pesa sul database</h2>
          <p className="mt-1 text-muted-foreground">Le letture principali di tutte le aziende, da quella che occupa più tempo in totale.{data.dal && " Conteggi dal " + dataSalute(data.dal) + "."}</p>
        </div>
        {!letture.length ? <p className="px-4 py-4 text-muted-foreground sm:px-5">Statistiche del database non disponibili.</p> : <>
          <Tabella
            titolo="Che cosa pesa sul database"
            colonne={[{ titolo: "Lettura" }, { titolo: "Media", largo: 130, numero: true }, { titolo: "Tempo totale", largo: 110, da: 440, numero: true }, { titolo: "Chiamate", largo: 90, da: 560, numero: true }, { titolo: "Massimo", largo: 100, da: 620, numero: true }]}
            righe={letture.slice(0, tutte ? undefined : PRIME).map((r) => ({
              chiave: r.operazione,
              nome: etichette[r.operazione] ?? r.operazione,
              celle: [etichette[r.operazione] ?? r.operazione, r.media >= 2000 ? <strong key="m" className="font-semibold text-destructive">Lenta · {ms(r.media)}</strong> : ms(r.media),
                r.secondi.toLocaleString("it-IT") + " s", r.chiamate.toLocaleString("it-IT"), ms(r.picco)],
            }))}
          />
          {letture.length > PRIME && <div className="border-t px-4 py-2 sm:px-5"><Button type="button" variant="ghost" size="sm" onClick={() => mostraTutte(!tutte)}>{tutte ? "Mostra meno" : "Mostra tutte (" + letture.length + ")"}</Button></div>}
        </>}
      </section>
    </>}
  </div>;
}
