/**
 * Il worker di pdf.js nel browser.
 *
 * Vite consegna il worker in tre modi diversi, e due sanno fallire:
 *  - in produzione `?url` dà l'indirizzo dell'asset emesso dalla build: è una stringa, e basta;
 *  - in sviluppo, col pacchetto già ottimizzato, a volte restituisce il MODULO al posto dell'URL,
 *    e pdf.js rifiuta il valore («Invalid workerSrc type», 07/11/2026);
 *  - in sviluppo, dopo un riavvio del server o un HMR, il chunk ottimizzato che l'import cita
 *    (`/node_modules/.vite/deps/pdfjs-dist_build_pdf_worker…`) non esiste più e l'import stesso
 *    FALLISCE: «Failed to fetch dynamically imported module» (29/11/2026). Questo terzo caso non
 *    passava dal ripiego, perché l'eccezione nasceva prima di leggere `default`: chi guardava
 *    un'anteprima vedeva morire il riquadro con l'errore tecnico a schermo.
 *
 * In sviluppo il ripiego è il file dentro node_modules, che il server serve comunque. In produzione
 * ripiego non ce n'è: `.vite/deps` non esiste, e se l'asset manca manca per davvero.
 */
export async function indirizzoWorkerPdf(): Promise<string> {
  const importa = import("pdfjs-dist/build/pdf.worker.min.mjs?url") as Promise<{ default?: unknown }>;
  const modulo = await importa.catch((): null => null);
  const indirizzo = typeof modulo?.default === "string" && modulo.default
    ? modulo.default
    : import.meta.env.DEV ? "/node_modules/pdfjs-dist/build/pdf.worker.min.mjs" : null;
  if (!indirizzo) throw new Error("Il lettore PDF non si è caricato: ricarica la pagina e riprova.");
  return indirizzo;
}

export async function caricaPdfJsBrowser() {
  const [pdfjs, indirizzo] = await Promise.all([import("pdfjs-dist"), indirizzoWorkerPdf()]);
  pdfjs.GlobalWorkerOptions.workerSrc = indirizzo;
  return pdfjs;
}
