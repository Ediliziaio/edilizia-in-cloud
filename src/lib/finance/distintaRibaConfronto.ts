/**
 * Il confronto di una distinta: nostro, loro, scarto (01/12/2026).
 *
 * Le forme che `distinta_confronto` restituisce, e le poche regole che servono
 * all'interfaccia. L'aritmetica non è qui: la fa l'SQL. Qui c'è quello che
 * decide cosa si vede e quando il comando «chiudi la distinta» si accende —
 * cioè: quando non resta niente da decidere.
 *
 * La proposta di spezzatura la calcola questo file perché una persona la deve
 * poter cambiare prima di cliccare: gli importi si dividono in parti uguali col
 * resto sull'ultima (così la somma fa, al centesimo, la rata di partenza) e le
 * date partono dal ritiro della banca, poi di mese in mese. Sono una PROPOSTA:
 * inventare una scadenza e scriverla senza mostrarla è il difetto che su questo
 * progetto è già costato 147.424,82 € di rate senza data.
 */

export type StatoRigaConfronto = "abbinata" | "spiegata" | "da_decidere";

export type FamigliaScarto =
  | "rata_non_spezzata"
  | "metodo_sbagliato"
  | "data_spostata"
  | "ritenuta_o_bollo"
  | "sconto_o_arrotondamento"
  | "insoluto"
  | "nostra_rata_in_piu"
  | "fattura_mancante"
  // La nona, trovata provando il 10 settembre: un effetto NEGATIVO, cioè una
  // nota di credito che la banca ha scalato dentro l'addebito.
  | "nota_credito";

export type AzioneCorrezione =
  | "spezza_rata"
  | "correggi_metodo"
  | "sposta_scadenza"
  | "scrivi_netto"
  | "riapri_insoluto"
  | "accetta_senza_modifica"
  /** Non scrive niente qui: apre il flusso che le note di credito hanno già. */
  | "collega_nota_credito";

export interface LatoNostro {
  rata_id?: string | null;
  fornitore?: string | null;
  numero_fattura?: string | null;
  numero_rata?: number | null;
  scadenza?: string | null;
  importo?: number | null;
  metodo?: string | null;
  via?: string | null;
  motivo?: string | null;
  /** La rata esiste, ma non è fra quelle che questa distinta ha ritirato. */
  fuori_distinta?: boolean;
}

export interface EffettoLoro {
  effetto_id?: string | null;
  numero?: string | null;
  fornitore?: string | null;
  importo?: number | null;
  riga?: number | null;
  documento?: string | null;
  /** Nella famiglia «rata non spezzata»: gli effetti che fanno la nostra rata. */
  effetti?: Array<{ id: string; numero: string | null; fornitore: string | null; importo: number }>;
}

export interface PropostaCorrezione {
  rata_id?: string | null;
  pezzi?: number | null;
  importo_pezzo?: number | null;
  importo_rata?: number | null;
  metodo?: string | null;
  scadenza?: string | null;
  nuova_scadenza?: string | null;
  importo?: number | null;
  causale?: string | null;
  effetti?: Array<{ id: string; importo: number }>;
  /** La nostra nota di credito, nella forma che `CollegaNotaCreditoDialog` vuole. */
  nota?: {
    id: string;
    company_id: string;
    numero_fattura: string | null;
    data_fattura: string | null;
    cedente_ragione_sociale: string | null;
    totale_documento: number | string | null;
    imponibile_totale?: number | string | null;
    iva_totale?: number | string | null;
  } | null;
  stornato?: number | null;
}

export interface RigaConfronto {
  chiave: string;
  stato: StatoRigaConfronto;
  famiglia: FamigliaScarto | null;
  azione: AzioneCorrezione | null;
  /** Si chiude da sé alla chiusura della distinta: solo ritenuta/bollo e arrotondamento. */
  automatica: boolean;
  nostro: LatoNostro | null;
  loro: EffettoLoro | null;
  scarto: number;
  prova: string;
  proposta?: PropostaCorrezione | null;
}

export interface DocumentoDistinta {
  id: string;
  nome_file: string;
  genere: "distinta" | "contabile" | "insoluto";
  via_lettura: "excel" | "csv" | "pdf_testo" | "pdf_visione" | "a_mano";
  effetti: number;
  importo_totale: number;
  caricato_il: string;
}

export interface Confronto {
  strumento: "riba" | "rid" | null;
  data?: string;
  importo_banca: number;
  residuo: number;
  riconciliato: boolean;
  altri_addebiti_quel_giorno: number;
  /** Quanto risulta a noi, e quanto dicono i documenti caricati. */
  nostro: number;
  loro: number;
  scarto_banca: number;
  scarto_documenti: number;
  documenti: DocumentoDistinta[];
  da_decidere: number;
  righe: RigaConfronto[];
}

/** In centesimi, perché 0,1 + 0,2 non fa 0,3. */
const centesimi = (n: number) => Math.round(Number(n ?? 0) * 100);

export function righePerStato(c: Confronto | undefined, stato: StatoRigaConfronto): RigaConfronto[] {
  return (c?.righe ?? []).filter((r) => r.stato === stato);
}

