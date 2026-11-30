/**
 * La liquidazione IVA registrata in contabilità generale, da stampare e scaricare (23/11/2026).
 *
 * La vista IVA della Contabilità generale mostrava la tabella periodo per periodo ma non la
 * faceva uscire dalla pagina: «in contabilità generale non fa scaricare l'IVA». Qui il foglio
 * A4 (stessa testata degli altri documenti contabili) e il CSV all'italiana per lo studio.
 *
 * Un solo calcolo (migrazione 20290527100000): il giroconto si registra dalla LIPE confermata dello
 * stesso periodo (VP4, VP5, VP12). Senza LIPE l'esito è un'anteprima dai saldi delle scritture.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import { PIEDE_LIBRO } from "./libroGiornale";
import { avvisoPeriodo, type IncompletiPeriodo } from "./controlloIva";

/** L'esito di `contabilita_liquida_iva` per un periodo (in anteprima o registrato). */
export interface EsitoLiquidazione {
  iva_vendite: number; iva_acquisti: number; saldo: number; credito_precedente: number; compensato: number;
  da_versare: number; a_credito: number; gia_liquidato: boolean; sotto_minimo?: boolean;
  /** Trimestrale: l'1% di interessi che si aggiunge al versamento. */
  interessi?: number;
  /** Da dove vengono gli importi: la LIPE confermata (si registra) o i saldi delle scritture (solo anteprima). */
  fonte?: "lipe" | "scritture";
  /** Soglia di versamento dell'anno: 100 € dal 2024, 25,82 € prima. */
  soglia?: number;
  lipe_da_versare?: number | null;
  lipe_a_credito?: number | null;
  /** L'IVA registrata nelle scritture e non ancora girata, a fine periodo. */
  scritture_iva_vendite?: number;
  scritture_iva_acquisti?: number;
  /** Per un periodo già registrato: gli importi della sua scrittura. */
  registrata_iva_vendite?: number | null;
  registrata_iva_acquisti?: number | null;
}

const diversi = (a: number | null | undefined, b: number | null | undefined) => cent(a ?? 0) !== cent(b ?? 0);

/**
 * Gli importi da mostrare: per un periodo registrato quelli della sua scrittura (i saldi, dopo il
 * giroconto, sono a zero e non dicono niente), altrimenti quelli dell'esito.
 */
export function importiPeriodo(e: EsitoLiquidazione): EsitoLiquidazione {
  if (!e.gia_liquidato || e.registrata_iva_vendite == null || e.registrata_iva_acquisti == null) return e;
  return { ...e, iva_vendite: e.registrata_iva_vendite, iva_acquisti: e.registrata_iva_acquisti };
}

/**
 * Che cosa non torna fra LIPE e contabilità nel periodo, in una riga; vuoto se torna.
 * - Registrato: la scrittura ha importi diversi dalla LIPE confermata → va stornata e rifatta.
 * - Da registrare: le scritture hanno più (o meno) IVA della LIPE → la differenza resta sui conti IVA
 *   (fatture registrate in un periodo e liquidate in un altro).
 */
export function differenzaLipe(e: EsitoLiquidazione): string {
  if (e.fonte !== "lipe") return "";
  if (e.gia_liquidato) {
    if (e.registrata_iva_vendite == null) return "";
    return diversi(e.registrata_iva_vendite, e.iva_vendite) || diversi(e.registrata_iva_acquisti, e.iva_acquisti)
      ? `Registrata con importi diversi dalla LIPE (vendite ${euro(e.registrata_iva_vendite ?? 0)}, acquisti ${euro(e.registrata_iva_acquisti ?? 0)}): storna la scrittura e registrala di nuovo`
      : "";
  }
  return diversi(e.scritture_iva_vendite, e.iva_vendite) || diversi(e.scritture_iva_acquisti, e.iva_acquisti)
    ? `Nelle scritture: vendite ${euro(e.scritture_iva_vendite ?? 0)}, acquisti ${euro(e.scritture_iva_acquisti ?? 0)}. La differenza resta sui conti IVA e va nel periodo in cui la LIPE la liquida`
    : "";
}

export interface PeriodoLiquidazione { dal: string; al: string; nome: string }

