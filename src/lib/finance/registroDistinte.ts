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
