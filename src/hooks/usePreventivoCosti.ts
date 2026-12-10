import { moltiplicatoreProgressivo, importoProgressivo, voceProgressivaInclusa, riepilogoProgressivo, type ProgressioneVoce } from "@/lib/preventivi/progressioneVoce";
import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { aliquotaComune, aliquotaValida, costoArticolo, costoTariffa, unitaTariffa } from "@/lib/listino/costoTariffa";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { calcolaQuoteIva, type QuoteIvaMista } from "@/lib/orders/ivaMista";

// ─── Interfaces ───────────────────────────────────────────────────────────────

export interface ArticlePro {
  id: string;
  name: string;
  description?: string | null;
  sku?: string | null;
  marca?: string | null;
  unit_price?: number | null;
  prezzo_vendita: number;
  prezzo_acquisto_netto: number;
  unit_of_measure?: string | null;
  vat_rate?: number | null;
  categoria_id?: string | null;
  immagine_url?: string | null;
  modalita_prezzo: "pz" | "mq" | "misura_libera" | "griglia";
  ha_montaggio?: boolean | null;
  montaggio_tipo?: string | null;
  montaggio_tariffa_id?: string | null;
}

export interface TariffaPro {
  id: string;
  nome: string;
  vertical_associato?: string | null;
  codice?: string | null;
  descrizione?: string | null;
  fonte?: string | null;
  custom_field_values?: unknown;
  attivo?: boolean | null;
  attiva?: boolean | null;
  tipo: "posa" | "trasporto" | "smaltimento" | "nolo" | "tiro_piano" | string;
  prezzo_vendita: number;
  /** Legacy: era la colonna prezzo_costo. FASE 6: valore uguale a costo_interno. */
  prezzo_costo: number;
  /** FASE 6: nuovo costo interno (posatore, attrezzatura). Se assente, leggi prezzo_costo. */
  costo_interno?: number | null;
  /** Varianti costo (Sprint B): terzo posto del costo, dopo costo_interno e prezzo_costo. */
  costo_default?: number | null;
  /** Legacy UM. */
  unita: string;
  /** FASE 6: UM canonica di fatturazione (pz/mq/ml/mc/kg/gg/h/a_corpo/km/piano). */
  unita_fatturazione?: string | null;
  // tiro_piano fields (DB columns)
  piano_base?: number | null;
  prezzo_piano_aggiuntivo?: number | null;
}

export interface PreventivoImpostazioni {
  id?: string;
  company_id?: string;
  overhead_percentuale?: number | null;
  margine_minimo_percentuale?: number | null;
  // Nome reale DB: margine_target_default (non margine_target_percentuale).
  margine_target_default?: number | null;
  soglia_margine_visibile?: number | null;
  aggiungi_posa_automatica?: boolean;
  chiedi_smaltimento?: boolean;
  chiedi_piano_installazione?: boolean;
  chiedi_trasporto?: boolean;
  pdf_mostra_prezzi_per_riga?: boolean;
  pdf_mostra_solo_totale?: boolean;
  pdf_mostra_sconti?: boolean;
  pdf_mostra_immagini?: boolean;
  pdf_includi_schede_tecniche?: boolean;
  firma_digitale_abilitata?: boolean;
}

// ─── Pure functions ───────────────────────────────────────────────────────────

/**
 * Arrotondamento sicuro a 2 decimali senza errori floating-point.
 * Usa Math.round(v * 100) / 100 invece di toFixed per evitare drift cumulativi.
 */
export function round2(v: number): number {
  // PostgreSQL numeric arrotonda i mezzi centesimi lontano dallo zero.
  const absolute = Math.abs(v);
  return Math.sign(v) * Math.round((absolute + Number.EPSILON * Math.max(1, absolute)) * 100) / 100;
}

export function calcolaMargine(
  pv: number,
  pa: number,
  overhead_pct: number
): { margine_euro: number; margine_percentuale: number } {
  if (pv <= 0) return { margine_euro: 0, margine_percentuale: 0 };
  const overhead = pa * (overhead_pct / 100);
  const costo_totale = pa + overhead;
  const margine_euro = pv - costo_totale;
  const margine_percentuale = (margine_euro / pv) * 100;
  return { margine_euro, margine_percentuale };
}

export function semaforo(
  pct: number,
  soglia_min = 15,
  target = 25
): "red" | "yellow" | "green" {
  if (pct < soglia_min) return "red";
  if (pct < target) return "yellow";
  return "green";
}

// ─── Righe di sconto, IVA delle voci nuove, costi mancanti (05/10/2026) ──────

/** Righe che non sono né prodotti né servizi: non hanno un costo e non dettano l'IVA. */
export const RIGHE_SENZA_COSTO = new Set(["nota", "subtotale", "sconto"]);

/**
 * L'importo di una riga «Sconto» va sempre in meno: si salva col prezzo
 * NEGATIVO. Il database fa i totali sommando le righe (line_total) e il PDF le
 * stampa come sono, così schermo, database e PDF dicono lo stesso numero.
 * Prima il 100 scritto in una riga di sconto si AGGIUNGEVA al totale, con l'IVA.
 */
export function prezzoRigaSconto(valore: number): number {
  const assoluto = Math.abs(Number(valore));
  // Mai «-0»: in pagina diventerebbe «-0,00 €».
  return Number.isFinite(assoluto) && assoluto > 0 ? -assoluto : 0;
}

