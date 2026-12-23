/**
 * Il prospetto della liquidazione IVA periodica (LIPE) da stampare, 30/11/2026.
 *
 * Nella scheda Liquidazione IVA si potevano confermare i periodi e scaricare il file per
 * l'Agenzia, ma non c'era modo di STAMPARE il prospetto: lo studio chiede il foglio con i
 * righi VP periodo per periodo, e da qui uscivano solo il CSV e l'XML. «Non riesco a fare la
 * stampa della liquidazione IVA» (Edilizia Scavolo, 30/11/2026).
 *
 * Foglio A4 con la stessa testata degli altri documenti contabili. Un periodo non ancora
 * confermato esce comunque, coi numeri preceduti da «≈» e lo stato «Da confermare»: serve a
 * controllare prima di confermare, e la riga dice da sé che non è definitiva. Le celle del
 * foglio sono testo con gli HTML sfuggiti (`htmlDocumentoContabile`): niente corsivo, il
 * segno sta nel numero.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import type { RighiLipe } from "./lipeXml";

/**
 * La stima di un periodo non confermato. Il risultato (VP14, positivo se da versare) c'è quando il calcolo
 * è completo: conta anche i riporti dal periodo prima, i crediti e gli interessi. Se mancano dati restano
 * solo gli importi delle fatture.
 */
export type StimaLiquidazioneIva = Pick<RighiLipe, "vp2" | "vp3" | "vp4" | "vp5"> & { risultato?: number };

/** Quanto resta da versare (positivo) o a credito (negativo) secondo la stima. */
export function risultatoStima(s: StimaLiquidazioneIva): number {
  return cent(s.risultato ?? s.vp4 - s.vp5) / 100;
}

/** Gli importi noti di un periodo: i righi della LIPE confermata o la stima dalle fatture. */
export interface RigaLiquidazioneIva {
  periodo: string;
  /** I righi completi della liquidazione confermata; assenti se il periodo non è confermato. */
  righi?: RighiLipe;
  /** La stima, quando il periodo non è confermato. */
  stima?: StimaLiquidazioneIva;
  /** «Confermata», «Inviata», «Da confermare», «In corso»… in italiano, come a video. */
  stato: string;
  /** Il quarto trimestre dei trimestrali su opzione: il saldo si fa in dichiarazione. */
  saldoAnnuale?: boolean;
}

const euro = (n: number): string =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
const cent = (n: number) => Math.round((Number(n) || 0) * 100);
const importo = (n: number | undefined, stima: boolean): string =>
  n === undefined ? "" : stima ? `≈ ${euro(n)}` : euro(n);

/** I quattro righi che si vedono in tabella, dalla conferma o dalla stima. */
function valori(r: RigaLiquidazioneIva): Pick<RighiLipe, "vp2" | "vp3" | "vp4" | "vp5"> | undefined {
  return r.righi ?? r.stima;
}

/** Il risultato del periodo in parole: da versare, a credito, o rinviato alla dichiarazione. */
export function risultatoLiquidazioneIva(r: RigaLiquidazioneIva): string {
  if (r.saldoAnnuale) return "Saldo in dichiarazione annuale";
  if (r.righi) {
    if (r.righi.vp14_debito > 0) return `Da versare ${euro(r.righi.vp14_debito)}`;
    if (r.righi.vp14_credito > 0) return `A credito ${euro(r.righi.vp14_credito)}`;
    return "Nessun importo";
  }
  if (!r.stima) return "";
  const saldo = risultatoStima(r.stima);
  return `${saldo >= 0 ? "Stima: da versare" : "Stima: a credito"} ${euro(Math.abs(saldo))}`;
}

/**
 * I totali dei periodi confermati. Operazioni e IVA si sommano; il risultato no, perché passa da un periodo
 * all'altro: il credito di marzo è già dentro quello di aprile (VP8) e il debito sotto la soglia si versa
 * col periodo dopo (VP7). Quindi il credito è quello dell'ultimo periodo, e dal versato si toglie il
 * debito riportato, che altrimenti si conterebbe due volte.
 */
export function totaliLiquidazioneIva(righe: readonly RigaLiquidazioneIva[]) {
  const confermati = righe.filter((r) => !!r.righi);
  const somma = (f: (r: RighiLipe) => number) => confermati.reduce((t, r) => t + cent(f(r.righi!)), 0) / 100;
  const periodici = confermati.filter((r) => !r.saldoAnnuale);
  const daVersare = periodici.reduce((t, r, i) => t + cent(r.righi!.vp14_debito) - (i > 0 ? cent(r.righi!.vp7) : 0), 0) / 100;
  return {
    confermati: confermati.length,
    vp2: somma((x) => x.vp2),
    vp3: somma((x) => x.vp3),
    vp4: somma((x) => x.vp4),
    vp5: somma((x) => x.vp5),
    daVersare,
    aCredito: cent(periodici[periodici.length - 1]?.righi?.vp14_credito ?? 0) / 100,
  };
}

