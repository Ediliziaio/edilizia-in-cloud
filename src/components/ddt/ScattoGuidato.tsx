import { useEffect, useRef, useState } from "react";
import { Camera, RotateCcw } from "lucide-react";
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
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia)
    return null;
  // Se parte un caricamento smontiamo anche la sessione, senza riaprire la
  // fotocamera quando il pulsante torna disponibile.
  return (
    <ComandoScatto
      key={disabled ? "bloccato" : "pronto"}
      disabled={disabled}
      acquisisci={acquisisci}
    />
  );
}

function ComandoScatto({ disabled, acquisisci }: Props) {
  const t = useT();
  const [open, apri] = useState(false);
  return (
    <Dialog open={open && !disabled} onOpenChange={apri}>
      <Button
        type="button"
        disabled={disabled}
        variant="outline"
        className="min-h-11 w-full"
        onClick={() => apri(true)}
      >
        {t("Scatto guidato")}
      </Button>
      {open && !disabled && (
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <Sessione
            acquisisci={(file) => {
              apri(false);
              acquisisci(file);
            }}
            chiudi={() => apri(false)}
          />
        </DialogContent>
      )}
    </Dialog>
  );
}

function Sessione({
  acquisisci,
  chiudi,
}: Pick<Props, "acquisisci"> & { chiudi: () => void }) {
  const t = useT();
  const [tentativo, riprova] = useState(0);
  const [foto, mostra] = useState<File>();
  const immagine = useRef<HTMLImageElement>(null);
  const confermata = useRef(false);
  useEffect(() => {
    if (!foto || !immagine.current) return;
    const url = URL.createObjectURL(foto);
    immagine.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [foto]);
  return (
    <>
      <DialogTitle>{t("Scatto guidato")}</DialogTitle>
      {foto ? (
        <>
          <DialogDescription>
            {t(
              "Controlla che il testo sia nitido e che si vedano tutti i bordi.",
            )}
          </DialogDescription>
          <img
            ref={immagine}
            alt={t("Anteprima della foto")}
            className="mx-auto max-h-[52dvh] max-w-full object-contain"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => mostra(undefined)}
            >
              <RotateCcw aria-hidden="true" />
              {t("Rifai")}
            </Button>
            <Button
              type="button"
              className="min-h-11"
              onClick={() => {
                if (confermata.current) return;
                confermata.current = true;
                acquisisci(foto);
              }}
            >
              {t("Usa foto")}
            </Button>
          </div>
        </>
      ) : (
        <Ripresa
          key={tentativo}
          acquisisci={mostra}
          riprova={() => riprova((n) => n + 1)}
          chiudi={chiudi}
        />
      )}
    </>
  );
}