/**
 * La riga «Sconto» col prezzo in negativo, senza sconto di riga (uno sconto
 * sullo sconto non vuol dire niente) e senza costo; le altre restano com'erano.
 */
export function normalizzaRigaSconto<
  T extends { item_category?: string | null; unit_price: number; discount_percent?: number | null; prezzo_acquisto?: number | null },
>(riga: T): T {
  if (riga.item_category !== "sconto") return riga;
  return { ...riga, unit_price: prezzoRigaSconto(riga.unit_price), discount_percent: 0, prezzo_acquisto: 0 };
}

/**
 * Un numero di riga leggibile: NaN, Infinity e valori mancanti valgono 0. Il
 * database li riceverebbe come null, e una riga con quantità o prezzo null non
 * ha line_total e non entra nei totali: la stessa cosa. Prima una sola riga
 * rotta faceva diventare NaN il totale di tutto il preventivo.
 */
function numeroOZero(v: unknown): number {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
}

type RigaDaNormalizzare = {
  progressione_dati?: ProgressioneVoce | null;
  quantity?: number | null;
  unit_price?: number | null;
  discount_percent?: number | null;
  vat_rate?: number | null;
};

/**
 * La riga come il database la salva (06/10/2026). Le colonne di quote_items
 * hanno una scala fissa — quantity numeric(10,2), unit_price numeric(12,2),
 * discount_percent e vat_rate numeric(5,2) — e il database arrotonda a quella
 * scala (il mezzo lontano da zero) PRIMA di calcolare line_total e i totali.
 * La pagina invece teneva i numeri come arrivavano (0,333 pezzi, 122,265 € al
 * pezzo da m² × prezzo): il totale a video non era quello salvato, e il
 * salvataggio finiva in errore «i totali restituiti dal server differiscono
 * dall'anteprima» dopo aver già scritto righe e testata.
 * Un'aliquota mancante o rotta vale 22, come COALESCE nel database.
 */
export function normalizzaRigaPerDatabase<T extends RigaDaNormalizzare>(riga: T): T & {
  quantity: number; unit_price: number; discount_percent: number; vat_rate: number;
} {
  const aliquota = riga.vat_rate == null || !Number.isFinite(Number(riga.vat_rate)) ? 22 : round2(Number(riga.vat_rate));
  return {
    ...riga,
    quantity: riga.progressione_dati && riga.quantity==null ? null : round2(numeroOZero(riga.quantity)),
    unit_price: riga.progressione_dati && riga.unit_price==null ? null : round2(numeroOZero(riga.unit_price)),
    discount_percent: round2(numeroOZero(riga.discount_percent)),
    vat_rate: aliquota,
  };
}

type RigaImporto = RigaDaNormalizzare & { item_category?: string | null; is_optional?: boolean | null };

/**
 * L'importo di una riga come lo calcola il database (line_total): prodotto
 * delle quantità e prezzi arrotondati alla scala delle colonne, meno lo sconto
 * di riga, arrotondato al centesimo. La riga «Sconto» vale sempre in meno.
 * Mai NaN e mai «-0»: in pagina diventerebbe «-0,00 €».
 */
export function importoRiga(voce: RigaImporto): number | null {
  if(voce.progressione_dati) return importoProgressivo({quantita:voce.quantity,prezzo:voce.unit_price,scontoPct:voce.discount_percent,progressione:voce.progressione_dati});
  const riga = normalizzaRigaPerDatabase(normalizzaRigaSconto({ ...voce, unit_price: numeroOZero(voce.unit_price) }));
  const importo = round2(riga.quantity * riga.unit_price * (1 - riga.discount_percent / 100));
  return importo === 0 ? 0 : importo;
}

/**
 * Il «Subtotale» sopra la riga `fine`: le righe prima, senza le opzionali (non
 * sono nel totale), né le note né gli altri subtotali. Le righe «Sconto» sì.
 * Lo stesso conto del PDF e dell'anteprima: a video il subtotale sommava anche
 * le opzionali, e il PDF no.
 */
export function subtotaleFinoA(righe: ReadonlyArray<RigaImporto>, fine: number): number {
  let somma = 0;
  for (const r of righe.slice(0, Math.max(0, fine))) {
    if (r.is_optional === true || ["nota", "subtotale"].includes(String(r.item_category ?? "prodotto"))) continue;
    somma += importoRiga(r);
  }
  return round2(somma);
}

type RigaConIva = { item_category?: string | null; vat_rate?: number | null };

function aliquotaOppureNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** L'aliquota più usata tra le righe (a parità vince la prima incontrata); null se nessuna ne ha una valida. */
export function aliquotaPiuUsata(righe: RigaConIva[]): number | null {
  const conteggio = new Map<number, number>();
  for (const r of righe) {
    const aliquota = aliquotaOppureNull(r.vat_rate);
    if (aliquota !== null) conteggio.set(aliquota, (conteggio.get(aliquota) ?? 0) + 1);
  }
  let scelta: number | null = null;
  let max = 0;
  for (const [aliquota, n] of conteggio) if (n > max) { max = n; scelta = aliquota; }
  return scelta;
}

/**
 * IVA di una voce nuova che non dipende da un prodotto preciso (tariffa dal
 * listino, trasporto, nolo, riga libera, sconto), in quest'ordine:
 *  1. l'aliquota più usata tra i PRODOTTI del preventivo;
 *  2. senza prodotti, quella più usata tra le altre voci (posa, trasporto…);
 *  3. preventivo vuoto: l'aliquota scelta col prezzo scritto a mano, se c'è;
 *  4. 22%.
 * Una voce LEGATA a un prodotto (posa automatica, smaltimento) prende invece
 * l'IVA di quel prodotto: prima contava solo la maggioranza delle righe, e a
 * preventivo vuoto la posa di un serramento al 10% nasceva al 22%.
 */
