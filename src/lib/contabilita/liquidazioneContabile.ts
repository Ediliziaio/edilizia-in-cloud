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
import { neutralizeCsvFormula } from "@/lib/csvExport";
import { italiano, type Traduttore } from "@/lib/campo/lingua/traduttore";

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
  /** Registrato, ma la LIPE confermata (o il credito di prima) dopo è cambiata: la scrittura va rifatta. */
  da_aggiornare?: boolean;
  /** Registrato, ma la LIPE è stata riaperta e non ancora riconfermata. */
  lipe_da_riconfermare?: boolean;
}

/** L'IVA che i periodi prima lasciano sui conti, in centesimi. */
export interface ArretratoIva { vendite: number; acquisti: number }

const diversi = (a: number | null | undefined, b: number | null | undefined) => cent(a ?? 0) !== cent(b ?? 0);

/**
 * Gli importi da mostrare: per un periodo registrato quelli della sua scrittura (i saldi, dopo il
 * giroconto, sono a zero e non dicono niente), altrimenti quelli dell'esito.
 */
export function importiPeriodo(e: EsitoLiquidazione): EsitoLiquidazione {
  if (!e.gia_liquidato || e.registrata_iva_vendite == null || e.registrata_iva_acquisti == null) return e;
  if (!diversi(e.registrata_iva_vendite, e.iva_vendite) && !diversi(e.registrata_iva_acquisti, e.iva_acquisti)) return e;
  // LIPE riaperta o cambiata dopo la registrazione: anche il dovuto è quello della scrittura, non il saldo rimasto sui conti.
  return dovuto({ ...e, interessi: e.fonte === "lipe" ? e.interessi : 0 }, e.registrata_iva_vendite, e.registrata_iva_acquisti, e.credito_precedente);
}

/** L'esito con questi importi: il credito di prima copre il debito, quello che manca si versa. */
function dovuto(e: EsitoLiquidazione, vendite: number, acquisti: number, credito: number): EsitoLiquidazione {
  const saldo = (cent(vendite) - cent(acquisti)) / 100;
  const compensato = Math.min(credito, Math.max(saldo, 0));
  return { ...e, iva_vendite: vendite, iva_acquisti: acquisti, saldo, credito_precedente: credito, compensato,
    da_versare: (cent(Math.max(saldo, 0)) - cent(compensato)) / 100, a_credito: Math.max(-saldo, 0) };
}

/**
 * Che cosa non torna fra LIPE e contabilità nel periodo, in una riga; vuoto se torna.
 * - Registrato: la scrittura ha importi diversi dalla LIPE confermata → va stornata e rifatta.
 * - Da registrare: le scritture hanno più (o meno) IVA della LIPE → la differenza resta sui conti IVA
 *   (fatture registrate in un periodo e liquidate in un altro).
 */
