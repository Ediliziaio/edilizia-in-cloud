import { useState, useRef } from "react";
import {
  readBoxes,
  type RenderBox,
} from "../../../shared/render-quality/regions";
import { ZoneFoto, useRenderHistory } from "./ZoneFoto";
import { Button } from "@/components/ui/button";

async function photo(url: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return img;
}

export function paintMask(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  result: CanvasImageSource,
  boxes: RenderBox[],
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.drawImage(source, 0, 0, w, h);
  if (!boxes.some((b) => b.kind === "edit")) ctx.drawImage(result, 0, 0, w, h);
  for (const kind of ["edit", "keep"]) {
    for (const b of boxes.filter((b) => b.kind === kind)) {
      ctx.save();
      ctx.beginPath();
      if (b.points) {
        b.points.forEach(({ x, y }, i) =>
          i
            ? ctx.lineTo((w * x) / 100, (h * y) / 100)
            : ctx.moveTo((w * x) / 100, (h * y) / 100),
        );
        ctx.closePath();
      } else
        ctx.rect(
          (w * b.x) / 100,
          (h * b.y) / 100,
          (w * (b.right - b.x)) / 100,
          (h * (b.bottom - b.y)) / 100,
        );
      ctx.clip("evenodd");
      ctx.drawImage(kind === "keep" ? source : result, 0, 0, w, h);
      ctx.restore();
    }
  }
}
export function RenderMask({
  source,
  result,
  zones,
}: {
  source: string;
  result: string;
  zones: unknown;
}) {
  const [boxes, set, , history] = useRenderHistory(readBoxes(zones));
  const [busy, work] = useState(false),
    [error, fail] = useState(""),
    [ready, show] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  async function preview() {
    work(true);
    fail("");
    show(false);
    try {
      const [a, b] = await Promise.all([photo(source), photo(result)]);
      if (
        Math.abs(
          (a.naturalWidth * b.naturalHeight) /
            (a.naturalHeight * b.naturalWidth) -
            1,
        ) > 0.01
      )
        return fail(
          "Inquadrature di proporzioni diverse. Per evitare deformazioni il ritaglio è disattivato.",
        );
      const c = canvas.current;
      if (!c) return;
      c.width = a.naturalWidth;
      c.height = a.naturalHeight;
      const ctx = c.getContext("2d");
      if (!ctx) throw Error();
      paintMask(ctx, a, b, boxes);
      ctx.getImageData(0, 0, 1, 1);
      show(true);
    } catch {
      fail(
        "Impossibile combinare le immagini. Riapri la sessione per aggiornare i collegamenti.",
      );
    } finally {
      work(false);
    }
  }
  function save() {
    canvas.current?.toBlob((blob) => {
      if (!blob) return fail("Esportazione non riuscita.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "render-protetto.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }, "image/png");
  }
  return (
    <details className="space-y-3 rounded-xl border p-4">
      <summary className="cursor-pointer font-semibold">
        Ritocco locale · Proteggi parti della foto
      </summary>
      <p className="text-sm text-muted-foreground">
        Disegna le zone sull’originale. Controlla i raccordi prima di scaricare
        la copia PNG. Il ritocco resta sul dispositivo e non modifica il PDF o
        la sessione.
      </p>
      <ZoneFoto
        disabled={busy}
        url={source}
        zones={boxes}
        onChange={(v) => {
          show(false);
          set(v);
        }}
        history={{
          ...history,
          undo: () => {
            show(false);
            history.undo();
          },
          redo: () => {
            show(false);
            history.redo();
          },
        }}
      />
      <Button disabled={!boxes.length || busy} onClick={preview}>
        {busy ? "Composizione…" : "Anteprima senza crediti"}
      </Button>
      {error && <p role="alert">{error}</p>}
      <canvas className={ready ? "w-full rounded-xl" : "hidden"} ref={canvas} />
      {ready && <Button onClick={save}>Scarica PNG protetto</Button>}
    </details>
  );
}
