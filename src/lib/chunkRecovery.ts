// Un solo budget per il recupero Vite e quello dell'ErrorBoundary.
// Il parametro URL conserva il limite anche quando sessionStorage non funziona.
import { assetDaControllare, riparaCacheAssets } from "./riparaCacheAssets";

const STORAGE_KEYS = ["_chunk_err_reload_v2", "vite_preload_recovered_v2"];
const URL_KEY = "_chunk_recovery";
export const MAX_CHUNK_RELOADS = 3;
const TTL_MS = 5 * 60 * 1000;
/** Oltre questo si ricarica comunque: la riparazione non deve mai bloccare. */
const ATTESA_RIPARAZIONE_MS = 8000;
export interface ChunkRecoveryAttempt { count: number; firstAt: number }
let pending: ChunkRecoveryAttempt | null = null;
let navigationStarted = false;
let beforeReservation: ChunkRecoveryAttempt | null = null;
let manualReset = false;

function validAttempt(value: unknown, now: number): ChunkRecoveryAttempt | null {
  if (!value || typeof value !== "object") return null;
  const { count, firstAt } = value as Partial<ChunkRecoveryAttempt>;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 ||
      typeof firstAt !== "number" || !Number.isSafeInteger(firstAt) || firstAt <= 0 ||
      now < firstAt || now - firstAt >= TTL_MS) return null;
  return { count: Math.min(count, MAX_CHUNK_RELOADS), firstAt };
}

export function chunkRecoveryState(): ChunkRecoveryAttempt {
  const now = Date.now();
  if (pending) return pending;
  if (manualReset) return { count: 0, firstAt: now };
  const candidates: ChunkRecoveryAttempt[] = [];
  for (const key of STORAGE_KEYS) {
    try {
      const valid = validAttempt(JSON.parse(sessionStorage.getItem(key) ?? "null"), now);
      if (valid) candidates.push(valid);
    } catch { /* Il budget URL rimane disponibile. */ }
  }
  try {
    const raw = new URL(window.location.href).searchParams.get(URL_KEY);
    if (raw && /^\d{1,9}:\d{10,16}$/.test(raw)) {
      const [count, firstAt] = raw.split(":").map(Number);
      const valid = validAttempt({ count, firstAt }, now);
      if (valid) candidates.push(valid);
    }
  } catch { /* Un URL non leggibile non fa fallire il fallback d'errore. */ }
  candidates.sort((a, b) => b.count - a.count || a.firstAt - b.firstAt);
  return candidates[0] ?? { count: 0, firstAt: now };
}

// Crawler (vedi __EIC_IS_CRAWLER__ in index.html): mai ricaricare. Il renderer
// di Google rimanda o blocca alcune risorse, i chunk falliscono, e ogni reload
// con ?__recovery= / ?_cb= diventava un URL duplicato in Search Console. Un bot
// non ha cache stale da ripulire: vede il fallback, non una pagina in ricarica.
function isCrawler(): boolean {
  return (window as unknown as { __EIC_IS_CRAWLER__?: boolean }).__EIC_IS_CRAWLER__ === true;
}

export function reserveChunkRecovery(): ChunkRecoveryAttempt | null {
  if (isCrawler()) return null;
  // Il secondo handler nello stesso documento non consuma un tentativo e
  // non sostituisce una navigazione già avviata dal primo.
  if (pending) return null;
  const state = chunkRecoveryState();
  if (state.count >= MAX_CHUNK_RELOADS) return null;
  beforeReservation = state;
  pending = { count: state.count + 1, firstAt: state.firstAt };
  for (const key of STORAGE_KEYS) {
    try { sessionStorage.setItem(key, JSON.stringify(pending)); } catch { /* URL al reload. */ }
  }
  return pending;
}

export function isChunkRecoveryCurrent(attempt: ChunkRecoveryAttempt): boolean {
  return attempt === pending;
}

export function navigateChunkRecovery(attempt: ChunkRecoveryAttempt, stampKey: "_cb" | "__recovery") {
  if (attempt !== pending || navigationStarted) return;
  navigationStarted = true;
  const url = new URL(window.location.href);
  url.searchParams.set(URL_KEY, `${attempt.count}:${attempt.firstAt}`);
  url.searchParams.set(stampKey, String(Date.now()));
  const ricarica = () => window.location.replace(url.toString());
  const daControllare = assetDaControllare();
  if (!daControllare.length) return ricarica();
  const controllo = new AbortController();
  let fatto = false;
  const concludi = () => {
    if (fatto) return;
    fatto = true;
    window.clearTimeout(limite);
    controllo.abort();
    // Un «Riprova» a mano nel frattempo annulla questa navigazione.
    if (attempt === pending) ricarica();
  };
  const limite = window.setTimeout(concludi, ATTESA_RIPARAZIONE_MS);
  void riparaCacheAssets(daControllare, controllo.signal).then(concludi, concludi);
}

export function reloadChunkForDeploy() {
  const attempt = reserveChunkRecovery();
  if (attempt) navigateChunkRecovery(attempt, "__recovery");
}

export function releaseChunkRecovery(attempt: ChunkRecoveryAttempt) {
  if (attempt !== pending || navigationStarted) return;
  const previous = beforeReservation;
  pending = null;
  beforeReservation = null;
  // La verifica era prenotata, ma nessuna navigazione è stata tentata.
  for (const key of STORAGE_KEYS) {
    try {
      if (previous && previous.count > 0) sessionStorage.setItem(key, JSON.stringify(previous));
      else sessionStorage.removeItem(key);
    } catch { /* Il budget URL del documento è ancora quello precedente. */ }
  }
}

export function resetChunkRecovery(): boolean {
  // Il click esplicito può riprovare anche dopo beforeunload annullato.
  // La vecchia reservation non è più valida per le callback rimaste aperte.
  pending = null;
  beforeReservation = null;
  navigationStarted = false;
  manualReset = true;
  for (const key of STORAGE_KEYS) {
    try { sessionStorage.removeItem(key); } catch { /* Il prossimo URL riparte da uno. */ }
  }
  return true;
}
