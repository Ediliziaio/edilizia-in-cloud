/**
 * Report del periodo per il titolare dell'impresa: i numeri del periodo, la copertura dei dati, il confronto
 * con lo stesso periodo dell'anno prima e le criticità da cui lo studio sceglie le sue tre. Modulo puro.
 *
 * Regole: i numeri vengono dalle funzioni dello studio, mai ricalcolati qui con formule diverse; una
 * percentuale su base zero è «non calcolabile»; un dato che lo studio non legge è «non disponibile», mai zero.
 */
import type { PeriodoChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { concluso, type ControlloRevisione } from "@/lib/commercialista/revisioneMese";
import type { MeseCliente, RigaScaduto } from "@/lib/commercialista/schedaCliente";
import { variazione } from "@/lib/periodoReport";

export type Fascia = "1_30" | "31_60" | "61_90" | "oltre_90";
export const FASCE: ReadonlyArray<{ value: Fascia; label: string }> = [
  { value: "1_30", label: "fino a 30 giorni" },
  { value: "31_60", label: "31-60 giorni" },
  { value: "61_90", label: "61-90 giorni" },
  { value: "oltre_90", label: "oltre 90 giorni" },
];
export interface RigaFascia { verso: "entrata" | "uscita"; fascia: Fascia; quante: number; residuo: number }

/** Una criticità come la salva lo studio. `responsabile`: «impresa», «studio» o l'id di un collega. */
export interface CriticitaReport { chiave: string; titolo: string; motivo: string; azione: string; responsabile: string; scadenza: string | null }
export interface ReportSalvato {
  stato: "bozza" | "consegnato"; commento: string | null; criticita: CriticitaReport[]; revisione: number;
  aggiornato_da: string | null; aggiornato_il: string | null; consegnato_da: string | null; consegnato_il: string | null;
}

const arrotonda = (n: number) => Math.round(n * 100) / 100;

export interface Totali { documenti: number; imponibile: number; iva: number }
export interface NumeriPeriodo {
  emesse: Totali; ricevute: Totali;
  /** Stesso periodo dell'anno prima; null se l'andamento non copre quei mesi. */
  emessePrima: Totali | null; ricevutePrima: Totali | null;
  /** Variazione dell'imponibile in %; null = non calcolabile (base zero o niente da confrontare). */
  varEmesse: number | null; varRicevute: number | null;
  daContabilizzare: number;
  mesi: MeseCliente[];
}

const meseDi = (r: MeseCliente) => r.mese.slice(0, 7);
function mesiDelPeriodo(periodo: PeriodoChiusura, anniPrima = 0): string[] {
  const [a, m] = periodo.dal.split("-").map(Number);
  const quanti = periodo.tipo === "mese" ? 1 : periodo.tipo === "trimestre" ? 3 : 12;
  return Array.from({ length: quanti }, (_, i) => `${a - anniPrima}-${String(m + i).padStart(2, "0")}`);
}
function somma(righe: MeseCliente[], verso: "emesse" | "ricevute"): Totali {
  return {
    documenti: righe.reduce((t, r) => t + Number(r[verso]), 0),
    imponibile: arrotonda(righe.reduce((t, r) => t + Number(r[`${verso}_imponibile`]), 0)),
    iva: arrotonda(righe.reduce((t, r) => t + Number(r[`${verso}_iva`]), 0)),
  };
}

/** Somme del periodo e dello stesso periodo dell'anno prima, dall'andamento mensile del cliente. */
export function numeriPeriodo(andamento: MeseCliente[], periodo: PeriodoChiusura): NumeriPeriodo {
  const ora = mesiDelPeriodo(periodo), prima = mesiDelPeriodo(periodo, 1);
  const mesi = andamento.filter((r) => ora.includes(meseDi(r)));
  const mesiPrima = andamento.filter((r) => prima.includes(meseDi(r)));
  const coperto = mesiPrima.length === prima.length;
  const emesse = somma(mesi, "emesse"), ricevute = somma(mesi, "ricevute");
  const emessePrima = coperto ? somma(mesiPrima, "emesse") : null, ricevutePrima = coperto ? somma(mesiPrima, "ricevute") : null;
  return {
    emesse, ricevute, emessePrima, ricevutePrima, mesi,
    varEmesse: emessePrima ? variazione(emesse.imponibile, emessePrima.imponibile) : null,
    varRicevute: ricevutePrima ? variazione(ricevute.imponibile, ricevutePrima.imponibile) : null,
    daContabilizzare: mesi.reduce((t, r) => t + Number(r.da_contabilizzare), 0),
  };
}

/** Le fasce di un verso, sempre tutte e quattro, nell'ordine; il totale è la somma dei residui. */
export function fasceVerso(righe: RigaFascia[], verso: "entrata" | "uscita") {
  const fasce = FASCE.map((f) => {
    const r = righe.find((x) => x.verso === verso && x.fascia === f.value);
    return { ...f, quante: Number(r?.quante ?? 0), residuo: arrotonda(Number(r?.residuo ?? 0)) };
  });
  return { fasce, totale: arrotonda(fasce.reduce((t, f) => t + f.residuo, 0)), quante: fasce.reduce((t, f) => t + f.quante, 0) };
}

/** Quanto sono completi i dati del periodo: è la prima cosa che il titolare deve sapere prima di leggere i numeri. */
export function coperturaDati(controlli: ControlloRevisione[] | null, numeri: NumeriPeriodo | null, chiuso: boolean): { completa: boolean; righe: string[] } {
  const righe: string[] = [];
  if (!controlli) righe.push("La revisione del periodo non è stata letta: non si sa quali controlli sono fatti.");
  else {
    const fatti = controlli.filter((c) => concluso(c.stato));
    const mancano = controlli.filter((c) => !concluso(c.stato));
    righe.push(`${fatti.length} controlli su ${controlli.length} conclusi${mancano.length ? `; mancano ${mancano.map((c) => c.label.toLowerCase()).join(", ")}` : ""}.`);
    const riaperti = controlli.filter((c) => c.riaperto.length);
    if (riaperti.length) righe.push(`Cambiato dopo la verifica: ${riaperti.map((c) => c.label.toLowerCase()).join(", ")}.`);
  }
  if (numeri?.daContabilizzare) righe.push(`${numeri.daContabilizzare} fatture ricevute ancora da contabilizzare: gli acquisti possono crescere.`);
  righe.push(chiuso ? "Revisione chiusa dallo studio." : "Revisione non ancora chiusa: i numeri possono cambiare.");
  const completa = !!controlli && controlli.every((c) => concluso(c.stato) && !c.riaperto.length) && !numeri?.daContabilizzare && chiuso;
  return { completa, righe };
}

export interface CriticitaProposta extends CriticitaReport { peso: number; pagina: string | null }

const euro = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/**
 * Le criticità che i numeri suggeriscono, dalla più grave. Lo studio ne sceglie al massimo tre e le riscrive:
 * qui c'è solo il punto di partenza, con il motivo in cifre e la pagina dell'azienda dove si vede.
 */
export function criticitaProposte(d: {
  numeri: NumeriPeriodo | null; fasce: RigaFascia[] | null; scaduti: RigaScaduto[] | null;
  controlli: ControlloRevisione[] | null; banca: { da_lavorare: number } | null;
}): CriticitaProposta[] {
  const out: CriticitaProposta[] = [];
  const crediti = d.fasce ? fasceVerso(d.fasce, "entrata") : null, debiti = d.fasce ? fasceVerso(d.fasce, "uscita") : null;
  const totCrediti = crediti?.totale ?? Number(d.scaduti?.find((r) => r.verso === "entrata")?.totale ?? 0);
  const totDebiti = debiti?.totale ?? Number(d.scaduti?.find((r) => r.verso === "uscita")?.totale ?? 0);
  if (totCrediti > 0) {
    const vecchi = crediti?.fasce.find((f) => f.value === "oltre_90")?.residuo ?? 0;
    out.push({ chiave: "crediti_scaduti", titolo: "Crediti scaduti da incassare", peso: 50 + (vecchi > 0 ? 30 : 0),
      motivo: `${euro(totCrediti)} di fatture scadute e non incassate${vecchi > 0 ? `, di cui ${euro(vecchi)} da oltre 90 giorni` : ""}.`,
      azione: "Sollecitare i clienti, partendo dai più vecchi.", responsabile: "impresa", scadenza: null, pagina: "/azienda/scadenzario" });
  }
  if (totDebiti > 0) {
    const vecchi = debiti?.fasce.find((f) => f.value === "oltre_90")?.residuo ?? 0;
    out.push({ chiave: "debiti_scaduti", titolo: "Fornitori da pagare in ritardo", peso: 40 + (vecchi > 0 ? 20 : 0),
      motivo: `${euro(totDebiti)} di debiti scaduti${vecchi > 0 ? `, di cui ${euro(vecchi)} da oltre 90 giorni` : ""}.`,
      azione: "Verificare se sono già pagati o concordare un piano.", responsabile: "impresa", scadenza: null, pagina: "/azienda/scadenzario" });
  }
  const attesa = (d.controlli ?? []).filter((c) => c.stato === "attesa_impresa");
  if (attesa.length) out.push({ chiave: "attesa_impresa", titolo: "Documenti che lo studio aspetta", peso: 60,
    motivo: `Lo studio aspetta l'impresa per: ${attesa.map((c) => c.label.toLowerCase()).join(", ")}.`,
    azione: "Mandare allo studio quanto manca.", responsabile: "impresa", scadenza: null, pagina: null });
  if (d.numeri?.daContabilizzare) out.push({ chiave: "da_contabilizzare", titolo: "Acquisti non ancora registrati", peso: 35,
    motivo: `${d.numeri.daContabilizzare} fatture ricevute del periodo non sono ancora contabilizzate: costi e IVA sono incompleti.`,
    azione: "Contabilizzarle prima di leggere il risultato.", responsabile: "studio", scadenza: null, pagina: "/azienda/documenti/fatture-ricevute" });
  if (d.banca && d.banca.da_lavorare > 0) out.push({ chiave: "banca", titolo: "Movimenti bancari senza documento", peso: 30,
    motivo: `${d.banca.da_lavorare} movimenti del conto non sono ancora abbinati a una fattura o a una spesa.`,
    azione: "Abbinarli o dire cosa sono.", responsabile: "impresa", scadenza: null, pagina: "/azienda/tesoreria?tab=riconciliazione" });
  const n = d.numeri;
  if (n && n.varEmesse !== null && n.varEmesse <= -20) out.push({ chiave: "calo_fatturato", titolo: "Fatturato in calo", peso: 45 + Math.min(30, Math.abs(n.varEmesse) / 2),
    motivo: `Imponibile emesso ${euro(n.emesse.imponibile)} contro ${euro(n.emessePrima!.imponibile)} dello stesso periodo dell'anno prima (${n.varEmesse}%).`,
    azione: "Capire se è un ritardo di fatturazione (SAL non emessi) o meno lavoro.", responsabile: "impresa", scadenza: null, pagina: "/azienda/documenti" });
  if (n && n.emesse.imponibile > 0 && n.ricevute.imponibile > n.emesse.imponibile) out.push({ chiave: "acquisti_oltre_vendite", titolo: "Acquisti oltre il fatturato", peso: 40,
    motivo: `Nel periodo gli acquisti (${euro(n.ricevute.imponibile)}) superano il fatturato (${euro(n.emesse.imponibile)}). Può essere un anticipo di materiali: va guardato per commessa.`,
    azione: "Verificare su quali commesse sono andati i costi.", responsabile: "studio", scadenza: null, pagina: "/azienda/controllo-gestione" });
  return out.sort((a, b) => b.peso - a.peso);
}

/** Le tre di partenza: quelle salvate se c'è un report, altrimenti le tre più gravi proposte. */
export function criticitaIniziali(salvato: ReportSalvato | null | undefined, proposte: CriticitaProposta[]): CriticitaReport[] {
  if (salvato) return salvato.criticita;
  return proposte.slice(0, 3).map(({ peso: _peso, pagina: _pagina, ...c }) => c);
}

/** Cosa manca per poter salvare: ogni criticità con titolo e motivo. */
export function erroriCriticita(c: CriticitaReport[]): string[] {
  const e: string[] = [];
  c.forEach((x, i) => {
    if (x.titolo.trim().length < 3) e.push(`Criticità ${i + 1}: manca il titolo.`);
    if (x.motivo.trim().length < 5) e.push(`Criticità ${i + 1}: scrivi il motivo.`);
  });
  if (c.length > 3) e.push("Al massimo tre criticità.");
  return e;
}

/** «+12%», «-8%», «non calcolabile». */
export const testoVariazione = (v: number | null) => (v === null ? "non calcolabile" : `${v > 0 ? "+" : ""}${v}%`);
