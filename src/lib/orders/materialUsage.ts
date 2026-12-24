import { unitaConsumoConfrontabile } from '@/lib/distinta/consumiMateriali';

export interface MaterialMovement {
  id: string; stock_item_id: string; movement_type: string; quantity: number; unit_cost: number | null;
}
export interface MaterialReport { id: string; stato: string; materiali_usati: unknown }
/** Una bolla confermata «in cantiere»: la merce non è mai passata dal magazzino. */
export interface DirectDelivery {
  id: string; tipo: string; quantita: number; unita_misura: string | null; order_item_id: string | null;
  /** Riga dell'ordine d'acquisto: dà il prezzo. */
  purchase_order_item_id?: string | null;
  /** Come la chiama la bolla: si usa solo se la riga non ha un articolo della commessa. */
  descrizione?: string | null;
}
/** Le righe degli ordini della commessa: dicono in quale scorta è finito ogni articolo, e a che prezzo. */
export interface PurchaseLine { id: string; order_item_id: string | null; stock_item_id: string | null; quantity: number | null; line_total: number | null }
export interface MaterialSources {
  dirette?: DirectDelivery[];
  righeOrdini?: PurchaseLine[];
  /** Gli articoli della commessa: nome e unità di chi non è mai passato dal magazzino. */
  articoli?: Record<string, { name: string; unit: string | null }>;
  /** L'unità di ogni articolo di magazzino. */
  unita?: Record<string, string | null>;
}
export interface MaterialUsage {
  id: string; name: string; unit: string; delivered: number; used: number; returned: number;
  remaining: number; estimatedUsedValue: number | null; review: boolean;
}

/** Numeric DB strings are valid; booleans/arrays/hex/blank are not quantities or prices. */
function materialNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Physical quantities, not additional job costs. A withdrawal is NOT a consumption. */
/** `magazzinoDellaRiga`: articolo della commessa → prodotto di magazzino. I rapportini scritti dall'ufficio portano solo la riga. */
export function materialUsage(movements: MaterialMovement[], reports: MaterialReport[], names: Record<string, string> = {}, magazzinoDellaRiga: Record<string, string> = {}, fonti: MaterialSources = {}) {
  // Lo stesso articolo arriva in cantiere in due modi: dal fornitore o dal magazzino. È una voce sola.
  const scortaDellaRiga: Record<string, string> = { ...magazzinoDellaRiga };
  for (const r of fonti.righeOrdini ?? []) if (r.order_item_id && r.stock_item_id) scortaDellaRiga[r.order_item_id] ??= r.stock_item_id;
  const prezzoRiga = new Map((fonti.righeOrdini ?? []).map(r => [r.id, materialNumber(r.line_total) != null && Number(r.quantity) > 0 ? Number(r.line_total) / Number(r.quantity) : null]));
  const groups = new Map<string, MaterialUsage & { deliveredValue: number; priced: number; incompleteData: boolean; units: Set<string> }>();
  let unlinked = 0;
  const get = (id: string, name: string | null | undefined = names[id], unit: string | null | undefined = fonti.unita?.[id]) => {
    let g = groups.get(id);
    if (!g) {
      g = { id, name: name ?? 'Articolo non disponibile', unit: unit?.trim() || 'unità', delivered: 0, used: 0,
        returned: 0, remaining: 0, estimatedUsedValue: null, review: !name, deliveredValue: 0, priced: 0, incompleteData: false, units: new Set() };
      groups.set(id, g);
    }
    return g;
  };
  for (const m of new Map(movements.map(m => [m.id, m])).values()) {
    const g = get(m.stock_item_id);
    const qty = materialNumber(m.quantity);
    if (qty == null || qty <= 0 || !['scarico', 'carico'].includes(m.movement_type)) { g.review = true; g.incompleteData = true; continue; }
    if (m.movement_type === 'carico') { g.returned += qty; continue; }
    g.delivered += qty;
    const price = materialNumber(m.unit_cost);
    if (price != null && price >= 0) {
      g.deliveredValue += qty * price; g.priced += qty;
    } else if (m.unit_cost != null) {
      g.review = true; g.incompleteData = true;
    }
  }
  for (const c of new Map((fonti.dirette ?? []).map(c => [c.id, c])).values()) {
    if (c.tipo !== 'ingresso' && c.tipo !== 'reso') continue;
    const articolo = c.order_item_id ? fonti.articoli?.[c.order_item_id] : undefined;
    const scorta = c.order_item_id ? scortaDellaRiga[c.order_item_id] : undefined;
    const g = scorta && (names[scorta] || !articolo) ? get(scorta)
      : get(c.order_item_id ? `riga:${c.order_item_id}` : `bolla:${c.descrizione ?? ''}|${c.unita_misura ?? ''}`, articolo?.name ?? c.descrizione, articolo?.unit ?? c.unita_misura);
    const qty = materialNumber(c.quantita);
    if (qty == null || qty <= 0) { g.review = true; g.incompleteData = true; continue; }
    // Bolla in scatole, articolo in metri: la somma non vorrebbe dire niente.
    if (g.unit !== 'unità' && unitaConsumoConfrontabile(c.unita_misura || g.unit) !== unitaConsumoConfrontabile(g.unit)) { g.review = true; g.incompleteData = true; }
    // Tornata al fornitore: in cantiere non c'è più, e non è un reso al nostro magazzino.
    const segno = c.tipo === 'reso' ? -1 : 1;
    g.delivered += segno * qty;
    const price = c.purchase_order_item_id ? prezzoRiga.get(c.purchase_order_item_id) : null;
    if (price != null && price >= 0) { g.deliveredValue += segno * qty * price; g.priced += segno * qty; }
  }
  for (const r of new Map(reports.map(r => [r.id, r])).values()) {
    if (r.stato !== 'approvato') continue;
    if (!Array.isArray(r.materiali_usati)) continue;
    for (const entry of r.materiali_usati) {
      if (!entry || typeof entry !== 'object') { unlinked++; continue; }
      const m = entry as Record<string, unknown>;
      const prodotto = typeof m.stock_item_id === 'string' && m.stock_item_id
        ? m.stock_item_id
        : typeof m.order_item_id === 'string'
          ? scortaDellaRiga[m.order_item_id] ?? (groups.has(`riga:${m.order_item_id}`) ? `riga:${m.order_item_id}` : undefined) : undefined;
      if (!prodotto) { unlinked++; continue; }
      const g = get(prodotto);
      const qty = materialNumber(m.quantita);
      if (qty == null || qty <= 0) { g.review = true; g.incompleteData = true; continue; }
      g.used += qty;
      if (typeof m.unita === 'string' && m.unita.trim()) g.units.add(m.unita.trim());
    }
  }
  const rows: MaterialUsage[] = [...groups.values()].map(g => {
    const remaining = Math.round((g.delivered - g.used - g.returned) * 1e6) / 1e6;
    // Weighted historical delivery snapshots; indicative, not lot-specific accounting.
    const estimatedUsedValue = !g.incompleteData && g.delivered > 0 && g.priced === g.delivered && g.units.size <= 1 && remaining >= 0
      ? Math.round(g.deliveredValue / g.delivered * g.used * 100) / 100 : null;
    return { id: g.id, name: g.name, unit: [...g.units][0] ?? g.unit, delivered: g.delivered, used: g.used,
      returned: g.returned, remaining, estimatedUsedValue, review: g.review || remaining < 0 || g.units.size > 1 };
  });
  return { rows: rows.sort((a, b) => Number(b.review) - Number(a.review) || a.name.localeCompare(b.name)), unlinked };
}
