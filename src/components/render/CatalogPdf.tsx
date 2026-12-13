import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function catalogHints(text: string) {
  const s = text.replace(/\s+/g, " ");
  return [
    s.match(
      /\b(?:art(?:icolo)?|sku|cod(?:ice)?)\.?\s*[:#-]?\s*([\w./-]{2,35})/i,
    )?.[1],
    s.match(
      /\b\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:cm|mm))?/i,
    )?.[0],
    s.match(
      /\b(?:lucid[oa]|satinat[oa]|opac[oa]|naturale|levigat[oa]|spazzolat[oa])\b/i,
    )?.[0],
  ]
    .filter(Boolean)
    .join(" · ");
}
type Point = { x: number; y: number };
export function CatalogPdf({
  onPick,
}: {
  onPick: (file: File, label: string) => void;
}) {
  const [open, toggle] = useState(false),
    [pdf, setPdf] = useState<PDFDocumentProxy>(),
    [page, go] = useState(1),
    [label, name] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [points, select] = useState<Point[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [a, b] = points;
  const crop =
    a && b
      ? {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.abs(a.x - b.x),
          h: Math.abs(a.y - b.y),
        }
      : null;
  useEffect(
    () => () => {
      void pdf?.loadingTask.destroy();
    },
    [pdf],
  );
  useEffect(() => {
    if (!open || !pdf) return;
    let valid = true;
    let render:
      | ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]>
      | undefined;
    async function show() {
      await Promise.resolve();
      if (!valid) return;
      wait(true);
      fail("");
      select([]);
      name("");
      const p = await pdf!.getPage(page);
      if (!valid || !canvas.current) return;
      const size = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({
        scale: 2400 / Math.max(size.width, size.height),
      });
      const c = canvas.current;
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      render = p.render({
        canvas: c,
        canvasContext: c.getContext("2d")!,
        viewport,
      });
      await render.promise;
      const text = await p.getTextContent().catch((): null => null);
      if (valid && text)
        name(
          catalogHints(
            text.items.map((i) => ("str" in i ? i.str : "")).join(" "),
          ),
        );
    }
    show()
      .catch(() => {
        if (valid) fail("Impossibile leggere questa pagina.");
      })
      .finally(() => {
        if (valid) wait(false);
      });
    return () => {
      valid = false;
      render?.cancel();
    };
  }, [pdf, page, open]);
  async function load(file: File) {
    setPdf(undefined);
    go(1);
    fail("");
    wait(true);
    try {
      if (file.size > 50 * 1024 * 1024) throw Error();
      const lib = await import("pdfjs-dist");
      lib.GlobalWorkerOptions.workerSrc = (
        await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
      ).default;
      setPdf(await lib.getDocument({ data: await file.arrayBuffer() }).promise);
    } catch {
      fail("Scegli un PDF leggibile, senza password, fino a 50 MB.");
      wait(false);
    }
  }
  function pick() {
    const c = canvas.current;
    if (!c || !crop) return;
    const out = document.createElement("canvas");
    out.width = crop.w * c.width;
    out.height = crop.h * c.height;
    out
      .getContext("2d")!
      .drawImage(
        c,
        crop.x * c.width,
        crop.y * c.height,
        out.width,
        out.height,
        0,
        0,
        out.width,
        out.height,
      );
    wait(true);
    out.toBlob(
      (blob) => {
        wait(false);
        if (!blob) return fail("Ritaglio non riuscito.");
        toggle(false);
        setPdf(undefined);
        onPick(
          new File([blob], "campione.jpg", { type: "image/jpeg" }),
          label.trim(),
        );
      },
      "image/jpeg",
      0.95,
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          toggle(v);
          setPdf(undefined);
          fail("");
        }
      }}
    >
      <Button type="button" variant="outline" onClick={() => toggle(true)}>
        Da PDF
      </Button>
      <DialogContent className="max-h-[92dvh] overflow-auto sm:max-w-2xl">
        <DialogTitle>Campione dal catalogo PDF</DialogTitle>
        <p className="text-sm">
          Il PDF resta sul dispositivo. Scegli due angoli opposti della foto,
          escludendo testi e prezzi. Verifica il nome suggerito dalla pagina.
        </p>
        <input
          type="file"
          accept="application/pdf"
          aria-label="Catalogo PDF"
          className="max-w-full"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = "";
          }}
        />
        {busy && <p role="status">Lettura in corso…</p>}
        {error && <p role="alert">{error}</p>}
        {pdf && (
          <>
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                disabled={busy || page === 1}
                onClick={() => go(page - 1)}
              >
                Indietro
              </Button>
              {page} / {pdf.numPages}
              <Button
                variant="outline"
                disabled={busy || page === pdf.numPages}
                onClick={() => go(page + 1)}
              >
                Avanti
              </Button>
            </div>
            <div
              className="relative mx-auto w-fit max-w-full cursor-crosshair"
              onClick={(e) => {
                if (busy || error) return;
                const r = e.currentTarget.getBoundingClientRect();
                select([
                  ...(b ? [] : points),
                  {
                    x: (e.clientX - r.left) / r.width,
                    y: (e.clientY - r.top) / r.height,
                  },
                ]);
              }}
            >
              <canvas className="block max-h-[45dvh] max-w-full" ref={canvas} />
              {a && (
                <span
                  className="absolute size-2 rounded-full bg-blue-600"
                  style={{ left: a.x * 100 + "%", top: a.y * 100 + "%" }}
                />
              )}
              {crop && (
                <span
                  className="absolute border-2 border-blue-600 bg-blue-500/10"
                  style={{
                    left: crop.x * 100 + "%",
                    top: crop.y * 100 + "%",
                    width: crop.w * 100 + "%",
                    height: crop.h * 100 + "%",
                  }}
                />
              )}
            </div>
            <input
              className="rounded border p-2"
              aria-label="Prodotto"
              value={label}
              maxLength={80}
              onChange={(e) => name(e.target.value)}
              placeholder="Codice, formato, finitura"
            />
            <Button
              disabled={
                busy ||
                !!error ||
                !label.trim() ||
                !crop ||
                crop.w < 0.02 ||
                crop.h < 0.02
              }
              onClick={pick}
            >
              Usa ritaglio e verifica categoria
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
