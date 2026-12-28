import { calcolaTotaliPreventivo } from "@/hooks/usePreventivoCosti";
import { leggiProgressione, moltiplicatoreProgressivo } from "@/lib/preventivi/progressioneVoce";
import { pagineArchivio } from "@/lib/computo/pagineArchivio";

/**
 * Il costo di un preventivo quando la testata non ce l'ha (28/12/2026). `totale_costo_interno` lo scrive solo l'editor del
 * preventivo classico: per quelli nati dal sito, da un computo o da un'importazione resta lo 0 di partenza, e analisi,
 * report e Silvio leggevano «costo zero» o «margine 100%». Qui si sommano le righe; se a una manca il costo non si
 * dice niente, invece di un margine gonfiato.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- lo usano il browser e il server, con client di tipo diverso */
type ClientDati = { from: (tabella: any) => any };

export type TestataCosti = {
  id: string;
  source?: string | null;
  subtotal?: number | string | null;
  discount_amount?: number | string | null;
  discount_percent?: number | string | null;
  prezzo_manuale?: number | string | null;
  totale_costo_interno?: number | string | null;
  totale_overhead?: number | string | null;
  margine_totale_percentuale?: number | string | null;
  margine_pct_snapshot?: number | string | null;
};

export type RigaConCosto = {
  id?: string;
  quote_id?: string;
  name?: string | null;
  description?: string | null;
  quantity: number | null;
  unit_price: number | null;
  unit_of_measure?: string | null;
  discount_percent: number | null;
  vat_rate: number | null;
  prezzo_acquisto: number | null;
  is_optional: boolean | null;
  item_category: string | null;
  progressione_dati?: unknown;
};

const COLONNE_RIGA =
  "id,quote_id,name,description,quantity,unit_price,unit_of_measure,discount_percent,vat_rate,prezzo_acquisto,is_optional,item_category,progressione_dati";
export const FONTE_COMPUTO = "modulo:computo:";
const numero = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const unDecimale = (n: number) => Math.round(n * 10) / 10;

/** Sconto e arrotondamento per aliquota (`conguagliPerAliquota`) sono righe del prezzo: un costo non l'hanno. */
export const rigaDiConguaglio = (r: { description?: string | null }) => !!r.description?.startsWith("Sulle voci con IVA ");

/** 0 in testata è il valore di partenza della colonna: vuol dire «non scritto». */
export const senzaCostoInTestata = (q: TestataCosti) => !(Number(q.totale_costo_interno) > 0);

type VoceComputo = { descrizione?: unknown; tariffa?: unknown; quantita?: unknown; detrazione?: unknown; progressione_dati?: unknown };
const nomeRiga = (testo: unknown) => (String(testo ?? "").trim().split("\n")[0] || "Lavorazione").slice(0, 500);

/**
 * Le righe di un computo inviato prima del 28/12/2026 non dicono che una voce è a corpo: la quantità dichiarata finiva
 * nella riga e il costo, che vale una volta sola, veniva moltiplicato. Lo dice la bozza: qui la quantità torna 1.
 */
export function righeACorpo<T extends { name?: string | null; quantity: number | null; unit_of_measure?: string | null }>(righe: T[], voci: unknown): T[] {
  if (!Array.isArray(voci)) return righe;
  const perNome = new Map<string, VoceComputo[]>();
  for (const v of voci as VoceComputo[]) perNome.set(nomeRiga(v?.descrizione), [...(perNome.get(nomeRiga(v?.descrizione)) ?? []), v]);
  return righe.map((r) => {
    if (r.unit_of_measure === "a corpo") return r;
    const stesse = perNome.get(nomeRiga(r.name)) ?? [];
    const aCorpo = stesse.filter((v) => leggiProgressione(v.progressione_dati)?.basePrezzo === "corpo").length;
    if (!aCorpo) return r;
    // Due voci con lo stesso nome, una a corpo e una a misura: non si sa quale sia, e un costo tirato a indovinare non si dice.
    if (aCorpo < stesse.length) return Math.abs(Number(r.quantity)) === 1 ? r : { ...r, prezzo_acquisto: null };
    return { ...r, quantity: moltiplicatoreProgressivo(r.quantity, "corpo", stesse.every((v) => v.detrazione === true)) };
  });
}

