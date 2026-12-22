import type { HrProfilo } from "@/types/hr";
import { NUOVO_PROFILO_CONTRATTO } from "@/lib/personale/nuovoProfilo";

/**
 * Solo i tipi che il database accetta (hr_profili_tipo_contratto_check). Fino al 22/12/2026 il menu proponeva anche
 * tirocinio, consulenza, part time e interinale: chi li sceglieva non riusciva più a salvare. Il part time è un tipo
 * di orario, non di contratto. Gli altri tre tornano qui quando il vincolo li ammette.
 */
export const TIPI_CONTRATTO = [
  { value: "indeterminato", label: "Indeterminato" },
  { value: "determinato", label: "Determinato" },
  { value: "apprendistato", label: "Apprendistato" },
  { value: "collaborazione", label: "Collaborazione" },
  { value: "partita_iva", label: "Partita IVA" },
  { value: "stagionale", label: "Stagionale" },
] as const;

/**
 * Nel database «standard» e «fisso» vogliono dire la stessa cosa, come «turni» e «turnista»: a schermo la voce è una
 * sola e chi ha il valore vecchio lo conserva, senza risultare modificato.
 */
export function tipiOrario(attuale?: string | null): { value: string; label: string }[] {
  return [
    { value: attuale === "standard" ? "standard" : "fisso", label: "Fisso" },
    { value: "flessibile", label: "Flessibile" },
    { value: attuale === "turni" ? "turni" : "turnista", label: "A turni" },
    { value: "part_time", label: "Part time" },
  ];
}

/** Campi facoltativi: vuoto si salva come «non indicato», mai come testo vuoto (date, elenchi e vincoli lo rifiutano). */
const FACOLTATIVI = [
  "responsabile_id", "sede_id", "data_nascita", "data_assunzione", "data_cessazione", "codice_fiscale", "email", "telefono",
  "telefono_privato", "email_privata", "indirizzo", "iban", "foto_url", "matricola", "livello_ccnl", "note", "note_interne",
  "badge_id", "pin_timbratura", "luogo_nascita", "citta_residenza", "cap_residenza", "provincia_residenza", "contatto_emergenza_nome",
  "contatto_emergenza_telefono", "stato_civile", "orario_inizio", "orario_fine", "pausa_pranzo_inizio", "pausa_pranzo_fine",
  "mansione", "mansione_id", "reparto", "sesso", "tipo_contratto", "orario_tipo", "nazionalita", "ccnl",
];

/** Toglie ciò che non è una colonna e normalizza vuoti e spazi. */
export function pulisciProfilo(dati: Partial<HrProfilo>): Partial<HrProfilo> {
  const {
    children: _c, depth: _d, sede: _s, responsabile: _r,
    employee_first_name: _n, employee_last_name: _l, employee_email: _e, employee_phone: _p,
    // Si salva con il suo comando: la copia nel modulo non deve annullare un cambio fatto nel frattempo.
    presenze_da_orario_dal: _o,
    ...resto
  } = dati as Partial<HrProfilo> & { children?: unknown; depth?: unknown };
  const pulito = resto as Record<string, unknown>;
  for (const campo of FACOLTATIVI) if (pulito[campo] === "") pulito[campo] = null;
  for (const campo of ["nome", "cognome"]) if (typeof pulito[campo] === "string") pulito[campo] = (pulito[campo] as string).trim();
  return pulito as Partial<HrProfilo>;
}

export const nuovoProfilo = () => ({
  nome: "", cognome: "", ...NUOVO_PROFILO_CONTRATTO, colore_avatar: "#0EA5E9", attivo: true,
  lavora_in_cantiere: false, timbra_dall_app: true, vede_telefono_clienti: false, responsabilita: [] as string[],
} as Partial<HrProfilo>);