export function differenzaLipe(e: EsitoLiquidazione, prima: ArretratoIva = { vendite: 0, acquisti: 0 }, t: Traduttore = italiano): string {
  if (e.fonte !== "lipe") return "";
  if (e.gia_liquidato) {
    if (e.registrata_iva_vendite == null) return "";
    if (diversi(e.registrata_iva_vendite, e.iva_vendite) || diversi(e.registrata_iva_acquisti, e.iva_acquisti)) {
      return t("Registrata con importi diversi dalla LIPE (vendite {vendite}, acquisti {acquisti}): con «Aggiorna la registrazione» la vecchia scrittura si storna e se ne registra una nuova",
        { vendite: euro(e.registrata_iva_vendite ?? 0), acquisti: euro(e.registrata_iva_acquisti ?? 0) });
    }
    return e.da_aggiornare
      ? t("Il credito usato o gli interessi sono cambiati dopo la registrazione: con «Aggiorna la registrazione» la vecchia scrittura si storna e se ne registra una nuova")
      : "";
  }
  // I saldi delle scritture contengono anche i periodi prima non ancora registrati: si tolgono, o ogni mese
  // con la LIPE confermata diceva di non tornare per colpa di quello precedente.
  const vendite = (cent(e.scritture_iva_vendite ?? 0) - prima.vendite) / 100;
  const acquisti = (cent(e.scritture_iva_acquisti ?? 0) - prima.acquisti) / 100;
  return diversi(vendite, e.iva_vendite) || diversi(acquisti, e.iva_acquisti)
    ? t("Nelle scritture: vendite {vendite}, acquisti {acquisti}. La differenza resta sui conti IVA e va nel periodo in cui la LIPE la liquida",
      { vendite: euro(vendite), acquisti: euro(acquisti) })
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

const senzaMovimenti = (r: EsitoLiquidazione) => r.iva_vendite === 0 && r.iva_acquisti === 0 && !r.interessi;

/** Lo stato del periodo in parole: registrata, senza movimenti, da confermare nella LIPE, da registrare. */
export function statoLiquidazione(r: EsitoLiquidazione, t: Traduttore = italiano): string {
  if (r.gia_liquidato) {
    if (r.lipe_da_riconfermare) return t("Registrata · la LIPE è stata riaperta: va riconfermata");
    return r.da_aggiornare ? t("Registrata · da aggiornare: la LIPE è cambiata") : t("Registrata");
  }
  if (senzaMovimenti(r)) return t("Senza movimenti");
  if (r.fonte === "scritture") return t("Anteprima dalle scritture: conferma la LIPE");
  if (r.sotto_minimo) return t("Da registrare · sotto {soglia}: si versa col periodo dopo", { soglia: euro(r.soglia ?? 100) });
  return t("Da registrare dalla LIPE");
}

/**
 * Quanta IVA dei periodi prima è ancora sui conti all'inizio di ciascun periodo, in centesimi.
 * Un periodo registrato l'ha già girata. Uno con la LIPE confermata ma non registrata lascia l'IVA della
 * LIPE. Un'anteprima è il saldo dei conti a fine periodo, e quindi contiene già tutto quello che resta.
 */
export function arretratiIva(esiti: readonly (EsitoLiquidazione | undefined)[]): ArretratoIva[] {
  let vendite = 0;
  let acquisti = 0;
  return esiti.map((e) => {
    const prima = { vendite, acquisti };
    if (e && !e.gia_liquidato) {
      if (e.fonte === "lipe") {
        vendite += cent(e.iva_vendite);
        acquisti += cent(e.iva_acquisti);
      } else {
        vendite = cent(e.iva_vendite);
        acquisti = cent(e.iva_acquisti);
      }
    }
    return prima;
  });
}

/**
 * Gli importi di ogni periodo, presi uno per uno (24/11/2026). L'anteprima di un periodo non registrato
 * è il SALDO dei conti IVA a fine periodo: dopo altri periodi non registrati contiene anche quelli
 * (novembre mostrava ottobre + novembre, e dicembre lo ripeteva). Qui si toglie quello che resta dai
 * periodi prima, LIPE confermate e non ancora registrate comprese, così ogni riga dice solo il suo.
 *
 * Anche il credito passa da una riga all'altra (22/12/2026): si leggeva dal saldo cumulato, dove il
 * debito di gennaio copriva il credito di marzo, e aprile risultava da versare per intero.
 */
export function importiPerPeriodo(esiti: readonly (EsitoLiquidazione | undefined)[]): (EsitoLiquidazione | undefined)[] {
  const arretrati = arretratiIva(esiti);
  const uno: (EsitoLiquidazione | undefined)[] = [];
  esiti.forEach((e, i) => {
    const prima = arretrati[i];
    // Un periodo senza movimenti resta a zero: non è un saldo da cui togliere il precedente.
    if (!e || e.gia_liquidato || senzaMovimenti(e) || (prima.vendite === 0 && prima.acquisti === 0)) {
      uno.push(e && importiPeriodo(e));
      return;
    }
    // La LIPE confermata dice già i soli importi del suo periodo; il saldo delle scritture è cumulato.
    const r = e.fonte === "lipe"
      ? dovuto(e, e.iva_vendite, e.iva_acquisti, creditoResiduo(uno))
      : dovuto(e, (cent(e.iva_vendite) - prima.vendite) / 100, (cent(e.iva_acquisti) - prima.acquisti) / 100, creditoResiduo(uno));
    // Trimestrale: gli interessi erano sull'IVA di tutto l'anno, qui vanno su quella da versare nel periodo.
    uno.push(e.fonte !== "lipe" && e.interessi ? { ...r, interessi: r.da_versare > (e.soglia ?? 100) ? cent(r.da_versare * 0.01) / 100 : 0 } : r);
  });
  return uno;
}

/**
 * Il credito IVA che resta alla fine: lo dice l'ultimo periodo di `importiPerPeriodo` (non l'esito del
 * database, che è cumulato), col credito di prima meno quello usato più quello nato. Sommare i «crediti» dei singoli periodi conterebbe due volte quelli già compensati.
 */
export function creditoResiduo(esiti: readonly (EsitoLiquidazione | undefined)[]): number {
  const ultimo = [...esiti].reverse().find((e) => !!e);
  if (!ultimo) return 0;
  if (ultimo.fonte === "lipe" && ultimo.lipe_a_credito != null) return cent(ultimo.lipe_a_credito) / 100;
  return (cent(ultimo.credito_precedente) - cent(ultimo.compensato) + cent(ultimo.a_credito)) / 100;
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
  /** Il credito che resta all'ultimo periodo (`creditoResiduo`): la somma dei crediti conta due volte quelli già usati. */
  credito?: number;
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
      d.credito === undefined ? { etichetta: "A credito", valore: euro(t.aCredito) } : { etichetta: "Credito a fine anno", valore: euro(d.credito) },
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
  const t = typeof v === "number" ? v.toFixed(2).replace(".", ",") : neutralizeCsvFormula(String(v));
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
