/**
 * Il registro delle distinte Ri.Ba. (07/12/2026): logica pura, per provarla da sola.
 *
 * La domanda da cui nasce: «come fa un'azienda a vedere le Ri.Ba. che sono state
 * pagate, con i riferimenti?». Lo scadenzario dà le righe; qui la riga è
 * l'ADDEBITO DELLA BANCA, abbinato o no — perché una distinta esiste per il fatto
 * che la banca l'ha ritirata, non perché noi l'abbiamo registrata.
 *
 * Niente conti nuovi: data, importo e scarto arrivano da `distinte_registro`, che
 * a sua volta li prende dalla quadratura con la finestra di ritiro dei sette
 * giorni. Qui si decide solo come si scrive e in che ordine si guarda.
 */
import { neutralizeCsvFormula } from "@/lib/csvExport";

export type StatoDistinta = "abbinata" | "da_abbinare" | "con_scarto";

export interface RigaDistinta {
  movimento_id: string;
  data: string;
  strumento: string;
  importo_banca: number;
  riba_nostre: number;
  importo_nostro: number;
  scarto: number | null;
  scarto_pct: number | null;
  stato: StatoDistinta;
  senza_rate: boolean;
  causale: string | null;
}

export interface TotaliRegistro {
  distinte: number;
  addebitato: number;
  nostro: number;
  scarto: number;
  da_abbinare: number;
  con_scarto: number;
  senza_rate: number;
}

export interface Registro {
  permesso: boolean;
  totali: TotaliRegistro;
  righe: RigaDistinta[];
}

export interface EffettoDistinta {
  rata_id: string;
  scadenza: string | null;
  importo: number;
  stato: string;
  pagata_il: string | null;
  numero_rata: number | null;
  fornitore: string | null;
  fattura: string | null;
  data_fattura: string | null;
  commessa: string | null;
  costo: string | null;
}

export interface DocumentoDistinta {
  id: string;
  nome_file: string;
  genere: string | null;
  via_lettura: string | null;
  importo_totale: number | null;
  effetti: number;
  caricato_il: string;
  nota: string | null;
}

export interface DettaglioDistinta {
  trovata: boolean;
  motivo?: string;
  testa?: RigaDistinta;
  effetti: EffettoDistinta[];
  documenti: DocumentoDistinta[];
  correzioni: Array<{
    id: string; famiglia: string; azione: string; importo: number | null; nota: string | null;
    fatta_il: string; disfatta_il: string | null;
    /* `sul_residuo`: la decisione presa sulla differenza della distinta, senza
       una rata (07/12/2026). Serve al giro guidato per non richiedere a chi ha
       già risposto. */
    rata_id?: string | null; sul_residuo?: boolean;
    /* Chi, non solo quando (07/12/2026): `distinta_correzioni.fatta_da` c'era da
       sempre e non arrivava alla pagina. */
    fatta_da_nome?: string | null; fatta_da_email?: string | null;
    disfatta_da_nome?: string | null; disfatta_da_email?: string | null;
  }>;
}

/** Uno scarto sotto l'euro è arrotondamento, non un problema: la stessa soglia della quadratura. */
export const scartoGrave = (s: number | null | undefined) => Math.abs(Number(s ?? 0)) > 1;

/**
 * Come si chiama uno stato, e quanto pesa. L'ordine conta: è quello in cui le
 * righe chiedono attenzione, e lo usa il riepilogo in testa.
 */
export const STATI: Array<{ valore: StatoDistinta; etichetta: string; tono: "grave" | "attesa" | "quieto" }> = [
  { valore: "con_scarto", etichetta: "Non quadra", tono: "grave" },
  { valore: "da_abbinare", etichetta: "Da abbinare", tono: "attesa" },
  { valore: "abbinata", etichetta: "Abbinata", tono: "quieto" },
];

export const etichettaStato = (s: StatoDistinta) => STATI.find((x) => x.valore === s)?.etichetta ?? s;
export const tonoStato = (s: StatoDistinta) => STATI.find((x) => x.valore === s)?.tono ?? "quieto";

/**
 * La riga che va guardata per prima: una distinta che la banca ha addebitato e a
 * cui non corrisponde NIENTE. Non è «da abbinare» — è che non sappiamo cos'è.
 * Su Impresa Vulcano sono il ritiro di CAME da 14.623,73 €, il finanziamento da
 * 1.593,87 € che torna ogni mese e quello del 01/12 da 6.483,08 €.
 */
