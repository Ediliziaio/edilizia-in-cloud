/** Come va il commerciale dei clienti e cosa è collegato. Modulo puro: le regole dei conti stanno nel database (vendite_opportunita, vendite_appuntamenti). */
import { MOTIVI_PERDITA_DEFAULT, etichettaMotivo } from "@/lib/opportunita/motiviPerdita";
import { dataBreve, giornoIso } from "@/lib/periodoReport";

export interface Conteggi {
  nuove: number; convertite: number; vinte: number; perse: number; aperte: number; ferme: number; venduto: number; in_trattativa: number; giorni_vinte: number;
  appuntamenti: number; effettuati: number; non_presentati: number; senza_esito: number;
}
/** venditore_id nullo = opportunità o appuntamenti che nessuno ha in carico. */
export interface Venditore extends Conteggi { company_id: string; azienda: string; venditore_id: string | null; nome: string | null }
export interface Fase { company_id: string; pipeline: string | null; fase: string | null; n: number; ferme: number; valore: number }
export interface Motivo { company_id: string; motivo: string | null; n: number }
export interface Prima { company_id: string; nuove: number; vinte: number; perse: number; venduto: number; appuntamenti: number }
export interface DatiCommerciale { venditori: Venditore[]; fasi: Fase[]; motivi: Motivo[]; prima?: Prima[] }

const CHIAVI: readonly (keyof Conteggi)[] = ["nuove", "convertite", "vinte", "perse", "aperte", "ferme", "venduto", "in_trattativa", "giorni_vinte", "appuntamenti", "effettuati", "non_presentati", "senza_esito"];
export const somma = (righe: readonly Conteggi[]): Conteggi => Object.fromEntries(CHIAVI.map((k) => [k, righe.reduce((t, r) => t + r[k], 0)])) as unknown as Conteggi;
export const sommaPrima = (righe: readonly Prima[]) => ({
  nuove: righe.reduce((t, r) => t + r.nuove, 0), vinte: righe.reduce((t, r) => t + r.vinte, 0), perse: righe.reduce((t, r) => t + r.perse, 0),
  venduto: righe.reduce((t, r) => t + r.venduto, 0), appuntamenti: righe.reduce((t, r) => t + r.appuntamenti, 0),
});

const quota = (a: number, b: number) => (b > 0 ? a / b : null);
/** Dove non c'è niente da dividere il tasso è nullo: «0%» direbbe che è andata male. */
export const tassi = (c: Conteggi) => ({
  chiusura: quota(c.vinte, c.vinte + c.perse), conversione: quota(c.convertite, c.nuove), presenza: quota(c.effettuati, c.effettuati + c.non_presentati),
  medio: quota(c.venduto, c.vinte), giorni: quota(c.giorni_vinte, c.vinte),
});
export const pct = (q: number | null) => (q === null ? "—" : `${Math.round(q * 100)}%`);

export interface ClienteCommerciale extends Conteggi { company_id: string; azienda: string; prima: Prima | null; inCarico: number; scoperte: number }
export function perCliente(d: DatiCommerciale): ClienteCommerciale[] {
  const ids = [...new Set(d.venditori.map((v) => v.company_id))];
  return ids.map((id) => {
    const suoi = d.venditori.filter((v) => v.company_id === id);
    return { company_id: id, azienda: suoi[0].azienda, ...somma(suoi), prima: d.prima?.find((p) => p.company_id === id) ?? null,
      inCarico: suoi.filter((v) => v.venditore_id).length, scoperte: suoi.find((v) => !v.venditore_id)?.aperte ?? 0 };
  }).sort((a, b) => b.venduto - a.venduto || b.aperte - a.aperte || a.azienda.localeCompare(b.azienda, "it"));
}

/** Cosa dire al cliente sul suo commerciale. Un confronto di chiusura vuole almeno 10 trattative concluse da una parte e dall'altra. */
export function segnaliCommerciale(c: ClienteCommerciale): string[] {
  const out: string[] = [], p = c.prima;
  const adesso = tassi(c).chiusura, allora = p ? quota(p.vinte, p.vinte + p.perse) : null;
  if (p && adesso !== null && allora !== null && c.vinte + c.perse >= 10 && p.vinte + p.perse >= 10 && adesso < allora - 0.1) out.push(`Chiusura scesa dal ${pct(allora)} al ${pct(adesso)}`);
  if (c.scoperte > 0) out.push(c.scoperte === 1 ? "1 opportunità aperta senza venditore" : `${c.scoperte.toLocaleString("it-IT")} opportunità aperte senza venditore`);
  if (c.senza_esito >= 3 && c.senza_esito > c.effettuati + c.non_presentati) out.push(`${c.senza_esito} appuntamenti passati senza esito: la presenza non si può misurare`);
  return out;
}