function Ripresa({
  acquisisci,
  riprova,
  chiudi,
}: Pick<Props, "acquisisci"> & { riprova: () => void; chiudi: () => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const scatta = useRef<() => void>(() => {});
  const [q, setQ] = useState<Angoli | null>(null);
  const [stato, setStato] = useState("Apertura fotocamera…");
  const [fase, cambia] = useState<"avvio" | "video" | "scatto" | "errore">(
    "avvio",
  );
  useEffect(() => {
    const v = video.current!;
    const mini = document.createElement("canvas");
    const ctx = mini.getContext("2d", { willReadFrequently: true });
    let attivo = true,
      occupato = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined, limite: number | undefined;
    let precedente: Angoli | null = null,
      fermo = 0;
    const libera = () => {
      window.clearInterval(timer);
      window.clearTimeout(limite);
      stream?.removeEventListener?.("inactive", interrotta);
      stopStream(stream);
      stream = null;
      v.srcObject = null;
    };
    function errore(
      messaggio = "Fotocamera non disponibile. Riprova o scegli una foto dalla galleria.",
    ) {
      if (!attivo) return;
      attivo = false;
      libera();
      setQ(null);
      cambia("errore");
      setStato(messaggio);
    }
    function interrotta() {
      errore("Fotocamera sospesa. Riprendi quando sei pronto.");
    }
    const nascondi = () => {
      if (document.hidden) interrotta();
    };
    function acquisizione() {
      if (
        !attivo ||
        occupato ||
        v.readyState < 2 ||
        !v.videoWidth ||
        !v.videoHeight
      )
        return;
      occupato = true;
      cambia("scatto");
      setStato("Preparo la foto…");
      setQ(null);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        const full = canvas.getContext("2d");
        if (!full) throw Error();
        full.drawImage(v, 0, 0);
        libera();
        limite = window.setTimeout(
          () => errore("Foto non disponibile. Riprova."),
          10000,
        );
        canvas.toBlob(
          (b) => {
            canvas.width = 0;
            if (!attivo) return;
            if (!b?.size || b.type !== "image/jpeg")
              return errore("Foto non disponibile. Riprova.");
            attivo = false;
            window.clearTimeout(limite);
            acquisisci(
              new File([b], "documento-" + Date.now() + ".jpg", {
                type: b.type,
              }),
            );
          },
          "image/jpeg",
          0.95,
        );
      } catch {
        errore("Foto non disponibile. Riprova.");
      }
    }
    scatta.current = acquisizione;

    let ultimoTempo = -1;
    function controlla() {
      if (!attivo || occupato) return;
      const w = v.videoWidth,
        h = v.videoHeight;
      if (!w || !h || v.readyState < 2 || v.currentTime === ultimoTempo) {
        fermo = 0;
        return;
      }
      ultimoTempo = v.currentTime;
      window.clearTimeout(limite);
      limite = window.setTimeout(interrotta, 6000);
      cambia("video");
      try {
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
        const quality = valutaPixelDocumento(data, mini.width, mini.height, {
          larghezza: w,
          altezza: h,
        });
        if (quality.avvisi.length) {
          fermo = 0;
          setStato(quality.avvisi[0]);
          return;
        }
        const prima = precedente;
        if (
          !prima ||
          angoli.some(
            (p, i) => Math.hypot(p.x - prima[i].x, p.y - prima[i].y) > 0.018,
          )
        ) {
          precedente = angoli;
          fermo = 0;
        }
        setStato("Foglio rilevato. Tieni fermo il telefono.");
        if (++fermo >= 5) acquisizione();
      } catch {
        errore();
      }
    }

    async function avvia() {
      try {
        if (!attivo) return;
        if (document.hidden) return interrotta();
        if (!ctx) throw Error();
        limite = window.setTimeout(
          () =>
            errore(
              "La fotocamera non si è avviata. Controlla i permessi e riprova.",
            ),
          20000,
        );
        const ottenuto = await openScannerStream({
          maxResolution: { width: 2560, height: 1920 },
        });
        if (!attivo) return stopStream(ottenuto);
        stream = ottenuto;
        stream.addEventListener?.("inactive", interrotta);
        v.muted = true;
        v.srcObject = stream;
        await v.play();
        if (!attivo) return;
        timer = window.setInterval(controlla, 240);
      } catch (e) {
        if ((e as Error)?.name === "NotAllowedError") {
          errore(
            "Accesso alla fotocamera negato. Consenti l’accesso nelle impostazioni oppure scegli una foto dalla galleria.",
          );
        } else errore();
      }
    }
    document.addEventListener("visibilitychange", nascondi);
    window.addEventListener("pagehide", interrotta);
    void Promise.resolve().then(avvia);
    return () => {
      attivo = false;
      document.removeEventListener("visibilitychange", nascondi);
      window.removeEventListener("pagehide", interrotta);
      libera();
    };
  }, [acquisisci]);
  return (
    <>
      <DialogDescription>
        {t("Tieni fermo il foglio per lo scatto automatico oppure scatta tu.")}
      </DialogDescription>
      <div className={fase === "errore" ? "hidden" : "relative mx-auto w-fit"}>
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
      {fase === "errore" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={chiudi}
          >
            {t("Indietro")}
          </Button>
          <Button type="button" className="min-h-11" onClick={riprova}>
            {t("Riprova")}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          className="min-h-11"
          disabled={fase !== "video"}
          onClick={() => scatta.current()}
        >
          <Camera aria-hidden="true" />
          {t("Scatta ora")}
        </Button>
      )}
    </>
  );
}
