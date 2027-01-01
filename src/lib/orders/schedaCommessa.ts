// src/lib/orders/schedaCommessa.ts
//
// La scheda commessa arriva in una lettura sola (RPC scheda_commessa): qui ogni
// pezzo va nella memoria dell'app sotto la chiave del componente che lo usa,
// con la stessa forma che il componente si costruirebbe da solo. Così i
// componenti lo trovano pronto, e dopo una modifica rileggono solo il loro pezzo.
import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { pesoMediaValido } from "@/lib/orders/avanzamentoCommessa";

type Riga = Record<string, unknown>;

export interface SchedaCommessa {
  stati: Riga[];
  fasi: { status: string; percentuale: number | null }[];
  storia: Riga[];
  allegati: Riga[];
  prossima_attivita: Riga | null;
  commessa: (Riga & { percentuale_avanzamento: number | null }) | null;
  impostazioni_fasi: { peso_media: unknown; modello_fasi_predefinito: string | null; controlli_avvio: unknown } | null;
  fatture_collegate: { id: string; importo_associato: number | null; fattura_id: string; company_id: string }[];
  fatture_dirette: (Riga & { id: string })[];
  fatture_da_collegamento: (Riga & { id: string })[];
  varianti: Riga[];
  rate: Riga[];
  materiali: Riga[];
  accessi: Riga[];
  manodopera_presente: boolean;
  ticket: Riga[] | null;
  rapportini_da_approvare: number;
  correzioni_da_approvare: number;
  bolle_da_verificare: number;
  fasi_ufficio: Riga[];
  documenti_cliente: Riga[] | null;
  economia: {
    canonica: Riga | null;
    mezzi: Riga | null;
    dipendenti: Riga[];
    squadre: Riga[];
    venditori: Riga[];
    errori: Riga[];
  } | null;
}

export interface AvanzamentoFasi { total: number; done: number; inCorso: number; avgPct: number | null }

/** Fasi fatte, in corso e media: completata = stato «completata» o percentuale al 100. */
export function faseCompletata(fase: { status: string | null; percentuale: number | null }) {
  return fase.status === "completata" || Number(fase.percentuale) >= 100;
}

export function avanzamentoFasi(rows: { status: string; percentuale: number | null }[]): AvanzamentoFasi {
  // Una fase completata senza percentuale vale 100.
  const pctDi = (p: { status: string; percentuale: number | null }) =>
    faseCompletata(p) ? 100 : Math.min(100, Math.max(0, Number(p.percentuale) || 0));
  return {
    total: rows.length,
    done: rows.filter(faseCompletata).length,
    inCorso: rows.filter((p) => !faseCompletata(p) && (p.status === "in_corso" || Number(p.percentuale) > 0)).length,
    avgPct: rows.length > 0 ? rows.reduce((s, p) => s + pctDi(p), 0) / rows.length : null,
  };
}

/** Le fatture della commessa come le unisce useFattureByOrdine: una per id, con la quota della commessa. */
export function fattureDellaCommessa(scheda: Pick<SchedaCommessa, "fatture_collegate" | "fatture_dirette" | "fatture_da_collegamento">) {
  const quota = new Map<string, number | null>();
  for (const j of scheda.fatture_collegate) {
    if (j.importo_associato != null) quota.set(j.fattura_id, Number(j.importo_associato));
  }
  const tutte = new Map<string, Riga & { id: string; importo_associato: number | null }>();
  const conQuota = (f: Riga & { id: string }) => ({ ...f, importo_associato: quota.get(f.id) ?? null });
  for (const f of scheda.fatture_da_collegamento) tutte.set(f.id, conQuota(f));
  for (const f of scheda.fatture_dirette) tutte.set(f.id, conQuota(f));
  return Array.from(tutte.values());
}