export function ivaVoceNuova(righe: RigaConIva[], ivaPreventivo?: number | null): number {
  const voci = righe.filter((r) => !RIGHE_SENZA_COSTO.has(String(r.item_category ?? "prodotto")));
  return (
    aliquotaPiuUsata(voci.filter((r) => (r.item_category ?? "prodotto") === "prodotto")) ??
    aliquotaPiuUsata(voci) ??
    aliquotaOppureNull(ivaPreventivo) ??
    22
  );
}

export function calcolaTotaliPreventivo(
  items: Array<{
    id?: string;
    progressione_dati?: ProgressioneVoce | null;
    quantity: number | null;
    unit_price: number | null;
    discount_percent: number;
    vat_rate: number;
    prezzo_acquisto?: number;
    is_optional?: boolean;
    item_category?: string;
  }>,
  overhead_pct: number,
  /** Sconto globale sul preventivo (%) — usato per calcolare il margine reale */
  discount_global_pct = 0,
  /**
   * Prezzo pieno scritto a mano, IVA esclusa: prende il posto della somma
   * delle righe (chi usa il builder per il documento ma non carica i prezzi).
   * Sconto globale e IVA lavorano sopra come sempre. Null/0 = somma righe.
   */
  prezzo_manuale?: number | null,
  /**
   * Aliquota IVA usata SOLO col prezzo scritto a mano: qui l'IVA è per riga
   * (aliquote miste), e con le righe a 0€ non c'è niente da ripartire.
   */
  prezzo_manuale_iva_pct?: number | null,
  /**
   * IVA mista scritta a mano SOLO col prezzo a mano: le due quote (10% e 22%)
   * che ripartiscono il prezzo. Stesso modello della commessa (ivaMista.ts). Se
   * presente e valida, prende il posto di `prezzo_manuale_iva_pct`: l'IVA esce
   * ripartita su due aliquote invece che una sola.
   */
  prezzo_manuale_iva_mista?: QuoteIvaMista | null
): {
  subtotale: number;
  subtotale_netto: number;
  iva_breakdown: Record<string, number>;
  totale: number;
  costo_totale: number;
  overhead_totale: number;
  /**
   * Margine sul netto. Vale solo con `costi_completi`: altrimenti le righe
   * senza costo contano zero e il margine esce gonfiato (fino al 100%).
   */
  margine_totale_pct: number;
  /** Somma delle righe, sempre calcolata (anche col prezzo scritto a mano attivo). */
  somma_voci: number;
  /** true se il prezzo scritto a mano è attivo e ha preso il posto della somma delle righe. */
  prezzo_manuale: boolean;
  /** Prodotti e servizi venduti senza un costo d'acquisto (05/10/2026). */
  righe_senza_costo: number;
  /** Ogni prodotto o servizio venduto ha un costo: solo allora il margine è un numero vero. */
  costi_completi: boolean;
  progressivo: ReturnType<typeof riepilogoProgressivo>;
} {
  // Skip optional items from totals
  const activeItems = items.filter((i) => !i.is_optional && voceProgressivaInclusa(i.progressione_dati));

  // Sconto globale: un valore rotto (NaN, vuoto) è «nessuno sconto», come nel database.
  const scontoGlobale = numeroOZero(discount_global_pct);

  // Il prezzo scritto a mano si salva su quotes.prezzo_manuale numeric(12,2): al
  // centesimo, e uno che arrotonda a zero non è un prezzo (il vincolo > 0 lo rifiuterebbe).
  const manuale = round2(numeroOZero(prezzo_manuale));
  const prezzoManualeAttivo = manuale > 0;

  let sommaVociRaw = 0;
  let costo_totale = 0;
  let righeVendute = 0;
  let righe_senza_costo = 0;
  // Somma degli importi di riga per aliquota: l'IVA si calcola su questa somma, come
  // fa do_recalculate_quote_totals (SUM(line_total) per aliquota).
  const baseIvaPerAliquota: Record<string, number> = {};

  for (const voce of activeItems) {
    // Una riga «Sconto» vale sempre in meno, anche se arriva col segno sbagliato
    // (bozze vecchie): è la stessa correzione che si fa prima di salvarla. Poi la
    // riga si porta alla scala delle colonne del database (normalizzaRigaPerDatabase).
    const it = normalizzaRigaPerDatabase(normalizzaRigaSconto(voce));
    // line_total nel database è numeric(..., 2): sommare le righe già arrotondate.
    const imponibile = importoRiga(it) ?? 0;
    sommaVociRaw += imponibile;

    const vatKey = String(it.vat_rate);
    baseIvaPerAliquota[vatKey] = (baseIvaPerAliquota[vatKey] || 0) + imponibile;

    const pa = numeroOZero(it.prezzo_acquisto) * (moltiplicatoreProgressivo(it.quantity,it.progressione_dati?.basePrezzo) ?? 0);
    costo_totale += pa;

    // Prodotti e servizi venduti senza costo: il margine non si può dire. Col
    // prezzo scritto a mano le voci stanno a 0 € ma restano vendute (come nel
    // preventivatore serramenti).
    if (!RIGHE_SENZA_COSTO.has(String(it.item_category ?? "prodotto")) && (imponibile > 0 || prezzoManualeAttivo)) {
      righeVendute += 1;
      if (!(Number(it.prezzo_acquisto) > 0)) righe_senza_costo += 1;
    }
  }

  const somma_voci = round2(sommaVociRaw);
  const subtotale = prezzoManualeAttivo ? manuale : sommaVociRaw;

  // subtotale_netto = ricavo reale dopo sconto globale preventivo
  const subtotale_netto = round2(subtotale * (1 - scontoGlobale / 100));

  const overhead_totale = round2(costo_totale * (overhead_pct / 100));
  const vatFactor = 1 - scontoGlobale / 100;
  let iva_breakdown_netto: Record<string, number>;
  if (prezzoManualeAttivo) {
    // IVA mista a mano (10% e 22%): le due quote del prezzo scritto a mano
    // (stesso modello della commessa). L'imponibile per aliquota viene dalle
    // quote nette; l'IVA si arrotonda per aliquota e lo sconto globale la
    // scala come nel ramo delle righe. Se le quote non sono valide (vuote o
    // somma = 0) si ricade sull'aliquota unica.
    const mista = prezzo_manuale_iva_mista ? calcolaQuoteIva(prezzo_manuale_iva_mista) : null;
    if (mista && !mista.error) {
      iva_breakdown_netto = {};
      for (const row of mista.rows) {
        if (round2(row.net) <= 0) continue; // aliquota non usata: niente riga
        iva_breakdown_netto[String(row.rate)] = round2(row.net * row.rate / 100 * vatFactor);
      }
    } else {
      // Un'unica aliquota esplicita sul netto: con le righe a 0€ non c'è niente
      // da ripartire per aliquota come nel ramo sotto. L'aliquota si salva su
      // quotes.prezzo_manuale_iva_pct numeric(5,2): a due decimali.
      const ivaPct = round2(numeroOZero(prezzo_manuale_iva_pct));
      iva_breakdown_netto = { [String(ivaPct)]: round2(subtotale_netto * ivaPct / 100) };
    }
  } else {
    // IVA PER ALIQUOTA arrotondata al centesimo, POI sommata (standard fiscale
    // italiano: l'imposta si calcola e arrotonda per singola aliquota). Il
    // totale IVA è così ESATTO e coincide con la somma delle righe mostrate nel
    // PDF/UI. Il vecchio round-of-sum (Σ raw, poi un solo arrotondamento)
    // divergeva di ±1 cent sui preventivi multi-aliquota → footing rotto.
    iva_breakdown_netto = {};
    for (const [k, base] of Object.entries(baseIvaPerAliquota)) {
      // ROUND(SUM(line_total) * aliquota / 100 * (1 - sconto / 100), 2), nello stesso ordine del database.
      iva_breakdown_netto[k] = round2(round2(base) * Number(k) / 100 * vatFactor);
    }
  }
  const vatAmount = round2(
    Object.values(iva_breakdown_netto).reduce((s, v) => s + v, 0)
  );
  const totale = round2(subtotale_netto + vatAmount);

  // Il margine è calcolato sul ricavo netto effettivo (post-sconto globale);
  // i costi sono sempre quelli reali delle righe, anche a prezzo scritto a
  // mano — così il margine resta un numero vero e non "100% perché è gratis".
  const margine_totale_pct =
    subtotale_netto > 0
      ? round2(((subtotale_netto - costo_totale - overhead_totale) / subtotale_netto) * 100)
      : 0;

  const progressivo=riepilogoProgressivo(activeItems.filter(r=>!RIGHE_SENZA_COSTO.has(r.item_category??"prodotto")).map((r,i)=>({id:r.id??String(i),quantita:r.quantity,prezzo:r.unit_price,costoUnitario:r.prezzo_acquisto,scontoPct:r.discount_percent,progressione:r.progressione_dati})),scontoGlobale);
  return {
    progressivo,
    subtotale: round2(subtotale),
    subtotale_netto,
    iva_breakdown: iva_breakdown_netto,
    totale,
    costo_totale: round2(costo_totale),
    overhead_totale,
    margine_totale_pct,
    somma_voci,
    prezzo_manuale: prezzoManualeAttivo,
    righe_senza_costo,
    costi_completi: progressivo.margineCompleto && (righeVendute > 0 && righe_senza_costo === 0 && costo_totale > 0 || activeItems.some(r=>r.progressione_dati?.costo?.stato==="confermato") && progressivo.vociCostoAperto===0),
  };
}