/** La versione più recente della persona aperta: dopo un salvataggio l'elenco si aggiorna, la copia di chi ha aperto no. */
export function profiloAggiornato(aperto: HrProfilo | null, elenco: HrProfilo[]): HrProfilo | null {
  if (!aperto) return null;
  const vivo = elenco.find((p) => p.id === aperto.id);
  return vivo && (vivo.updated_at ?? "") >= (aperto.updated_at ?? "") ? vivo : aperto;
}

/** La mansione scritta sulla persona e la voce di catalogo collegata dicono due cose diverse. */
export function mansioneDiversaDalCatalogo(nomeCatalogo?: string | null, scritta?: string | null): boolean {
  const n = (v?: string | null) => (v ?? "").trim().toLocaleLowerCase("it");
  return !!n(nomeCatalogo) && !!n(scritta) && n(nomeCatalogo) !== n(scritta);
}

const MESI = "ABCDEHLMPRST";
const OMOCODIA = "LMNPQRSTUV";
/** Data di nascita e sesso scritti nel codice fiscale (va passato un codice già controllato). */
export function datiDaCodiceFiscale(cf: string, oggi = new Date()): { data: string; sesso: "M" | "F" } | null {
  const c = cf.replace(/\s+/g, "").toUpperCase();
  if (c.length !== 16) return null;
  const cifre = (s: string) => Number([...s].map((x) => (OMOCODIA.includes(x) ? OMOCODIA.indexOf(x) : x)).join(""));
  const aa = cifre(c.slice(6, 8)), mese = MESI.indexOf(c[8]) + 1, gg = cifre(c.slice(9, 11));
  if (!mese || Number.isNaN(aa) || Number.isNaN(gg)) return null;
  const giorno = gg > 40 ? gg - 40 : gg;
  // Chi lavora ha almeno 14 anni: un «12» oggi è il 2012, un «20» è il 1920.
  const anno = 2000 + aa <= oggi.getFullYear() - 14 ? 2000 + aa : 1900 + aa;
  const d = new Date(Date.UTC(anno, mese - 1, giorno));
  if (d.getUTCMonth() !== mese - 1 || d.getUTCDate() !== giorno) return null;
  return { data: d.toISOString().slice(0, 10), sesso: gg > 40 ? "F" : "M" };
}

/** Vuoto, null e numero non scritto sono la stessa cosa: riaprire una scheda non la rende «modificata». */
const confronto = (v: unknown) => (v == null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "number" && Number.isNaN(v)) ? "" : JSON.stringify(v));
/** Dati che il modulo porta con sé ma non modifica: cambiano da soli o hanno un altro salvataggio. */
const NON_DEL_MODULO = new Set([
  "id", "company_id", "created_at", "updated_at", "presenze_da_orario_dal", "children", "depth", "sede", "responsabile",
  "employee_first_name", "employee_last_name", "employee_email", "employee_phone",
]);
export function campiModificati(base: Partial<HrProfilo>, valori: Partial<HrProfilo>): (keyof HrProfilo)[] {
  return (Object.keys(valori) as (keyof HrProfilo)[]).filter((k) => !NON_DEL_MODULO.has(k) && confronto(base[k]) !== confronto(valori[k]));
}

/**
 * La persona si è aggiornata mentre la scheda è aperta: restituisce ciò che l'utente ha scritto, da riportare sui dati
 * nuovi. `null` se lo stesso campo è cambiato anche altrove con un valore diverso: decide chi salva, non noi.
 */
export function unisciAggiornamento(base: Partial<HrProfilo>, valori: Partial<HrProfilo>, nuovo: Partial<HrProfilo>): Partial<HrProfilo> | null {
  const miei: Record<string, unknown> = {};
  for (const k of campiModificati(base, valori)) {
    if (confronto(nuovo[k]) === confronto(valori[k])) continue;
    if (confronto(nuovo[k]) !== confronto(base[k])) return null;
    miei[k] = valori[k];
  }
  return miei as Partial<HrProfilo>;
}
