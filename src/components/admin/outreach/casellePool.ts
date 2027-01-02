/**
 * Regole delle «Caselle mittenti», fuori dal componente per poterle provare.
 *
 * Lo stato scritto sulla riga non basta a dire com'è una casella:
 *  - `warming` resta anche a salita finita (il motore non lo cambia mai): al
 *    17/12/2026 87 caselle su 89 erano «Warm-up» al tetto pieno da settimane, e il
 *    filtro «Attive» ne trovava zero;
 *  - una casella può essere «ok» al test ma non venire letta da giorni: le
 *    risposte e i «no» che arrivano lì non entrano in Posta.
 */
import { senderTone, type Health, type SenderTone } from "./deliverabilityUi";
import { tettoOggi } from "./capacitaOutreach";

export interface CasellaPool {
  status: string;
  provider: string;
  connection_status?: string | null;
  connection_error?: string | null;
  secret_ref?: string | null;
  oauth_connection_id?: string | null;
  imap_host?: string | null;
  last_imap_check_at?: string | null;
  last_sent_at?: string | null;
  bounce_count?: number | null;
  complaint_count?: number | null;
  daily_cap_target: number;
  warmup_day: number;
  warmup_base?: number | null;
  warmup_step?: number | null;
}

// Soglie reputazione allineate a shouldAutoPause (auto-pausa a bounce>=10 || lamentele>=2).
export const SOGLIA_RIMBALZI = 10;
export const SOGLIA_LAMENTELE = 2;

/** Ore senza lettura della posta oltre le quali la casella va segnalata (il giro è ogni quarto d'ora). */
export const ORE_LETTURA_FERMA = 24;

/** Il tono da mostrare: «Attiva» anche per chi è ancora `warming` ma ha finito la salita. */
export function tonoCasella(c: CasellaPool): SenderTone {
  const t = senderTone(c.status, c.connection_status);
  if (t === "warming" && tettoOggi(c) >= c.daily_cap_target) return "active";
  return t;
}

/**
 * La salute della reputazione di una casella. Una sola regola per Deliverability,
 * Riscaldamento e Caselle mittenti (prima ognuna aveva la sua copia).
 *
 * Con le email spedite note (`inviate`, almeno MIN_INVIATE_PER_TASSO) conta il
 * TASSO, come la pausa automatica di outreach-inbound (shouldPauseSender: 8% di
 * rimbalzi). I contatori della casella non scendono mai: col solo numero, al
 * 17/12/2026 16 caselle erano «attenzione» con l'1,2-3,7% di rimbalzi — le
 * Thermodmr solo perché avevano spedito di più (5 rimbalzi su 404 come 5 su 50).
 *
 * complaint_count sono soprattutto rifiuti «550 Spam Rejected» in invio, contati a
 * ogni tentativo: sul tasso pesano meno di un rimbalzo vero, ma restano un segnale.
 *
 * Senza le inviate (o con troppo poche) resta il conto assoluto di prima.
 */
export const MIN_INVIATE_PER_TASSO = 20;
export const TASSO_RIMBALZI_RISCHIO = 0.08;
export const TASSO_RIMBALZI_ATTENZIONE = 0.04;
export const TASSO_RIFIUTI_RISCHIO = 0.1;
export const TASSO_RIFIUTI_ATTENZIONE = 0.03;

export function saluteCasella(c: Pick<CasellaPool, "bounce_count" | "complaint_count">, inviate?: number | null): Health {
  const b = c.bounce_count ?? 0;
  const r = c.complaint_count ?? 0;
  if (inviate != null && inviate >= MIN_INVIATE_PER_TASSO) {
    const tb = b / inviate, tr = r / inviate;
    if (tb >= TASSO_RIMBALZI_RISCHIO || tr >= TASSO_RIFIUTI_RISCHIO) return "a rischio";
    if (tb >= TASSO_RIMBALZI_ATTENZIONE || tr >= TASSO_RIFIUTI_ATTENZIONE) return "attenzione";
    return "ok";
  }
  if (b >= SOGLIA_RIMBALZI || r >= SOGLIA_LAMENTELE) return "a rischio";
  if (b >= SOGLIA_RIMBALZI / 2 || r >= SOGLIA_LAMENTELE / 2) return "attenzione";
  return "ok";
}

/** Il motivo della salute, in parole, per il tooltip. */
export function motivoSalute(c: Pick<CasellaPool, "bounce_count" | "complaint_count">, inviate?: number | null): string {
  const b = c.bounce_count ?? 0, r = c.complaint_count ?? 0;
  const pct = (n: number, d: number) => `${((n / d) * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
  if (inviate != null && inviate >= MIN_INVIATE_PER_TASSO) {
    return `${b} rimbalzi (${pct(b, inviate)}) e ${r} rifiuti per spam (${pct(r, inviate)}) su ${inviate.toLocaleString("it-IT")} email spedite. Pausa automatica all'8% di rimbalzi.`;
  }
  return `${b} rimbalzi e ${r} rifiuti per spam${inviate != null ? ` su ${inviate} email spedite: troppo poche per un tasso` : ""}.`;
}

/** La casella ha la reputazione a rischio. */
export function aRischio(c: CasellaPool, inviate?: number | null): boolean {
  return saluteCasella(c, inviate) === "a rischio";
}

/**
 * Da quando la posta in arrivo non viene letta, o null se va. Conta solo per le
 * caselle che il motore dovrebbe leggere: SMTP con IMAP, o Gmail/Outlook collegate.
 * Le disattivate non si leggono di proposito.
 */