/** Mette ogni pezzo della scheda sotto la chiave del componente che lo legge. */
export function seminaSchedaCommessa(qc: QueryClient, scheda: SchedaCommessa, { id, companyId, ambitoEconomico }: { id: string; companyId: string; ambitoEconomico?: string }) {
  const ambito = ambitoEconomico ? [ambitoEconomico] : [];
  const metti = (chiave: readonly unknown[], valore: unknown) => qc.setQueryData(chiave, valore);

  metti(queryKeys.orders.statuses(companyId), scheda.stati);
  metti(["order-phases-progress", id], avanzamentoFasi(scheda.fasi));
  metti(["order-status-history", id], scheda.storia);
  metti(["order-attachments", id], scheda.allegati);
  metti(["order-next-task", id], scheda.prossima_attivita ?? null);

  if (scheda.commessa) {
    const { percentuale_avanzamento, ...collegamento } = scheda.commessa;
    metti(["order-contract-link", companyId, id], collegamento);
    metti(["order-avanzamento", id], percentuale_avanzamento == null ? null : Number(percentuale_avanzamento));
  }

  const imp = scheda.impostazioni_fasi;
  metti(["peso-media-fasi", companyId], pesoMediaValido(imp?.peso_media));
  // La scheda non contiene tipi_lavoro e misure_regola. Non deve sostituire
  // la configurazione completa con una proiezione parziale.

  // Il riepilogo RPC non include incassi, storni e importate: non è la stessa
  // proiezione della vista Fatture e Incassi. La lettura completa usa la propria cache.
  metti(["ordini-variazione", id, companyId], scheda.varianti);
  metti(queryKeys.orders.installments(id), scheda.rate);
  // Solo le rate ripartite richiedono rate_fattura_quote. Una proiezione
  // incompleta o una nuova ripartizione non deve riusare i vecchi importi.
  const chiaveQuote = [...queryKeys.orders.installments(id), "quote-v1"];
  if (scheda.rate.every(r => r.documento_quota_lorda === null && "fattura" in r)) {
    metti(chiaveQuote, scheda.rate);
  } else {
    void qc.invalidateQueries({ queryKey: chiaveQuote, exact: true });
  }
  metti(["order-items", id], scheda.materiali);
  metti(["order-campo-assignments", id], scheda.accessi);
  metti(["order-workforce-presence", id], scheda.manodopera_presente);
  metti(["campo-rapportini-ordine", id, "da-approvare"], scheda.rapportini_da_approvare);
  metti(["campo-da-approvare-conteggi", id], { correzioni: scheda.correzioni_da_approvare, bolle: scheda.bolle_da_verificare });
  metti(["commessa-fasi-ufficio", id, "riepilogo"], scheda.fasi_ufficio);

  // Sopra le mille righe il pannello Assistenza avvisa che l'elenco è incompleto: lo lascia leggere a lui.
  // Lo stesso se la lettura unica non porta ancora il motivo per cui l'intervento è gratuito.
  if (scheda.ticket && scheda.ticket.length < 1000 && scheda.ticket.every((t) => "motivo_gratuito" in t)) metti(["order-tickets", id, companyId], scheda.ticket);
  if (scheda.documenti_cliente) metti(["documenti-cliente-commessa", id], scheda.documenti_cliente);

  const e = scheda.economia;
  if (e) {
    metti(["order-economics-canonical", id, ...ambito], e.canonica ?? null);
    metti(["order-economics-vehicles", id, ...ambito], e.mezzi ?? null);
    // La scheda compatta non distingue un assegnato a zero ore da ore senza tariffa.
    // In caso di dubbio lasciamo leggere commessa_costo_personale_aggregato.
    if (e.dipendenti.every(r => typeof r.unpriced === "boolean" || Number(r.total_cost) > 0)) {
      metti(["oes-employees", id, ...ambito], e.dipendenti);
    }
    metti(["oes-external-teams", id, ...ambito], e.squadre);
    metti(["oes-salespeople", id, ...ambito], e.venditori);
    metti(["oes-errors", id, ...ambito], e.errori);
  }
}
