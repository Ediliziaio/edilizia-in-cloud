/** Local QA entry: real ImportaVociDialog, file reader, native row mapper and material engine.
 * No account, storage, server OCR, or production persistence. */
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ImportaVociDialog } from "../src/components/computo/ImportaVociDialog";
import { rigaDaVoce } from "../src/lib/computo/computoDaVoci";
import { generaDistinta } from "../src/lib/distinta/generaDistinta";
import { catalogoComeScomposizioni } from "../src/lib/distinta/scomposizioniStandard";
import { collegaMateriali } from "../src/lib/distinta/collegaArticoli";
import { pianoAcquisti } from "../src/lib/distinta/pianoAcquisti";
import { caricaPdfJsBrowser } from "../src/lib/pdfjsBrowser";
import { pdfPositionedItems, type PdfTextItem } from "../supabase/functions/_shared/pdfLettura";
import { leggiPdfTabellare } from "../src/lib/computo/pdfTabellare";
import "../src/index.css";

Object.assign(window, { __diagnosePublicPdf: async (base64: string) => {
  const pdfjs = await caricaPdfJsBrowser();
  const task = pdfjs.getDocument({ data: Uint8Array.from(atob(base64), c => c.charCodeAt(0)) });
  const pdf = await task.promise; const pages = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n); const t = await p.getTextContent();
      pages.push({ page: n, items: pdfPositionedItems(t.items as PdfTextItem[]) }); p.cleanup();
    }
    let diagnostic: unknown = null;
    const result = leggiPdfTabellare(pages, d => { diagnostic = d; });
    return { pages, diagnostic, accepted: !!result };
  } finally { await task.destroy(); }
} });

function Harness() {
  const [open, setOpen] = useState(true);
  return <main><p>Prova locale con PDF pubblici: nessun salvataggio, nessuna AI.</p>
    <ImportaVociDialog open={open} onOpenChange={setOpen} consentiAi={false} vociPresenti={0}
      onAggiungi={(voci, esito, files) => {
        const nativeRows = voci.map((v, i) => ({ id: v.id, ...rigaDaVoce(v, i).voce,
          provenienza_documentale: v.provenienza_documentale }));
        const distinta = generaDistinta({ voci: nativeRows, scomposizioni: [], riserva: catalogoComeScomposizioni() });
        const materiali = collegaMateriali(distinta.righe, { articoli: [], listini: [], giaUsati: [], magazzino: [] });
        const piano = pianoAcquisti(materiali, { magazzino: [], esistenti: [], coperture: [], fasi: [], fornitori: [] });
        // QA capture after the actual native UI confirm action; no backend hook is called.
        Object.assign(window, { __publicComputo: { voci, esito, nativeRows, distinta, materiali, piano,
          files: files.map(f => ({ name: f.file.name, size: f.file.size, via: f.via, formato: f.formato })) } });
      }} />
  </main>;
}
createRoot(document.getElementById("root")!).render(<Harness />);
