const SYNC_AI_FUNCTIONS = new Set([
  "generate-bathroom-render", "generate-facade-render", "generate-floor-render",
  "generate-pergola-render", "generate-pool-render", "generate-roof-render",
  "generate-shutter-render", "generate-technical-render",
  "planimetria-genera",
  // La lettura dei contratti con Sonnet 5.5 (17/11/2026): un contratto scansionato di 76 pagine chiede circa
  // 60 secondi, e a 60 il browser chiudeva mentre il server finiva. Budget server: 140 secondi.
  "generic-doc-ai-extract",
  // OCR verificato: prima lettura + eventuale controllo entro 135s server.
  "ddt-ai-extract", "ai-ddt-analyzer", "oda-leggi-documento", "ai-fattura-ricevuta-ocr",
  "ai-confronto-modelli",
]);

/** I motori sincroni Alta hanno un budget server di 140 secondi. */
export function supabaseRequestTimeout(input: RequestInfo | URL, method?: string): number {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (import.meta.env.DEV && import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980" &&
      /^http:\/\/127\.0\.0\.1:58980\/(?:auth\/v1\/|rest\/v1\/(?:profiles|user_roles|rpc\/servizi_v2)(?:[?\/]|$))/.test(url)) return 80_000;
  const metodo = (method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  // Una foto da 15 MB in cantiere può richiedere più dei 25 secondi delle normali letture, anche in download.
  // Le richieste che firmano un link restano brevi; il caricamento ha lo stesso budget dell'XHR di commessa.
  if (/^(GET|POST|PUT|PATCH)$/.test(metodo) && /\/storage\/v1\/object\/(?!sign(?:\/|$)|list(?:\/|$)|move(?:\/|$)|copy(?:\/|$)|info(?:\/|$))[^/]+\/.+/.test(url)) return 240_000;
  const endpoint = url.split(/[?#]/, 1)[0].match(/\/functions\/v1\/([^/]+)\/?$/)?.[1];
  if (!endpoint) return 25_000;
  // Classificazione e lettura sono due passaggi distinti dello smart importer.
  if (endpoint === "ai-document-analyzer") return 240_000;
  return SYNC_AI_FUNCTIONS.has(endpoint) ? 155_000 : 60_000;
}