/** Costo, spese generali e margine dalle righe: `null` se a una riga venduta manca il costo. */
export function costiDelPreventivo(q: TestataCosti, righe: RigaConCosto[], speseGenerali: number) {
  const vuoto = { costo: null as number | null, overhead: null as number | null, marginePct: null as number | null };
  const modulo = !!q.source?.startsWith("modulo:");
  const voci = righe.filter((r) => !rigaDiConguaglio(r)).map((r) => ({
    ...r, item_category: r.item_category ?? undefined, is_optional: r.is_optional === true,
    discount_percent: numero(r.discount_percent) ?? 0, vat_rate: numero(r.vat_rate) ?? 22, prezzo_acquisto: numero(r.prezzo_acquisto) ?? 0,
    progressione_dati: leggiProgressione(r.progressione_dati) ?? null,
  }));
  // I preventivatori non aggiungono le spese generali dell'azienda: nel riquadro il loro margine è netto meno costo.
  const t = calcolaTotaliPreventivo(voci, modulo ? 0 : speseGenerali, numero(q.discount_percent) ?? 0, numero(q.prezzo_manuale));
  if (!t.costi_completi || !(t.costo_totale > 0)) return vuoto;
  // Un computo ancora da quantificare ha una riga a quantità zero: il suo costo non è zero, non si sa.
  if (modulo && voci.some((v) => !v.is_optional && !Number(v.quantity))) return vuoto;
  const netto = modulo && numero(q.subtotal) !== null ? numero(q.subtotal)! - (numero(q.discount_amount) ?? 0) : t.subtotale_netto;
  const costo = Math.round(t.costo_totale * 100) / 100;
  return { costo, overhead: t.overhead_totale, marginePct: netto > 0 ? unDecimale(((netto - costo - t.overhead_totale) / netto) * 100) : null };
}

const aPezzi = <T,>(elenco: T[], quanti: number) =>
  Array.from({ length: Math.ceil(elenco.length / quanti) }, (_, i) => elenco.slice(i * quanti, (i + 1) * quanti));

/**
 * Riempie costo, spese generali e margine dei preventivi che in testata non li hanno. Chi chiama lo fa solo per chi può
 * vedere costi o margini. Una lettura fallita lancia: non deve sembrare «senza costi».
 */
export async function conCostiDalleRighe<T extends TestataCosti>(db: ClientDati, azienda: string, preventivi: T[]): Promise<T[]> {
  const vuoti = preventivi.filter(senzaCostoInTestata);
  if (!vuoti.length) return preventivi;
  // Prima si guarda chi un costo ce l'ha: i preventivi importati sono centinaia e di solito non ne hanno nessuno.
  const conCosto = new Set<string>();
  for (const pezzo of aPezzi(vuoti.map((q) => q.id), 100)) {
    const righe = await pagineArchivio<{ quote_id: string }>((da, a) => db.from("quote_items").select("quote_id")
      .eq("company_id", azienda).in("quote_id", pezzo).gt("prezzo_acquisto", 0).order("id").range(da, a));
    for (const r of righe) conCosto.add(r.quote_id);
  }
  const daSommare = vuoti.filter((q) => conCosto.has(q.id));
  const righePer = new Map<string, RigaConCosto[]>();
  let speseGenerali = 0;
  if (daSommare.length) {
    const { data, error } = await db.from("preventivo_impostazioni").select("overhead_percentuale").eq("company_id", azienda).maybeSingle();
    if (error) throw error;
    speseGenerali = numero(data?.overhead_percentuale) ?? 0;
    for (const pezzo of aPezzi(daSommare.map((q) => q.id), 100)) {
      const righe = await pagineArchivio<RigaConCosto>((da, a) => db.from("quote_items").select(COLONNE_RIGA)
        .eq("company_id", azienda).in("quote_id", pezzo).order("id").range(da, a));
      for (const r of righe) righePer.set(r.quote_id!, [...(righePer.get(r.quote_id!) ?? []), r]);
    }
    for (const q of daSommare) {
      if (q.source?.startsWith(FONTE_COMPUTO)) righePer.set(q.id, await righeDelComputo(db, azienda, q.source.slice(FONTE_COMPUTO.length), righePer.get(q.id) ?? []));
    }
  }
  const nuovi = new Map(vuoti.map((q) => [q.id, costiDelPreventivo(q, righePer.get(q.id) ?? [], speseGenerali)]));
  return preventivi.map((q) => {
    const c = nuovi.get(q.id);
    return c ? { ...q, totale_costo_interno: c.costo, totale_overhead: c.overhead, margine_totale_percentuale: c.marginePct, margine_pct_snapshot: null } : q;
  });
}

/** Le righe di un computo inviato, con le voci a corpo contate una volta sola. La bozza si legge solo se serve. */
export async function righeDelComputo<T extends { name?: string | null; quantity: number | null; unit_of_measure?: string | null }>(db: ClientDati, azienda: string, bozza: string, righe: T[]): Promise<T[]> {
  if (!righe.some((r) => r.unit_of_measure !== "a corpo" && Math.abs(Number(r.quantity)) !== 1)) return righe;
  const { data, error } = await db.from("computo_preventivo_drafts").select("voci:payload->voci").eq("company_id", azienda).eq("id", bozza).maybeSingle();
  if (error) throw error;
  // Bozza cancellata, o di un collega e quindi non leggibile: se una voce è a corpo non si può sapere, e il costo si dice «non noto».
  if (!Array.isArray(data?.voci)) return righe.map((r) => (r.unit_of_measure === "a corpo" || Math.abs(Number(r.quantity)) === 1 ? r : { ...r, prezzo_acquisto: null }));
  return righeACorpo(righe, data.voci);
}
