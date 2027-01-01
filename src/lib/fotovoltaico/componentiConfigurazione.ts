/**
 * I componenti del preventivo fotovoltaico, dalla configurazione del wizard.
 *
 * Sono le righe che la Fase 5 scrive in `fv_componenti_progetto` (e che il calcolo
 * finanziario somma per il prezzo): una voce sola col prezzo del kit chiavi in mano,
 * oppure pannello, inverter e accumulo dal listino più i prodotti extra.
 *
 * Funzione PURA, una sola: la usano il salvataggio della Fase 5 e l'anteprima a
 * destra, così le righe che vede chi prepara il preventivo sono quelle che finiscono
 * nel database e nel PDF.
 */
import type { FvCategoriaComponente } from "./tipi";

/** Una riga di `fv_componenti_progetto` (senza l'id del progetto, che lo aggiunge chi salva). */
export interface RigaComponenteFv {
  articolo_id: string | null;
  categoria: FvCategoriaComponente;
  descrizione: string;
  marca: string | null;
  modello: string | null;
  quantita: number;
  unita_misura: string;
  prezzo_unitario_netto: number;
  prezzo_unitario_vendita: number;
  margine_pct: number | null;
  potenza_unitaria_w: number | null;
  potenza_unitaria_kw: number | null;
  capacita_kwh: number | null;
  garanzia_anni: number | null;
  ordinamento: number;
}

/** Gli articoli del listino FV, come li restituisce `useArticoliFv`. */
export type ArticoloFv = Record<string, unknown>;

/** Quello che chi compila ha scritto su un prodotto del listino, solo per questo preventivo. */
export interface DettaglioComponenteFv {
  /** Quanti pezzi. Solo inverter e batteria: i pannelli hanno `numero_pannelli_scelti`. */
  quantita?: number;
  /** Prezzo di vendita unitario al posto di quello del listino. */
  prezzo?: number;
  /** Potenza del pannello, quando nel listino manca. */
  watt?: number;
  /** Capacità di una batteria, quando nel listino manca. */
  kwh?: number;
}
export type DettagliComponentiFv = Record<string, DettaglioComponenteFv>;

/** I campi del wizard che decidono i componenti (`WizardData` li ha tutti). */
export interface ConfigurazioneComponentiFv {
  kit_bundle_id: string | null;
  kit_nome: string | null;
  kit_prezzo: number | null;
  potenza_kwp: number;
  con_accumulo: boolean;
  capacita_accumulo_kwh: number;
  numero_pannelli_scelti: number;
  pannello_id: string | null;
  inverter_id: string | null;
  accumulo_id: string | null;
  /** Quantità, prezzo e dati tecnici scritti sul preventivo, per id dell'articolo: cambiando modello non si trascinano. */
  dettagli_componenti?: DettagliComponentiFv;
  prodotti_extra: Array<{
    descrizione: string;
    quantita: number;
    prezzo_vendita: number;
    unita_misura?: string;
    prezzo_acquisto: number | null;
  }>;
}

export interface ListinoComponentiFv {
  pannelli: ArticoloFv[];
  inverter: ArticoloFv[];
  accumuli: ArticoloFv[];
}

/** Euro per kWh di un accumulo scelto solo per capacità, senza modello dal listino. */
export const EURO_PER_KWH_ACCUMULO_GENERICO = 800;

/** Potenza di un pannello senza dati nel listino: chi compila lo vede scritto e la corregge. */
export const WATT_PANNELLO_SENZA_DATI = 540;

const positivo = (v: unknown): number | null => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/**
 * L'articolo del listino con quello che è stato scritto sul preventivo: prezzo, potenza o capacità mancanti.
 * `prezzo_listino` tiene il prezzo di partenza. Si può ripassare sullo stesso articolo senza cambiare niente.
 */
export function completaArticoloFv(a: ArticoloFv, dettagli?: DettagliComponentiFv): ArticoloFv {
  const d = dettagli?.[String(a.id)];
  // Alcuni pannelli del listino hanno la potenza solo in kW (0,43 invece di 430 W).
  const watt = positivo(a.potenza_w) ?? (a.categoria_fv === "pannello" && positivo(a.potenza_kw) ? Math.round(Number(a.potenza_kw) * 1000) : null) ?? positivo(d?.watt);
  const kwh = positivo(a.capacita_kwh) ?? positivo(d?.kwh);
  const prezzo = positivo(d?.prezzo);
  if (!d && watt === positivo(a.potenza_w)) return a;
  return {
    ...a,
    ...(watt ? { potenza_w: watt } : {}),
    ...(kwh ? { capacita_kwh: kwh } : {}),
    ...(prezzo ? { prezzo_vendita: prezzo, prezzo_listino: "prezzo_listino" in a ? a.prezzo_listino : a.prezzo_vendita } : {}),
  };
}

