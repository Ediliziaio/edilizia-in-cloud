import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Loader2 } from "lucide-react";
import { leggiByte } from "@/lib/files/leggiByte";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";

type Anteprima = { file: File; url: string | null; tipo: "pdf" | "foto" | "tabella" | "non_disponibile" };

/** Disegna solo una pagina su canvas: niente iframe, link, JavaScript o annotazioni del PDF. */
function PdfLocaleOda({ file }: { file: File }) {
  const t = useT();
  const contenitore = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [documento, setDocumento] = useState<PDFDocumentProxy | null>(null);
  const [pagina, setPagina] = useState(1);
  const [larghezza, setLarghezza] = useState(640);
  const [errore, setErrore] = useState(false);
  const [disegno, setDisegno] = useState(false);
  useEffect(() => {
    let annullato = false;
    let caricamento: PDFDocumentLoadingTask | null = null;
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (annullato) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const data = new Uint8Array(await leggiByte(file));
        if (annullato) return;
        const opzioni = { data, isEvalSupported: false, enableXfa: false, useWorkerFetch: false,
          disableAutoFetch: true, disableFontFace: true, useSystemFonts: true };
        caricamento = pdfjs.getDocument(opzioni);
        const pdf = await caricamento.promise;
        if (!annullato) setDocumento(pdf);
      } catch {
        if (!annullato) setErrore(true);
      }
    })();
    return () => { annullato = true; void caricamento?.destroy().catch(() => {}); };
  }, [file]);
  useEffect(() => {
    const nodo = contenitore.current;
    if (!nodo || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width && Number.isFinite(width)) setLarghezza(Math.max(240, Math.min(1600, width)));
    });
    observer.observe(nodo);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!documento) return;
    let annullato = false;
    let render: RenderTask | null = null;
    let pulisci: (() => void) | null = null;
    void (async () => {
      try {
        setDisegno(true);
        const p = await documento.getPage(pagina);
        if (annullato) { p.cleanup(); return; }
        pulisci = () => { p.cleanup(); };
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: Math.min(2, Math.max(1, larghezza - 24) / base.width) });
        const tela = canvas.current;
        const context = tela?.getContext("2d");
        if (!tela || !context) throw new Error("Canvas unavailable");
        tela.width = Math.ceil(viewport.width); tela.height = Math.ceil(viewport.height);
        render = p.render({ canvas: tela, canvasContext: context, viewport, annotationMode: 0 });
        await render.promise;
        if (!annullato) setDisegno(false);
      } catch {
        if (!annullato) { setErrore(true); setDisegno(false); }
      }
    })();
    return () => {
      annullato = true;
      if (render) {
        render.cancel();
        // Attende la cancellazione prima di liberare risorse ancora usate dal canvas.
        void render.promise.catch(() => {}).then(() => pulisci?.());
      } else pulisci?.();
    };
  }, [documento, pagina, larghezza]);
  return <div ref={contenitore} className="min-w-0">
    {documento && <div className="flex items-center justify-between gap-2 border-b bg-white px-3 py-2 text-xs">
      <button type="button" aria-label={t("Pagina precedente")} disabled={pagina <= 1} onClick={() => setPagina(p => Math.max(1, p - 1))} className="rounded border p-1.5 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
      <span>{t("Pagina")} {pagina} {t("di")} {documento.numPages}</span>
      <button type="button" aria-label={t("Pagina successiva")} disabled={pagina >= documento.numPages} onClick={() => setPagina(p => Math.min(documento.numPages, p + 1))} className="rounded border p-1.5 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
    </div>}
    {errore ? <p className="p-4 text-sm text-muted-foreground">{t("Anteprima non disponibile per questo file. L'originale resta selezionato: puoi correggere i dati o scegliere un altro documento.")}</p>
      : <><div className="max-h-[72vh] overflow-auto p-3"><canvas ref={canvas} role="img" aria-label={t("Anteprima del documento originale")} className="mx-auto h-auto max-w-full bg-white" /></div>
        {(!documento || disegno) && <p role="status" className="flex items-center gap-2 p-3 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Preparo l'anteprima…")}</p>}</>}
  </div>;
}

