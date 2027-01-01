import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { openScannerStream, stopStream } from "@/lib/scanner/cameraStream";
import { trovaFoglio, type Angoli } from "@/lib/scanner/foglio";
import { valutaPixelDocumento } from "@/lib/files/qualitaDocumento";

type Props = { disabled: boolean; acquisisci: (f: File) => void };

export function ScattoGuidato({ disabled, acquisisci }: Props) {
  const t = useT(),
    [open, setOpen] = useState(false);
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia)
    return null;
  return (
    <Dialog open={open && !disabled} onOpenChange={setOpen}>
      <Button
        type="button"
        disabled={disabled}
        variant="outline"
        className="min-h-11 w-full"
        onClick={() => setOpen(true)}
      >
        {t("Scatto guidato")}
      </Button>
      {open && !disabled && (
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <Ripresa
            acquisisci={(f) => {
              setOpen(false);
              acquisisci(f);
            }}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function Ripresa({ acquisisci }: Pick<Props, "acquisisci">) {
  const t = useT(),
    video = useRef<HTMLVideoElement>(null),
    [q, setQ] = useState<Angoli | null>(null),
    [stato, setStato] = useState("Apertura fotocamera…");
  const salva = useRef(acquisisci);
  useEffect(() => {
    salva.current = acquisisci;
  }, [acquisisci]);
  useEffect(() => {
    let attivo = true,
      stream: MediaStream | null = null,
      timer: number | undefined,
      precedente: Angoli | null = null,
      fermo = 0;
    const v = video.current!,
      mini = document.createElement("canvas"),
      ctx = mini.getContext("2d", { willReadFrequently: true });
    const stop = () => {
      attivo = false;
      window.clearInterval(timer);
      stopStream(stream);
      v.srcObject = null;
    };
    const errore = () => {
      if (attivo) {
        stop();
        setStato(
          "Fotocamera non disponibile. Chiudi e usa Scatta foto o Galleria.",
        );
      }
    };
    const nascondi = () => {
      if (document.hidden && attivo) {
        stop();
        setStato("Fotocamera sospesa. Chiudi e riapri per riprendere.");
      }
    };
    document.addEventListener("visibilitychange", nascondi);
    async function avvia() {
      try {
        if (!ctx) throw Error();
        stream = await openScannerStream({
          maxResolution: { width: 2560, height: 1920 },
        });
        if (!attivo) {
          stopStream(stream);
          return;
        }
        v.srcObject = stream;
        await v.play();
        if (!attivo) return;
        timer = window.setInterval(() => {
          try {
            const w = v.videoWidth,
              h = v.videoHeight;
            if (!attivo || !w || !h || v.readyState < 2) return;
            const scale = Math.min(1, 360 / Math.max(w, h));
            mini.width = Math.round(w * scale);
            mini.height = Math.round(h * scale);
            ctx!.drawImage(v, 0, 0, mini.width, mini.height);
            const { data } = ctx!.getImageData(0, 0, mini.width, mini.height);
            const angoli = trovaFoglio(data, mini.width, mini.height);
            setQ(angoli);
            if (!angoli) {
              fermo = 0;
              precedente = null;
              setStato("Inquadra tutto il foglio su uno sfondo scuro.");
              return;
            }
            const quality = valutaPixelDocumento(
              data,
              mini.width,
              mini.height,
              { larghezza: w, altezza: h },
            );
            if (quality.avvisi.length) {
              fermo = 0;
              setStato(quality.avvisi[0]);
              return;
            }
            const prima = precedente;
            if (
              !prima ||
              angoli.some(
                (p, i) =>
                  Math.hypot(p.x - prima[i].x, p.y - prima[i].y) > 0.018,
              )
            ) {
              precedente = angoli;
              fermo = 0;
            }
            setStato("Foglio rilevato. Tieni fermo il telefono.");
            if (++fermo < 5) return;
            window.clearInterval(timer);
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const full = canvas.getContext("2d");
            if (!full) throw Error();
            full.drawImage(v, 0, 0);
            stopStream(stream);
            canvas.toBlob(
              (b) => {
                if (!attivo) return;
                if (!b?.size) {
                  errore();
                  return;
                }
                stop();
                salva.current(
                  new File([b], "bolla-" + Date.now() + ".jpg", {
                    type: "image/jpeg",
                  }),
                );
              },
              "image/jpeg",
              0.95,
            );
          } catch {
            errore();
          }
        }, 240);
      } catch {
        errore();
      }
    }
    void avvia();
    return () => {
      document.removeEventListener("visibilitychange", nascondi);
      stop();
    };
  }, []);
  return (
    <>
      <DialogTitle>{t("Scatto guidato")}</DialogTitle>
      <DialogDescription>
        {t(
          "La foto viene scattata quando il foglio resta fermo per un secondo. Puoi controllarla prima dell’invio.",
        )}
      </DialogDescription>
      <div className="relative mx-auto w-fit">
        <video
          ref={video}
          muted
          playsInline
          className="block max-w-full max-h-[52dvh]"
        />
        {q && (
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <polygon
              points={q.map((p) => [p.x * 100, p.y * 100].join(",")).join(" ")}
              fill="#14b8a622"
              stroke="#14b8a6"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
      </div>
      <p role="status" className="text-sm">
        {t(stato)}
      </p>
    </>
  );
}
