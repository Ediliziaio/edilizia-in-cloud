/**
 * La ricerca dello Scadenzario si legge una volta sola (28/12/2026).
 *
 * `scadenzario_ricerca_documenti` ricostruisce tutto lo scadenzario e ci mette secondi: con un testo scritto la pagina la
 * lanciava per l'elenco, i riquadri, l'arretrato e la settimana, tutte insieme, e il database le interrompeva (8 s).
 * Ora le righe trovate si leggono una volta per testo e cartella; periodo, linguetta e gli altri filtri si applicano qui.
 */
import type { QueryClient } from "@tanstack/react-query";
import { withHeavyDatabaseRead } from "@/lib/limitHeavyReads";
import { queryFontiScadenzario } from "./fontiScadenzario";
import { filtroMetodo } from "./metodoScadenza";
import { oggiIso } from "./collegamentiFinanza";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

/** Quanto serve all'elenco e all'esportazione, che è il più esigente. */
const COLONNE_RICERCA = `*, suppliers(name), invoices(invoice_number, client_company_name, issue_date),
  orders(order_code, description, indirizzo_lavori, client_name, client_company),
  company_costs(name, order_id, allocations, notes, documento_riferimento),
  marketing_contacts(first_name, last_name, company_name)`;
const PAGINA = 1000;

export const chiaveRicerca = (companyId: string, cerca: string, cartella?: string | null) =>
  ["scadenzario", "ricerca", companyId, cerca, cartella ?? null] as const;

/** Tutte le righe che corrispondono al testo, condivise fra elenco, riquadri ed esportazione. */
export function leggiRicerca(client: QueryClient, companyId: string, cerca: string, cartella?: string | null): Promise<Scadenza[]> {
  const testo = cerca.trim();
  return client.fetchQuery({
    queryKey: chiaveRicerca(companyId, testo, cartella),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const righe: Scadenza[] = [];
      for (let da = 0; ; da += PAGINA) {
        const { data, error } = await withHeavyDatabaseRead(
          request => queryFontiScadenzario(companyId, { search: testo, cartella, conteggio: false })
            .select(COLONNE_RICERCA).order("id").range(da, da + PAGINA - 1).abortSignal(request),
          "Ricerca scadenze", 20_000, signal,
        );
        if (error) throw error;
        const blocco = (data ?? []) as unknown as Scadenza[];
        righe.push(...blocco);
        if (blocco.length < PAGINA) return righe;
      }
    },
  });
}

/** Le condizioni di `filtroMetodo` («payment_method.ilike.*riba*,…») lette come le legge il server. */
function corrispondeMetodo(valore: string | null, condizioni: string): boolean {
  return condizioni.split(",").some((c) => {
    const [, operatore, ...resto] = c.split(".");
    const atteso = resto.join(".");
    if (operatore === "is") return valore === null;
    if (valore === null) return false;
    if (operatore === "eq") return valore === atteso;
    const modello = atteso.split("*").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`^${modello}$`, "i").test(valore);
  });
}

const APERTI = new Set(["da_pagare", "parziale"]);

/** Gli stessi filtri di `filtraScadenzario`, sulle righe già lette; per data, senza data in fondo. */
export function filtraRigheScadenzario<R extends Scadenza>(righe: readonly R[], f: ScadenzarioFilters, oggi = oggiIso()): R[] {
  const metodo = f.metodo ? filtroMetodo(f.metodo) : null;
  const esclusi = f.escludiIds?.length ? new Set(f.escludiIds) : null;
  const costi = new Set(f.orderCostIds ?? []);
  const trovate = righe.filter((r) => {
    if (f.direction && r.direction !== f.direction) return false;
    if (f.status ? r.status !== f.status : r.status === "annullata") return false;
    if ((f.soloAperte || f.soloScadute || f.soloSenzaData) && !APERTI.has(r.status)) return false;
    const data = r.due_date;
    if (f.soloSenzaData) { if (data !== null) return false; }
    else if (f.dateFrom || f.dateTo) {
      const nelPeriodo = data !== null && (!f.dateFrom || data >= f.dateFrom) && (!f.dateTo || data <= f.dateTo);
      if (!nelPeriodo && !(f.includiSenzaData && data === null)) return false;
    }
    if (metodo && !corrispondeMetodo(r.payment_method, metodo)) return false;
    if (f.soloScadute && !(data !== null && data < oggi)) return false;
    if (esclusi?.has(r.id)) return false;
    if (f.tipo && r.tipo !== f.tipo) return false;
    const importo = r.amount === null ? null : Number(r.amount);
    if (f.importoMin != null && Number.isFinite(f.importoMin) && !(importo !== null && importo >= f.importoMin)) return false;
    if (f.importoMax != null && Number.isFinite(f.importoMax) && !(importo !== null && importo <= f.importoMax)) return false;
    if (f.soloConNote && !r.notes) return false;
    if (f.soloConDocumento && !r.invoice_id && !r.cost_id) return false;
    if (f.supplierId && r.supplier_id !== f.supplierId) return false;
    if (f.orderId && r.order_id !== f.orderId && !(r.cost_id && costi.has(r.cost_id))) return false;
    return true;
  });
  return trovate.sort((a, b) =>
    (a.due_date ?? "9999-99-99").localeCompare(b.due_date ?? "9999-99-99") || a.id.localeCompare(b.id));
}