/** Quanti inverter o quante batterie di quel modello: uno, se non è scritto altro. */
export function quantitaComponenteFv(dettagli: DettagliComponentiFv | undefined, id: string | null): number {
  const n = Math.trunc(Number(id ? dettagli?.[id]?.quantita : 1));
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** La capacità dell'impianto: quella di una batteria per quante sono. Zero se il listino non la dice. */
export function capacitaBatterieFv(articolo: ArticoloFv | undefined, dettagli?: DettagliComponentiFv): number {
  if (!articolo) return 0;
  const unita = positivo(completaArticoloFv(articolo, dettagli).capacita_kwh) ?? 0;
  return Math.round(unita * quantitaComponenteFv(dettagli, String(articolo.id)) * 100) / 100;
}

/** Tiene solo i valori sensati (bozza del browser, dati di altre versioni). */
export function leggiDettagliComponenti(value: unknown): DettagliComponentiFv {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const letti: DettagliComponentiFv = {};
  for (const [id, r] of Object.entries(value as Record<string, unknown>)) {
    if (typeof r !== "object" || r === null) continue;
    const riga: DettaglioComponenteFv = {};
    for (const k of ["quantita", "prezzo", "watt", "kwh"] as const) {
      const n = positivo((r as Record<string, unknown>)[k]);
      if (n) riga[k] = n;
    }
    if (Object.keys(riga).length) letti[id] = riga;
  }
  return letti;
}

const margine = (vendita: number, netto: number): number | null =>
  vendita > 0 && netto > 0 ? (vendita - netto) / vendita : null;

export function righeComponentiFv(data: ConfigurazioneComponentiFv, listino: ListinoComponentiFv): RigaComponenteFv[] {
  const comp: RigaComponenteFv[] = [];
  const trovaArticolo = (articoli: ArticoloFv[], id: string | null): ArticoloFv | undefined => {
    const a = id ? articoli.find((x) => x.id === id) : undefined;
    return a && completaArticoloFv(a, data.dettagli_componenti);
  };

  if (data.kit_bundle_id && data.kit_prezzo != null) {
    // Kit FV: un'unica voce col prezzo d'offerta del kit (chiavi in mano).
    // Il costo del kit non si conosce: 0 = «non disponibile». Prima si stimava
    // al 75% del prezzo e la Vista impresa mostrava un margine del 25% inventato.
    comp.push({
      articolo_id: null,
      categoria: "altro",
      descrizione: data.kit_nome ?? `Kit FV ${data.potenza_kwp} kWp`,
      marca: null, modello: null,
      quantita: 1,
      unita_misura: "kit",
      prezzo_unitario_netto: 0,
      prezzo_unitario_vendita: data.kit_prezzo,
      margine_pct: null,
      potenza_unitaria_w: null,
      potenza_unitaria_kw: data.potenza_kwp,
      capacita_kwh: data.con_accumulo ? data.capacita_accumulo_kwh : null,
      garanzia_anni: 25,
      ordinamento: 1,
    });
  } else {
    const pannello = trovaArticolo(listino.pannelli, data.pannello_id);
    if (pannello) {
      const p = pannello;
      const netto = Number(p.prezzo_acquisto) || 0; // senza costo d'acquisto: non disponibile
      const vendita = Number(p.prezzo_vendita) || 0;
      comp.push({
        articolo_id: data.pannello_id,
        categoria: "pannello",
        descrizione: (p.descrizione as string) ?? "Pannello FV",
        marca: (p.marca as string) ?? null, modello: (p.modello as string) ?? null,
        quantita: data.numero_pannelli_scelti,
        unita_misura: "pz",
        prezzo_unitario_netto: netto,
        prezzo_unitario_vendita: vendita,
        margine_pct: margine(vendita, netto),
        potenza_unitaria_w: positivo(p.potenza_w) ?? WATT_PANNELLO_SENZA_DATI,
        potenza_unitaria_kw: null,
        capacita_kwh: null,
        garanzia_anni: (p.garanzia_anni as number) ?? 25,
        ordinamento: 1,
      });
    }
    const inv = trovaArticolo(listino.inverter, data.inverter_id);
    if (inv) {
      const p = inv;
      const netto = Number(p.prezzo_acquisto) || 0; // senza costo d'acquisto: non disponibile
      const vendita = Number(p.prezzo_vendita) || 0;
      comp.push({
        articolo_id: data.inverter_id,
        categoria: "inverter",
        descrizione: (p.descrizione as string) ?? "Inverter",
        marca: (p.marca as string) ?? null, modello: (p.modello as string) ?? null,
        quantita: quantitaComponenteFv(data.dettagli_componenti, data.inverter_id),
        unita_misura: "pz",
        prezzo_unitario_netto: netto,
        prezzo_unitario_vendita: vendita,
        margine_pct: margine(vendita, netto),
        potenza_unitaria_w: null,
        potenza_unitaria_kw: (p.potenza_kw as number) ?? data.potenza_kwp,
        capacita_kwh: null,
        garanzia_anni: (p.garanzia_anni as number) ?? 10,
        ordinamento: 2,
      });
    }
    if (data.con_accumulo) {
      const acc = trovaArticolo(listino.accumuli, data.accumulo_id);
      if (acc) {
        const p = acc;
        const quanteBatterie = quantitaComponenteFv(data.dettagli_componenti, data.accumulo_id);
        const netto = Number(p.prezzo_acquisto) || 0; // senza costo d'acquisto: non disponibile
        const vendita = Number(p.prezzo_vendita) || 0;
        comp.push({
          articolo_id: data.accumulo_id,
          categoria: "accumulo",
          descrizione: (p.descrizione as string) ?? "Accumulo",
          marca: (p.marca as string) ?? null, modello: (p.modello as string) ?? null,
          quantita: quanteBatterie,
          unita_misura: "pz",
          prezzo_unitario_netto: netto,
          prezzo_unitario_vendita: vendita,
          margine_pct: margine(vendita, netto),
          potenza_unitaria_w: null,
          potenza_unitaria_kw: positivo(p.potenza_kw),
          capacita_kwh: positivo(p.capacita_kwh) ?? data.capacita_accumulo_kwh / quanteBatterie,
          garanzia_anni: (p.garanzia_anni as number) ?? 10,
          ordinamento: 3,
        });
      } else {
        comp.push({
          articolo_id: null,
          categoria: "accumulo",
          descrizione: `Accumulo ${data.capacita_accumulo_kwh} kWh`,
          marca: null, modello: null,
          quantita: 1,
          unita_misura: "pz",
          prezzo_unitario_netto: 0,
          prezzo_unitario_vendita: data.capacita_accumulo_kwh * EURO_PER_KWH_ACCUMULO_GENERICO,
          margine_pct: null,
          potenza_unitaria_w: null,
          potenza_unitaria_kw: null,
          capacita_kwh: data.capacita_accumulo_kwh,
          garanzia_anni: 10,
          ordinamento: 3,
        });
      }
    }
  }

  // Prodotti extra dal listino (caldaia, clima, colonnina, …): righe con
  // categoria='altro' nello STESSO elenco dei componenti principali, così
  // sopravvivono al flusso delete+insert e il calcolo finanziario le somma
  // insieme a tutti gli altri componenti.
  data.prodotti_extra.forEach((ex, i) => {
    if (!ex.descrizione.trim() || !(ex.quantita > 0)) return;
    const vendita = Number(ex.prezzo_vendita) || 0;
    const netto = ex.prezzo_acquisto != null && ex.prezzo_acquisto > 0 ? Number(ex.prezzo_acquisto) : 0;
    comp.push({
      articolo_id: null,
      categoria: "altro",
      descrizione: ex.descrizione.trim(),
      marca: null, modello: null,
      quantita: ex.quantita,
      unita_misura: ex.unita_misura ?? "pz",
      prezzo_unitario_netto: netto,
      prezzo_unitario_vendita: vendita,
      margine_pct: margine(vendita, netto),
      potenza_unitaria_w: null,
      potenza_unitaria_kw: null,
      capacita_kwh: null,
      garanzia_anni: null,
      ordinamento: 10 + i,
    });
  });

  return comp;
}
