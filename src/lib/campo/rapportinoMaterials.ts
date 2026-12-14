import { faseDiAppartenenza } from "./rapportinoFasi";
import {
  componiValoriRiga, leggiValori, mancantiRiga, sorgenteDellaRiga, unitaAmmesse, UNITA_MATERIALE_STANDARD,
  type CampoModulo, type ConfigMateriali, type SorgenteMateriale, type ValoreCampo,
} from "../../../supabase/functions/_shared/moduliCantiere";

export interface RapportinoMaterialDraft {
  nome: string;
  quantita: number;
  unita?: string;
  /** La fase scelta dall'operaio per questo materiale (vedi rapportinoFasi.ts). */
  faseId?: string;
  /** Explicit identity only; a report does not create another warehouse withdrawal. */
  stockItemId?: string;
  article_family_id?: string;
  provenienza?: string;
  fornitore?: string;
  orderItemId?: string | null;
  /** I campi propri di livello `riga_materiale`, per chiave: nel modulo sono valori grezzi. */
  campi?: Record<string, unknown>;
  /** Quelli che questa persona non compila più (campo archiviato): restano com'erano sulla riga. */
  campiPrecedenti?: ValoreCampo[];
}

export const rapportinoStockSelectionKey = (stockId: string) => `libero_stock_${stockId}`;

export { sorgenteDellaRiga };

export function restoreRapportinoMaterials(materials: { nome: string; quantita: number; unita?: string; order_item_id?: string; stock_item_id?: string; fase_id?: string; article_family_id?: string; provenienza?: string; fornitore?: string; campi?: unknown }[]): Record<string, RapportinoMaterialDraft> {
  const selection: Record<string, RapportinoMaterialDraft> = {};
  materials.forEach((m, i) => {
    const base = m.stock_item_id ? rapportinoStockSelectionKey(m.stock_item_id) : m.order_item_id ?? `libero_${i}`;
    const key = base in selection ? `${base}:material:${i}` : base;
    selection[key] = { nome: m.nome, quantita: Number(m.quantita), unita: m.unita,
      orderItemId: m.order_item_id ?? null,
      ...(m.article_family_id ? { article_family_id: m.article_family_id } : {}),
      ...(m.provenienza ? { provenienza: m.provenienza } : {}),
      ...(m.fornitore ? { fornitore: m.fornitore } : {}),
      ...(m.stock_item_id ? { stockItemId: m.stock_item_id } : {}),
      ...(m.fase_id ? { faseId: m.fase_id } : {}),
      ...(() => {
        const valori = leggiValori(m.campi);
        return valori.length ? { campi: Object.fromEntries(valori.map(v => [v.chiave, v.valore])), campiPrecedenti: valori } : {};
      })() };
  });
  return selection;
}

export interface RapportinoArticle {
  id: string;
  name: string;
  categoria?: string | null;
  stock_item_id?: string | null;
  /** Delivery-backed choices may have no unique bill-of-quantities parent. */
  order_item_id?: string | null;
  /** Quanto ne prevede il computo (`order_items.quantity`): è l'obiettivo accanto a cui leggere il dichiarato. */
  quantity?: number | null;
  /** L'unità del computo, che può differire da quella del catalogo. */
  unita_misura?: string | null;
  template?: { unit_of_measure: string | null; category: string | null } | null;
}

/** Classify explicit metadata only: a name is not proof of a stock item/service. */
export function rapportinoArticleKind(article: RapportinoArticle): "material" | "service" | "unknown" {
  const category = (article.categoria?.trim() || article.template?.category?.trim() || "").toLowerCase();
  if (["manodopera", "servizio", "servizi", "prestazione", "prestazioni", "lavorazione", "lavorazioni", "subappalto", "subappalti", "noleggio", "noleggi", "trasporto", "trasporti"].includes(category)) return "service";
  if (["materiale", "materiali", "magazzino", "consumabili", "attrezzature"].includes(category) || article.stock_item_id) return "material";
  return "unknown";
}

export function rapportinoMaterialUnit(raw?: string | null): string {
  const unit = raw?.trim() || "";
  return ({ mq: "m²", m2: "m²", mc: "m³", m3: "m³", pezzi: "pz", pezzo: "pz", litri: "l", litro: "l" } as Record<string, string>)[unit.toLowerCase()] ?? unit;
}

/** Le unità dell'elenco fisso, più quella già scritta sulla riga. Senza configurazione è quello che si vede oggi. */
export function rapportinoUnitOptions(unit?: string): string[] {
  return Array.from(new Set([...UNITA_MATERIALE_STANDARD, ...(unit ? [unit] : [])]));
}

/** Le unità che l'azienda ammette, più quella già scritta sulla riga (un modello cambiato non svuota un rapportino). */
export function unitaDelModulo(config: ConfigMateriali | undefined, unit?: string): string[] {
  return unitaAmmesse(config, unit);
}

