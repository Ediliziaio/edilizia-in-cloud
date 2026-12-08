// Bot operativo sul WhatsApp Locale (07/12/2026): il canale non ufficiale non
// ha pulsanti né liste. Il bot li manda lo stesso (formato Meta) e qui si
// trasformano in testo numerato; la risposta scritta («1», «sì», «Marco
// Rossi») torna al bot come se fosse stato toccato il pulsante, con lo stesso
// id. Funzioni pure: nessun accesso a rete o database.

export interface OpzioneLocale {
  /** Numero mostrato all'utente (1, 2, 3…). */
  n: number;
  /** Id che il bot aspetta (approve:…, reject:…, person:…). */
  id: string;
  title: string;
}

interface InteractiveMeta {
  type?: string;
  body?: { text?: string };
  action?: {
    buttons?: Array<{ reply?: { id?: string; title?: string } }>;
    sections?: Array<{ rows?: Array<{ id?: string; title?: string; description?: string }> }>;
  };
}

/** Quanto resta valida una scelta mandata dal bot. */
export const VALIDITA_OPZIONI_MS = 30 * 60 * 1000;

function righeDa(interactive: InteractiveMeta): Array<{ id: string; title: string; description?: string }> {
  if (interactive.type === "button") {
    return (interactive.action?.buttons ?? [])
      .map((b) => ({ id: String(b.reply?.id ?? ""), title: String(b.reply?.title ?? "").trim() }))
      .filter((o) => o.id && o.title);
  }
  return (interactive.action?.sections ?? [])
    .flatMap((s) => s.rows ?? [])
    .map((r) => ({
      id: String(r.id ?? ""),
      title: String(r.title ?? "").trim(),
      ...(r.description ? { description: String(r.description).trim() } : {}),
    }))
    .filter((o) => o.id && o.title);
}

const SI_NO = /^(approve|reject):/;

/** Pulsanti o lista del bot → testo da mandare dal numero Locale + opzioni da ricordare. */
export function testoDaInterattivo(raw: unknown): { testo: string; opzioni: OpzioneLocale[] } {
  const interactive = (raw ?? {}) as InteractiveMeta;
  const corpo = String(interactive.body?.text ?? "").trim();
  const righe = righeDa(interactive);
  const opzioni = righe.map((r, i) => ({ n: i + 1, id: r.id, title: r.title }));
  if (!opzioni.length) return { testo: corpo, opzioni };

  // Due pulsanti Sì/No: una riga sola, è quello che si scrive davvero.
  const soloSiNo = opzioni.length === 2 && opzioni.every((o) => SI_NO.test(o.id));
  if (soloSiNo) {
    const si = opzioni.find((o) => o.id.startsWith("approve:"))!;
    const no = opzioni.find((o) => o.id.startsWith("reject:"))!;
    return {
      testo: `${corpo}\n\nRispondi *SÌ* per ${si.title.toLowerCase()} oppure *NO* per ${no.title.toLowerCase()}.`,
      opzioni,
    };
  }
  // Il testo del bot può già elencare le scelte numerate (i cantieri: «1. Rossi · via…»), perché sui
  // pulsanti Meta si vede solo il codice. Qui non c'è quel limite: non si ripete due volte (07/12/2026).
  const giaNelTesto = (n: number, titolo: string) => {
    const riga = corpo.split("\n").find((l) => l.trim().startsWith(`${n}. `));
    return !!riga && normalizza(riga).includes(normalizza(titolo).slice(0, 18));
  };
  const elenco = righe.flatMap((r, i) => giaNelTesto(i + 1, r.title) ? []
    : [`*${i + 1}.* ${r.title}${r.description ? ` — ${r.description}` : ""}`]).join("\n");
  return { testo: `${corpo}${elenco ? `\n\n${elenco}` : ""}\n\nRispondi con il numero.`, opzioni };
}

function normalizza(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

const PAROLE_SI = new Set(["si", "s", "ok", "okay", "va bene", "confermo", "conferma", "certo", "yes", "procedi", "vai"]);
const PAROLE_NO = new Set(["no", "annulla", "annullo", "non confermo", "lascia stare", "niente"]);

/**
 * Il testo scritto corrisponde a una delle opzioni appena mandate?
 * Riconosce il numero («2», «2.»), il titolo esatto (senza accenti e
 * maiuscole) e, per le conferme, sì/no con i sinonimi più comuni.
 * Se non c'è corrispondenza sicura torna null: il messaggio resta testo e lo
 * legge il bot come sempre.
 */
export function rispostaAOpzioni(testo: string, opzioni: OpzioneLocale[]): OpzioneLocale | null {
  const t = normalizza(testo ?? "");
  if (!t || !opzioni.length) return null;
  const numero = /^(\d{1,2})$/.exec(t);
  if (numero) return opzioni.find((o) => o.n === Number(numero[1])) ?? null;
  const perTitolo = opzioni.filter((o) => normalizza(o.title) === t);
  if (perTitolo.length === 1) return perTitolo[0];
  if (PAROLE_SI.has(t)) {
    const si = opzioni.filter((o) => o.id.startsWith("approve:"));
    if (si.length === 1) return si[0];
  }
  if (PAROLE_NO.has(t)) {
    const no = opzioni.filter((o) => o.id.startsWith("reject:"));
    if (no.length === 1) return no[0];
  }
  return null;
}

/** Le opzioni salvate nel messaggio in uscita, se ancora valide. */
export function opzioniValide(metadata: unknown, inviatoIl: string | null | undefined, adesso = Date.now()): OpzioneLocale[] {
  const lista = (metadata as { opzioni_locale?: unknown } | null)?.opzioni_locale;
  if (!Array.isArray(lista) || !inviatoIl) return [];
  const quando = Date.parse(inviatoIl);
  if (!Number.isFinite(quando) || adesso - quando > VALIDITA_OPZIONI_MS) return [];
  return lista.filter((o): o is OpzioneLocale =>
    !!o && typeof o === "object" && typeof (o as OpzioneLocale).id === "string" &&
    typeof (o as OpzioneLocale).title === "string" && Number.isInteger((o as OpzioneLocale).n)
  );
}

/** Il tipo del file senza parametri: «audio/ogg; codecs=opus» → «audio/ogg». */
export function tipoMimeBase(mime: string | null | undefined): string {
  const base = String(mime ?? "").split(";")[0].trim().toLowerCase();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(base) ? base : "application/octet-stream";
}

/** Tipo del messaggio per il bot, dal tipo del file arrivato dal Locale. */
export function tipoMessaggioLocale(mime: string | null | undefined): "text" | "image" | "document" | "audio" | "video" {
  const m = String(mime ?? "").toLowerCase();
  if (!m) return "text";
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  return "document";
}

/** Id del messaggio nel registro del bot: unico per numero Locale e messaggio. */
export function idMessaggioLocale(sessionId: string, providerId: string): string {
  return `openwa:${sessionId}:${providerId}`.slice(0, 400);
}
