/**
 * Il testo di un errore senza le chiavi d'accesso (28/12/2026).
 *
 * Il token di Meta viaggia nell'indirizzo, e un errore di rete riporta
 * l'indirizzo per intero: `console.error(e)` lo scriveva in chiaro nei registri,
 * e `last_error_message` nel database. Ogni errore di una chiamata a Graph passa di qui.
 */
export function senzaToken(e: unknown): string {
  return String((e as Error)?.message ?? e)
    .replace(/\b(access_token|fb_exchange_token|input_token|client_secret|appsecret_proof)=[^&\s"')]+/gi, "$1=***");
}
