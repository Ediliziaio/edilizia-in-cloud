/**
 * Le pagine del PDF disegnate nella pagina, una sotto l'altra.
 *
 * Il documento da firmare stava in un iframe: su iPhone il riquadro mostra solo la prima pagina, su Android
 * resta vuoto. Chi firma dal telefono approvava senza aver potuto leggere. Qui ogni pagina è un'immagine larga
 * quanto lo schermo, disegnata quando sta per entrare in vista (un contratto lungo non riempie la memoria).
 */
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Apre il PDF. `errore` = non si riesce a disegnarlo: chi chiama ripiega sul riquadro del browser. */
export function usePdf(file: Blob | null) {
  const [stato, setStato] = useState<{ file: Blob; pdf: PDFDocumentProxy | null; errore: boolean } | null>(null);
  useEffect(() => {
    if (!file) return;
    let annullato = false;
    let chiudi: (() => void) | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      }
      const lavoro = pdfjs.getDocument({ data: await file.arrayBuffer() });
      chiudi = () => { void lavoro.destroy(); };
      const pdf = await lavoro.promise;
      if (annullato) { chiudi(); return; }
      setStato({ file, pdf, errore: false });
    })().catch(() => { if (!annullato) setStato({ file, pdf: null, errore: true }); });
    return () => { annullato = true; chiudi?.(); };
  }, [file]);
  return stato && stato.file === file ? { pdf: stato.pdf, errore: stato.errore } : { pdf: null, errore: false };
}

function Pagina({ pdf, numero, larghezza }: { pdf: PDFDocumentProxy; numero: number; larghezza: number }) {
  const t = useT();
  const riquadro = useRef<HTMLDivElement | null>(null);
  const tela = useRef<HTMLCanvasElement | null>(null);
  const [vicina, setVicina] = useState(numero === 1 || typeof IntersectionObserver === "undefined");
  const [proporzione, setProporzione] = useState(1.414);

  useEffect(() => {
    const el = riquadro.current;
    if (!el || vicina) return;
    const o = new IntersectionObserver((v) => { if (v.some((x) => x.isIntersecting)) setVicina(true); }, { rootMargin: "800px 0px" });
    o.observe(el);
    return () => o.disconnect();
  }, [vicina]);

  useEffect(() => {
    if (!vicina || larghezza < 50) return;
    let annullato = false;
    let disegno: { cancel: () => void; promise: Promise<void> } | null = null;
    (async () => {
      const pagina = await pdf.getPage(numero);
      const canvas = tela.current;
      const ctx = canvas?.getContext("2d");
      if (annullato || !canvas || !ctx) return;
      const base = pagina.getViewport({ scale: 1 });
      setProporzione(base.height / base.width);
      const vista = pagina.getViewport({ scale: (larghezza / base.width) * Math.min(window.devicePixelRatio || 1, 2) });
      canvas.width = vista.width;
      canvas.height = vista.height;
      disegno = pagina.render({ canvasContext: ctx, viewport: vista, canvas });
      await disegno.promise;
    })().catch((e) => {
      if ((e as { name?: string })?.name !== "RenderingCancelledException" && !annullato) console.warn("Pagina non disegnata", e);
    });
    return () => { annullato = true; disegno?.cancel(); };
  }, [pdf, numero, larghezza, vicina]);

  return (
    <div ref={riquadro} className="relative mx-auto bg-white shadow-sm" style={{ width: larghezza, height: Math.round(larghezza * proporzione) }}>
      <canvas ref={tela} className="block h-full w-full" role="img" aria-label={t("Pagina {n} di {totale}", { n: numero, totale: pdf.numPages })} />
    </div>
  );
}

export function PaginePdf({ pdf, zoom = 1, soloPrima = false }: { pdf: PDFDocumentProxy; zoom?: number; soloPrima?: boolean }) {
  const contenitore = useRef<HTMLDivElement | null>(null);
  const [larghezza, setLarghezza] = useState(0);
  useEffect(() => {
    const el = contenitore.current;
    if (!el) return;
    const misura = () => setLarghezza(el.clientWidth);
    misura();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(misura);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div ref={contenitore} className="w-full">
      <div className="space-y-2" style={zoom > 1 ? { width: Math.round(larghezza * zoom) } : undefined}>
        {larghezza > 0 && Array.from({ length: soloPrima ? 1 : pdf.numPages }, (_, i) => (
          <Pagina key={i} pdf={pdf} numero={i + 1} larghezza={Math.round(larghezza * zoom)} />
        ))}
      </div>
    </div>
  );
}