/**
 * Perché «chiudi la distinta» è spento. `null` = si può chiudere.
 * Il confronto non sostituisce la regola della somma al centesimo: dice solo
 * che non c'è più niente di aperto. La somma la ricontrolla `distinta_abbina`,
 * dopo che le correzioni hanno cambiato le rate.
 */
export type ImpedimentoChiusura =
  | "non_e_una_distinta"
  | "gia_abbinata"
  | "nessun_documento"
  | "restano_da_decidere";

export function impedimentoChiusura(c: Confronto | undefined): ImpedimentoChiusura | null {
  if (!c || !c.strumento) return "non_e_una_distinta";
  if (centesimi(c.residuo) <= 0) return "gia_abbinata";
  if (!c.documenti?.length) return "nessun_documento";
  if ((c.da_decidere ?? 0) > 0) return "restano_da_decidere";
  return null;
}

/** Quanti scarti ha ogni famiglia, dal più caro: è il riassunto che si legge. */
export function perFamiglia(c: Confronto | undefined): Array<{
  famiglia: FamigliaScarto;
  quante: number;
  importo: number;
  daDecidere: number;
}> {
  const mappa = new Map<FamigliaScarto, { quante: number; cent: number; daDecidere: number }>();
  for (const r of c?.righe ?? []) {
    if (!r.famiglia) continue;
    const v = mappa.get(r.famiglia) ?? { quante: 0, cent: 0, daDecidere: 0 };
    v.quante += 1;
    v.cent += Math.abs(centesimi(r.scarto));
    if (r.stato === "da_decidere") v.daDecidere += 1;
    mappa.set(r.famiglia, v);
  }
  return [...mappa.entries()]
    .map(([famiglia, v]) => ({ famiglia, quante: v.quante, importo: v.cent / 100, daDecidere: v.daDecidere }))
    .sort((a, b) => b.importo - a.importo);
}

/** Il mese dopo, con il giorno tenuto dov'è possibile (31/01 → 28/02). */
export function meseDopo(iso: string, mesi: number): string {
  const [a, m, g] = iso.split("-").map((x) => Number(x));
  const base = new Date(Date.UTC(a, m - 1 + mesi, 1));
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(g, ultimo));
  return base.toISOString().slice(0, 10);
}

export interface PropostaSpezzatura {
  importi: number[];
  scadenze: string[];
}

/**
 * Come spezzare una rata: parti uguali, il resto sull'ultima, e le date di
 * mese in mese dal ritiro della banca. La somma fa sempre, al centesimo, la
 * rata di partenza — altrimenti `distinta_correggi` rifiuta, e fa bene.
 */
export function propostaSpezzatura(
  importoRata: number,
  pezzi: number,
  dataPrimo: string,
  importoPezzo?: number | null,
): PropostaSpezzatura {
  const n = Math.max(2, Math.min(24, Math.round(pezzi || 2)));
  const totale = centesimi(importoRata);
  // Se la banca ha già detto quanto vale un pezzo, si usa quello e il resto
  // finisce sull'ultima: è l'importo che il fornitore presenta davvero.
  const pezzo = importoPezzo && centesimi(importoPezzo) > 0 ? centesimi(importoPezzo) : Math.floor(totale / n);
  const importi: number[] = [];
  let residuo = totale;
  for (let i = 0; i < n - 1; i++) {
    importi.push(pezzo / 100);
    residuo -= pezzo;
  }
  importi.push(residuo / 100);
  const scadenze = importi.map((_, i) => meseDopo(dataPrimo, i));
  return { importi, scadenze };
}

/** La somma della proposta, per mostrarla accanto alla rata di partenza. */
export function sommaProposta(p: PropostaSpezzatura): number {
  return p.importi.reduce((s, x) => s + centesimi(x), 0) / 100;
}

const haLoro = (r: RigaConfronto) =>
  !!r.loro && (r.loro.importo != null || !!r.loro.effetti?.length);

/**
 * Cosa non si è incontrato: gli effetti del documento senza una nostra rata
 * («solo_loro») e le nostre rate che nessun documento cita («solo_nostre»).
 * Sono le righe a cui manca un lato, qualunque sia lo stato in cui il confronto le ha messe.
 */
export function mancanti(c: Confronto | undefined) {
  const righe = c?.righe ?? [];
  const soloLoro = righe.filter((r) => !r.nostro && haLoro(r));
  const soloNostre = righe.filter((r) => !!r.nostro && !haLoro(r));
  const somma = (rr: RigaConfronto[], lato: "nostro" | "loro") =>
    rr.reduce((a, r) => a + Math.round(Number((lato === "nostro" ? r.nostro?.importo : r.loro?.importo) ?? 0) * 100), 0) / 100;
  return {
    soloLoro,
    soloNostre,
    importoSoloLoro: somma(soloLoro, "loro"),
    importoSoloNostre: somma(soloNostre, "nostro"),
    qualcosaManca: soloLoro.length + soloNostre.length > 0,
  };
}