// ─── Margine Lordo Atteso (Serramentisti FASE 11) ─────────────────────────────

export interface MargineAttesoInput {
  quantity: number;
  unit_price: number;
  discount_percent: number;
  prezzo_acquisto?: number;
  is_optional?: boolean;
  item_category?: string;
}

export interface MargineAttesoBreakdown {
  /** Ricavo netto al netto di sconto globale (IVA esclusa) */
  ricavo_netto: number;
  /** Costo acquisto prodotti (item_category='prodotto') */
  costo_materiali: number;
  /** Costo posa/manodopera (item_category='posa') */
  costo_manodopera: number;
  /** Costo altri servizi (trasporto, smaltimento, nolo) */
  costo_altri: number;
  /** Somma costi diretti: materiali + manodopera + altri */
  costo_totale: number;
  /** Overhead azienda (costo_totale × overhead_pct/100) */
  overhead_euro: number;
  /** Provvigione commerciale (ricavo_netto × commission_pct/100) */
  provvigione_euro: number;
  /** Margine lordo prima di overhead/provvigione: ricavo - costo_totale */
  margine_lordo_euro: number;
  /** % margine lordo su ricavo */
  margine_lordo_pct: number;
  /** Margine atteso finale = lordo - overhead - provvigione */
  margine_atteso_euro: number;
  /** % margine atteso su ricavo */
  margine_atteso_pct: number;
}

