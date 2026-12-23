/**
 * Il report al cliente in CSV: gli stessi numeri del report, nient'altro (§9: «solo i dati consentiti»).
 * Una riga per misura, con sezione, valore di adesso e del periodo prima. Spesa assente = cella vuota, mai 0.
 */
import { confronti, passiImbuto, type DatiReport } from "./lavoro";
import { criticitaReport } from "./segnalazioni";

const cent = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
const euroTesto = (n: number) => `${cent(n)!.toFixed(2).replace(".", ",")} €`;
const variazioneTesto = (d: number | null) => (d === null ? null : d === 0 ? "invariato" : `${Math.abs(d)}% ${d > 0 ? "in più" : "in meno"}`);

export const INTESTAZIONI_REPORT = ["Sezione", "Voce", "Adesso", "Periodo prima", "Nota"];

export function righeReportCsv(d: DatiReport): (string | number | null)[][] {
  const r: (string | number | null)[][] = [];
  for (const c of confronti(d)) r.push(["Confronto", c.titolo, c.euro ? cent(c.adesso) : c.adesso, c.euro ? cent(c.prima) : c.prima, variazioneTesto(c.delta)]);
  for (const p of passiImbuto(d.imbuto, d.imbuto_prima)) r.push(["Dal lead alla vendita", p.titolo, p.n, p.prima, p.chiave === "lead" ? null : `${Math.round(p.quota * 100)}% dei lead`]);
  for (const c of d.campagne) {
    const spesa = c.spesa && c.spesa > 0 ? c.spesa : null;
    r.push(["Campagne", c.campagna, c.lead, null, [spesa === null ? "spesa non registrata" : `spesa ${euroTesto(spesa)}`, `vendite ${c.vendite}`, c.valore ? `valore ${euroTesto(c.valore)}` : null].filter(Boolean).join(" · ")]);
  }
  criticitaReport(d.cliente).forEach((s, i) => r.push(["Punti da seguire", `${i + 1}. ${s.titolo}`, null, null, `${s.osservato} · Cosa facciamo: ${s.azione} · Chi: ${s.responsabile}`]));
  return r;
}
