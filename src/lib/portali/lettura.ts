import { formatCurrency as euro } from "@/lib/formatters";
import type { NumeriPeriodo } from "@/lib/commercialista/reportTitolare";
import type { DatiReport } from "@/lib/agenzia/lavoro";
import { motiviPerdita } from "@/lib/agenzia/commerciale";
import { criticitaReport } from "@/lib/agenzia/segnalazioni";

export interface Risposta {
  tema: string;
  testo: string;
  parole: RegExp;
}
export function studio(n: NumeriPeriodo): Risposta[] {
  const varia = (x: number | null) =>
    x === null ? "Confronto annuale non disponibile." : `Variazione annua ${x > 0 ? "+" : ""}${x}%.`;
  return [
    {
      tema: "Fatturato",
      parole: /fattur|ricav|emess|vendit/i,
      testo: `Fatturato imponibile ${euro(n.emesse.imponibile)}. ${varia(n.varEmesse)}`,
    },
    {
      tema: "Acquisti",
      parole: /acquist|spes|cost|ricevut/i,
      testo: `Acquisti imponibili ${euro(n.ricevute.imponibile)}. ${varia(n.varRicevute)}`,
    },
    {
      tema: "IVA",
      parole: /\biva\b|imposta/i,
      testo: `IVA sulle fatture emesse ${euro(n.emesse.iva)}, sulle ricevute ${euro(n.ricevute.iva)}. Importi documentali, da verificare in liquidazione.`,
    },
    {
      tema: "Differenza",
      parole: /differenz|margine|saldo|util/i,
      testo: `Differenza fra imponibili ${euro(n.emesse.imponibile - n.ricevute.imponibile)}. Per calcolare il margine servono anche gli altri costi di commessa.`,
    },
  ];
}
export function marketing(d: DatiReport): Risposta[] {
  const c = d.cliente;
  const risposte = [
    {
      tema: "Lead",
      parole: /lead|contatt|richiest/i,
      testo: `${c.lead} lead nel periodo, ${d.prima.lead} nel precedente.`,
    },
    {
      tema: "Vendite",
      parole: /vendit|fatturat|chius|contratt/i,
      testo: `${c.vendite} vendite chiuse nel periodo, ${d.prima.vendite} nel precedente.`,
    },
  ];
  const m = motiviPerdita(d.commerciale?.motivi ?? []);
  if (m.length) {
    const tot = m.reduce((n, r) => n + r.n, 0);
    risposte.push({
      tema: "Opportunità perse",
      parole: /pers|perd|motivi|opportunit/i,
      testo: `Causa più frequente tra le perdite registrate: ${m[0].nome} (${m[0].n} su ${tot}). ${m[0].nome === "Motivo non scritto" ? "Registrare il motivo alla chiusura." : "Rivedere con il commerciale i casi di questo gruppo."}`,
    });
  }
  const prima = criticitaReport(c)[0];
  if (prima)
    risposte.push({
      tema: "Priorità",
      parole: /problema|priorit|fare|attenzione|azione/i,
      testo: prima.titolo + ". " + prima.azione,
    });
  return risposte;
}
export function noteGrafico(testo: string) {
  const note = new Map<string, string[]>();
  for (const riga of testo.split("\n")) {
    const m = /^\[(\d{2})\/(\d{2})\/(\d{4})\] (.+)$/.exec(riga);
    if (!m) continue;
    const giorno = m[3] + "-" + m[2] + "-" + m[1];
    note.set(giorno, [...(note.get(giorno) ?? []), m[4]]);
  }
  return note;
}