export interface RigaLiquidazione extends EsitoLiquidazione {
  periodo: string;
  /** «6 emesse e 94 ricevute senza importi»: documenti col solo totale che questa liquidazione non vede. */
  avviso?: string;
}

const euro = (n: number): string =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
const cent = (n: number) => Math.round((Number(n) || 0) * 100);

/** Lo stato del periodo in parole: registrata, senza movimenti, da confermare nella LIPE, da registrare. */
export function statoLiquidazione(r: EsitoLiquidazione): string {
  const soglia = euro(r.soglia ?? 100);
  if (r.gia_liquidato) return "Registrata";
  if (r.iva_vendite === 0 && r.iva_acquisti === 0 && !r.interessi) return "Senza movimenti";
  if (r.fonte === "scritture") return "Anteprima dalle scritture: conferma la LIPE";
  if (r.sotto_minimo) return `Da registrare · sotto ${soglia}: si versa col periodo dopo`;
  return "Da registrare dalla LIPE";
}

/**
 * Gli importi di ogni periodo, presi uno per uno (24/11/2026). L'anteprima di un periodo non registrato
 * è il SALDO dei conti IVA a fine periodo: dopo un altro periodo non registrato contiene anche quello
 * (a Scavolo novembre mostrava ottobre + novembre, e dicembre lo ripeteva). Qui si toglie il saldo del
 * periodo prima, se anche quello è un'anteprima, così ogni riga dice solo il suo periodo.
 */
export function importiPerPeriodo(esiti: readonly (EsitoLiquidazione | undefined)[]): (EsitoLiquidazione | undefined)[] {
  return esiti.map((e, i) => {
    if (!e) return e;
    const prec = i > 0 ? esiti[i - 1] : undefined;
    // Un periodo senza movimenti resta a zero: non è un saldo da cui togliere il precedente.
    if (statoLiquidazione(e) === "Senza movimenti") return importiPeriodo(e);
    if (e.gia_liquidato || e.fonte === "lipe" || !prec || prec.gia_liquidato || prec.fonte === "lipe") return importiPeriodo(e);
    const vendite = cent(e.iva_vendite - prec.iva_vendite) / 100;
    const acquisti = cent(e.iva_acquisti - prec.iva_acquisti) / 100;
    const saldo = cent(vendite - acquisti) / 100;
    return { ...e, iva_vendite: vendite, iva_acquisti: acquisti, saldo, compensato: 0, interessi: 0,
      da_versare: Math.max(saldo, 0), a_credito: Math.max(-saldo, 0) };
  });
}

/** Le righe da stampare: i periodi con l'esito accanto, senza quelli che non hanno esito. */
export function righeLiquidazione(
  periodi: readonly PeriodoLiquidazione[],
  esiti: readonly (EsitoLiquidazione | undefined)[],
  incompleti: readonly (IncompletiPeriodo | undefined)[] = [],
): RigaLiquidazione[] {
  const uno = importiPerPeriodo(esiti);
  return periodi.flatMap((p, i) => (uno[i] ? [{ ...uno[i]!, periodo: p.nome, avviso: avvisoPeriodo(incompleti[i]) || undefined }] : []));
}

/** Lo stato più l'avviso dei documenti incompleti: sul foglio e nel file va detto, non solo a video. */
const statoConAvviso = (r: RigaLiquidazione) => (r.avviso ? `${statoLiquidazione(r)} · ${r.avviso}: importi parziali` : statoLiquidazione(r));

export function totaliLiquidazione(righe: readonly EsitoLiquidazione[]) {
  const somma = (f: (r: EsitoLiquidazione) => number) => righe.reduce((t, r) => t + cent(f(r)), 0) / 100;
  return {
    ivaVendite: somma((r) => r.iva_vendite),
    ivaAcquisti: somma((r) => r.iva_acquisti),
    daVersare: somma((r) => r.da_versare + (r.interessi ?? 0)),
    aCredito: somma((r) => r.a_credito),
  };
}

