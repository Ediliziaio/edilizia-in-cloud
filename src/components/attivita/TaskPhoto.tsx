import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
type Point = { x: number; y: number };
export function TaskPhoto({
  origine,
  path,
  upload,
}: {
  origine?: string;
  path: string;
  upload: (files: File[]) => Promise<boolean | undefined>;
}) {
  const tr = useTaskLanguage();
  const [open, setOpen] = useState(false);
  const ritorno = useDialogFocusReturn();
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<ImageBitmap>();
  const [points, setPoints] = useState<Point[]>([]);
  const [caption, setCaption] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    let bitmap: ImageBitmap | undefined;
    async function load() {
      const { data, error } = await supabase.storage
        .from("task-attachments")
        .download(path);
      if (!data || error) throw Error();
      bitmap = await createImageBitmap(data);
      if (!active) {
        bitmap.close();
        return;
      }
      setImage(bitmap);
    }
    load().catch(() => {
      if (active) {
        toast.error(tr("Immagine non disponibile"));
        setOpen(false);
      }
    });
    return () => {
      active = false;
      bitmap?.close();
    };
  }, [open, path, tr]);
  useEffect(() => {
    const target = canvas.current;
    const ctx = target?.getContext("2d");
    if (!image || !target || !ctx) return;
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    const w = (target.width = Math.max(1, Math.round(image.width * scale)));
    const h = Math.max(1, Math.round(image.height * scale));
    const font = Math.max(14, Math.round(w * 0.025));
    target.height = h + (caption ? 2 * font : 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, target.height);
    ctx.drawImage(image, 0, 0, w, h);
    ctx.font = "bold " + font + "px system-ui";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#162a43";
    if (caption)
      ctx.fillText(caption, font / 2, h + font, Math.max(1, w - font));
    points.forEach(({ x, y }, i) => {
      ctx.beginPath();
      ctx.arc(x * w, y * h, font * 0.85, 0, 2 * Math.PI);
      ctx.fillStyle = "#bd3020";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "white";
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), x * w, y * h);
    });
  }, [image, points, caption]);
  function close() {
    setOpen(false);
    setImage(undefined);
    setCaption("");
    setPoints([]);
  }
  function save() {
    if (!canvas.current || busy) return;
    setBusy(true);
    canvas.current.toBlob(
      async (blob) => {
        try {
          if (!blob) throw Error();
          if (
            await upload([
              new File([blob], origine?.startsWith("Planimetria-") ? origine.split(".")[0]+"-punti.jpg" : "foto-annotata.jpg", { type: "image/jpeg" }),
            ])
          )
            close();
        } catch {
          toast.error(tr("Copia non salvata"));
        } finally {
          setBusy(false);
        }
      },
      "image/jpeg",
      0.92,
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) {
          if (v) setOpen(true);
          else close();
        }
      }}
    >
      <button
        type="button"
        className="min-h-10 text-xs text-primary"
        onClick={() => setOpen(true)}
      >
        {tr("Annota")}
      </button>
      <DialogContent {...ritorno} ampiezza="modulo">
        <DialogHeader>
          <DialogTitle>{tr("Annota una copia")}</DialogTitle>
        </DialogHeader>
        <p>{tr("Tocca la foto per aggiungere punti numerati.")}</p>
        {!image && <p>{tr("Caricamento…")}</p>}
        <canvas
          className="mx-auto max-h-[50dvh] max-w-full cursor-crosshair"
          ref={canvas}
          hidden={!image}
          onClick={(e) => {
            if (!image || busy) return;
            const r = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width;
            const y =
              (((e.clientY - r.top) / r.height) * e.currentTarget.height) /
              ((e.currentTarget.width * image.height) / image.width);
            if (y <= 1) setPoints([...points, { x, y }]);
          }}
        />
        <input
          className="rounded-md border bg-background p-2"
          value={caption}
          maxLength={100}
          disabled={busy}
          placeholder={tr("Nota sulla foto")}
          aria-label={tr("Nota sulla foto")}
          onChange={(e) => setCaption(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy || !points.length}
            variant="outline"
            onClick={() => setPoints(points.slice(0, -1))}
          >
            {tr("Annulla punto")}
          </Button>
          <Button
            type="button"
            disabled={busy || !image || (!points.length && !caption.trim())}
            onClick={save}
          >
            {tr("Salva copia")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
