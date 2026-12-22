/**
 * alert-manutenzione — ritirata il 22/12/2026.
 *
 * Creava un intervento per ogni manutenzione in scadenza, in tutte le aziende, senza
 * controllare chi la chiamava e senza ricordarsi di averlo già creato: due chiamate,
 * due interventi. Nessun cron la usava.
 *
 * Il lavoro lo fa il database (`private.manutenzione_prepara_visite`), solo per le
 * manutenzioni che lo chiedono e con un intervento aperto per volta. Il file resta
 * perché togliere la cartella non toglie la funzione pubblicata: così chi la chiama
 * riceve un rifiuto.
 */
import { errorResponse, getCorsHeaders } from "../_shared/headers.ts";

Deno.serve((req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  return errorResponse("Funzione ritirata", 410, cors);
});
