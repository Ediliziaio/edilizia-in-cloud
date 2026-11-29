/**
 * Il worker di pdf.js quando Vite non lo consegna (29/11/2026).
 *
 * Sulla pagina del contratto col committente l'anteprima moriva con
 * «Failed to fetch dynamically imported module: …/node_modules/.vite/deps/pdfjs-dist_build_pdf_worker…»:
 * il server di sviluppo aveva rifatto i chunk ottimizzati e l'import del worker FALLIVA, prima di
 * arrivare al ripiego che c'era già per il caso «mi dà il modulo al posto dell'URL».
 */
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * `vi.doMock` e non `vi.mock`: la fabbrica di un mock issato viene valutata una volta e il modulo
 * resta in cache, mentre qui ogni prova vuole un comportamento diverso dello stesso import.
 */
const worker = (modo: "fallisce" | "modulo" | "indirizzo"): void => {
  vi.resetModules();
  vi.doMock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => {
    if (modo === "fallisce") {
      throw new Error("Failed to fetch dynamically imported module: http://localhost:56855/node_modules/.vite/deps/pdfjs-dist_build_pdf_worker_min__mjs.js");
    }
    return { default: modo === "indirizzo" ? "/assets-cb3/pdf.worker.min-BmVo14Nb.mjs" : {} };
  });
};

const indirizzo = async (): Promise<string> => (await import("@/lib/pdfjsBrowser")).indirizzoWorkerPdf();

afterEach(() => { vi.unstubAllEnvs(); vi.doUnmock("pdfjs-dist/build/pdf.worker.min.mjs?url"); });

describe("indirizzo del worker di pdf.js", () => {
  it("in sviluppo ripiega su node_modules quando l'import del worker fallisce", async () => {
    worker("fallisce");
    vi.stubEnv("DEV", true);
    await expect(indirizzo()).resolves.toBe("/node_modules/pdfjs-dist/build/pdf.worker.min.mjs");
  });

  it("in sviluppo ripiega anche quando Vite restituisce il modulo al posto dell'URL", async () => {
    worker("modulo");
    vi.stubEnv("DEV", true);
    await expect(indirizzo()).resolves.toBe("/node_modules/pdfjs-dist/build/pdf.worker.min.mjs");
  });

  it("in produzione usa l'asset emesso dalla build", async () => {
    worker("indirizzo");
    vi.stubEnv("DEV", false);
    await expect(indirizzo()).resolves.toBe("/assets-cb3/pdf.worker.min-BmVo14Nb.mjs");
  });

  it("in produzione non inventa un ripiego: senza asset lo dice e basta", async () => {
    worker("fallisce");
    vi.stubEnv("DEV", false);
    await expect(indirizzo()).rejects.toThrow("Il lettore PDF non si è caricato");
  });
});

describe("il messaggio che arriva a schermo", () => {
  it("l'errore tecnico di Vite diventa una riga sola, con la via d'uscita", async () => {
    const { messaggioLeggibile } = await import("@/components/shared/PdfBlobLivePreviewPanel");
    expect(messaggioLeggibile(new Error("Failed to fetch dynamically imported module: http://localhost:56855/node_modules/.vite/deps/x.js")))
      .toBe("L'anteprima non si vede qui. Il documento c'è: riprova, o scaricalo.");
  });

  it("un errore vero del PDF resta com'è, compreso il blob che non si legge", async () => {
    const { messaggioLeggibile } = await import("@/components/shared/PdfBlobLivePreviewPanel");
    expect(messaggioLeggibile(new Error("Invalid PDF structure"))).toBe("Invalid PDF structure");
    // Un «Failed to fetch» nudo è la lettura del blob: lì il documento può non esserci davvero,
    // e dirgli «scaricalo» sarebbe una bugia.
    expect(messaggioLeggibile(new TypeError("Failed to fetch"))).toBe("Failed to fetch");
  });
});
