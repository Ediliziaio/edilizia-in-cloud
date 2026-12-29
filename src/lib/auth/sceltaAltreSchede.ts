/**
 * L'azienda scelta da chi ne ha più di una sta nella singola scheda del browser: una scheda nuova ripartiva da quella del
 * profilo, perdeva la pagina chiesta e spostava il server sotto i piedi della prima (29/12/2026). Il server ne tiene una
 * sola per persona: la scheda nuova parte da quella. Dopo dodici ore si sceglie di nuovo.
 */
const CHIAVE = "azienda_scelta_schede";
const DURATA_MS = 12 * 60 * 60 * 1000;

export function ricordaSceltaPerLeSchede(azienda: string, ora = Date.now()) {
  try { localStorage.setItem(CHIAVE, JSON.stringify({ azienda, t: ora })); } catch { /* memoria spenta */ }
}
export function dimenticaSceltaPerLeSchede() {
  try { localStorage.removeItem(CHIAVE); } catch { /* memoria spenta */ }
}
export function sceltaDalleAltreSchede(ora = Date.now()): string | null {
  try {
    const letto = JSON.parse(localStorage.getItem(CHIAVE) ?? "null") as { azienda?: unknown; t?: number } | null;
    return typeof letto?.azienda === "string" && ora - (letto.t ?? 0) < DURATA_MS ? letto.azienda : null;
  } catch { return null; }
}

/** La pagina chiesta prima di passare dalla scelta dell'azienda: solo pagine dell'azienda, mai un altro sito. */
export function paginaChiesta(stato: unknown): string | null {
  const da = (stato as { da?: unknown } | null)?.da;
  return typeof da === "string" && da.startsWith("/azienda/") ? da : null;
}
