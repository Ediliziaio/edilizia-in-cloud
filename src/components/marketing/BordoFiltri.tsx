import { useRef } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { FILTRI_MASSIMA, FILTRI_MINIMA, FILTRI_PREDEFINITA } from "./larghezzaFiltri";

/** Il bordo tra calendario e filtri: si trascina per dare spazio al calendario. Tirato fino in fondo, chiude i filtri. */
export function BordoFiltri({ larghezza, imposta, nascondi }: { larghezza: number; imposta: (px: number) => void; nascondi: () => void }) {
  const t = useT();
  const presa = useRef<{ x: number; larghezza: number } | null>(null);
  const cambia = (px: number) => imposta(Math.round(Math.min(FILTRI_MASSIMA, Math.max(FILTRI_MINIMA, px))));
  return (
    <div role="separator" aria-orientation="vertical" aria-label={`${t("Larghezza")} · ${t("Filtri")}`} tabIndex={0}
      aria-valuemin={FILTRI_MINIMA} aria-valuemax={FILTRI_MASSIMA} aria-valuenow={larghezza}
      className="group absolute inset-y-0 -left-3 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center outline-none"
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); presa.current = { x: e.clientX, larghezza }; }}
      onPointerMove={e => {
        if (!presa.current) return;
        const px = presa.current.larghezza - (e.clientX - presa.current.x);
        if (px < FILTRI_MINIMA - 70) { presa.current = null; nascondi(); } else cambia(px);
      }}
      onLostPointerCapture={() => { presa.current = null; }}
      onDoubleClick={() => imposta(FILTRI_PREDEFINITA)}
      onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault(); cambia(larghezza + (e.key === "ArrowLeft" ? 16 : -16));
      }}>
      <span className="h-12 w-1 rounded-full bg-border transition-colors group-hover:bg-primary group-focus-visible:bg-primary" />
    </div>
  );
}
