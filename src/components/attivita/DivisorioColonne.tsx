import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const stringi = (valore: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(valore)));

/** La misura scelta resta per la prossima volta; 0 vuol dire colonna chiusa. */
export function useMisuraColonna(chiave: string, base: number, min: number, max: number) {
  const [misura, setMisura] = useState(() => {
    try {
      const salvata = localStorage.getItem(chiave);
      if (salvata === null || !Number.isFinite(Number(salvata))) return base;
      return Number(salvata) === 0 ? 0 : stringi(Number(salvata), min, max);
    } catch { return base; }
  });
  useEffect(() => {
    try { localStorage.setItem(chiave, String(misura)); } catch { /* Preferenza facoltativa. */ }
  }, [chiave, misura]);
  return [misura, setMisura] as const;
}

/** La riga tra due colonne: si trascina o si sposta con le frecce; il doppio clic rimette la misura di partenza. */
export function DivisorioColonne({ valore, min, max, base, onChange, etichetta, className }: {
  valore: number;
  min: number;
  max: number;
  base: number;
  onChange: (valore: number) => void;
  etichetta: string;
  className?: string;
}) {
  const destraASinistra = () => document.documentElement.dir === "rtl";
  return (
    <div role="separator" aria-orientation="vertical" aria-label={etichetta} title={etichetta}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={valore} tabIndex={0}
      className={cn("group cursor-col-resize touch-none select-none justify-center self-stretch rounded-sm focus-visible:outline-none", className)}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const riquadro = event.currentTarget.parentElement!.getBoundingClientRect();
        const spazio = destraASinistra() ? event.clientX - riquadro.left : riquadro.right - event.clientX;
        onChange(stringi((spazio / riquadro.width) * 100, min, max));
      }}
      onDoubleClick={() => onChange(base)}
      onKeyDown={event => {
        const verso = destraASinistra() ? -1 : 1;
        const nuovo = event.key === "ArrowLeft" ? valore + verso
          : event.key === "ArrowRight" ? valore - verso
            : event.key === "Home" ? min : event.key === "End" ? max : null;
        if (nuovo === null) return;
        event.preventDefault();
        onChange(stringi(nuovo, min, max));
      }}>
      <span aria-hidden className="h-full w-px rounded-full bg-transparent transition-colors group-hover:w-0.5 group-hover:bg-primary/40 group-focus-visible:w-0.5 group-focus-visible:bg-primary group-active:w-0.5 group-active:bg-primary" />
    </div>
  );
}
