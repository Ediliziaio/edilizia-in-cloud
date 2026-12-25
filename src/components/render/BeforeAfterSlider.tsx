import { useEffect, useRef, useState, useCallback } from "react";
import { MoveHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  /** Nome prop preferito. */
  beforeUrl?: string;
  /** Nome prop preferito. */
  afterUrl?: string;
  /** Alias retrocompatibile per `beforeUrl`. */
  beforeSrc?: string;
  /** Alias retrocompatibile per `afterUrl`. */
  afterSrc?: string;
  beforeLabel?: string;
  afterLabel?: string;
  className?: string;
  compact?: boolean;
  /**
   * L'originale a sinistra della maniglia e il render a destra (predefinito),
   * come dicono «Prima / Dopo» e le etichette. Con `false` il render sta a
   * sinistra: le etichette seguono comunque le immagini.
   */
  beforeOnLeft?: boolean;
  /** Nei dettagli conserva tutta l'immagine, anche se il formato del render è diverso. */
  preserveWholeImage?: boolean;
}

export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeSrc,
  afterSrc,
  beforeLabel: etichettaPrima,
  afterLabel: etichettaDopo,
  className = "",
  compact = false,
  beforeOnLeft = true,
  preserveWholeImage = false,
}: Props) {
  const t = useT();
  const beforeLabel = etichettaPrima ?? t("Originale");
  const afterLabel = etichettaDopo ?? t("Render AI");
  const before = beforeUrl ?? beforeSrc ?? "";
  const after = afterUrl ?? afterSrc ?? "";
  const baseAlt = beforeOnLeft ? afterLabel : beforeLabel;
  const overlayAlt = beforeOnLeft ? beforeLabel : afterLabel;
  // L'immagine sovrapposta occupa la parte a sinistra della maniglia: tutta
  // a destra (100) si vede solo lei, tutta a sinistra (0) solo quella sotto.
  const posizioneOriginale = beforeOnLeft ? 100 : 0;
  const posizioneRender = beforeOnLeft ? 0 : 100;

  const [position, setPosition] = useState(50);
  const [beforeSize, setBeforeSize] = useState<{ url: string; ratio: number } | null>(null);
  const [afterLoad, setAfterLoad] = useState<{ url: string; loadedUrl?: string; ratio?: number; ready: boolean; error: boolean } | null>(null);
  const beforeRatio = !before ? 4 / 3 : beforeSize?.url === before ? beforeSize.ratio : undefined;
  const afterRatio = afterLoad?.url === after ? afterLoad.ratio : undefined;
  const afterReady = !!after && afterLoad?.url === after && afterLoad.ready;
  const afterError = !!after && afterLoad?.url === after && afterLoad.error;
  const afterDisplay = afterReady ? afterLoad?.loadedUrl || after : after;
  const baseImage = beforeOnLeft ? afterDisplay : before;
  const overlayImage = beforeOnLeft ? before : afterDisplay;
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  // v8.6.19 — Calcolo aspect ratio di ENTRAMBE le immagini (before + after).
  // Il container userà il ratio MIGLIORE per non tagliare nulla:
  // - se ratios molto simili (≤5% diff) → ratio media
  // - se diversi → ratio della BEFORE (foto originale ha priorità — è il
  //   contesto autentico), con object-contain sul render → letterbox limitato
  //   solo se aspect ratios diversi. Niente più "scroll effect" pesante.
  useEffect(() => {
    if (!before) return;
    let active = true;
    const image = new window.Image();
    image.onload = () => {
      if (!active) return;
      const w = image.naturalWidth || 0;
      const h = image.naturalHeight || 0;
      setBeforeSize({ url: before, ratio: w > 0 && h > 0 ? w / h : 4 / 3 });
    };
    image.onerror = () => { if (active) setBeforeSize({ url: before, ratio: 4 / 3 }); };
    image.src = before;
    return () => { active = false; };
  }, [before]);

  // v8.6.19 — aspectRatio finale: usa la foto originale (before) come base.
  // L'immagine generata (after) viene scalata via object-cover per matchare
  // l'altezza del container — eventuali zone in eccesso vengono croppate
  // (non c'e' più letterbox bianco/nero che generava lo "scroll effect").
  // Il container prende il rapporto della foto originale (before). Il render
  // (after) ora ESCE nello stesso formato della sorgente, quindi combacia.
  // Per i render vecchi generati quadrati, si usa comunque object-contain:
  // meglio una banda ai lati che vedere mezzo bagno tagliato via da
  // object-cover — il render e' il contenuto che il cliente deve valutare, non
  // deve mai essere croppato.
  const aspectRatio = beforeRatio;
  const ratioMismatch =
    beforeRatio !== undefined && afterRatio !== undefined
      ? Math.abs(beforeRatio - afterRatio) / beforeRatio
      : 0;

  // Il render non esce MAI nel formato esatto della foto: il modello produce
  // solo 1024x1024, 1536x1024 o 1024x1536, e si sceglie il piu' vicino. Una
  // foto 768x1024 (0.75) torna quindi 1024x1536 (0.667), piu' alta in
  // proporzione. Con object-contain il render finiva incorniciato da bande e
  // la finestra risultava piu' piccola e spostata rispetto al "prima": il
  // confronto a tendina — che e' il punto di tutto lo strumento — non
  // combaciava.
  //
  // Quando lo scarto e' quello fisiologico del contenitore piu' vicino
  // (<=20%) e il render e' piu' ALTO della foto, si passa a object-cover: il
  // taglio avviene in verticale e le due immagini si sovrappongono davvero.
  // Il taglio e' spostato verso l'alto (30% invece di 50%) perche' sopra
  // l'apertura c'e' quasi sempre il cassonetto o l'architrave, mentre sotto
  // c'e' pavimento o parete: un taglio centrato mangiava il bordo superiore
  // del cassonetto (verificato sul render della sessione fb75361f).
  //
  // Fuori da quel caso — render vecchi quadrati, o piu' larghi della foto —
  // resta object-contain: meglio una banda che tagliare via meta' scena.
  const renderPiuAlto =
    beforeRatio !== undefined && afterRatio !== undefined &&
    afterRatio < beforeRatio;
  const scartoFisiologico = ratioMismatch > 0 && ratioMismatch <= 0.2;
  const allineaAlFormatoFoto = renderPiuAlto && scartoFisiologico;

  const afterObjectFit = allineaAlFormatoFoto && !preserveWholeImage
    ? "object-cover"
    : "object-contain";
  const afterObjectPosition = allineaAlFormatoFoto && !preserveWholeImage ? "50% 30%" : undefined;
  const baseObjectFit = beforeOnLeft ? afterObjectFit : "object-contain";
  const overlayObjectFit = beforeOnLeft ? "object-contain" : afterObjectFit;
  const baseObjectPosition = beforeOnLeft ? afterObjectPosition : undefined;
  const overlayObjectPosition = beforeOnLeft ? undefined : afterObjectPosition;

  // Precarica il render e ritenta sui 404 transitori da propagazione CDN.
  useEffect(() => {
    if (!after) return;
    let active = true;
    let attempts = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const tryLoad = () => {
      if (!active) return;
      const image = new window.Image();
      image.onload = () => {
        if (!active) return;
        const w = image.naturalWidth; const h = image.naturalHeight;
        setAfterLoad({ url: after, loadedUrl: image.getAttribute("src") || after, ready: true, error: false, ratio: w > 0 && h > 0 ? w / h : undefined });
      };
      image.onerror = () => {
        if (!active) return;
        attempts += 1;
        if (attempts < 4) {
          retryTimer = setTimeout(tryLoad, 800 * attempts);
        } else {
          setAfterLoad({ url: after, ready: false, error: true });
        }
      };
      image.src = attempts === 0 ? after : `${after}${after.includes("?") ? "&" : "?"}retry=${attempts}`;
    };

    tryLoad();
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [after]);

  const updatePosition = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pct = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
    setPosition(pct);
  }, []);

  const onMouseMove = useCallback((event: MouseEvent) => {
    if (!dragging.current) return;
    updatePosition(event.clientX);
  }, [updatePosition]);

  const onMouseUp = useCallback(function finishDrag() {
    dragging.current = false;
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", finishDrag);
  }, [onMouseMove]);

  useEffect(() => () => {
    dragging.current = false;
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  }, [onMouseMove, onMouseUp]);

  const stopDrag = useCallback(() => {
    dragging.current = false;
  }, []);

  const onMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
    dragging.current = true;
    updatePosition(event.clientX);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const onTouchStart = (event: React.TouchEvent) => {
    event.preventDefault();
    dragging.current = true;
    const touch = event.touches[0];
    if (touch) updatePosition(touch.clientX);
  };

  const onTouchMove = (event: React.TouchEvent) => {
    event.preventDefault();
    const touch = event.touches[0];
    if (touch) updatePosition(touch.clientX);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setPosition((value) => Math.max(0, value - 5));
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setPosition((value) => Math.min(100, value + 5));
    }
    if (event.key === "Home") {
      event.preventDefault();
      setPosition(0);
    }
    if (event.key === "End") {
      event.preventDefault();
      setPosition(100);
    }
  };

  return (
    <div className="space-y-2">
      {/* Telefono: un selettore solo (originale · confronto · render) al posto
          di due bottoni grandi; la maniglia resta trascinabile. */}
      {!compact && (
      <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5 sm:hidden" role="group" aria-label={t("Cosa mostrare")}>
        {([
          ["originale", beforeLabel, posizioneOriginale],
          ["confronto", t("Confronta"), 50],
          ["render", afterLabel, posizioneRender],
        ] as const).map(([chiave, etichetta, valore]) => {
          const attiva =
            chiave === "confronto"
              ? position !== posizioneOriginale && position !== posizioneRender
              : position === valore;
          return (
            <button
              key={chiave}
              type="button"
              aria-pressed={attiva}
              onClick={() => setPosition(valore)}
              className={cn(
                "h-10 min-w-0 truncate rounded-md px-2 text-[13px] font-medium transition-colors",
                attiva ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {etichetta}
            </button>
          );
        })}
      </div>
      )}

      <div
        ref={containerRef}
        className={`relative ${compact ? "min-h-0" : "min-h-[240px] max-md:min-h-0"} cursor-col-resize select-none overflow-hidden rounded-lg bg-muted/20 ${className}`}
        style={{ userSelect: "none", touchAction: "none", aspectRatio }}
        role="slider"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        aria-label={t("Confronta {beforeLabel} e {afterLabel}", { beforeLabel, afterLabel })}
        onMouseDown={onMouseDown}
        onTouchMove={onTouchMove}
        onTouchStart={onTouchStart}
        onTouchEnd={stopDrag}
        onTouchCancel={stopDrag}
        onKeyDown={onKeyDown}
      >
        {aspectRatio === undefined && (
          <div className="absolute inset-0 flex items-center justify-center bg-muted/40">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
          </div>
        )}

        {/* La dissolvenza d'ingresso va al render, sotto o sopra che stia. */}
        {baseImage && (
          <img loading="lazy"
            src={baseImage}
            alt={baseAlt}
            className={`absolute inset-0 h-full w-full ${baseObjectFit} block ${beforeOnLeft ? `transition-opacity duration-300 ${afterReady ? "opacity-100" : "opacity-0"}` : ""}`}
            style={baseObjectPosition ? { objectPosition: baseObjectPosition } : undefined}
            draggable={false}
          />
        )}

        {overlayImage && (
          <div
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
          >
            <img loading="lazy"
              src={overlayImage}
              alt={overlayAlt}
              className={`absolute inset-0 h-full w-full ${overlayObjectFit} block ${beforeOnLeft ? "" : `transition-opacity duration-300 ${afterReady ? "opacity-100" : "opacity-0"}`}`}
              style={overlayObjectPosition ? { objectPosition: overlayObjectPosition } : undefined}
              draggable={false}
            />
          </div>
        )}

        {/* Skeleton mentre il render si propaga/carica. */}
        {after && !afterReady && !afterError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/80 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-2 text-slate-600">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
              <span className="text-xs font-medium">{t("Caricamento render…")}</span>
            </div>
          </div>
        )}

        {after && afterError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-red-50/90">
            <span className="text-xs font-medium text-red-700">{t("Render non disponibile · ricarica la pagina")}</span>
          </div>
        )}

        <div
          className="absolute bottom-0 top-0 w-0.5 bg-white shadow-lg"
          style={{ left: `${position}%`, transform: "translateX(-50%)" }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white shadow-xl">
            <MoveHorizontal className="h-4 w-4 text-slate-700" aria-hidden="true" />
          </div>
        </div>

        {/* Ogni etichetta sta sul lato della sua immagine (prima il render
            stava a sinistra con scritto «Originale») e sparisce quando la
            maniglia copre quel lato. */}
        <div
          className={cn(
            "pointer-events-none absolute bottom-2 left-2 rounded px-2 py-0.5 text-xs text-white transition-opacity max-sm:text-[11px]",
            beforeOnLeft ? "bg-black/60" : "bg-primary/80",
            position < 12 && "opacity-0",
          )}
        >
          {overlayAlt}
        </div>
        <div
          className={cn(
            "pointer-events-none absolute bottom-2 right-2 rounded px-2 py-0.5 text-xs text-white transition-opacity max-sm:text-[11px]",
            beforeOnLeft ? "bg-primary/80" : "bg-black/60",
            position > 88 && "opacity-0",
          )}
        >
          {baseAlt}
        </div>
      </div>
    </div>
  );
}
