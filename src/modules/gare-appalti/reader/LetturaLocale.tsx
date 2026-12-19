import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GareDocument } from "../types";
import { useWorkspace } from "../WorkspaceContext";
import { leggiPdfLocale } from "./leggiPdfLocale";

export function LetturaLocale({ doc }: { doc: GareDocument }) {
  const { api } = useWorkspace();
  const [pagina, mostra] = useState<
    Awaited<ReturnType<typeof leggiPdfLocale>>
  >();
  const [busy, attendi] = useState(false);
  const [errore, segnala] = useState("");
  const corrente = useRef<AbortController | undefined>(undefined);
  const file = useRef<Blob | undefined>(undefined);
  useEffect(() => () => {
    corrente.current?.abort();
    file.current = undefined;
  }, []);
  if (
    doc.company_id !== api.companyId ||
    !doc.name.toLowerCase().endsWith(".pdf") || doc.archived
  ) return null;
  async function leggi(n: number, ocr = false) {
    if (busy) return;
    const c = new AbortController();
    corrente.current = c;
    attendi(true);
    segnala("");
    try {
      if (doc.size_bytes > 32 * 1024 * 1024) throw Error();
      const blob = file.current ?? await api.blob(doc);
      c.signal.throwIfAborted();
      file.current = blob;
      const risultato = await leggiPdfLocale(blob, n, c.signal, ocr);
      if (!c.signal.aborted) mostra(risultato);
    } catch {
      if (!c.signal.aborted) {
        segnala(
          "Lettura non riuscita. Verifica accesso, dimensione e protezione del PDF.",
        );
      }
    } finally {
      if (!c.signal.aborted) attendi(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <strong>Leggi il PDF su questo dispositivo</strong>
      <p>
        Una pagina alla volta, fino a 32 MB. Verifica sempre importi e scadenze
        sull’originale. Il testo rimane in questa finestra e non aggiorna la
        pratica.
      </p>
      <div className="flex flex-wrap gap-2">
        {busy
          ? (
            <Button
              variant="outline"
              onClick={() => {
                corrente.current?.abort();
                attendi(false);
              }}
            >
              Interrompi lettura
            </Button>
          )
          : pagina
          ? (
            <>
              <Button
                variant="outline"
                disabled={pagina.numero === 1}
                onClick={() => void leggi(pagina.numero - 1)}
              >
                Precedente
              </Button>
              <Button
                variant="outline"
                disabled={pagina.numero === pagina.pagine}
                onClick={() => void leggi(pagina.numero + 1)}
              >
                Successiva
              </Button>
              {!pagina.ocr && (
                <Button
                  variant="outline"
                  onClick={() => void leggi(pagina.numero, true)}
                >
                  Leggi come scansione
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => {
                  file.current = undefined;
                  mostra(undefined);
                  segnala("");
                }}
              >
                Chiudi testo
              </Button>
            </>
          )
          : <Button onClick={() => void leggi(1)}>Leggi prima pagina</Button>}
      </div>
      {busy && <p role="status">Lettura della pagina in corso…</p>}
      {errore && <p role="alert">{errore}</p>}
      {pagina && (
        <>
          <p>
            Pagina {pagina.numero} di {pagina.pagine} ·{" "}
            {pagina.ocr ? "OCR italiano" : "Testo PDF"}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans">{pagina.testo||"Nessun testo riconosciuto."}</pre>
        </>
      )}
    </div>
  );
}
