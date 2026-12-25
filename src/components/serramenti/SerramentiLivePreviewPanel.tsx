import type { PDFDocumentProxy } from "pdfjs-dist";
import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
/**
 * SerramentiLivePreviewPanel — Anteprima PDF LIVE persistente, a lato dell'editor.
 *
 * A differenza di SerramentiTemplatePreviewDialog (modale, genera all'apertura),
 * questo è un pannello SEMPRE visibile che si auto-aggiorna in modo DEBOUNCED
 * (~350ms) dopo ogni modifica al template: così l'utente vede il PDF vero
 * (tutte le pagine, scrollabile) cambiare mentre lavora, senza lag di digitazione.
 *
 * Funzioni:
 *  - Auto-scroll: quando cambi pagina a sinistra (Chi siamo, Il percorso…),
 *    l'anteprima risolve il segnalibro semantico del capitolo nei metadati PDF.
 *    Titoli modificati, pagine nascoste e ordine dinamico non cambiano la chiave.
 *  - Zoom + adatta larghezza.
 *  - Refresh fluido: mantiene le pagine vecchie durante la rigenerazione + barra
 *    di avanzamento; niente sfarfallio.
 *
 * Pipeline: @react-pdf/renderer → blob → pdfjs → render pagina-per-pagina su
 * <canvas> (niente iframe → nessun blocco browser).
 */