/** Lo stesso motivo scritto con maiuscole o dall'elenco standard è uno solo. */
export function motiviPerdita(motivi: readonly Motivo[]): { nome: string; n: number }[] {
  const conti = new Map<string, { nome: string; n: number }>();
  for (const m of motivi) {
    const nome = m.motivo ? etichettaMotivo(m.motivo, MOTIVI_PERDITA_DEFAULT) : "Motivo non scritto", k = nome.trim().toLowerCase();
    conti.set(k, { nome: conti.get(k)?.nome ?? nome, n: (conti.get(k)?.n ?? 0) + m.n });
  }
  return [...conti.values()].sort((a, b) => b.n - a.n);
}

// ─── Collegamenti ───────────────────────────────────────────────────────────
export interface AccountPubblicitario { id: string; nome: string; valuta: string | null; stato: string | null; spesa_30: number | null; ultima_spesa: string | null; aggiornato: string | null }
export interface Collegamento {
  company_id: string; azienda: string; meta: { stato: string; salute: string | null; ultimo_ok: string | null } | null;
  google: { stato: string; account: string | null; ultimo_ok: string | null; errore: boolean } | null;
  account: AccountPubblicitario[]; account_non_scelti: number; pagine: { nome: string; business: string | null }[]; moduli: number; ultimo_lead_meta: string | null;
}
export interface Stato { testo: string; esito: "bene" | "attenzione" | "fuori" | "assente" }

export function statoMeta(c: Collegamento): Stato {
  if (!c.meta || c.meta.stato === "disconnected") return { testo: "Non collegato", esito: "assente" };
  if (c.meta.stato !== "connected") return { testo: "Accesso scaduto, va ricollegato", esito: "fuori" };
  if (c.account.length === 0) return { testo: "Collegato, nessun account pubblicitario scelto", esito: "attenzione" };
  if (c.meta.salute && c.meta.salute !== "ok") return { testo: "Collegato, con errori recenti", esito: "attenzione" };
  return { testo: "Collegato", esito: "bene" };
}
export function statoGoogle(c: Collegamento): Stato {
  if (!c.google || ["disconnected", "revoked"].includes(c.google.stato)) return { testo: "Non collegato", esito: "assente" };
  if (c.google.stato === "needs_customer_selection") return { testo: "Collegato, va scelto l’account", esito: "attenzione" };
  if (c.google.stato !== "connected") return { testo: "Accesso da rinnovare", esito: "fuori" };
  return c.google.errore ? { testo: "Collegato, con errori recenti", esito: "attenzione" } : { testo: "Collegato", esito: "bene" };
}
/** I codici sono quelli di Meta; uno che non conosciamo non si interpreta. */
const STATI_ACCOUNT: Record<string, string> = { "2": "Disattivato da Meta", "3": "Pagamento non riuscito", "7": "In revisione da Meta", "8": "Pagamento in attesa", "9": "Pagamento in ritardo", "100": "In chiusura", "101": "Chiuso" };
export const statoAccount = (a: AccountPubblicitario): string | null => (a.stato ? STATI_ACCOUNT[a.stato] ?? null : null);

/** Cosa va sistemato, dal più urgente. */
export function daSistemare(c: Collegamento): string[] {
  const out: string[] = [], m = statoMeta(c), g = statoGoogle(c);
  if (m.esito === "fuori" || m.esito === "attenzione") out.push(`Meta: ${m.testo.toLowerCase()}`);
  if (g.esito === "fuori" || g.esito === "attenzione") out.push(`Google Ads: ${g.testo.toLowerCase()}`);
  for (const a of c.account) { const s = statoAccount(a); if (s) out.push(`${a.nome}: ${s.toLowerCase()}`); }
  if (m.esito !== "assente" && c.pagine.length > 0 && c.moduli === 0) out.push("Nessun modulo lead attivo: i lead di Facebook non entrano");
  if (m.esito === "assente" && g.esito === "assente") out.push("Nessuna piattaforma pubblicitaria collegata");
  return out;
}
export const giorno = (iso: string | null) => (iso ? dataBreve(iso.length === 10 ? iso : giornoIso(new Date(iso))) : "—");