export const senzaSpiegazione = (r: RigaDistinta) => r.senza_rate && r.importo_banca > 0;

/**
 * Il tono di una riga: lo decide lo STATO, non il segno dello scarto. Un +481,67 €
 * su una distinta abbinata non è un allarme, e un -14.623,73 € a cui non
 * corrisponde niente lo è: se si colora di rosso ogni differenza, il rosso smette
 * di voler dire qualcosa e le due righe si somigliano.
 */
export function tonoRiga(r: RigaDistinta): "grave" | "attesa" | "quieto" {
  if (senzaSpiegazione(r)) return "grave";
  if (!scartoGrave(r.scarto)) return "quieto";
  return tonoStato(r.stato);
}

/** «riba» è il valore nel database; qui si scrive come lo scrive la banca. */
export const nomeStrumento = (s: string) => (s?.toLowerCase() === "rid" ? "RID" : "Ri.Ba.");

/**
 * La percentuale accanto allo scarto, all'italiana e solo quando aggiunge qualcosa:
 * su una distinta senza nessuna Ri.Ba. nostra è sempre -100 %, e ripeterlo toglie
 * spazio al numero che conta.
 */
export function percentualeScarto(r: RigaDistinta): string | null {
  if (r.scarto_pct == null || !scartoGrave(r.scarto)) return null;
  if (Math.abs(r.scarto_pct) >= 100) return null;
  const n = Math.abs(r.scarto_pct) >= 10 ? Math.round(r.scarto_pct) : Math.round(r.scarto_pct * 10) / 10;
  return `${n > 0 ? "+" : ""}${String(n).replace(".", ",")}%`;
}

/** Le voci del riepilogo in testa: solo quelle che non sono a zero. */
export function vociRiepilogo(t: TotaliRegistro | undefined): Array<{ chiave: string; testo: string; tono: "grave" | "attesa" }> {
  if (!t) return [];
  const voci: Array<{ chiave: string; testo: string; tono: "grave" | "attesa" }> = [];
  if (t.senza_rate > 0) voci.push({ chiave: "senza_rate", testo: `${t.senza_rate} senza nessuna Ri.Ba.`, tono: "grave" });
  if (t.con_scarto > 0) voci.push({ chiave: "con_scarto", testo: `${t.con_scarto} che non quadrano`, tono: "grave" });
  if (t.da_abbinare > 0) voci.push({ chiave: "da_abbinare", testo: `${t.da_abbinare} da abbinare`, tono: "attesa" });
  return voci;
}

/**
 * La somma delle righe che si vedono. Serve quando una pastiglia filtra l'elenco
 * dal browser: lasciare in fondo il totale del periodo accanto a quattro righe
 * filtrate lo fa leggere come la loro somma, e non lo è.
 */
export function sommaRighe(righe: RigaDistinta[]): { addebitato: number; nostro: number; scarto: number } {
  return righe.reduce(
    (a, r) => ({
      addebitato: a.addebitato + Number(r.importo_banca || 0),
      nostro: a.nostro + Number(r.importo_nostro || 0),
      scarto: a.scarto + Number(r.scarto ?? 0),
    }),
    { addebitato: 0, nostro: 0, scarto: 0 },
  );
}

/** I periodi pronti: il mese scorso è quello che si guarda di solito. */
export function periodi(oggi = new Date()): Array<{ chiave: string; etichetta: string; dal: string; al: string }> {
  const iso = (d: Date) => d.toLocaleDateString("en-CA");
  const primo = (anno: number, mese: number) => new Date(anno, mese, 1);
  const ultimo = (anno: number, mese: number) => new Date(anno, mese + 1, 0);
  const a = oggi.getFullYear();
  const m = oggi.getMonth();
  return [
    { chiave: "mese", etichetta: "Questo mese", dal: iso(primo(a, m)), al: iso(ultimo(a, m)) },
    { chiave: "scorso", etichetta: "Mese scorso", dal: iso(primo(a, m - 1)), al: iso(ultimo(a, m - 1)) },
    { chiave: "trimestre", etichetta: "Ultimi 3 mesi", dal: iso(primo(a, m - 2)), al: iso(ultimo(a, m)) },
    { chiave: "anno", etichetta: `Anno ${a}`, dal: `${a}-01-01`, al: `${a}-12-31` },
  ];
}