import { useSectionRequest } from "@/components/shared/livePreview/sectionRequest";
import { generaPdfDocumento } from "@/lib/pdf/generaPdfDocumento";
import { useEffect, useState, useRef, useMemo, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { Loader2, RefreshCw, Download, AlertCircle, ExternalLink, Eye, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { SrTemplatePdfRow } from "@/types/serramenti";
import { buildMockPdfData } from "@/lib/serramenti/mockPdfData";
import type { SerramentiTemplateModuleId } from "@/lib/moduli-vendita/serramentiTemplateModules";

import { useIsMobile } from "@/hooks/use-mobile";
import { srEditorPreviewSection, srPreviewPage } from "./srSemanticPreview";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Il worker appartiene al task di caricamento. Una generazione superata
// può terminare quando il relativo worker è già stato chiuso.
function chiudiAnteprima(doc: PDFDocumentProxy | null) {
  void doc?.loadingTask?.destroy().catch((): void => {});
}

interface Props {
  moduleId?: SerramentiTemplateModuleId;
  /** Template corrente in edit (anche con modifiche non salvate). */
  template: Partial<SrTemplatePdfRow> | null;
  companyName?: string | null;
  companyLogoUrl?: string | null;
  companyLogoDarkUrl?: string | null;
  companyBrandColor?: string | null;
  companySecondaryColor?: string | null;
  companyIndirizzo?: string | null;
  /** Sezione attiva nell'editor → usata per l'auto-scroll alla pagina PDF. */
  activeSection?: string | null;
  sectionExcluded?: boolean;
}

type Status = "idle" | "loading" | "ready" | "error";

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ZOOM_STEP = 0.25;

export function SerramentiLivePreviewPanel({
  moduleId,
  template,
  companyName,
  companyLogoUrl,
  companyLogoDarkUrl,
  companyBrandColor,
  companySecondaryColor,
  companyIndirizzo,
  activeSection,
  sectionExcluded = false,
}: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const [status, setStatus] = useState<Status>("idle");
  const [pageCount, setPageCount] = useState(0);
  const [sectionNotice, setSectionNotice] = useState<{ section: string; text: string; missing?: boolean } | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [renderNonce, setRenderNonce] = useState(0);
  const sectionRequest = useSectionRequest();
  const [containerWidth, setContainerWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [highlightedPage, setHighlightedPage] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const lastBlobUrlRef = useRef<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const genIdRef = useRef(0);
  const painted = useRef(new Set<number>());
  const pending = useRef<(() => void) | null>(null);
  const busy = useRef(false);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const templateKey = useMemo(
    () => JSON.stringify(template) + "|" + (moduleId ?? "") + "|" + (companyName ?? "") + "|" + (companyLogoUrl ?? "") + "|" + (companyLogoDarkUrl ?? "") + "|" + (companyBrandColor ?? "") + "|" + (companySecondaryColor ?? "") + "|" + (companyIndirizzo ?? ""),
    [template, moduleId, companyName, companyLogoUrl, companyLogoDarkUrl, companyBrandColor, companySecondaryColor, companyIndirizzo],
  );

  const generate = async () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (busy.current) {
      pending.current = () => void generate();
      return;
    }
    busy.current = true;
    const myGen = ++genIdRef.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setErrorMsg("");
    setStatus((s) => (s === "ready" ? s : "loading"));
    setIsRefreshing(true);
    try {
      const [{ SerramentoPDF }, React, pdfjsLib] = await Promise.all([
        import("@/components/serramenti/SerramentoPDF"),
        import("react"),
        caricaPdfJsBrowser(),
      ]);

      const enriched = await buildMockPdfData({
        template, moduleId, companyName, companyLogoUrl, companyLogoDarkUrl, companyBrandColor, companySecondaryColor, companyIndirizzo,
      });
      if (myGen !== genIdRef.current) return;
      // SerramentoPDF returns a Document; react-pdf's API only types the root props.
      const element = React.createElement(SerramentoPDF, enriched) as unknown as ReactElement<DocumentProps>;
      const blob = await Promise.race([
        generaPdfDocumento(element),
        new Promise<never>((_, reject) =>
          timer = setTimeout(() => reject(new Error(
            t("Generazione troppo lenta (timeout). Probabile causa: un'immagine del template (logo, foto o render) non si carica."),
          )), 45_000),
        ),
      ]);

      if (myGen !== genIdRef.current) return;

      const arrayBuffer = await blob.arrayBuffer();
      const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      if (myGen !== genIdRef.current) {
        chiudiAnteprima(pdfDoc);
        return;
      }

      chiudiAnteprima(pdfDocRef.current);
      if (lastBlobUrlRef.current) URL.revokeObjectURL(lastBlobUrlRef.current);
      lastBlobUrlRef.current = URL.createObjectURL(blob);
      pdfDocRef.current = pdfDoc;
      setPageCount(pdfDoc.numPages);
      setStatus("ready");
      setRenderNonce((n) => n + 1);
    } catch (err) {
      if (myGen !== genIdRef.current) return;
      console.error("[live-preview] errore generazione PDF:", err);
      setErrorMsg(err instanceof Error ? err.message : t("Errore sconosciuto"));
      setStatus((s) => (s === "ready" ? s : "error"));
    } finally {
      if (timer) clearTimeout(timer);
      busy.current = false;
      const next = pending.current;
      pending.current = null;
      if (next) next();
      else if (myGen === genIdRef.current) setIsRefreshing(false);
    }
  };

  // Rigenerazione DEBOUNCED ad ogni cambio del template.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => void generate(), pdfDocRef.current ? 350 : 0);
    return () => {
      genIdRef.current++;
      pending.current = null;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateKey]);

  // The compact workspace hides the preview without unmounting it. Wait for
  // real width and rerender/resync when revealed, retaining the chosen zoom.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => setContainerWidth(container.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [status]);

  // Il documento Serramenti è A4. Riserviamo subito lo spazio di tutti i
  // fogli: la posizione del capitolo non dipende dal rendering dei precedenti.
  const scale = Math.min(1.6, Math.max(0.4, (containerWidth - 24) / 595.28)) * zoom;
  useEffect(() => {
    painted.current.clear();
  }, [renderNonce, scale]);

  useEffect(() => {
    const pdfDoc = pdfDocRef.current;
    const container = containerRef.current;
    if (status !== "ready" || !pdfDoc || !container || containerWidth <= 0) return;
    let cancelled = false;
    let task: { cancel?: () => void } | undefined;
    const stale = () => cancelled || pdfDocRef.current !== pdfDoc;

    const draw = async (n: number) => {
      if (stale() || painted.current.has(n)) return;
      const canvas = container.querySelector<HTMLCanvasElement>(`canvas[data-page="${n}"]`);
      if (!canvas) return;
      const page = await pdfDoc.getPage(n);
      if (stale()) return;
      // Un buffer separato evita lampi bianchi e render concorrenti sullo stesso canvas.
      const viewport = page.getViewport({ scale: scale * Math.min(window.devicePixelRatio || 1, 2) });
      const buffer = document.createElement("canvas");
      buffer.width = Math.ceil(viewport.width);
      buffer.height = Math.ceil(viewport.height);
      const context = buffer.getContext("2d");
      if (!context) return;
      const render = page.render({ canvasContext: context, viewport, canvas: buffer });
      task = render;
      await render.promise;
      if (stale()) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.getContext("2d")?.drawImage(buffer, 0, 0);
      painted.current.add(n);
    };

    void (async () => {
      const section = !sectionExcluded && activeSection && srEditorPreviewSection(activeSection);
      let target: number | null = null;
      if (section && activeSection) {
        try {
          const page = await srPreviewPage(pdfDoc, section);
          if (stale()) return;
          if (page !== null && Number.isInteger(page) && page >= 1 && page <= pageCount) {
            target = page;
            const wrap = container.querySelector<HTMLElement>(`[data-page-wrap="${page}"]`);
            if (wrap) container.scrollTo({ top: Math.max(0, wrap.offsetTop - 8), behavior: "smooth" });
            setHighlightedPage(page);
            if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = setTimeout(() => setHighlightedPage(null), 1600);
            setSectionNotice({ section: activeSection, text: t("Sezione selezionata · pagina {n} di {totale}", { n: page, totale: pageCount }) });
          } else {
            setHighlightedPage(null);
            setSectionNotice({ section: activeSection, missing: true, text: t("Sezione non presente in questo PDF: vista mantenuta.") });
          }
        } catch {
          if (stale()) return;
          setSectionNotice({ section: activeSection, missing: true, text: t("Posizione della sezione non disponibile: vista mantenuta.") });
        }
      }
      if (target) await draw(target);
      for (let n = 1; n <= pageCount && !stale(); n++) {
        if (n !== target) await draw(n);
      }
    })().catch(error => {
      if (!stale()) setErrorMsg(error instanceof Error ? error.message : t("Errore anteprima"));
    });
    return () => {
      cancelled = true;
      task?.cancel?.();
    };
  }, [activeSection, sectionExcluded, sectionRequest, renderNonce, status, pageCount, scale, containerWidth, t]);

  // Cleanup allo smontaggio.
  useEffect(() => {
    return () => {
      chiudiAnteprima(pdfDocRef.current);
      if (lastBlobUrlRef.current) URL.revokeObjectURL(lastBlobUrlRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleDownload = () => {
    if (!lastBlobUrlRef.current) return;
    const a = document.createElement("a");
    a.href = lastBlobUrlRef.current;
    a.download = moduleId ? `anteprima-${moduleId}.pdf` : "anteprima-template.pdf";
    a.click();
    toast.success(t("Anteprima scaricata"));
  };
  const handleOpenInTab = () => {
    if (lastBlobUrlRef.current) window.open(lastBlobUrlRef.current, "_blank");
  };

  return (
    <div className="flex flex-col h-full rounded-lg border bg-card overflow-hidden">
      {/* Header sticky del pannello */}
      <div className="border-b bg-muted/30 shrink-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Eye className="h-3.5 w-3.5 text-orange-500 shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-wide text-orange-600 truncate">
              {t("Anteprima live PDF")}
            </span>
            {isRefreshing && (
              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> {t("aggiorno…")}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {/* Zoom */}
            <div className="flex items-center gap-0.5 mr-1 rounded-md border bg-white px-0.5">
              <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.max(ZOOM_MIN, +(z - ZOOM_STEP).toFixed(2)))} disabled={zoom <= ZOOM_MIN} title={t("Riduci")} className="h-6 w-6">
                <ZoomOut className="h-3.5 w-3.5" />
              </Button>
              <button type="button" onClick={() => setZoom(1)} title={t("Adatta larghezza")} className="text-[10px] tabular-nums text-slate-600 hover:text-orange-600 min-w-[30px] text-center">
                {Math.round(zoom * 100)}%
              </button>
              <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.min(ZOOM_MAX, +(z + ZOOM_STEP).toFixed(2)))} disabled={zoom >= ZOOM_MAX} title={t("Ingrandisci")} className="h-6 w-6">
                <ZoomIn className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" onClick={() => setZoom(1)} title={t("Adatta larghezza")} className="h-6 w-6">
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Button size="icon" variant="ghost" onClick={() => void generate()} disabled={isRefreshing} title={t("Aggiorna ora")} className="h-7 w-7">
              <RefreshCw className={"h-3.5 w-3.5 " + (isRefreshing ? "animate-spin" : "")} />
            </Button>
            <Button size="icon" variant="ghost" onClick={handleOpenInTab} disabled={status !== "ready"} title={t("Apri in nuova scheda")} className="h-7 w-7">
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
            {/* Niente export su telefono. */}
            {!isMobile && (
              <Button size="icon" variant="ghost" onClick={handleDownload} disabled={status !== "ready"} title={t("Scarica PDF")} className="h-7 w-7">
                <Download className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
        {/* Barra di avanzamento durante il refresh */}
        <div className="h-0.5 w-full overflow-hidden bg-transparent">
          {isRefreshing && <div className="h-full w-full bg-orange-400/80 animate-pulse" />}
        </div>
      </div>

      {status === "ready" && errorMsg && <p role="alert" className="shrink-0 bg-rose-50 px-3 py-2 text-xs text-rose-800">{t("Errore anteprima")} · {errorMsg}</p>}
      {sectionExcluded ? (
        <p role="status" className="shrink-0 border-b bg-orange-50 px-3 py-2 text-xs font-medium text-orange-900">
          {t("Esclusa dal PDF nelle impostazioni. Puoi modificarla senza riattivarla.")}
        </p>
      ) : status === "ready" && sectionNotice?.section === activeSection && (
        <p role="status" className={"shrink-0 border-b px-3 py-2 text-xs font-medium " +
          (sectionNotice.missing ? "bg-orange-50 text-orange-900" : "bg-teal-50 text-teal-900")}>
          {sectionNotice.text}
        </p>
      )}
      {/* Area scrollabile con le pagine */}
      <div className="flex-1 overflow-auto bg-muted/40 relative" ref={containerRef}>
        {status === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex flex-col items-center gap-2 p-4 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
              <p className="text-[11px] text-muted-foreground">{t("Genero l'anteprima…")}</p>
              <p className="text-[10px] text-muted-foreground/70 max-w-[220px]">
                {t("Al primo utilizzo scarico il motore PDF (~1 MB): qualche secondo. Poi è rapido.")}
              </p>
            </div>
          </div>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <div className="flex flex-col items-center gap-2 max-w-[260px] text-center">
              <AlertCircle className="h-6 w-6 text-rose-600" />
              <p className="text-xs font-semibold">{t("Errore anteprima")}</p>
              <p className="text-[10px] text-muted-foreground">{errorMsg}</p>
              <Button size="sm" variant="outline" onClick={() => void generate()} className="mt-1 h-7 text-[11px]">
                {t("Riprova")}
              </Button>
            </div>
          </div>
        )}
        {status === "ready" && (
          <div className="flex flex-col items-center gap-3 py-3 px-3">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNum) => (
              <div
                key={pageNum}
                data-page-wrap={pageNum}
                className={
                  "bg-white shadow-md rounded-sm mx-auto transition-shadow " +
                  (!sectionExcluded && highlightedPage === pageNum ? "ring-2 ring-orange-400 ring-offset-2 ring-offset-muted" : "")
                }
              >
                <canvas data-page={pageNum} className="block" style={{ width: 595.28 * scale, height: 841.89 * scale, maxWidth: zoom <= 1 ? "100%" : "none" }} aria-label={t("Pagina {n} di {totale}", { n: pageNum, totale: pageCount })} />
              </div>
            ))}
            <p className="text-[10px] text-muted-foreground italic">
              {t(pageCount === 1 ? "{n} pagina · anteprima a bassa risoluzione · scarica per l'alta qualità" : "{n} pagine · anteprima a bassa risoluzione · scarica per l'alta qualità", { n: pageCount })}
            </p>
          </div>
        )}
        {status === "idle" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="text-[11px] text-muted-foreground">{t("In attesa…")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