/** Le sorgenti ammesse dal modulo: senza configurazione tutte e tre. */
export function sorgentiAmmesse(config: ConfigMateriali | undefined): readonly SorgenteMateriale[] {
  return config?.sorgenti.length ? config.sorgenti : ["computo", "magazzino", "libero"];
}

export const sorgenteAmmessa = (config: ConfigMateriali | undefined, s: SorgenteMateriale) => sorgentiAmmesse(config).includes(s);

/** Perché una riga di materiale non si può ancora mandare. `etichetta` solo per un campo proprio. */
export interface MancanzaMateriale {
  motivo: "quantita" | "fase" | "unita" | "unita_non_ammessa" | "campo";
  nome: string;
  etichetta?: string;
}

/**
 * Cosa manca alle righe di materiale perché il rapportino si possa mandare: la quantità e la fase quando l'azienda le
 * pretende, l'unità (sempre, come oggi) e che sia fra quelle ammesse, i campi propri obbligatori della riga.
 * Vuoto = si può mandare.
 *
 * Torna motivi, non frasi: il telefono li scrive nella lingua dell'operaio, l'ufficio in italiano.
 * `fasiDichiarate` vuoto significa «questo rapportino non ha fasi»: la fase non si pretende.
 */
export function mancantiMateriali(
  selection: Record<string, RapportinoMaterialDraft>,
  config: ConfigMateriali | undefined,
  campi: CampoModulo[] = [],
  fasiDichiarate: string[] = [],
): MancanzaMateriale[] {
  const out: MancanzaMateriale[] = [];
  // L'elenco chiuso vale solo se l'azienda l'ha dichiarato: senza configurazione il telefono PROPONE le unità di
  // sempre ma accetta quella dell'articolo (anche «ml», «a corpo»), ed è così che si lavora oggi.
  const ammesse = config?.unita.length ? config.unita : null;
  for (const [key, m] of Object.entries(selection)) {
    const nome = m.nome || key;
    if (config?.quantita_obbligatoria && !(Number.isFinite(m.quantita) && m.quantita > 0)) out.push({ motivo: "quantita", nome });
    if (config?.fase_obbligatoria && fasiDichiarate.length > 0 && !faseDiAppartenenza(m.faseId, fasiDichiarate)) out.push({ motivo: "fase", nome });
    // Senza elenco dichiarato non si pretende nessuna unità: oggi l'ufficio salva anche l'articolo che non ne ha.
    const unita = rapportinoMaterialUnit(m.unita);
    if (ammesse && !ammesse.includes(unita)) out.push({ motivo: unita ? "unita_non_ammessa" : "unita", nome });
    for (const etichetta of mancantiRiga(campi, m.campi ?? {})) out.push({ motivo: "campo", nome, etichetta });
  }
  return out;
}

/** Le stesse mancanze in italiano: la finestra dell'ufficio non traduce. */
export function mancanzaMaterialeInItaliano(m: MancanzaMateriale): string {
  switch (m.motivo) {
    case "quantita": return `la quantità di «${m.nome}»`;
    case "fase": return `la fase di «${m.nome}»`;
    case "unita": return `l'unità di «${m.nome}»`;
    case "unita_non_ammessa": return `un'unità ammessa per «${m.nome}»`;
    default: return `${m.etichetta} di «${m.nome}»`;
  }
}

/**
 * Keep the order article reference in the existing JSON payload; no stock movement.
 * Con `fasiDichiarate` ogni materiale porta anche la fase a cui appartiene (`fase_id`), se ce n'è una.
 * Con `campi` (livello `riga_materiale`) ogni riga porta i suoi valori in `campi`, con etichetta e tipo dentro.
 */
export function buildRapportinoMaterials(selection: Record<string, RapportinoMaterialDraft>, fasiDichiarate: string[] = [], campi: CampoModulo[] = []) {
  return Object.entries(selection).map(([key, material]) => {
    if (!Number.isFinite(material.quantita) || material.quantita <= 0) {
      throw new Error(`Indica una quantità maggiore di zero per ${material.nome}`);
    }
    const unita = rapportinoMaterialUnit(material.unita);
    if (!unita) throw new Error(`Scegli l'unità di misura per ${material.nome}`);
    const fase = faseDiAppartenenza(material.faseId, fasiDichiarate);
    const valori = componiValoriRiga(campi, material.campi ?? {}, material.campiPrecedenti ?? []);
    const orderItemId = material.orderItemId === undefined ? (!key.startsWith('libero_') ? key : null) : material.orderItemId;
    return {
      nome: material.nome,
      quantita: material.quantita,
      unita,
      da_furgone: false,
      ...(material.article_family_id ? { article_family_id: material.article_family_id } : {}),
      ...(material.provenienza ? { provenienza: material.provenienza } : {}),
      ...(material.fornitore ? { fornitore: material.fornitore } : {}),
      ...(orderItemId ? { order_item_id: orderItemId } : {}),
      ...(material.stockItemId ? { stock_item_id: material.stockItemId } : {}),
      ...(fase ? { fase_id: fase } : {}),
      ...(valori.length ? { campi: valori } : {}),
    };
  });
}