const virgola = (n: number) => n.toFixed(2).replace(".", ",");
const campo = (v: string | null | undefined) => {
  const t = neutralizeCsvFormula((v ?? "").replace(/[\r\n]+/g, " "));
  return /[";]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * Il CSV di una distinta: è il documento da dare al commercialista, o da allegare
 * quando un fornitore chiede conto di un pagamento. Punto e virgola e virgola
 * decimale, come gli altri export del progetto, e le formule neutralizzate.
 */
export function csvDistinta(d: DettaglioDistinta): string {
  const t = d.testa;
  const righe: string[] = [];
  if (t) {
    righe.push(`Distinta del;${t.data};${t.strumento.toUpperCase()}`);
    righe.push(`Addebitato dalla banca;${virgola(t.importo_banca)}`);
    righe.push(`Nelle nostre Ri.Ba.;${virgola(t.importo_nostro)};${t.riba_nostre} effetti`);
    righe.push(`Scarto;${virgola(Number(t.scarto ?? 0))}`);
    righe.push("");
  }
  righe.push("Fornitore;Fattura;Data fattura;Commessa;Scadenza;Importo;Stato");
  for (const e of d.effetti) {
    righe.push([
      campo(e.fornitore), campo(e.fattura), campo(e.data_fattura), campo(e.commessa),
      campo(e.scadenza), virgola(e.importo), campo(e.stato),
    ].join(";"));
  }
  righe.push(`Totale;;;;;${virgola(d.effetti.reduce((s, e) => s + e.importo, 0))}`);
  return righe.join("\n");
}

/** Il nome del file: «distinta-riba-2026-09-30.csv». */
export const nomeFileDistinta = (d: DettaglioDistinta) =>
  `distinta-${(d.testa?.strumento ?? "riba").toLowerCase()}-${d.testa?.data ?? "senza-data"}.csv`;

/* ===========================================================================
 * Il confronto: dove sta la differenza (07/12/2026)
 *
 * `distinta_confronto` esiste dal 01/12 e fino a oggi lo chiamava SOLO un test.
 * Dice, effetto per effetto, se una riga è abbinata, se la differenza ha un
 * nome (otto famiglie, con la prova aritmetica scritta) o se aspetta una
 * persona. Qui c'è solo il modo di leggerlo: l'aritmetica resta nel database,
 * o la pagina e il classificatore direbbero due cose diverse.
 * =========================================================================== */

export type StatoRigaConfronto = "abbinata" | "spiegata" | "da_decidere";

export interface RigaConfronto {
  chiave: string;
  stato: StatoRigaConfronto;
  famiglia: string | null;
  azione: string | null;
  automatica: boolean;
  nostro: {
    rata_id?: string; fornitore?: string; numero_fattura?: string;
    numero_rata?: number; scadenza?: string; importo?: number;
  } | null;
  loro: {
    effetto_id?: string; numero?: string; fornitore?: string;
    importo?: number; riga?: number; documento?: string;
  } | null;
  scarto: number;
  prova: string | null;
  proposta?: { pezzi?: number; importo_pezzo?: number; importo?: number; causale?: string } | null;
}

export interface Confronto {
  strumento: string | null;
  data: string | null;
  importo_banca: number;
  residuo: number;
  riconciliato: boolean;
  altri_addebiti_quel_giorno: number;
  nostro: number;
  loro: number;
  scarto_banca: number;
  scarto_documenti: number;
  da_decidere: number;
  documenti: DocumentoDistinta[];
  righe: RigaConfronto[];
}

/**
 * I tre gruppi, nell'ordine in cui chiedono attenzione: prima quello che
 * aspetta una persona, poi le differenze che hanno già un nome, e per ultime
 * le righe che tornano — che sono la maggioranza e non si guardano.
 */
export const GRUPPI: Array<{ stato: StatoRigaConfronto; tono: "grave" | "attesa" | "quieto" }> = [
  { stato: "da_decidere", tono: "grave" },
  { stato: "spiegata", tono: "attesa" },
  { stato: "abbinata", tono: "quieto" },
];

export function raggruppaConfronto(righe: RigaConfronto[] | undefined): Record<StatoRigaConfronto, RigaConfronto[]> {
  const g: Record<StatoRigaConfronto, RigaConfronto[]> = { da_decidere: [], spiegata: [], abbinata: [] };
  for (const r of righe ?? []) (g[r.stato] ?? g.da_decidere).push(r);
  return g;
}

/**
 * La differenza di una riga: il nostro importo meno il loro. Si ricava dalle
 * due colonne che le stanno accanto, e non da `scarto`, che il classificatore
 * dà nel verso opposto: una colonna calcolata da quelle che ha di fianco non
 * può contraddirle sotto gli occhi di chi legge.
 */
export const differenzaRiga = (r: RigaConfronto) =>
  Number(r.nostro?.importo ?? 0) - Number(r.loro?.importo ?? 0);

/**
 * Cerca dentro una distinta: fornitore o numero di fattura, da una parte o
 * dall'altra. Su una distinta da ottantatré effetti scorrere non è un modo di
 * trovare una fattura.
 */
export function filtraConfronto(righe: RigaConfronto[], cerca: string): RigaConfronto[] {
  const q = cerca.trim().toLowerCase();
  if (!q) return righe;
  return righe.filter((r) =>
    [r.nostro?.fornitore, r.loro?.fornitore, r.nostro?.numero_fattura, r.loro?.numero]
      .some((v) => (v ?? "").toLowerCase().includes(q)));
}

/**
 * I numeri del confronto, tutti nello stesso verso del registro: «quanto
 * risulta a noi meno quanto ha addebitato la banca». `distinta_confronto` li dà
 * nel verso opposto (`scarto_banca` = banca − nostro) e si ricavano da `nostro`
 * e `residuo`: due segni diversi per lo stesso scarto, nella stessa finestra,
 * sono il modo di non farsi credere da nessuno.
 *
 * Il peso delle righe da decidere è la somma dei VALORI ASSOLUTI: è quanto
 * denaro sta sotto quelle righe, non un netto. Una rata nostra da 10.580 € che
 * nel documento non c'è e un effetto loro da 1.842,40 € che non è nostro non si
 * compensano — sono due problemi, non uno da 8.737,60 €.
 */
export function differenzeConfronto(c: Confronto | undefined): {
  scartoBanca: number; scartoDocumenti: number; daDecidere: number; importoDaDecidere: number;
} {
  if (!c) return { scartoBanca: 0, scartoDocumenti: 0, daDecidere: 0, importoDaDecidere: 0 };
  const attesa = (c.righe ?? []).filter((r) => r.stato === "da_decidere");
  return {
    scartoBanca: Number(c.nostro || 0) - Number(c.residuo || 0),
    scartoDocumenti: Number(c.loro || 0) - Number(c.residuo || 0),
    daDecidere: attesa.length,
    importoDaDecidere: attesa.reduce((s, r) => s + Math.abs(differenzaRiga(r)), 0),
  };
}

/**
 * Il documento della banca non è stato caricato (07/12/2026, guardando la
 * distinta vera del 30/09 di Impresa Vulcano).
 *
 * Senza quel file non c'è un «loro» contro cui confrontare: il classificatore
 * marca OGNI nostra rata come «risulta solo a noi» e propone di accettarla.
 * Sulla distinta del 30 settembre diventavano 83 decisioni da prendere a mano,
 * tutte con la stessa frase, mentre la differenza vera verso la banca era di
 * 481,67 €. Non sono 83 problemi: è un passo che manca, e si dice una volta.
 */
export const mancaIlDocumento = (c: Confronto | undefined): boolean =>
  !!c && (c.documenti?.length ?? 0) === 0
  && (c.righe ?? []).length > 0
  && (c.righe ?? []).every((r) => !r.loro);

/* ── Le distinte viste per fornitore (07/12/2026) ─────────────────────────────
 * Il registro risponde per distinta; il fornitore e il commercialista chiedono
 * per nome e per numero di fattura, attraverso le distinte. `distinte_fornitori`
 * risponde a tutte e due: senza una scelta dà solo l'aggregato, con un
 * fornitore o una ricerca anche le righe.
 */
export interface FornitoreDistinte {
  supplier_id: string | null;
  fornitore: string;
  rate: number;
  distinte: number;
  totale: number;
  ultima: string | null;
}

export interface RigaFornitoreDistinta {
  rata_id: string;
  fornitore: string | null;
  numero_fattura: string | null;
  data_fattura: string | null;
  numero_rata: number | null;
  scadenza: string | null;
  importo: number;
  commessa: string | null;
  movimento_id: string;
  data_distinta: string | null;
  strumento: string;
}

export interface Fornitori {
  permesso: boolean;
  fornitori: FornitoreDistinte[];
  righe: RigaFornitoreDistinta[];
  totali: { fornitori: number; rate: number; distinte: number; totale: number };
}

/** Quanto pesa un fornitore sul totale del periodo, per la barra sotto il nome. */
export const quotaFornitore = (f: FornitoreDistinte, totale: number) =>
  totale > 0 ? Math.min(100, Math.round((Number(f.totale || 0) / totale) * 100)) : 0;

/**
 * Una ricerca di meno di due lettere non si manda: `%a%` su tutte le rate
 * dell'anno torna tutto e non dice niente. I numeri fanno eccezione — «838» è
 * una fattura, e «10580» un importo.
 */
export const ricercaUtile = (s: string) => {
  const q = s.trim();
  return q.length >= 2 || /^[0-9]+([.,][0-9]+)?$/.test(q);
};

/* ── Gli insoluti: i soldi che tornano indietro (07/12/2026) ─────────────────
 * «Una Ri.Ba. che torna indietro costa soldi due volte: la spesa bancaria e il
 * credito che resta aperto — e oggi nessuna riga la grida.» Il classificatore
 * li riconosce solo dentro un avviso caricato, e i documenti delle distinte in
 * produzione non ci sono: `distinte_insoluti` li legge dall'estratto conto,
 * dove la banca li scrive. Su Impresa Vulcano l'insoluto del 01/12 da 8.326,50 €
 * cita «30/11/26», cioè la distinta che non quadra: non è una curiosità, è la
 * spiegazione.
 */
export interface RigaInsoluto {
  movimento_id: string;
  data: string;
  importo: number;
  commissione: boolean;
  causale: string | null;
  distinta_movimento: string | null;
  distinta_data: string | null;
  distinta_strumento: string | null;
  distinte_quel_giorno: number;
}

export interface Insoluti {
  permesso: boolean;
  totali: { quanti: number; importo: number; commissioni: number };
  righe: RigaInsoluto[];
}

/** Gli insoluti di una distinta: quelli che citano il suo giorno e puntano a lei. */
export const insolutiDellaDistinta = (i: Insoluti | undefined, movimentoId: string | null | undefined) =>
  !movimentoId ? [] : (i?.righe ?? []).filter((r) => r.distinta_movimento === movimentoId);

/** Il capitale tornato indietro, senza le commissioni: le due cose non si sommano. */
export const capitaleInsoluto = (righe: RigaInsoluto[]) =>
  righe.filter((r) => !r.commissione).reduce((s, r) => s + Number(r.importo || 0), 0);

/* ── L'export dell'intero periodo (07/12/2026) ───────────────────────────────
 * Il CSV era di UNA distinta: per dare al commercialista il trimestre si
 * scaricavano dodici file.
 */
export interface RigaExport {
  data_distinta: string | null;
  strumento: string;
  movimento_id: string;
  importo_distinta: number;
  fornitore: string | null;
  numero_fattura: string | null;
  data_fattura: string | null;
  numero_rata: number | null;
  scadenza: string | null;
  importo: number;
  commessa: string | null;
  iban: string | null;
}

export interface ExportPeriodo {
  permesso: boolean;
  righe: RigaExport[];
  distinte: Array<{ movimento_id: string; data: string; strumento: string; importo_banca: number; causale: string | null }>;
}

/**
 * Il foglio del periodo: una riga per effetto, con la distinta che l'ha portato
 * via in testa alla riga — così il file si ordina e si somma per distinta, per
 * fornitore o per mese senza rifare niente a mano.
 */
export function csvPeriodo(e: ExportPeriodo, dal: string, al: string): string {
  const righe: string[] = [];
  righe.push(`Distinte Ri.Ba. e RID;dal ${dal};al ${al}`);
  righe.push(`Distinte;${e.distinte.length};Righe;${e.righe.length}`);
  righe.push(`Addebitato dalla banca;${virgola(e.distinte.reduce((s, d) => s + Number(d.importo_banca || 0), 0))}`);
  righe.push("");
  righe.push("Distinta;Strumento;Fornitore;Fattura;Data fattura;Rata;Scadenza;Importo;Commessa;IBAN");
  for (const r of e.righe) {
    righe.push([
      campo(r.data_distinta), nomeStrumento(r.strumento), campo(r.fornitore), campo(r.numero_fattura),
      campo(r.data_fattura), r.numero_rata == null ? "" : String(r.numero_rata), campo(r.scadenza),
      virgola(r.importo), campo(r.commessa), campo(r.iban),
    ].join(";"));
  }
  righe.push(`Totale;;;;;;;${virgola(e.righe.reduce((s, r) => s + Number(r.importo || 0), 0))}`);
  return righe.join("\n");
}

/** «distinte-2026-10-01-2026-12-31.csv»: il nome dice il periodo, non «export (3)». */
export const nomeFilePeriodo = (dal: string, al: string, estensione = "csv") => `distinte-${dal}-${al}.${estensione}`;

/* ── Quanto esce al mese (07/12/2026) ────────────────────────────────────────
 * «Quanto esce in Ri.Ba. al mese» si otteneva cambiando il periodo quattro
 * volte. Le righe del periodo sono già scaricate: il mese è un raggruppamento,
 * non una chiamata in più.
 */
export interface Mese { mese: string; etichetta: string; importo: number; distinte: number }

const MESI_BREVI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

export function perMese(righe: RigaDistinta[]): Mese[] {
  const m = new Map<string, Mese>();
  for (const r of righe) {
    const d = (r.data ?? "").slice(0, 7);
    if (d.length !== 7) continue;
    const mese = m.get(d) ?? {
      mese: d,
      etichetta: `${MESI_BREVI[Number(d.slice(5, 7)) - 1] ?? d.slice(5, 7)} ${d.slice(2, 4)}`,
      importo: 0,
      distinte: 0,
    };
    mese.importo += Number(r.importo_banca || 0);
    mese.distinte += 1;
    m.set(d, mese);
  }
  return [...m.values()].sort((a, b) => a.mese.localeCompare(b.mese));
}

/** L'altezza di una barra in percentuale del mese più alto: sotto il 2 % resta visibile. */
export function altezzaBarra(mese: Mese, mesi: Mese[]): number {
  const max = Math.max(...mesi.map((x) => Math.abs(x.importo)), 0);
  if (max <= 0) return 2;
  return Math.max(2, Math.round((Math.abs(mese.importo) / max) * 100));
}

/* ── L'ordine delle colonne (07/12/2026) ────────────────────────────────────
 * «Le colonne non si ordinano (per importo, per scarto).» Di serie l'ordine è
 * quello del database — le righe che nessuno sa spiegare in cima — e si torna
 * sempre lì con un terzo clic.
 */
export type ColonnaOrdine = "data" | "importo_banca" | "importo_nostro" | "scarto";
export interface Ordine { colonna: ColonnaOrdine; verso: "su" | "giu" }

/** Il giro di un'intestazione: crescente, decrescente, e poi l'ordine di serie. */
export function prossimoOrdine(attuale: Ordine | null, colonna: ColonnaOrdine): Ordine | null {
  if (attuale?.colonna !== colonna) return { colonna, verso: colonna === "data" ? "giu" : "giu" };
  if (attuale.verso === "giu") return { colonna, verso: "su" };
  return null;
}

export function ordinaRighe(righe: RigaDistinta[], ordine: Ordine | null): RigaDistinta[] {
  if (!ordine) return righe;
  const valore = (r: RigaDistinta): number | string =>
    ordine.colonna === "data" ? (r.data ?? "")
    : ordine.colonna === "scarto" ? Math.abs(Number(r.scarto ?? 0))
    : Number(r[ordine.colonna] ?? 0);
  const segno = ordine.verso === "su" ? 1 : -1;
  return [...righe].sort((a, b) => {
    const x = valore(a), y = valore(b);
    if (typeof x === "string" || typeof y === "string") return segno * String(x).localeCompare(String(y));
    return segno * (x - y);
  });
}

/* ── La memoria dei filtri (07/12/2026) ─────────────────────────────────────
 * «Niente memoria del periodo e del filtro fra una visita e l'altra.» Chi
 * guarda le Ri.Ba. guarda sempre lo stesso periodo, e lo rimetteva a mano ogni
 * volta. Sta nel browser, non nel database: è una comodità di chi legge, non un
 * dato dell'azienda, e l'altra sessione dello stesso utente può volere altro.
 */
export const CHIAVE_FILTRI = "eic.registro-distinte.filtri";

export interface FiltriSalvati { periodo?: string; stato?: string; strumento?: string; vista?: string }

export function leggiFiltri(deposito?: Pick<Storage, "getItem">): FiltriSalvati {
  try {
    const grezzo = (deposito ?? globalThis.localStorage)?.getItem(CHIAVE_FILTRI);
    if (!grezzo) return {};
    const v = JSON.parse(grezzo) as FiltriSalvati;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function salvaFiltri(f: FiltriSalvati, deposito?: Pick<Storage, "setItem">): void {
  try {
    (deposito ?? globalThis.localStorage)?.setItem(CHIAVE_FILTRI, JSON.stringify(f));
  } catch {
    /* Un browser in navigazione privata rifiuta di scrivere: la pagina funziona
       comunque, solo non si ricorda. */
  }
}

/** Chi ha fatto una correzione: il nome, se non c'è l'email, e se non c'è niente si tace. */
export const chiHaFatto = (c: { fatta_da_nome?: string | null; fatta_da_email?: string | null }): string | null =>
  c.fatta_da_nome?.trim() || c.fatta_da_email?.trim() || null;

/**
 * Una distinta sola, nella forma dell'export: così il documento di UNA distinta
 * e quello del periodo escono dallo stesso componente, e non possono impaginarsi
 * in due modi diversi. Serve per la stampa del pannello di dettaglio.
 */
export function periodoDaDettaglio(d: DettaglioDistinta): ExportPeriodo {
  const t = d.testa;
  if (!t) return { permesso: true, righe: [], distinte: [] };
  return {
    permesso: true,
    distinte: [{
      movimento_id: t.movimento_id, data: t.data, strumento: t.strumento,
      importo_banca: Number(t.importo_banca || 0), causale: t.causale,
    }],
    righe: d.effetti.map((e): RigaExport => ({
      data_distinta: t.data,
      strumento: t.strumento,
      movimento_id: t.movimento_id,
      importo_distinta: Number(t.importo_banca || 0),
      fornitore: e.fornitore,
      numero_fattura: e.fattura,
      data_fattura: e.data_fattura,
      numero_rata: e.numero_rata,
      scadenza: e.scadenza,
      importo: Number(e.importo || 0),
      commessa: e.commessa,
      iban: null,
    })),
  };
}

/**
 * L'importo sopra una barra alta dodici pixel: «163k», «6k», «980». Scrivere
 * 162.944,78 € là sopra non lo legge nessuno, e toglie spazio alla barra.
 */
export function importoBreve(n: number): string {
  const v = Math.abs(Number(n || 0));
  if (v >= 1000) return `${Math.round(v / 1000).toLocaleString("it-IT")}k`;
  return Math.round(v).toLocaleString("it-IT");
}

/* ── Il giro guidato sulla differenza (07/12/2026) ────────────────────────────
 * Il confronto sa dire riga per riga cos'è; non sa dire, in una frase, **dove
 * sta la differenza della distinta**. Chi apre il banco di lavoro vede «−242,35
 * €» in testa e tre gruppi di righe, e deve ricostruirsi da sé quanta parte di
 * quei 242 € è già spiegata e quanta no.
 *
 * `giroDifferenza` lo dice: tante righe hanno già un nome e spiegano X, tante
 * aspettano una decisione e valgono Y, e resta Z che non sta in nessuna riga.
 * Non c'è aritmetica nuova — X, Y e Z vengono dalle stesse colonne che la
 * pagina mostra accanto, e Z è la differenza verso la banca meno le due.
 *
 * Sul residuo si offrono le tre strade che il database sa già scrivere, con le
 * famiglie del `CHECK` di `distinta_correzioni`: «uno sconto o un
 * arrotondamento» (`sconto_o_arrotondamento`), «una fattura che non abbiamo»
 * (`fattura_mancante`), «un insoluto tornato indietro» (`insoluto`). Tutte e
 * tre passano da `distinta_correggi(..., 'accetta_senza_modifica')`, la sola
 * azione che non pretende una rata, chiedono il perché scritto — «Una
 * differenza si accetta solo con il perché scritto» — e si disfano
 * (`distinta_correzione_disfa` accetta una correzione senza rata: provato il
 * 07/12/2026 in una transazione annullata).
 * Chi non sa, lascia aperto: non si scrive niente.
 */
export type StradaResiduo = "sconto_o_arrotondamento" | "fattura_mancante" | "insoluto";

export interface Strada {
  famiglia: StradaResiduo;
  /** Il capitale dell'insoluto, quando la distinta ne ha davvero uno. */
  importo: number | null;
}

export interface GiroDifferenza {
  /** La differenza della distinta verso la banca, nel verso del registro. */
  differenza: number;
  spiegate: { quante: number; importo: number };
  daDecidere: { quante: number; importo: number };
  /** Quello che non sta in nessuna riga: il residuo su cui si decide. */
  residuo: number;
  /** Vero quando il residuo è ineliminabile a mano (sotto l'euro). */
  briciola: boolean;
  /** Senza il foglio della banca non c'è un «loro»: niente è ancora spiegato. */
  senzaDocumento: boolean;
  strade: Strada[];
}

/**
 * Senza il foglio della banca le righe «da decidere» NON sono differenze: sono
 * le nostre rate, che nessuno ha ancora confrontato con niente. Sommarle come
 * differenze è il modo di scrivere assurdità — sulla distinta vera del 30/11
 * di Impresa Vulcano (36 righe, nessun documento, 54.640,55 € nostri contro
 * 45.774,09 € addebitati) il residuo veniva **−45.774,09 €**, cioè l'intera
 * distinta, e il giro proponeva di accettarla come arrotondamento. Lì la sola
 * cosa vera è la differenza verso la banca: 8.866,46 €, di cui 8.326,50 € sono
 * l'insoluto del 01/12. Quindi: documento mancante → niente è spiegato e il
 * residuo è la differenza intera.
 *
 * Su una distinta senza nessuna nostra rata non c'è niente da percorrere: il
 * registro lo dice già con «a questo addebito non corrisponde nessuna rata».
 */
export function giroDifferenza(c: Confronto | undefined, insoluti: RigaInsoluto[] = []): GiroDifferenza | null {
  if (!c) return null;
  const righe = c.righe ?? [];
  if (righe.length === 0) return null;
  const d = differenzeConfronto(c);
  const senzaDocumento = mancaIlDocumento(c);
  const spiegate = righe.filter((r) => r.stato === "spiegata");
  const attesa = righe.filter((r) => r.stato === "da_decidere");
  const importoSpiegate = senzaDocumento ? 0 : spiegate.reduce((s, r) => s + differenzaRiga(r), 0);
  const importoAttesa = senzaDocumento ? 0 : attesa.reduce((s, r) => s + differenzaRiga(r), 0);
  const residuo = Number((d.scartoBanca - importoSpiegate - importoAttesa).toFixed(2));
  const capitale = capitaleInsoluto(insoluti);

  /* L'insoluto va per primo quando la distinta ne ha davvero uno: è la causa
     più frequente di una distinta che non torna, e l'importo è già noto.
     Altrimenti resta per ultimo, senza un importo da mostrare. */
  const insoluto: Strada = { famiglia: "insoluto", importo: capitale > 0 ? capitale : null };
  const altre: Strada[] = [
    { famiglia: "sconto_o_arrotondamento", importo: null },
    { famiglia: "fattura_mancante", importo: null },
  ];
  return {
    differenza: d.scartoBanca,
    spiegate: { quante: senzaDocumento ? 0 : spiegate.length, importo: importoSpiegate },
    daDecidere: { quante: senzaDocumento ? 0 : attesa.length, importo: importoAttesa },
    residuo,
    briciola: Math.abs(residuo) > 0 && Math.abs(residuo) < 1,
    senzaDocumento,
    strade: capitale > 0 ? [insoluto, ...altre] : [...altre, insoluto],
  };
}