/** Solo file locali: nessun URL estratto dal documento entra nel visore. */
export function AnteprimaLocaleOda({ file, aperto }: { file: File; aperto: boolean }) {
  const t = useT();
  const [anteprima, setAnteprima] = useState<Anteprima | null>(null);
  useEffect(() => {
    if (!aperto) return;
    const controllo = new AbortController();
    let url: string | null = null;
    void (async () => {
      try {
        if (/\.(csv|tsv|xlsx|xlsm|xls)$/i.test(file.name)) {
          if (!controllo.signal.aborted) setAnteprima({ file, url: null, tipo: "tabella" });
          return;
        }
        // Il suffisso e il MIME dichiarato non bastano: HTML/SVG camuffati
        // non devono diventare un documento attivo nello stesso gestionale.
        let locale = file;
        let bytes = new Uint8Array(await leggiByte(file.slice(0, 16)));
        if (controllo.signal.aborted) return;
        let ascii = String.fromCharCode(...bytes);
        if (ascii.slice(4, 8) === "ftyp" && /\.(heic|heif)$/i.test(file.name)) {
          locale = await copiaLeggibileDocumento(file);
          if (controllo.signal.aborted) return;
          bytes = new Uint8Array(await leggiByte(locale.slice(0, 16)));
          if (controllo.signal.aborted) return;
          ascii = String.fromCharCode(...bytes);
        }
        const pdf = ascii.startsWith("%PDF");
        const mime = pdf ? "application/pdf"
          : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg"
          : bytes[0] === 0x89 && ascii.slice(1, 4) === "PNG" ? "image/png"
          : ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP" ? "image/webp"
          : ascii.startsWith("BM") ? "image/bmp" : null;
        if (!mime) { setAnteprima({ file, url: null, tipo: "non_disponibile" }); return; }
        // MIME scelto dai byte, mai text/html o un URL fornito dall'utente.
        if (!pdf) url = URL.createObjectURL(new Blob([locale], { type: mime }));
        setAnteprima({ file, url, tipo: pdf ? "pdf" : "foto" });
      } catch {
        if (!controllo.signal.aborted) setAnteprima({ file, url: null, tipo: "non_disponibile" });
      }
    })();
    return () => { controllo.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file, aperto]);
  const vista = aperto && anteprima?.file === file ? anteprima : null;
  return <aside aria-label={t("Documento originale")} className="min-w-0 overflow-hidden rounded-lg border bg-slate-50 lg:sticky lg:top-0">
    <div className="border-b bg-white px-3 py-2">
      <h3 className="flex items-center gap-2 text-sm font-medium"><FileText className="h-4 w-4" />{t("Documento originale")}</h3>
      <p className="mt-1 truncate text-xs text-muted-foreground" title={file.name}>{file.name}</p>
    </div>
    {!vista && aperto && <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Preparo l'anteprima…")}</p>}
    {vista?.tipo === "pdf" && <PdfLocaleOda key={file.name + file.lastModified} file={file} />}
    {vista?.url && vista.tipo === "foto" && <img alt={t("Anteprima del documento originale")} src={vista.url} className="max-h-[72vh] min-h-48 w-full object-contain"
      onError={() => setAnteprima({ file, url: null, tipo: "non_disponibile" })} />}
    {vista && !vista.url && vista.tipo !== "pdf" && <p className="p-4 text-sm text-muted-foreground">{t(vista.tipo === "tabella"
      ? "Le righe del file Excel o CSV sono riportate nei campi di revisione. Controlla quantità, prezzi e totali prima di confermare."
      : "Anteprima non disponibile per questo file. L'originale resta selezionato: puoi correggere i dati o scegliere un altro documento.")}</p>}
  </aside>;
}
