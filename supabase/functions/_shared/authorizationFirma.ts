// Azioni della Firma elettronica (20290816111000). La edge function chiama
// questo controllo dopo i suoi (autenticazione, azienda, permesso del
// documento): una regola esplicita può solo togliere l'azione, mai darla.
interface Db {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}
/** 1 consultare · 2 preparare · 3 inviare · 4 esito e documento firmato · 5 annullare */
export type AzioneFirma = 1 | 2 | 3 | 4 | 5;
const MESSAGGI: Record<AzioneFirma, string> = {
  1: "Non hai il permesso di consultare le pratiche di firma.",
  2: "Non hai il permesso di preparare richieste di firma.",
  3: "Non hai il permesso di inviare richieste di firma.",
  4: "Non hai il permesso di consultare il documento firmato.",
  5: "Non hai il permesso di annullare richieste di firma.",
};
/** null se tutte le azioni sono consentite, altrimenti la risposta da
 * restituire (403, o 503 se il controllo non risponde: mai un via libera). */
export async function firmaRifiutata(
  db: Db,
  company: string,
  actor: string,
  azioni: AzioneFirma[],
  headers: Record<string, string>,
): Promise<Response | null> {
  for (const azione of azioni) {
    let consentita: unknown;
    try {
      const r = await db.rpc("authorization_firma_action_check", {
        _company: company,
        _actor: actor,
        _action: azione,
      });
      consentita = r.error ? undefined : r.data;
    } catch {
      consentita = undefined;
    }
    if (typeof consentita !== "boolean") {
      return new Response(JSON.stringify({ error: "Impossibile verificare i permessi" }), {
        status: 503,
        headers: { ...headers, "Content-Type": "application/json" },
      });
    }
    if (!consentita) {
      return new Response(JSON.stringify({ error: MESSAGGI[azione] }), {
        status: 403,
        headers: { ...headers, "Content-Type": "application/json" },
      });
    }
  }
  return null;
}
