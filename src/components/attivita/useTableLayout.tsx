import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function useTableLayout(scope: string) {
  const t = useT();
  const key = "task-grid-v1:" + scope;
  const read = (): Record<string, number> => {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}") || {};
    } catch {
      return {};
    }
  };
  const [layout, set] = useState(() => ({ key, prefs: read() }));
  const prefs = layout.key === key ? layout.prefs : read();
  /** Senza larghezza la colonna torna a quella di partenza. */
  const change = (col: string, width?: number) => {
    const next = { ...prefs };
    if (width === undefined) delete next[col];
    else next[col] = col === "pin" ? width : Math.max(90, Math.min(600, width));
    set({ key, prefs: next });
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const style = (col: string) =>
    prefs[col] ? { minWidth: prefs[col], width: prefs[col] } : undefined;
  const handle = (col: string, nome = col) => (
    <button
      type="button"
      aria-label={t("Ridimensiona {colonna}", { colonna: nome })}
      title={t("Trascina per ridimensionare · doppio clic per ripristinare")}
      className="absolute inset-y-0 end-0 w-2 touch-none cursor-col-resize border-e border-transparent hover:border-primary focus-visible:border-primary focus-visible:outline-none group-hover/testa:border-border hover:!border-primary"
      onDoubleClick={() => change(col)}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          change(
            col,
            e.currentTarget.parentElement!.offsetWidth +
              (e.key === "ArrowLeft" ? -20 : 20),
          );
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.offset = String(
          e.currentTarget.parentElement!.offsetWidth - e.clientX,
        );
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          change(col, e.clientX + Number(e.currentTarget.dataset.offset));
      }}
    />
  );
  return {
    style,
    handle,
    // Il titolo resta fermo di partenza: la tabella scorre di lato e senza non si sa più di che riga si parla.
    pinned: prefs.pin !== 0,
    toggle: () => change("pin", prefs.pin === 0 ? 1 : 0),
  };
}
