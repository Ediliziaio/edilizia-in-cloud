/**
 * I messaggi appena scritti, finché il database non li conferma.
 *
 * L'id lo sceglie il telefono, una volta sola: «Riprova» rimanda lo stesso id, quindi un messaggio già arrivato (rete
 * caduta dopo il salvataggio) non si scrive due volte: il database risponde «già presente» e vale come inviato.
 * Nella stessa conversazione partono uno alla volta, nell'ordine in cui sono stati scritti.
 */
import { registraMemoria } from "@/lib/memorieDaSvuotare";

export type StatoUscita = "invio" | "fallito" | "inviato";

export interface MessaggioInUscita {
  id: string;
  canale: string;
  companyId: string;
  userId: string;
  testo: string;
  rispostaA: string | null;
  file: File | null;
  /** Nome del file anche dopo un ricaricamento, quando il file non c'è più. */
  nomeFile: string | null;
  /** Dove è già stato caricato: «Riprova» non lo ricarica. */
  allegato: string | null;
  stato: StatoUscita;
  creato: string;
}

type Spedisci = (m: MessaggioInUscita, segnaAllegato: (url: string) => void) => Promise<void>;

export const ATTESA_TESTO_MS = 25_000;
export const ATTESA_FILE_MS = 120_000;

let elenco: MessaggioInUscita[] = [];
const ascoltatori = new Set<() => void>();
const code = new Map<string, Promise<void>>();
const caricati = new Set<string>();

const chiave = (companyId: string, userId: string) => `chat-uscita:${companyId}:${userId}`;

function aggiorna(prossimo: MessaggioInUscita[]) {
  const toccati = new Set([...elenco, ...prossimo].map((m) => chiave(m.companyId, m.userId)));
  elenco = prossimo;
  for (const k of toccati) {
    // Un messaggio col file non si può ritentare dopo un ricaricamento: si conserva solo il testo.
    const daTenere = elenco.filter((m) => chiave(m.companyId, m.userId) === k && m.stato !== "inviato" && (!m.nomeFile || m.allegato));
    try {
      if (daTenere.length) sessionStorage.setItem(k, JSON.stringify(daTenere.map((m): MessaggioInUscita => ({ ...m, file: null }))));
      else sessionStorage.removeItem(k);
    } catch { /* senza memoria del browser restano finché la pagina è aperta */ }
  }
  ascoltatori.forEach((f) => f());
}

export const leggiUscita = () => elenco;
export function ascoltaUscita(f: () => void) { ascoltatori.add(f); return () => { ascoltatori.delete(f); }; }

/** Dopo un ricaricamento della pagina ciò che era a metà torna come «non inviato»: lo decide la persona se riprovare. */
export function riprendiUscita(companyId: string, userId: string) {
  const k = chiave(companyId, userId);
  if (caricati.has(k)) return;
  caricati.add(k);
  try {
    const salvati = JSON.parse(sessionStorage.getItem(k) ?? "[]") as MessaggioInUscita[];
    const nuovi = salvati.filter((m) => m?.id && m.companyId === companyId && m.userId === userId && !elenco.some((x) => x.id === m.id));
    if (nuovi.length) aggiorna([...elenco, ...nuovi.map((m): MessaggioInUscita => ({ ...m, file: null, stato: "fallito" }))]);
  } catch { /* niente da riprendere */ }
}

const cambia = (id: string, modifica: Partial<MessaggioInUscita>) => aggiorna(elenco.map((m) => (m.id === id ? { ...m, ...modifica } : m)));
export const togliDaUscita = (ids: string[]) => { if (elenco.some((m) => ids.includes(m.id))) aggiorna(elenco.filter((m) => !ids.includes(m.id))); };

function conScadenza<T>(lavoro: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    lavoro,
    new Promise<never>((_, rifiuta) => { timer = setTimeout(() => rifiuta(new Error("La rete non risponde")), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Il messaggio è già nel database: il primo tentativo era arrivato. */
export const giaArrivato = (errore: unknown) => (errore as { code?: string } | null)?.code === "23505";

export function mettiInUscita(m: Omit<MessaggioInUscita, "stato" | "creato" | "allegato" | "nomeFile">, spedisci: Spedisci, finito?: () => void) {
  aggiorna([...elenco, { ...m, nomeFile: m.file?.name ?? null, allegato: null, stato: "invio", creato: new Date().toISOString() }]);
  return parti(m.id, spedisci, finito);
}

export function riprovaUscita(id: string, spedisci: Spedisci, finito?: () => void) {
  if (elenco.find((m) => m.id === id)?.stato !== "fallito") return Promise.resolve();
  cambia(id, { stato: "invio" });
  return parti(id, spedisci, finito);
}

function parti(id: string, spedisci: Spedisci, finito?: () => void): Promise<void> {
  const canale = elenco.find((m) => m.id === id)?.canale ?? "";
  const lavoro = (code.get(canale) ?? Promise.resolve()).then(async () => {
    const m = elenco.find((x) => x.id === id);
    if (!m) return;
    try {
      await conScadenza(spedisci(m, (url) => cambia(id, { allegato: url })), m.file && !m.allegato ? ATTESA_FILE_MS : ATTESA_TESTO_MS);
      cambia(id, { stato: "inviato" });
    } catch (errore) {
      cambia(id, { stato: giaArrivato(errore) ? "inviato" : "fallito" });
    }
    finito?.();
  });
  code.set(canale, lavoro);
  return lavoro;
}

registraMemoria(() => { elenco = []; code.clear(); caricati.clear(); });
