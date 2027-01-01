/**
 * Foto che si ingrandisce con due dita o con due tocchi, come nel rullino del telefono (react-zoom-pan-pinch).
 * A grandezza normale il dito di lato cambia foto; ingrandita, il dito sposta l'immagine.
 */
import { useRef } from "react";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { cn } from "@/lib/utils";

const PIENO = { width: "100%", height: "100%" } as const;

interface Props {
  src: string;
  alt: string;
  /** +1 la foto dopo, -1 quella prima. Chi lo riceve controlla i limiti. */
  onScorri?: (verso: 1 | -1) => void;
  className?: string;
  imgClassName?: string;
}

export function FotoZoom({ src, alt, onScorri, className, imgClassName }: Props) {
  const cornice = useRef<HTMLDivElement>(null);
  const scala = useRef(1);
  // Attributo e non stato: ridisegnare a metà animazione fermerebbe l'ingrandimento dei due tocchi.
  // Chi mette le frecce accanto le nasconde a foto ingrandita («peer»), o il secondo dito ci finisce sopra.
  const aggiorna = (nuova: number) => {
    scala.current = nuova;
    if (cornice.current) cornice.current.dataset.ingrandita = String(nuova > 1.01);
  };
  const gesto = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      ref={cornice}
      className={cn("peer h-full w-full touch-none", className)}
      onPointerDown={(e) => {
        // Il secondo dito vuol dire «ingrandisci», non «foto dopo».
        gesto.current = e.isPrimary === false || scala.current > 1.01 ? null : { x: e.clientX, y: e.clientY };
      }}
      onPointerCancel={() => { gesto.current = null; }}
      // Dopo un tocco il telefono manda anche finti eventi del mouse, che fermano l'ingrandimento appena partito.
      onTouchEnd={(e) => { if (e.cancelable) e.preventDefault(); }}
      onPointerUp={(e) => {
        const da = gesto.current;
        gesto.current = null;
        if (!da || scala.current > 1.01) return;
        const dx = e.clientX - da.x;
        if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - da.y)) return;
        // Nelle lingue da destra a sinistra il dito va al contrario, come nelle app di foto.
        onScorri?.((dx < 0) !== (document.documentElement.dir === "rtl") ? 1 : -1);
      }}
    >
      {/* La chiave: una foto nuova riparte sempre a grandezza normale. */}
      <TransformWrapper
        key={src}
        minScale={1}
        maxScale={5}
        centerOnInit
        doubleClick={{ mode: "toggle", step: 1 }}
        disablePadding
        onInit={() => aggiorna(1)}
        onTransform={(_, stato) => aggiorna(stato.scale)}
      >
        <TransformComponent wrapperStyle={PIENO} contentStyle={{ ...PIENO, alignItems: "center", justifyContent: "center" }}>
          <img src={src} alt={alt} draggable={false} className={cn("max-h-full max-w-full select-none object-contain", imgClassName)} />
        </TransformComponent>
      </TransformWrapper>
    </div>
  );
}
