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
  correzioni: Array<{ id: string; famiglia: string; azione: string; importo: number | null; nota: string | null; fatta_il: string; disfatta_il: string | null }>;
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