export function htmlLiquidazioniIva(d: {
  azienda: AziendaIntestazione;
  anno: number;
  trimestrale: boolean;
  righe: readonly RigaLiquidazioneIva[];
}): string {
  const t = totaliLiquidazioneIva(d.righe);
  const stimato = (r: RigaLiquidazioneIva) => !r.righi;
  return htmlDocumentoContabile<RigaLiquidazioneIva>({
    titolo: `Liquidazione IVA periodica ${d.trimestrale ? "trimestrale" : "mensile"}`,
    periodo: `Anno ${d.anno}`,
    // Le fatture col solo totale hanno il loro foglio («Fatture col solo totale, senza IVA»):
    // qui si dice da dove vengono i numeri e quali sono ancora stime.
    sottotitolo: "Righi VP della comunicazione delle liquidazioni periodiche IVA, periodo per periodo. Gli importi preceduti da «≈» sono stime dalle fatture di periodi non ancora confermati.",
    azienda: d.azienda,
    orientamento: "orizzontale",
    riepilogo: [
      { etichetta: "Periodi confermati", valore: String(t.confermati) },
      { etichetta: "IVA esigibile (VP4)", valore: euro(t.vp4) },
      { etichetta: "IVA detratta (VP5)", valore: euro(t.vp5) },
      { etichetta: "Da versare", valore: euro(t.daVersare) },
      { etichetta: "Credito a fine periodo", valore: euro(t.aCredito) },
    ],
    colonne: [
      { intestazione: "Periodo", valore: (r) => r.periodo, larghezza: "14%" },
      { intestazione: "VP2 op. attive", valore: (r) => importo(valori(r)?.vp2, stimato(r)), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "VP3 op. passive", valore: (r) => importo(valori(r)?.vp3, stimato(r)), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "VP4 IVA esigibile", valore: (r) => importo(valori(r)?.vp4, stimato(r)), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "VP5 IVA detratta", valore: (r) => importo(valori(r)?.vp5, stimato(r)), allinea: "destra", compatta: true, larghezza: "13%" },
      { intestazione: "VP7 debito prec.", valore: (r) => (r.righi?.vp7 ? euro(r.righi.vp7) : ""), allinea: "destra", compatta: true, larghezza: "9%" },
      { intestazione: "VP8 credito prec.", valore: (r) => (r.righi?.vp8 ? euro(r.righi.vp8) : ""), allinea: "destra", compatta: true, larghezza: "9%" },
      { intestazione: "VP14 risultato", valore: risultatoLiquidazioneIva, larghezza: "16%" },
      { intestazione: "Stato", valore: (r) => r.stato, larghezza: "12%" },
    ],
    righe: d.righe,
    totali: [
      { etichetta: "IVA esigibile dei periodi confermati", valore: euro(t.vp4) },
      { etichetta: "IVA detratta dei periodi confermati", valore: euro(t.vp5) },
      { etichetta: "Totale da versare", valore: euro(t.daVersare), forte: true },
      ...(t.aCredito > 0 ? [{ etichetta: "Credito dell'ultimo periodo confermato, da riportare", valore: euro(t.aCredito), forte: true }] : []),
    ],
    vuoto: "Nessun periodo da liquidare in questo anno.",
  });
}

/**
 * Le righe per il foglio Excel: tutti i righi VP, come numeri (non testo), così lo studio può
 * sommarli e rifare i conti. Un rigo che non c'è resta vuoto, non zero: zero è un dato.
 */
export function righeExcelLiquidazioneIva(righe: readonly RigaLiquidazioneIva[]) {
  return righe.map((r) => {
    const v = valori(r);
    const x = r.righi;
    return {
      periodo: r.periodo,
      vp2: v?.vp2 ?? null, vp3: v?.vp3 ?? null, vp4: v?.vp4 ?? null, vp5: v?.vp5 ?? null,
      vp6_debito: x?.vp6_debito ?? null, vp6_credito: x?.vp6_credito ?? null,
      vp7: x?.vp7 ?? null, vp8: x?.vp8 ?? null, vp9: x?.vp9 ?? null, vp10: x?.vp10 ?? null,
      vp11: x?.vp11 ?? null, vp12: x?.vp12 ?? null, vp13: x?.vp13 ?? null,
      vp14_debito: r.saldoAnnuale ? null : x?.vp14_debito ?? null,
      vp14_credito: r.saldoAnnuale ? null : x?.vp14_credito ?? null,
      risultato: risultatoLiquidazioneIva(r),
      stato: r.righi ? r.stato : `${r.stato} · stima dalle fatture`,
    };
  });
}

/** Le colonne del foglio Excel, nell'ordine dei righi della comunicazione. */
export const COLONNE_EXCEL_LIQUIDAZIONE_IVA = [
  { header: "Periodo", key: "periodo", width: 16 },
  { header: "VP2 operazioni attive", key: "vp2", type: "number" as const, width: 18 },
  { header: "VP3 operazioni passive", key: "vp3", type: "number" as const, width: 18 },
  { header: "VP4 IVA esigibile", key: "vp4", type: "number" as const, width: 16 },
  { header: "VP5 IVA detratta", key: "vp5", type: "number" as const, width: 16 },
  { header: "VP6 IVA dovuta", key: "vp6_debito", type: "number" as const, width: 16 },
  { header: "VP6 IVA a credito", key: "vp6_credito", type: "number" as const, width: 16 },
  { header: "VP7 debito periodo prec.", key: "vp7", type: "number" as const, width: 18 },
  { header: "VP8 credito periodo prec.", key: "vp8", type: "number" as const, width: 18 },
  { header: "VP9 credito anno prec.", key: "vp9", type: "number" as const, width: 18 },
  { header: "VP10 versamenti auto UE", key: "vp10", type: "number" as const, width: 18 },
  { header: "VP11 crediti d'imposta", key: "vp11", type: "number" as const, width: 18 },
  { header: "VP12 interessi 1%", key: "vp12", type: "number" as const, width: 15 },
  { header: "VP13 acconto", key: "vp13", type: "number" as const, width: 14 },
  { header: "VP14 da versare", key: "vp14_debito", type: "number" as const, width: 16 },
  { header: "VP14 a credito", key: "vp14_credito", type: "number" as const, width: 16 },
  { header: "Risultato", key: "risultato", width: 30 },
  { header: "Stato", key: "stato", width: 30 },
];
