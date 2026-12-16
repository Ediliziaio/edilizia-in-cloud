import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

export function areaRitaglio(
  w: number,
  h: number,
  ratio: number,
  zoom: number,
  x: number,
  y: number,
) {
  const width = Math.min(w, h * ratio) / zoom;
  const height = width / ratio;
  return {
    width,
    height,
    left: ((w - width) * x) / 100,
    top: ((h - height) * y) / 100,
  };
}
export function RitaglioFotoStudio({
  src,
  onFile,
  disabled,
}: {
  src: string;
  onFile: (f: File) => void | Promise<void>;
  disabled: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [ratio, setRatio] = useState(16 / 9);
  const [x, setX] = useState(50),
    [y, setY] = useState(50),
    [zoom, setZoom] = useState(1);
  const [error, setError] = useState(false),
    [busy, setBusy] = useState(false),
    [rendered, setRendered] = useState<{src:string;ratio:number;x:number;y:number;zoom:number} | null>(null);
  const ready = rendered?.src === src && rendered.ratio === ratio && rendered.x === x && rendered.y === y && rendered.zoom === zoom;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    const image = new Image();
    let alive = true;

    image.onload = () => {
      if (!alive || !ref.current) return;
      const { left, top, width, height } = areaRitaglio(
        image.naturalWidth,
        image.naturalHeight,
        ratio,
        zoom,
        x,
        y,
      );
      const c = ref.current,
        scale = Math.min(1, 1600 / Math.max(width, height));
      c.width = Math.max(1, Math.round(width * scale));
      c.height = Math.max(1, Math.round(height * scale));
      const ctx = c.getContext("2d");
      if (!ctx) {
        setError(true);
        return;
      }
      ctx.drawImage(image, left, top, width, height, 0, 0, c.width, c.height);
      setRendered({src,ratio,x,y,zoom});
    };
    image.onerror = () => {
      if (alive) setError(true);
    };
    image.src = src;
    return () => {
      alive = false;
    };
  }, [open, ratio, x, y, zoom, src]);
  function applica() {
    if (!ref.current || !ready || busy || disabled) return;
    setBusy(true);
    const tipo = src.startsWith("data:image/png") ? "image/png" : "image/jpeg";
    ref.current.toBlob(
      async (b) => {
        try {
          if (!b) throw Error();
          await onFile(
            new File(
              [b],
              tipo === "image/png" ? "ritaglio.png" : "ritaglio.jpg",
              { type: tipo },
            ),
          );
          setOpen(false);
        } catch {
          setError(true);
        } finally {
          setBusy(false);
        }
      },
      tipo,
      0.9,
    );
  }
  if (!open)
    return (
      <button
        type="button"
        className="text-xs font-medium text-teal-800 underline"
        disabled={disabled}
        onClick={() => {
          setRendered(null);
          setOpen(true);
          setError(false);
        }}
      >
        {t("Ritaglia foto")}
      </button>
    );
  return (
    <fieldset
      disabled={disabled || busy}
      className="space-y-2 border rounded-lg bg-muted/20 p-3 text-xs"
    >
      <legend>{t("Inquadratura")}</legend>
      <canvas
        ref={ref}
        className="mx-auto max-h-60 max-w-full"
        aria-label={t("Anteprima ritaglio")}
      />
      <label className="flex items-center justify-between">
        {t("Formato")}
        <UniformSelect
          value={ratio}
          className="rounded border bg-background p-1"
          onChange={(e) => setRatio(+e.target.value)}
        >
          <option value={16 / 9}>16 ∶ 9</option>
          <option value={4 / 3}>4 ∶ 3</option>
          <option value={1}>1 ∶ 1</option>
          <option value={210 / 297}>A4</option>
        </UniformSelect>
      </label>
      {(
        [
          [t("Zoom"), zoom, setZoom, 1, 3, 0.05],
          [t("Orizzontale"), x, setX, 0, 100, 1],
          [t("Verticale"), y, setY, 0, 100, 1],
        ] as const
      ).map(([nome, val, set, min, max, step]) => (
        <label key={nome} className="flex items-center justify-between gap-2">
          {nome}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={val}
            onChange={(e) => set(+e.target.value)}
            className="w-1/2 accent-teal-700"
          />
        </label>
      ))}
      {error && (
        <p role="alert">{t("Impossibile ritagliare questa immagine.")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!ready || error}
          onClick={applica}
        >
          {t("Applica ritaglio")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          {t("Annulla")}
        </Button>
      </div>
    </fieldset>
  );
}
