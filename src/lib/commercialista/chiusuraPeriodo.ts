/** Chiusura del mese o del trimestre: cosa manca e a che punto è ogni cliente. Modulo puro. */
import { giornoIso } from "@/lib/periodoReport";

const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

export interface PeriodoChiusura { codice: string; label: string; dal: string; al: string; tipo: "mese" | "trimestre" | "anno"; finito: boolean }

/** «2026-11», «2026-T4» o «2026»; null se non è un periodo. */
export function periodoDaCodice(codice: string | null, oggi = new Date()): PeriodoChiusura | null {
  const m = /^(20\d{2})(?:-(?:(0[1-9]|1[0-2])|T([1-4])))?$/.exec(codice ?? "");
  if (!m) return null;
  const anno = Number(m[1]), tipo = m[2] ? "mese" : m[3] ? "trimestre" : "anno";
  const primo = m[2] ? Number(m[2]) - 1 : m[3] ? (Number(m[3]) - 1) * 3 : 0;
  const quanti = tipo === "mese" ? 1 : tipo === "trimestre" ? 3 : 12;
  const al = giornoIso(new Date(anno, primo + quanti, 0));
  return { codice: m[0], tipo, dal: giornoIso(new Date(anno, primo, 1)), al, finito: al < giornoIso(oggi),
    label: tipo === "mese" ? `${MESI[primo]} ${anno}` : tipo === "trimestre" ? `${m[3]}° trimestre ${anno}` : `Anno ${anno}` };
}

/** I mesi e i trimestri tra cui scegliere, dal più recente. */
export function periodiChiusura(oggi = new Date()): { mesi: PeriodoChiusura[]; trimestri: PeriodoChiusura[]; anni: PeriodoChiusura[] } {
  const a = oggi.getFullYear(), m = oggi.getMonth(), q = Math.floor(m / 3);
  const codici = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => periodoDaCodice(f(i), oggi)!);
  return {
    mesi: codici(15, (i) => giornoIso(new Date(a, m - i, 1)).slice(0, 7)),
    trimestri: codici(7, (i) => { const t = a * 4 + q - i; return `${Math.floor(t / 4)}-T${(t % 4) + 1}`; }),
    anni: codici(3, (i) => String(a - i)),
  };
}

/** L'ultimo mese finito: è quello che di solito si sta chiudendo. */
export const codiceUltimoMese = (oggi = new Date()) => giornoIso(new Date(oggi.getFullYear(), oggi.getMonth() - 1, 1)).slice(0, 7);

export const CONTROLLI_MANUALI = [
  { value: "documenti_ricevuti", breve: "Documenti", label: "Documenti ricevuti dal cliente" },
  { value: "banca", breve: "Banca", label: "Banca riconciliata" },
  { value: "registri_iva", breve: "Registri IVA", label: "Registri IVA controllati" },
  { value: "prima_nota", breve: "Prima nota", label: "Prima nota registrata" },
  { value: "f24", breve: "F24", label: "F24 preparati" },
] as const;

export interface RigaChiusura {
  company_id: string; emesse: number; ricevute: number; bozze: number; scartate: number;
  da_contabilizzare: number; senza_importi: number; possibili_doppioni: number;
  iva_periodicita: string | null; iva_regime: string | null; lipe_confermate: number; lipe_inviate: number; mesi_chiusi_azienda: number;
  stato: "aperta" | "chiusa"; controlli: string[]; nota: string | null; fotografia: Record<string, number> | null;
  chiusa_da: string | null; chiusa_il: string | null; revisione: number;
}

export interface ControlloDocumenti { chiave: string; testo: string; quanti: number; pagina: string }
/** I controlli che si fanno da soli, ciascuno con la pagina dell'azienda dove si sistema. */
export function controlliDocumenti(r: RigaChiusura): ControlloDocumenti[] {
  const voce = (chiave: string, quanti: number, zero: string, uno: string, tanti: string, pagina: string) => ({ chiave, quanti, pagina, testo: quanti === 0 ? zero : `${quanti} ${quanti === 1 ? uno : tanti}` });
  return [
    voce("scartate", r.scartate, "Nessuno scarto SdI", "fattura scartata dallo SdI", "fatture scartate dallo SdI", "/azienda/documenti?sdi=scartata"),
    voce("bozze", r.bozze, "Nessuna bozza", "fattura in bozza", "fatture in bozza", "/azienda/documenti?stato=bozza"),
    voce("da_contabilizzare", r.da_contabilizzare, "Ricevute contabilizzate", "ricevuta da contabilizzare", "ricevute da contabilizzare", "/azienda/documenti/fatture-ricevute?filtro=da_contabilizzare"),
    voce("senza_importi", r.senza_importi, "Importi completi", "documento senza importi", "documenti senza importi", "/azienda/documenti"),
    voce("possibili_doppioni", r.possibili_doppioni, "Nessun possibile doppione", "possibile doppione", "possibili doppioni", "/azienda/documenti"),
  ];
}

/** La LIPE del trimestre, quando l'azienda la deve. null = non riguarda questo periodo o questo regime. */
export function statoLipe(r: RigaChiusura, periodo: PeriodoChiusura): "inviata" | "confermata" | "manca" | null {
  if (periodo.tipo !== "trimestre" || r.iva_regime !== "ordinario" || !r.iva_periodicita) return null;
  return r.lipe_inviate > 0 ? "inviata" : r.lipe_confermate > 0 ? "confermata" : "manca";
}

export const coseAperte = (r: RigaChiusura) => controlliDocumenti(r).reduce((t, c) => t + c.quanti, 0);

/** Passi fatti su passi totali: cinque automatici, cinque a mano, più la LIPE quando c'è. */
export function avanzamento(r: RigaChiusura, periodo: PeriodoChiusura): { fatti: number; totale: number } {
  const lipe = statoLipe(r, periodo);
  return {
    fatti: controlliDocumenti(r).filter((c) => c.quanti === 0).length + CONTROLLI_MANUALI.filter((c) => r.controlli.includes(c.value)).length + (lipe && lipe !== "manca" ? 1 : 0),
    totale: 5 + CONTROLLI_MANUALI.length + (lipe ? 1 : 0),
  };
}

export type SituazioneChiusura = "chiusa" | "cambiata" | "pronta" | "da_lavorare";
const FOTO: [string, string][] = [["emesse", "emesse"], ["ricevute", "ricevute"], ["bozze", "bozze"], ["scartate", "scartate"], ["da_contabilizzare", "da contabilizzare"], ["senza_importi", "senza importi"], ["possibili_doppioni", "possibili doppioni"]];

/** Cosa è diverso da quando il periodo è stato chiuso: «emesse 12 → 13». */
export function cambiatoDopo(r: RigaChiusura): string[] {
  if (r.stato !== "chiusa" || !r.fotografia) return [];
  const ora = r as unknown as Record<string, number>;
  return FOTO.filter(([k]) => r.fotografia![k] !== undefined && Number(r.fotografia![k]) !== Number(ora[k])).map(([k, t]) => `${t} ${r.fotografia![k]} → ${ora[k]}`);
}

export function situazione(r: RigaChiusura, periodo: PeriodoChiusura): SituazioneChiusura {
  if (r.stato === "chiusa") return cambiatoDopo(r).length ? "cambiata" : "chiusa";
  const a = avanzamento(r, periodo);
  return a.fatti === a.totale ? "pronta" : "da_lavorare";
}
