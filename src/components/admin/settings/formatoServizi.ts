/** Testi e formati condivisi dal registro pagamenti e dalla scheda cliente. */
import { normalizzaScaglioni } from "@/components/admin/clienti-marketing/provvigioni";
import { unaTantum, type ContrattoConti } from "./contiServizi";

export interface ContrattoRiga extends ContrattoConti {
  contact_id: string | null;
  company_id: string | null;
  cliente_nome: string;
  commerciale: string | null;
  product_line_id: string;
  provvigione_pct: number | null;
  provvigione_scaglioni: unknown;
  note?: string | null;
}
export interface Servizio { id: string; nome: string; colore: string | null }

/** I centesimi si scrivono solo quando ci sono: 700 € ma 122,50 €. */
const decimali = (n: number) => { const d = Math.round((n || 0) * 100) % 100 === 0 ? 0 : 2; return { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: true }; };
export const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", ...decimali(n) }).format(n || 0);
/** Solo il numero, per le caselle: la valuta è scontata e lo spazio poco. */
export const cifra = (n: number) => new Intl.NumberFormat("it-IT", decimali(n)).format(n || 0);
/** Oggi in ora locale, YYYY-MM-DD: con toISOString di notte sarebbe ancora ieri. */
export const oggiLocale = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const data = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`);
export const meseAnno = (d: string) => data(d).toLocaleDateString("it-IT", { month: "short", year: "numeric" });
export const meseEsteso = (d: string) => data(d).toLocaleDateString("it-IT", { month: "long", year: "numeric" });
export const meseBreve = (d: string) => data(d).toLocaleDateString("it-IT", { month: "short" });

/** «10 gen». */
export const giornoMese = (d: string) => data(d).toLocaleDateString("it-IT", { day: "numeric", month: "short" });

/** «10 gen», con l'anno quando non è quello in corso. */
export const giornoAnno = (d: string) => (d.slice(0, 4) === oggiLocale().slice(0, 4) ? giornoMese(d) : data(d).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }));

/** «scade tra 12 giorni», «scaduto il 3 dic». */
export const testoScadenza = (scadenza: string, giorni: number) =>
  giorni < 0 ? `scaduto il ${giornoAnno(scadenza)}` : giorni === 0 ? "scade oggi" : giorni === 1 ? "scade domani" : `scade tra ${giorni} giorni`;

/** «400 € il 10 nov · 100 € il 5 dic». */
export const elencoPagamenti = (pagamenti: { importo: number; data: string }[]) =>
  [...pagamenti].sort((a, b) => a.data.localeCompare(b.data))
    .map((p) => `${eur(Number(p.importo))} il ${giornoMese(p.data)}`).join(" · ");

const MODELLO: Record<string, string> = { retainer_fisso: "Canone fisso", provvigione: "Provvigione", performance: "Performance", una_tantum: "Una tantum" };

export function descrizioneModello(r: ContrattoRiga): string {
  const nome = MODELLO[r.billing_model] ?? r.billing_model;
  if (r.billing_model !== "provvigione") return nome;
  const s = normalizzaScaglioni(r.provvigione_scaglioni);
  if (s.length) return `${nome} a scaglioni ${s[0].pct.toLocaleString("it-IT")}% → ${s[s.length - 1].pct.toLocaleString("it-IT")}%`;
  return r.provvigione_pct != null ? `${nome} ${r.provvigione_pct.toLocaleString("it-IT")}%` : nome;
}
export function importoContratto(r: ContrattoRiga): string {
  if (r.billing_model === "provvigione") return r.importo ? `circa ${eur(r.importo)} al mese` : "variabile";
  return `${eur(r.importo ?? 0)}${unaTantum(r) ? " una volta" : r.ricorrenza === "annuale" ? " l'anno" : " al mese"}`;
}

/** Il promemoria per chi è in ritardo: mesi e importi, in tono cortese. */
export function testoSollecito(mesi: { periodo: string; importo: number; servizio: string | null }[]): string {
  const piuServizi = new Set(mesi.map((m) => m.servizio)).size > 1;
  const totale = mesi.reduce((t, m) => t + m.importo, 0);
  return [
    "Buongiorno,",
    mesi.length === 1 ? "da un controllo risulta ancora da saldare questo importo:" : "da un controllo risultano ancora da saldare questi importi:",
    "",
    ...mesi.map((m) => `- ${meseEsteso(m.periodo)}${piuServizi && m.servizio ? ` (${m.servizio})` : ""}: ${eur(m.importo)}`),
    ...(mesi.length > 1 ? [`Totale: ${eur(totale)}`] : []),
    "",
    "Se ha già pagato, non tenga conto di questo messaggio. Altrimenti mi può dire quando prevede di farlo?",
    "Grazie.",
  ].join("\n");
}
