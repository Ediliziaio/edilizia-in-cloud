import { differenceInCalendarDays, parseISO } from "date-fns";
import { formatDateIt } from "@/lib/formatters";
import { numeroOperativo, type ControlloPagamento, type EccezioneOperativa, type RischioMateriale } from "./operazioni";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

/** I motivi in parole semplici, uno per tipo di problema: i numeri riga per riga stanno nel dettaglio. */
const MOTIVI: Record<string, string> = {
  quantita: "In fattura c’è più merce di quella ricevuta",
  prezzo: "Il prezzo in fattura è diverso dall’ordine",
  articolo: "Un articolo o la sua unità di misura non corrisponde",
  ordine: "Non si trova l’ordine d’acquisto citato",
  righe: "Le righe della fattura non sono leggibili",
  divisa: "La fattura è in un’altra valuta",
  rettifica: "La fattura è da rettificare",
  ddt_su_piu_fatture: "La stessa bolla è citata in più fatture",
  ordine_su_piu_fatture: "Più fatture citano lo stesso ordine",
};
export const FRASI_ECCEZIONI = [...Object.values(MOTIVI), "Controlla i riferimenti del documento",
  "Carica la bolla o collegala", "Scegli la bolla giusta", "Controlla e conferma prima di pagare", "Sollecita il fornitore", "Ordina il materiale"];

export const giorniDiRitardo = (scadenza: string | null | undefined, oggi: string) =>
  scadenza ? Math.max(0, differenceInCalendarDays(parseISO(oggi), parseISO(scadenza.slice(0, 10)))) : 0;

export function motiviInBreve(e: Pick<EccezioneOperativa, "tipo" | "dati">, t: Traduci): string[] {
  if (e.tipo === "cantiere") {
    const m = e.dati as RischioMateriale;
    return [t("{quantita} {unita} senza consegna in tempo", { quantita: numeroOperativo(m.mancante), unita: m.unita ?? "" }) + " · " + t("serve il {data}", { data: formatDateIt(m.serve) })];
  }
  const { ddt = [], problemi = [] } = e.dati as ControlloPagamento;
  const nome = (d: (typeof ddt)[number]) => d.numero ? `${t("Bolla")} ${d.numero}` : t("Riferimento bolla incompleto");
  const ambigue = ddt.filter(d => d.candidati > 1), altre = ddt.filter(d => !(d.candidati > 1));
  const tipi = [...new Set(problemi.map(p => MOTIVI[p.tipo] ?? "Controlla i riferimenti del documento"))];
  const motivi = [
    ...ambigue.map(d => t("{r} · più bolle possibili", { r: nome(d) })),
    ...(altre.length > 3 ? [t("{n} bolle citate in fattura ancora da caricare o collegare", { n: altre.length })]
      : altre.map(d => t(d.candidati === 0 ? "{r} · da reperire" : "{r} · da collegare", { r: nome(d) }))),
    ...tipi.map(testo => t(testo)),
  ];
  return motivi.length ? motivi : ["—"];
}

/** Il passo che chiude l'eccezione. */
export function cosaFare(e: Pick<EccezioneOperativa, "tipo" | "dati">): string {
  if (e.tipo === "cantiere") return (e.dati as RischioMateriale).ordini.length ? "Sollecita il fornitore" : "Ordina il materiale";
  const { ddt = [] } = e.dati as ControlloPagamento;
  if (ddt.some(d => !(d.candidati > 1))) return "Carica la bolla o collegala";
  return ddt.length ? "Scegli la bolla giusta" : "Controlla e conferma prima di pagare";
}

export type ColonnaEccezioni = "titolo" | "tipo" | "fornitore" | "importo" | "responsabile" | "scadenza";
/** «scadenza» o «-scadenza»; chi non ha il valore va sempre in fondo. Vuoto: l'ordine del server. */
export function ordinaEccezioni(righe: EccezioneOperativa[], ordine: string, leggi: { fornitore: (e: EccezioneOperativa) => string; importo: (e: EccezioneOperativa) => number | null }) {
  if (!ordine) return righe;
  const verso = ordine.startsWith("-") ? -1 : 1, chiave = ordine.replace("-", "") as ColonnaEccezioni;
  const valore = (e: EccezioneOperativa) => chiave === "fornitore" ? leggi.fornitore(e) : chiave === "importo" ? leggi.importo(e)
    : chiave === "responsabile" ? e.nome_responsabile : e[chiave];
  return [...righe].sort((a, b) => {
    const x = valore(a), y = valore(b), vuotoX = x == null || x === "", vuotoY = y == null || y === "";
    if (vuotoX || vuotoY) return Number(vuotoX) - Number(vuotoY);
    return verso * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "it", { numeric: true }));
  });
}
