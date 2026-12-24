/**
 * Quando una lettura fatta all'apertura della pagina è già buona.
 *
 * Fino al 24/12/2026 ogni apertura leggeva tutto due volte: una per mostrare la pagina e una
 * «per sicurezza». La seconda non serve se sul server non è cambiato niente da prima che la pagina
 * cominciasse a leggere. Vale per l'azienda attiva (AuthContext) e per i conti (useFinancialLive).
 */

/** L'apertura per l'orologio del computer: si confronta solo con altre ore del computer. */
export const APERTURA_PAGINA_MS = Date.now();
/** Una modifica lunga: il server ne segna l'ora quando comincia, ma gli altri la vedono quando finisce. */
export const MARGINE_MODIFICA_MS = 60_000;

let aperturaServerMs: number | null = null;

/**
 * La prima risposta del database dice che ore sono sul server. L'orologio del computer non basta:
 * se è avanti di qualche minuto, l'azienda cambiata adesso da un'altra scheda sembra ferma da prima.
 * `performance.now()` conta da quando la pagina ha cominciato ad aprirsi, quindi l'ora che ne esce
 * non è mai dopo l'apertura vera.
 */
export function segnaOraServer(data: string | null): void {
  if (aperturaServerMs !== null || !data) return;
  const ora = Date.parse(data);
  if (Number.isFinite(ora)) aperturaServerMs = ora - performance.now();
}

/** L'apertura per l'orologio del server; `null` finché il server non dice l'ora. */
export function aperturaSulServer(): number | null {
  return aperturaServerMs;
}

/** Sul server è fermo da prima dell'apertura? Se non si sa la risposta è no, e si rilegge. */
export function fermoDaPrima(ultimaModifica: string, aperturaMs: number | null): boolean {
  return aperturaMs !== null && Date.parse(ultimaModifica) < aperturaMs - MARGINE_MODIFICA_MS;
}

/** Dato ripreso dalla memoria del browser, che questa pagina non ha ancora riletto. */
export function ripresoDaPrima(
  stato: { dataUpdatedAt: number; fetchStatus: string },
  aperturaMs: number,
): boolean {
  return stato.fetchStatus === "idle" && stato.dataUpdatedAt > 0 && stato.dataUpdatedAt < aperturaMs;
}