/**
 * Preventivatore Serramentisti FASE 11 — Margine Lordo Atteso.
 *
 * Funzione pura: dato un preventivo (items + overhead + sconto globale +
 * eventuale provvigione commerciale), restituisce il breakdown di margine
 * atteso come PROIEZIONE (prima ancora di emettere l'ordine / incassare).
 *
 * Differenze rispetto a calcolaTotaliPreventivo:
 *  - Separa il costo in 3 categorie (materiali / manodopera / altri servizi)
 *    per rendere evidente dove va il denaro.
 *  - Introduce la provvigione commerciale come voce a se stante (neutrale se 0).
 *  - NON calcola l'IVA: per il venditore è passthrough, non entra nel margine.
 *
 * Le categorie escluse dal conteggio sono:
 *  - 'nota' / 'subtotale' / 'sconto' → righe decorative, zero impact
 *  - items con is_optional=true → opzionali, non nel totale
 */
export function calcolaMargineAtteso(
  items: MargineAttesoInput[],
  overhead_pct: number,
  discount_global_pct = 0,
  commission_pct = 0,
): MargineAttesoBreakdown {
  const ZERO: MargineAttesoBreakdown = {
    ricavo_netto: 0,
    costo_materiali: 0,
    costo_manodopera: 0,
    costo_altri: 0,
    costo_totale: 0,
    overhead_euro: 0,
    provvigione_euro: 0,
    margine_lordo_euro: 0,
    margine_lordo_pct: 0,
    margine_atteso_euro: 0,
    margine_atteso_pct: 0,
  };

  const SKIP = new Set(["nota", "subtotale", "sconto"]);
  const activeItems = items.filter(
    (i) => !i.is_optional && !SKIP.has(i.item_category ?? ""),
  );
  if (activeItems.length === 0) return ZERO;

  // Sanitize global discount to [0, 100)
  const gd = Math.max(0, Math.min(100, discount_global_pct || 0));
  const discountFactor = 1 - gd / 100;

  let ricavo = 0;
  let costo_materiali = 0;
  let costo_manodopera = 0;
  let costo_altri = 0;

  for (const it of activeItems) {
    const localDiscount = Math.max(0, Math.min(100, it.discount_percent || 0));
    const imponibile =
      (it.quantity || 0) * (it.unit_price || 0) * (1 - localDiscount / 100);
    ricavo += imponibile;

    const costoRiga = (it.prezzo_acquisto ?? 0) * (it.quantity || 0);
    const cat = it.item_category ?? "prodotto";
    if (cat === "prodotto") costo_materiali += costoRiga;
    else if (cat === "posa") costo_manodopera += costoRiga;
    else costo_altri += costoRiga; // trasporto/smaltimento/nolo/altro
  }

  const ricavo_netto = round2(ricavo * discountFactor);
  costo_materiali = round2(costo_materiali);
  costo_manodopera = round2(costo_manodopera);
  costo_altri = round2(costo_altri);
  const costo_totale = round2(costo_materiali + costo_manodopera + costo_altri);

  // Sanitize overhead/commission to non-negative
  const oh = Math.max(0, overhead_pct || 0);
  const cp = Math.max(0, commission_pct || 0);

  const overhead_euro = round2(costo_totale * (oh / 100));
  const provvigione_euro = round2(ricavo_netto * (cp / 100));

  const margine_lordo_euro = round2(ricavo_netto - costo_totale);
  const margine_lordo_pct =
    ricavo_netto > 0 ? round2((margine_lordo_euro / ricavo_netto) * 100) : 0;

  const margine_atteso_euro = round2(
    ricavo_netto - costo_totale - overhead_euro - provvigione_euro,
  );
  const margine_atteso_pct =
    ricavo_netto > 0 ? round2((margine_atteso_euro / ricavo_netto) * 100) : 0;

  return {
    ricavo_netto,
    costo_materiali,
    costo_manodopera,
    costo_altri,
    costo_totale,
    overhead_euro,
    provvigione_euro,
    margine_lordo_euro,
    margine_lordo_pct,
    margine_atteso_euro,
    margine_atteso_pct,
  };
}

// ─── IMP09: Sconti quantità ───────────────────────────────────────────────────

/**
 * Calcola lo sconto quantità applicabile a un prodotto dato la quantità e la lista di regole.
 * Restituisce la percentuale di sconto da applicare (0 se nessuna regola applicabile).
 */
export function calcolaScontoQuantita(
  prodottoId: string | undefined,
  quantita: number,
  regole: Array<{ prodotto_id: string | null; da_quantita: number; sconto_pct: number; attivo: boolean }>
): number {
  if (!regole || regole.length === 0) return 0;

  // Filtra regole applicabili: specifiche per questo prodotto O globali (prodotto_id null)
  const applicable = regole.filter(
    (r) => r.attivo && r.da_quantita <= quantita && (r.prodotto_id === prodottoId || r.prodotto_id === null)
  );
  if (applicable.length === 0) return 0;

  // Priorità: regola specifica per prodotto > regola globale
  // Tra le specifiche/globali: prende quella con da_quantita più alta (scala migliore)
  const specific = applicable.filter((r) => r.prodotto_id === prodottoId);
  const toUse = specific.length > 0 ? specific : applicable;

  return Math.max(...toUse.map((r) => r.sconto_pct));
}

