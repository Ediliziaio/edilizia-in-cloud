import type { MovimentoMagazzino, RigaAcquisto } from "./economiaFasi";

export type AcquistoFase = RigaAcquisto & { id: string };
export type RigaOdaFase = AcquistoFase & { purchase_order_id: string };
export type RegistrazioneOda = {
  id: string;
  purchase_order_id: string;
  order_work_phase_id: string | null;
  amount: number;
};

// La fase di un acquisto extra può essere indicata sul costo anche se non esiste
// un articolo di contratto. Mai aggiungere la fattura alle righe già valorizzate,
// neppure per gli ordini misti, dove la quota extra non è separabile con certezza.
export function ordiniSenzaArticoli(righe: RigaOdaFase[]) {
  const ids = new Set(righe.map(r => r.purchase_order_id));
  for (const r of righe) if (r.order_item_id) ids.delete(r.purchase_order_id);
  return ids;
}

export function registrazioniPerFase(ids: ReadonlySet<string>, costi: RegistrazioneOda[]) {
  const visti = new Set<string>();
  return costi.flatMap(c => {
    if (!ids.has(c.purchase_order_id) || visti.has(c.id)) return [];
    visti.add(c.id);
    return [{ phase_id: c.order_work_phase_id, importo: Number(c.amount) }];
  });
}

export type CostoDdt = { acquisto: string; quantita: number; importo: number };

/** Una sola base di costo per acquisto. L'ordine resta il riferimento per righe incerte. */
export function acquistiPerFase(righe: AcquistoFase[], valori: CostoDdt[]): RigaAcquisto[] {
  const indice = new Map<string, CostoDdt | null>();
  for (const v of valori) indice.set(v.acquisto, indice.has(v.acquisto) ? null : v);
  return righe.map(r => {
    const v = indice.get(r.id);
    const quantity = Number(r.quantity ?? 0);
    const confermato = v && quantity > 0 && Number(v.quantita) === quantity
      && Number.isFinite(Number(v.importo)) && Number(v.importo) > 0;
    return {
      order_item_id: r.order_item_id,
      quantity,
      line_total: confermato ? Number(v.importo) : Number(r.line_total ?? 0),
    };
  });
}

const DIVISIONE = "Divisione tra le fasi:";
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Quanto togliere dal costo di una riga di contratto coperta da ordini d'acquisto quando del
 * materiale rientra. `movimenti`: solo scarichi e rientri di quella riga; `valore` e `coperta`:
 * importo e quantità ordinati. Regola gemella di private.office_order_economics_base
 * (20291231150400_ce_resi_prezzo_certo.sql): si cambiano insieme.
 *
 * - Prezzo del lotto se è certo per tutti i pezzi resi (stesso articolo e lotto, un solo prezzo,
 *   non provvisorio, reso non superiore all'uscito, riga mai divisa tra le fasi).
 * - Se i lotti usciti valgono più dell'ordine (sconto di testata) i prezzi si riducono nella stessa
 *   proporzione: rendere tutto toglie l'ordine, mai di più.
 * - Altrimenti la proporzione storica sulle quantità. Fra articoli diversi non è affidabile, perché
 *   somma pezzi non confrontabili: `daVerificare`.
 */
export function resoAcquisto(movimenti: ReadonlyArray<MovimentoMagazzino>, valore: number, coperta: number) {
  const lotti = new Map<string, { prezzo: number; certo: boolean; uscito: number; reso: number }>();
  const articoli = new Set<string>();
  let divisa = false;
  for (const m of movimenti) {
    const q = num(m.quantity);
    const prezzo = num(m.unit_cost);
    const divisione = !!m.notes?.startsWith(DIVISIONE);
    divisa ||= divisione;
    articoli.add(m.stock_item_id ?? "");
    const chiave = JSON.stringify([m.stock_item_id, m.lot_number]);
    const lotto = lotti.get(chiave) ?? { prezzo, certo: true, uscito: 0, reso: 0 };
    if (!m.stock_item_id || !m.lot_number?.trim() || m.costo_provvisorio || prezzo <= 0 || q <= 0 || prezzo !== lotto.prezzo) {
      lotto.certo = false;
    }
    if (m.movement_type === "scarico") lotto.uscito += q;
    else if (divisione) lotto.uscito -= q;
    else lotto.reso += q;
    lotti.set(chiave, lotto);
  }
  const elenco = [...lotti.values()];
  const reso = elenco.reduce((s, l) => s + l.reso, 0);
  if (reso <= 0) return { importo: 0, daVerificare: false };
  const certo = !divisa && elenco.every((l) => l.reso === 0 || (l.certo && l.reso <= l.uscito + 1e-9));
  if (valore > 0 && certo) {
    const usciti = elenco.reduce((s, l) => s + (l.certo ? l.uscito * l.prezzo : 0), 0);
    const quota = Math.round(usciti * 100) > Math.round(valore * 100) ? valore / usciti : 1;
    const resi = elenco.reduce((s, l) => s + l.reso * l.prezzo, 0);
    return { importo: Math.min(valore, resi * quota), daVerificare: false };
  }
  const uscito = elenco.reduce((s, l) => s + l.uscito, 0);
  return {
    importo: valore * Math.min(1, reso / Math.max(uscito, coperta, reso)),
    daVerificare: valore > 0 && articoli.size > 1,
  };
}