export function letturaFerma(c: CasellaPool, adesso: Date = new Date()): string | null {
  if (c.status === "disabled") return null;
  const leggibile = (c.provider === "smtp" && !!c.imap_host) || (!!c.oauth_connection_id && (c.provider === "gmail" || c.provider === "outlook"));
  if (!leggibile) return null;
  if (!c.last_imap_check_at) return "mai";
  const ore = (adesso.getTime() - new Date(c.last_imap_check_at).getTime()) / 3_600_000;
  return ore > ORE_LETTURA_FERMA ? c.last_imap_check_at : null;
}

/** I motivi per cui una casella va guardata, in parole. Vuoto = a posto. */
export function problemiCasella(c: CasellaPool, adesso: Date = new Date(), inviate?: number | null): string[] {
  const out: string[] = [];
  if (c.provider === "smtp" && !c.secret_ref) out.push("manca la password");
  else if (c.connection_status === "error") out.push(c.connection_error ? `connessione: ${c.connection_error}` : "connessione in errore");
  // complaint_count sono quasi sempre rifiuti «550 Spam Rejected» in invio, contati
  // a ogni tentativo (vedi OutreachWarmupDashboard): «lamentele» diceva un'altra cosa.
  if (aRischio(c, inviate)) out.push(`${c.bounce_count ?? 0} rimbalzi, ${c.complaint_count ?? 0} rifiuti per spam`);
  const ferma = letturaFerma(c, adesso);
  if (ferma) out.push(ferma === "mai" ? "posta in arrivo mai letta" : `posta in arrivo non letta dal ${dataBreve(ferma, adesso)}`);
  return out;
}

export type FiltroCaselle = "tutte" | "attive" | "salita" | "pausa" | "sistemare";

export function passaFiltro(c: CasellaPool & { email: string }, testo: string, filtro: FiltroCaselle, adesso: Date = new Date(), inviate?: number | null): boolean {
  const q = testo.trim().toLowerCase();
  if (q && !c.email.toLowerCase().includes(q)) return false;
  if (filtro === "tutte") return true;
  if (filtro === "sistemare") return problemiCasella(c, adesso, inviate).length > 0;
  const t = tonoCasella(c);
  if (filtro === "attive") return t === "active";
  if (filtro === "salita") return t === "warming";
  if (filtro === "pausa") return t === "paused";
  return true;
}

/** dd/mm, o dd/mm/yy se non è di quest'anno. */
export function dataBreve(iso: string, adesso: Date = new Date()): string {
  const d = new Date(iso);
  const g = d.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", timeZone: "Europe/Rome" });
  return d.getFullYear() === adesso.getFullYear() ? g : `${g}/${String(d.getFullYear()).slice(2)}`;
}

/** Giorni interi da una data a oggi. */
export function giorniDa(iso: string, adesso: Date = new Date()): number {
  return Math.max(0, Math.floor((adesso.getTime() - new Date(iso).getTime()) / 86_400_000));
}

/**
 * Il dominio come va salvato: senza schema, «www.», percorso o «@». Restituisce
 * l'errore in parole se non è un dominio, o se c'è già.
 */
export function normalizzaDominio(testo: string, esistenti: string[]): { dominio: string } | { errore: string } {
  const d = testo.trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^.*@/, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "");
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d)) return { errore: `«${testo.trim()}» non è un dominio` };
  if (esistenti.some((e) => e.toLowerCase() === d)) return { errore: `${d} c'è già` };
  return { dominio: d };
}

/** Il tetto più usato tra i domini che ci sono: il valore proposto per uno nuovo. */
export function tettoDominioAbituale(tetti: Array<number | null>, ripiego = 120): number {
  const conta = new Map<number, number>();
  for (const t of tetti) if (t && t > 0) conta.set(t, (conta.get(t) ?? 0) + 1);
  let migliore = ripiego, max = 0;
  for (const [t, n] of conta) if (n > max) { migliore = t; max = n; }
  return migliore;
}

/* ───────────── DNS dei domini: quando è stato verificato davvero ───────────── */

/**
 * Giorni oltre i quali una verifica DNS non dice più niente. Nessun cron la
 * ripete: al 17/12/2026 le spunte verdi di 30 domini su 31 venivano da tre
 * verifiche di settembre (11, 16 e 24/09), e la pagina non lo diceva.
 */
export const GIORNI_VERIFICA_DNS = 30;

/** Data (ISO) dell'ultima verifica, dalle note che scrive `outreach-verify-dns`. */
export function ultimaVerificaDns(note: string | null | undefined): string | null {
  // L'ora manca nelle note scritte a mano («Verifica 2026-09-11 (test reale su Gmail)»).
  const m = /Verifica (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/.exec(note ?? "");
  return m ? `${m[1]}T${m[2] ?? "12:00"}:00Z` : null;
}

/**
 * Il dominio va (ri)verificato: non è attivo, non è mai stato verificato o la
 * verifica è più vecchia di GIORNI_VERIFICA_DNS. Il bottone del brand lo usa
 * per decidere quali domini rifare: prima prendeva solo i non attivi, e un
 * record sparito dopo la prima verifica non si scopriva più.
 */
export function dnsDaRiverificare(d: { status: string; notes?: string | null }, adesso: Date = new Date()): boolean {
  if (d.status !== "active") return true;
  const v = ultimaVerificaDns(d.notes);
  return !v || giorniDa(v, adesso) > GIORNI_VERIFICA_DNS;
}