export function htmlLiquidazioneContabile(d: {
  azienda: AziendaIntestazione;
  anno: number;
  trimestrale: boolean;
  righe: readonly RigaLiquidazione[];
}): string {
  const t = totaliLiquidazione(d.righe);
  return htmlDocumentoContabile<RigaLiquidazione>({
    titolo: `Liquidazioni IVA ${d.trimestrale ? "trimestrali" : "mensili"}`,
    periodo: `Esercizio ${d.anno}`,
    sottotitolo: "IVA sulle vendite (a debito) e sugli acquisti (a credito) dalle scritture della contabilità generale, periodo per periodo, col credito dei periodi precedenti.",
    azienda: d.azienda,
    piede: PIEDE_LIBRO,
    riepilogo: [
      { etichetta: "IVA sulle vendite", valore: euro(t.ivaVendite) },
      { etichetta: "IVA sugli acquisti", valore: euro(t.ivaAcquisti) },
      { etichetta: "Da versare", valore: euro(t.daVersare) },
      { etichetta: "A credito", valore: euro(t.aCredito) },
    ],
    colonne: [
      { intestazione: "Periodo", valore: (r) => r.periodo, larghezza: "18%" },
      { intestazione: "IVA vendite", valore: (r) => euro(r.iva_vendite), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "IVA acquisti", valore: (r) => euro(r.iva_acquisti), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "Credito prec. usato", valore: (r) => (r.compensato ? euro(r.compensato) : ""), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "Interessi 1%", valore: (r) => (r.interessi ? euro(r.interessi) : ""), allinea: "destra", compatta: true, larghezza: "9%" },
      { intestazione: "Da versare", valore: (r) => (r.da_versare ? euro(r.da_versare + (r.interessi ?? 0)) : ""), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "A credito", valore: (r) => (r.a_credito ? euro(r.a_credito) : ""), allinea: "destra", compatta: true, larghezza: "11%" },
      { intestazione: "Stato", valore: statoConAvviso, larghezza: "14%" },
    ],
    righe: d.righe,
    totali: [
      { etichetta: "IVA sulle vendite", valore: euro(t.ivaVendite) },
      { etichetta: "IVA sugli acquisti", valore: euro(t.ivaAcquisti) },
      { etichetta: "Totale da versare", valore: euro(t.daVersare), forte: true },
    ],
    vuoto: "Nessun periodo con movimenti IVA in questo esercizio.",
  });
}

/** Una cella CSV: separatore «;», decimali con la virgola, testo fra virgolette se serve. */
const cella = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return "";
  const t = typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v);
  return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export function csvLiquidazioneContabile(righe: readonly RigaLiquidazione[]): string {
  return [
    ["Periodo", "IVA vendite", "IVA acquisti", "Credito precedente usato", "Interessi", "Da versare", "A credito", "Stato"].join(";"),
    ...righe.map((r) => [r.periodo, r.iva_vendite, r.iva_acquisti, r.compensato, r.interessi ?? 0, r.da_versare + (r.interessi ?? 0), r.a_credito, statoConAvviso(r)]
      .map(cella).join(";")),
  ].join("\r\n");
}

/** Le righe per il foglio Excel: importi come numeri, lo stato e l'avviso in parole. */
export function righeExcelLiquidazioneContabile(righe: readonly RigaLiquidazione[]) {
  return righe.map((r) => ({
    periodo: r.periodo,
    iva_vendite: r.iva_vendite,
    iva_acquisti: r.iva_acquisti,
    compensato: r.compensato,
    interessi: r.interessi ?? 0,
    da_versare: r.da_versare + (r.interessi ?? 0),
    a_credito: r.a_credito,
    stato: statoConAvviso(r),
  }));
}

export const COLONNE_EXCEL_LIQUIDAZIONE_CONTABILE = [
  { header: "Periodo", key: "periodo", width: 16 },
  { header: "IVA vendite", key: "iva_vendite", type: "number" as const, width: 15 },
  { header: "IVA acquisti", key: "iva_acquisti", type: "number" as const, width: 15 },
  { header: "Credito prec. usato", key: "compensato", type: "number" as const, width: 18 },
  { header: "Interessi 1%", key: "interessi", type: "number" as const, width: 14 },
  { header: "Da versare", key: "da_versare", type: "number" as const, width: 15 },
  { header: "A credito", key: "a_credito", type: "number" as const, width: 15 },
  { header: "Stato", key: "stato", width: 56 },
];