export function useScontiQuantita(companyId: string | undefined) {
  return useQuery({
    queryKey: ["sconti-quantita", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase
        .from("sconti_quantita")
        .select("*")
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .order("da_quantita");
      return (data ?? []) as Array<{
        id: string;
        company_id: string;
        prodotto_id: string | null;
        da_quantita: number;
        sconto_pct: number;
        descrizione: string | null;
        attivo: boolean;
        created_at: string;
      }>;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── IMP09: Bundle prodotti ───────────────────────────────────────────────────

/**
 * Espande un bundle in righe di preventivo (QuoteItemPro).
 * Applica lo sconto bundle a ogni voce.
 */
export function espondiBundle(
  bundle: { id: string; nome: string; sconto_bundle_pct: number },
  voci: Array<{
    prodotto_id?: string | null;
    tariffa_id?: string | null;
    quantita: number;
    sort_order: number;
    article_templates?: { name: string; unit_price?: number | null; prezzo_vendita?: number; prezzo_acquisto_netto?: number | null; standard_cost?: number | null; unit_of_measure?: string | null; vat_rate?: number | null } | null;
    tariffe_aziendali?: { nome: string; prezzo_vendita?: number; prezzo_costo?: number | null; costo_interno?: number | null; costo_default?: number | null; unita?: string | null; unita_fatturazione?: string | null } | null;
  }>,
  // Parametro residuale: attualmente non impatta il calcolo del bundle (l'overhead
  // viene riapplicato dai totali del preventivo). Mantenuto nella signature per
  // retrocompatibilità con i caller esistenti.
  _overhead_pct: number
): import("@/types/quoteItem").QuoteItemPro[] {
  // IVA, unità e costo come in ApplyBundleDialog (05/10/2026; prima 22 fisso,
  // unità legacy, solo prezzo_costo): ogni articolo la sua aliquota; le
  // tariffe sciolte quella degli articoli del bundle se è una sola, altrimenti
  // 22 — fra due aliquote diverse scegliere sarebbe inventare (aliquotaComune).
  const aliquotaArticoli = aliquotaComune(
    voci.filter((v) => !!v.prodotto_id && !!v.article_templates).map((v) => v.article_templates?.vat_rate),
  );
  return voci.map((voce, idx) => {
    const isArt = !!voce.prodotto_id && !!voce.article_templates;
    const name = isArt
      ? (voce.article_templates?.name ?? "Prodotto")
      : (voce.tariffe_aziendali?.nome ?? "Servizio");
    const unitPrice = isArt
      ? (voce.article_templates?.prezzo_vendita ?? voce.article_templates?.unit_price ?? 0)
      : (voce.tariffe_aziendali?.prezzo_vendita ?? 0);
    // Costo con la regola unica: prezzo_acquisto_netto poi standard_cost per
    // gli articoli, costo_interno/prezzo_costo/costo_default per le tariffe.
    const prezzoAcquisto = isArt
      ? costoArticolo(voce.article_templates)
      : (costoTariffa(voce.tariffe_aziendali) ?? 0);
    const uom = isArt
      ? (voce.article_templates?.unit_of_measure ?? "pz")
      : unitaTariffa(voce.tariffe_aziendali, "servizio");
    const vatRate = isArt ? aliquotaValida(voce.article_templates?.vat_rate) : aliquotaArticoli;

    return {
      id: `bundle-${bundle.id}-${idx}`,
      name,
      description: `Bundle: ${bundle.nome}`,
      quantity: voce.quantita,
      unit_price: unitPrice,
      unit_of_measure: uom,
      discount_percent: bundle.sconto_bundle_pct,
      vat_rate: vatRate,
      prezzo_acquisto: prezzoAcquisto,
      item_category: isArt ? "prodotto" : "posa",
      item_type: isArt ? "product" : "service",
      is_optional: false,
      mostra_nel_pdf: true,
      sort_order: voce.sort_order ?? idx,
    } as import("@/types/quoteItem").QuoteItemPro;
  });
}

export interface BundleConVoci {
  id: string;
  company_id: string;
  nome: string;
  descrizione: string | null;
  sconto_bundle_pct: number;
  attivo: boolean;
  created_at: string;
  bundle_voci: Array<{
    id: string;
    bundle_id: string;
    prodotto_id: string | null;
    tariffa_id: string | null;
    quantita: number;
    sort_order: number;
    article_templates: {
      name: string;
      unit_price?: number | null;
      prezzo_vendita?: number;
      prezzo_acquisto_netto?: number | null;
      standard_cost?: number | null;
      unit_of_measure?: string | null;
      vat_rate?: number | null;
    } | null;
    tariffe_aziendali: {
      nome: string;
      prezzo_vendita?: number;
      prezzo_costo?: number | null;
      costo_interno?: number | null;
      costo_default?: number | null;
      unita?: string | null;
      unita_fatturazione?: string | null;
    } | null;
  }>;
}

export function useBundleProdotti(companyId: string | undefined) {
  return useQuery({
    queryKey: ["bundle-prodotti", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase
        .from("bundle_prodotti")
        .select(
          "*, bundle_voci(*, article_templates(name, unit_price, prezzo_vendita, prezzo_acquisto_netto, standard_cost, unit_of_measure, vat_rate), tariffe_aziendali(nome, prezzo_vendita, prezzo_costo, costo_interno, costo_default, unita, unita_fatturazione))"
        )
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .order("nome");
      return (data ?? []) as unknown as BundleConVoci[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function usePreventivoCosti(companyId: string | undefined) {
  // Load impostazioni
  const { data: impostazioniRaw } = useQuery({
    queryKey: ["preventivo-impostazioni", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase
        .from("preventivo_impostazioni")
        .select("*")
        .eq("company_id", companyId!)
        .maybeSingle();
      return (data as unknown as PreventivoImpostazioni) ?? ({} as PreventivoImpostazioni);
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  // Garantisce che impostazioni non sia mai null/undefined (evita crash
  // sui consumers che accedono a campi senza optional chaining).
  const impostazioni: PreventivoImpostazioni = impostazioniRaw ?? ({} as PreventivoImpostazioni);

  // Load tariffe
  const { data: tariffe = [] as TariffaPro[] } = useQuery({
    queryKey: ["tariffe-aziendali", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const data = await loadCatalogPages<{id: string} & Record<string, unknown>>((from, to) => supabase
        .from("tariffe_aziendali")
        .select("*")
        .eq("company_id", companyId!)
        .order("nome").order("id").range(from, to));
      return data.map((d: Record<string, unknown>) => {
        // Costo con la regola unica (costoTariffa, 05/10/2026): costo_interno,
        // prezzo_costo, costo_default, vince il primo maggiore di zero. Prima
        // `costo_interno ?? prezzo_costo`: lo 0 di default di costo_interno
        // nascondeva il costo vero (135 tariffe su 336 al 05/10). Lo portano
        // entrambe le colonne, così chi legge `costo_interno ?? prezzo_costo`
        // (configuratori, dialog del listino) trova lo stesso numero.
        const costo = costoTariffa({
          costo_interno: d.costo_interno as number | null,
          prezzo_costo: d.prezzo_costo as number | null,
          costo_default: d.costo_default as number | null,
        });
        // Unità con la regola unica (unitaTariffa): un «pz» di default smentito
        // dalla legacy `unita` non vale (35 tariffe al 05/10, p.es. una posa al
        // mq che risultava a pezzo). Vale per i conti e per chi la legge dopo.
        const unitaFatturazione = d.unita_fatturazione as string | null;
        const unitaLegacy = d.unita as string | null;
        return {
          ...d,
          prezzo_costo: costo ?? 0,
          costo_interno: costo,
          prezzo_vendita: (d.prezzo_vendita as number | null) ?? 0,
          unita_fatturazione: unitaFatturazione || unitaLegacy
            ? unitaTariffa({ unita_fatturazione: unitaFatturazione, unita: unitaLegacy })
            : null,
        };
      }) as TariffaPro[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Load articoli (prodotti P02)
  const { data: articoli = [] as ArticlePro[] } = useQuery({
    queryKey: ["article-templates-pro", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("article_templates")
        .select(
          "id, name, description, unit_price, standard_cost, unit_of_measure, vat_rate, sku, marca, immagine_url, categoria_id, modalita_prezzo, prezzo_vendita, prezzo_acquisto_netto, ha_montaggio, montaggio_tipo, montaggio_tariffa_id"
        )
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .order("name");
      if (error) throw error;
      if (!data) return [] as ArticlePro[];
      return data.map((d) => ({
        ...d,
        prezzo_vendita: d.prezzo_vendita ?? d.unit_price ?? 0,
        // Stessa regola delle tariffe: anche prezzo_acquisto_netto ha DEFAULT 0
        // e da solo nasconderebbe standard_cost (costoArticolo).
        prezzo_acquisto_netto: costoArticolo(d),
        modalita_prezzo: (d.modalita_prezzo ?? "pz") as ArticlePro["modalita_prezzo"],
      })) as ArticlePro[];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Load categorie
  const { data: categorie = [] } = useQuery({
    queryKey: ["listino-categorie", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data } = await supabase
        .from("listino_categorie")
        .select("*")
        .eq("company_id", companyId!)
        .order("nome");
      return data ?? [];
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // P2-9: funzioni di pricing memoizzate via useCallback per garantire
  // identità di riferimento stabile. Così i useEffect nei componenti
  // consumer (es. QuickAddItem in QuoteBuilder) possono includerle nelle
  // deps senza triggerare re-run spuri ad ogni render del parent —
  // rimuovendo il bisogno di `// eslint-disable-next-line
  // react-hooks/exhaustive-deps`.
  //
  // `supabase` è un singleton importato modulo-level: dep array vuoto è safe.
  const trovaPrezzoGriglia = useCallback(async (
    prodotto_id: string,
    x: number,
    y: number
  ): Promise<{ prezzo_vendita: number; prezzo_acquisto_netto: number; trovato: boolean }> => {
    // Schema reale: `prezzo_acquisto` (senza _netto). Mappiamo al dominio.
    const { data, error } = await supabase
      .from("listino_griglia")
      .select("prezzo_vendita,prezzo_acquisto,valore_x,valore_y")
      .eq("prodotto_id", prodotto_id);
    if (error) {
      console.error("[trovaPrezzoGriglia] errore caricamento griglia:", error);
      return { prezzo_vendita: 0, prezzo_acquisto_netto: 0, trovato: false };
    }

    interface GrigliaRow {
      prezzo_vendita: number;
      prezzo_acquisto: number | null;
      valore_x: number;
      valore_y: number;
    }

    if (!data || data.length === 0) {
      return { prezzo_vendita: 0, prezzo_acquisto_netto: 0, trovato: false };
    }

    const rows = data as GrigliaRow[];

    // Exact match first
    const exact = rows.find(
      (r) => r.valore_x === x && r.valore_y === y
    );
    if (exact) {
      return {
        prezzo_vendita: exact.prezzo_vendita,
        prezzo_acquisto_netto: exact.prezzo_acquisto ?? 0,
        trovato: true,
      };
    }

    // Nearest neighbor by Manhattan distance
    let nearest = rows[0];
    let minDist = Infinity;
    for (const r of rows) {
      const dist = Math.abs(r.valore_x - x) + Math.abs(r.valore_y - y);
      if (dist < minDist) {
        minDist = dist;
        nearest = r;
      }
    }

    return {
      prezzo_vendita: nearest.prezzo_vendita,
      prezzo_acquisto_netto: nearest.prezzo_acquisto ?? 0,
      trovato: false,
    };
  }, []);

  // P2-9: calcolaPrezzoProdotto memoizzata. Deps: trovaPrezzoGriglia (già
  // stabile via useCallback). Niente altre dipendenze variabili.
  const calcolaPrezzoProdotto = useCallback(async (
    prodotto: ArticlePro,
    qty: number,
    x?: number,
    y?: number
  ): Promise<{ prezzo_vendita: number; prezzo_acquisto: number; trovato_in_griglia?: boolean }> => {
    const modalita = prodotto.modalita_prezzo ?? "pz";

    if (modalita === "pz" || modalita === "misura_libera") {
      return {
        prezzo_vendita: (prodotto.prezzo_vendita ?? 0) * qty,
        prezzo_acquisto: (prodotto.prezzo_acquisto_netto ?? 0) * qty,
      };
    }

    if (modalita === "mq") {
      // x and y in mm → convert to m
      const lx = x != null ? x / 1000 : 1;
      const ly = y != null ? y / 1000 : 1;
      const mq = lx * ly;
      return {
        prezzo_vendita: (prodotto.prezzo_vendita ?? 0) * mq * qty,
        prezzo_acquisto: (prodotto.prezzo_acquisto_netto ?? 0) * mq * qty,
      };
    }

    if (modalita === "griglia") {
      const { prezzo_vendita, prezzo_acquisto_netto, trovato } =
        await trovaPrezzoGriglia(prodotto.id, x ?? 0, y ?? 0);
      return {
        prezzo_vendita: prezzo_vendita * qty,
        prezzo_acquisto: prezzo_acquisto_netto * qty,
        trovato_in_griglia: trovato,
      };
    }

    // fallback
    return {
      prezzo_vendita: (prodotto.prezzo_vendita ?? 0) * qty,
      prezzo_acquisto: (prodotto.prezzo_acquisto_netto ?? 0) * qty,
    };
  }, [trovaPrezzoGriglia]);

  // calcolaTariffaAutomatica
  // FASE 6.4: supporta le 10 UM canoniche di unita_fatturazione.
  //  - 'a_corpo'   → prezzo fisso totale, qty sempre 1
  //  - 'piano'     → sovrapprezzo a scaglioni (anche fuori dal tipo tiro_piano)
  //  - 'km','gg','h','mq','ml','mc','kg','pz' → prezzo × qty (qty già in UM corretta)
  // Al km la quantità sono i km (05/10/2026): la riga nasce con la distanza
  // del cantiere (quantitaInizialeTariffa). Prima il conto era prezzo ×
  // distanza a quantità 1, e senza distanza la riga andava a 0 €.
  const calcolaTariffaAutomatica = (
    tariffa: TariffaPro,
    qty: number,
    piano?: number,
  ): { prezzo_vendita: number; prezzo_acquisto: number } => {
    // Unità e costo con la regola unica (05/10/2026): con `unita_fatturazione ??
    // unita` una tariffa al km rimasta col «pz» di default si contava a pezzo.
    const um = unitaTariffa(tariffa).toLowerCase();
    const costoUnit = costoTariffa(tariffa) ?? 0;
    const pvUnit = tariffa.prezzo_vendita ?? 0;

    // tiro_piano legacy: prezzo base + extra per piano sopra soglia
    if (tariffa.tipo === "tiro_piano" && piano != null) {
      const sogliaPiano = tariffa.piano_base ?? 1;
      const extra =
        piano >= sogliaPiano
          ? (tariffa.prezzo_piano_aggiuntivo ?? 0) * (piano - sogliaPiano + 1)
          : 0;
      const prezzoUnit = pvUnit + extra;
      return {
        prezzo_vendita: prezzoUnit * qty,
        prezzo_acquisto: costoUnit * qty,
      };
    }

    // a_corpo / fisso: importo fisso totale, ignora qty
    if (um === "a_corpo" || um === "fisso") {
      return { prezzo_vendita: pvUnit, prezzo_acquisto: costoUnit };
    }

    // piano (generico, non tiro_piano): moltiplica per il numero di piani
    if (um === "piano") {
      const n = piano ?? qty ?? 0;
      return { prezzo_vendita: pvUnit * n, prezzo_acquisto: costoUnit * n };
    }

    // Default: pz, mq, ml, mc, kg, gg, h, km → × qty
    return {
      prezzo_vendita: pvUnit * qty,
      prezzo_acquisto: costoUnit * qty,
    };
  };

  return {
    impostazioni,
    tariffe,
    articoli,
    categorie,
    trovaPrezzoGriglia,
    calcolaPrezzoProdotto,
    calcolaTariffaAutomatica,
  };
}
