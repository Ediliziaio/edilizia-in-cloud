import { differenceInDays, format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { nomeRuolo as nomeRuoloAzienda } from "@/lib/permessi/ruoliUtente";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

/** Funzioni pure della pagina /admin/utenti: indirizzo, stato e testi. */

export const PAGE_SIZE = 50;
/** Quanti movimenti si leggono per la cronologia di una persona. */
export const LIMITE_STORICO = 10;
export const LIMITE_SESSIONI = 20;
export const SENZA_AZIENDA = "00000000-0000-0000-0000-000000000000";

export type VistaUtenti = "tutti" | "attivi" | "bloccati" | "mai_entrati" | "collegati" | "nuovi" | "fermi" | "da_controllare";
export const VISTE_UTENTI: Array<{ id: VistaUtenti; label: string; spiega?: string }> = [
  { id: "tutti", label: "Tutti" },
  { id: "da_controllare", label: "Da controllare", spiega: "Accessi falliti, account senza ruolo o senza azienda, invitati da più di 14 giorni e mai entrati" },
  { id: "attivi", label: "Attivi" },
  { id: "bloccati", label: "Bloccati" },
  { id: "mai_entrati", label: "Mai entrati" },
];
/** Meno usate: stanno nel menu «Altre» e si contano solo quando si apre. */
export const ALTRE_VISTE_UTENTI: Array<{ id: VistaUtenti; label: string; spiega: string }> = [
  { id: "collegati", label: "Con sessione attiva", spiega: "Almeno un dispositivo attivo nelle ultime 24 ore" },
  { id: "nuovi", label: "Nuovi", spiega: "Account creati negli ultimi 30 giorni" },
  { id: "fermi", label: "Fermi da 30 giorni", spiega: "Sono entrati almeno una volta, ma non negli ultimi 30 giorni" },
];

export type OrdineUtenti = "nome" | "email" | "azienda" | "accesso";
const ORDINI: OrdineUtenti[] = ["nome", "email", "azienda", "accesso"];

export interface FiltriDirectory {
  q: string;
  vista: VistaUtenti;
  azienda: string;
  ruolo: string;
  gruppo: string;
  pagina: number;
  utente: string | null;
  ordine: OrdineUtenti;
  verso: "asc" | "desc";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** I valori scritti male nell'indirizzo si ignorano: la pagina parte lo stesso. */
export function leggiFiltri(params: URLSearchParams): FiltriDirectory {
  const vista = params.get("vista");
  const azienda = params.get("azienda") ?? "";
  const ruolo = params.get("ruolo") ?? "";
  const pagina = params.get("pagina") ?? "";
  const utente = params.get("utente") ?? "";
  const ordine = ORDINI.find((o) => o === params.get("ordine")) ?? "accesso";
  const verso = params.get("verso");
  const aziendaValida = UUID.test(azienda) ? azienda : "";
  return {
    q: (params.get("q") ?? "").trim().slice(0, 200),
    vista: [...VISTE_UTENTI, ...ALTRE_VISTE_UTENTI].some((v) => v.id === vista) ? (vista as VistaUtenti) : "tutti",
    azienda: aziendaValida,
    ruolo: /^[a-z][a-z0-9_]{0,59}$/.test(ruolo) ? ruolo : "",
    // Azienda e gruppo si escludono: se l'indirizzo li ha entrambi vale l'azienda.
    gruppo: aziendaValida ? "" : (params.get("gruppo") ?? "").trim().slice(0, 80),
    pagina: /^[1-9]\d{0,5}$/.test(pagina) ? Number(pagina) : 1,
    utente: UUID.test(utente) ? utente : null,
    ordine,
    // Senza indicazioni: chi è entrato per ultimo sta in cima, i nomi vanno dalla A alla Z.
    verso: verso === "asc" || verso === "desc" ? verso : ordine === "accesso" ? "desc" : "asc",
  };
}

/** `%` e `_` scritti dall'utente sono testo, non jolly di ILIKE. */
export function escapeRicerca(testo: string): string {
  return testo.replace(/[\\%_]/g, "\\$&");
}

const RUOLI_PIATTAFORMA: Record<string, string> = {
  super_admin: "Superadmin", customer: "Cliente portale", accountant: "Commercialista",
  multi_company_user: "Accesso a più aziende", referrer: "Segnalatore",
  platform_callcenter: "Call Center piattaforma", platform_sales: "Venditore piattaforma",
  platform_support: "Assistenza piattaforma", platform_admin: "Amministratore piattaforma",
};
export function nomeRuolo(role: string): string {
  return RUOLI_PIATTAFORMA[role] ?? nomeRuoloAzienda(role);
}

export function nomePersona(u: Pick<AdminUserRow, "nome" | "email">): string {
  return u.nome || u.email || "Utente senza nome";
}

export function iniziali(u: Pick<AdminUserRow, "nome" | "email">): string {
  const parole = (u.nome || u.email || "?").trim().split(/\s+/);
  return parole.slice(0, 2).map((p) => p[0] ?? "").join("").toUpperCase() || "?";
}

export function bloccoTemporaneo(u: Pick<AdminUserRow, "bloccato_fino">, adesso = Date.now()): boolean {
  return !!u.bloccato_fino && new Date(u.bloccato_fino).getTime() > adesso;
}

export type StatoUtente = "bloccato" | "temporaneo" | "tentativi" | "mai" | "attivo";
export function statoUtente(u: AdminUserRow): { testo: string; stato: StatoUtente } {
  if (u.bloccato) return { testo: "Bloccato", stato: "bloccato" };
  if (bloccoTemporaneo(u)) return { testo: "Blocco temporaneo", stato: "temporaneo" };
  if (u.tentativi_falliti > 0) {
    return { testo: u.tentativi_falliti === 1 ? "1 tentativo fallito" : `${u.tentativi_falliti} tentativi falliti`, stato: "tentativi" };
  }
  if (!u.ultimo_accesso) return { testo: "Mai entrato", stato: "mai" };
  return { testo: "Attivo", stato: "attivo" };
}

/** Perché non si può entrare al posto di questa persona, oppure null. */
export function motivoAccessoImpossibile(u: Pick<AdminUserRow, "ruoli" | "email" | "bloccato">): string | null {
  if (u.bloccato) return "Per accedere come questa persona, prima sbloccala.";
  if (!u.email) return "Per accedere come questa persona serve la sua email.";
  if (!u.ruoli?.length) return "Per accedere come questa persona serve che abbia un ruolo.";
  return null;
}

/** Quando il server rifiuterebbe il reset, o la persona non riceverebbe la password. */
export function motivoResetImpossibile(u: Pick<AdminUserRow, "ruoli" | "email">): string | null {
  if (u.ruoli?.includes("super_admin")) return "La password di un Superadmin non si reimposta da qui.";
  if (!u.ruoli?.length) return "Senza un ruolo non si può reimpostare la password.";
  if (!u.email) return "Senza email la nuova password non arriverebbe a nessuno.";
  return null;
}

/** Come il reset, ma a chi è bloccato le credenziali nuove non servirebbero. */
export function motivoRimandoImpossibile(u: Pick<AdminUserRow, "ruoli" | "email" | "bloccato">): string | null {
  return u.bloccato ? "Prima sblocca questa persona: ora non potrebbe entrare." : motivoResetImpossibile(u);
}

const MOTIVI: Record<string, { breve: string; spiega: string }> = {
  bloccato_collegato: { breve: "Bloccato, ma collegato", spiega: "È bloccato ma risulta ancora un dispositivo collegato: usa «Chiudi tutte le sessioni»." },
  troppi_tentativi: { breve: "Troppi tentativi", spiega: "Ha sbagliato troppe volte la password e ora non può entrare. Se è davvero questa persona, usa «Sblocca»." },
  tentativi_falliti: { breve: "Password sbagliata", spiega: "Ha sbagliato la password almeno tre volte. Può servirgli un reset, oppure qualcuno sta provando a entrare." },
  senza_ruolo: { breve: "Senza ruolo", spiega: "Non ha nessun ruolo: anche entrando non vede niente. Va assegnato dalla sua azienda." },
  senza_azienda: { breve: "Senza azienda", spiega: "Ha un ruolo aziendale ma non è collegato a nessuna azienda." },
  mai_entrato: { breve: "Mai entrato", spiega: "Ha l’account da più di 14 giorni e non è mai entrato: prova con «Rimanda accesso»." },
};
/** Un motivo che questa versione della pagina non conosce si vede lo stesso. */
export function nomeMotivo(motivo: string): { breve: string; spiega: string } {
  return MOTIVI[motivo] ?? { breve: "Da controllare", spiega: "Da controllare." };
}

export type AzioneInsieme = "rimanda" | "blocca" | "sblocca";
/** Perché una persona scelta resta fuori da un'azione su più persone, oppure null. */
export function motivoEsclusione(azione: AzioneInsieme, u: AdminUserRow, proprio: boolean): string | null {
  if (azione === "rimanda") {
    if (u.ultimo_accesso) return "è già entrata";
    if (u.bloccato) return "è bloccata";
    return motivoRimandoImpossibile(u) ? "non ha email o ruolo adatti" : null;
  }
  if (azione === "sblocca") return u.bloccato || bloccoTemporaneo(u) ? null : "non è bloccata";
  if (proprio) return "è il tuo account";
  if (u.ruoli?.includes("super_admin")) return "è un Superadmin: si blocca solo dalla sua scheda";
  return u.bloccato ? "è già bloccata" : null;
}

/** Da quanti giorni l'account esiste senza che nessuno sia mai entrato. */
export function giorniDiAttesa(u: Pick<AdminUserRow, "ultimo_accesso" | "creato_il">): number | null {
  return u.ultimo_accesso || !u.creato_il ? null : giorniDa(u.creato_il);
}
export function testoAttesa(giorni: number): string {
  return giorni === 0 ? "creato oggi" : giorni === 1 ? "aspetta da 1 giorno" : `aspetta da ${giorni} giorni`;
}

/** Perché l'email di accesso non si cambia da qui, oppure null. Lo stesso limite lo mette il server. */
export function motivoEmailBloccata(u: Pick<AdminUserRow, "ruoli">): string | null {
  return u.ruoli?.includes("super_admin") ? "L’email di un Superadmin non si cambia da qui." : null;
}

export interface DatiContatti { nome: string; cognome: string; telefono: string; email: string }
/** Errori per campo. Un numero già salvato e non toccato non blocca le altre correzioni. */
export function controllaContatti(d: DatiContatti, prima: DatiContatti): Partial<Record<keyof DatiContatti, string>> {
  const errori: Partial<Record<keyof DatiContatti, string>> = {};
  if (!d.nome.trim() && !d.cognome.trim()) errori.nome = "Scrivi almeno il nome o il cognome.";
  const telefono = d.telefono.trim();
  const cifre = telefono.replace(/\D/g, "").length;
  if (telefono && telefono !== prima.telefono.trim() && (!/^\+?[0-9 ()./-]+$/.test(telefono) || cifre < 6 || cifre > 15)) errori.telefono = "Numero non valido.";
  if (emailCambiata(d, prima) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) errori.email = "Indirizzo email non valido.";
  return errori;
}
export function emailCambiata(d: Pick<DatiContatti, "email">, prima: Pick<DatiContatti, "email">): boolean {
  return d.email.trim().toLowerCase() !== prima.email.trim().toLowerCase();
}

export function testoSessioni(n: number): string {
  return n === 1 ? "1 sessione attiva" : `${n} sessioni attive`;
}

/** Nome del pulsante della scheda su telefono: un lettore di schermo legge solo questo. */
export function etichettaScheda(u: AdminUserRow): string {
  const attesa = giorniDiAttesa(u);
  return [
    `Apri scheda di ${nomePersona(u)}`, statoUtente(u).testo, (u.ruoli ?? []).map(nomeRuolo).join(", ") || "Nessun ruolo",
    u.azienda_nome ?? "Senza azienda", u.ultimo_accesso ? `Ultimo accesso ${dataCompleta(u.ultimo_accesso)}` : attesa === null ? "" : testoAttesa(attesa),
    u.sessioni_attive > 0 ? testoSessioni(u.sessioni_attive) : "",
  ].filter(Boolean).join(". ");
}

export function dataCompleta(iso: string | null | undefined): string {
  if (!iso) return "Mai";
  const data = new Date(iso);
  return isValid(data) ? format(data, "d MMMM yyyy 'alle' HH:mm", { locale: it }) : "Data non disponibile";
}

export function dataBreve(iso: string | null | undefined): string {
  const data = iso ? new Date(iso) : null;
  return data && isValid(data) ? format(data, "d MMM yyyy, HH:mm", { locale: it }) : "—";
}

const AZIONI: Record<string, string> = {
  block_user: "Account bloccato", unblock_user: "Account sbloccato", reset_password: "Password reimpostata", resend_access: "Accesso rimandato",
  revoke_sessions: "Sessioni chiuse", sign_in_as_user: "Accesso come utente",
  update_user_contacts: "Dati corretti", "manage_login:change_email": "Email di accesso cambiata",
  "manage_login:send_recovery": "Email di recupero inviata", "manage_login:unblock": "Accesso sbloccato",
  impersonation_start: "Accesso come utente", impersonation_end: "Fine accesso come utente",
};
export function nomeAzione(azione: string): string {
  if (AZIONI[azione]) return AZIONI[azione];
  const testo = azione.replace(/_/g, " ");
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}

/** Il motivo scritto da chi ha agito, oppure cosa è cambiato: «Telefono: 02 1234 → 02 5678». */
export function dettaglioAzione(details: unknown): string | null {
  if (!details || typeof details !== "object") return null;
  const d = details as { reason?: unknown; from?: unknown; to?: unknown; modifiche?: unknown };
  if (typeof d.reason === "string") return d.reason;
  if (typeof d.from === "string" && typeof d.to === "string") return `${d.from} → ${d.to}`;
  if (!Array.isArray(d.modifiche)) return null;
  return (d.modifiche as Array<{ campo?: string; da?: string | null; a?: string | null }>)
    .map((m) => `${m.campo}: ${m.da || "vuoto"} → ${m.a || "vuoto"}`).join(", ") || null;
}

const ESITI: Record<string, string> = {
  invalid_credentials: "Password sbagliata", invalid_credentials_sbloccato: "Password sbagliata, poi sbloccato",
  account_auto_locked: "Bloccato per troppi tentativi", ip_not_allowed: "Rete non ammessa", unknown_email: "Email non riconosciuta",
};
export function nomeEsitoAccesso(riuscito: boolean, motivo: string | null): string {
  return riuscito ? "Entrato" : (motivo && ESITI[motivo]) || "Accesso rifiutato";
}

export function giorniDa(iso: string): number | null {
  const data = new Date(iso);
  return isValid(data) ? Math.max(0, differenceInDays(new Date(), data)) : null;
}
