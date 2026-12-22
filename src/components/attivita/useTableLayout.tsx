import { useState } from "react";
export function useTableLayout(scope: string) {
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
  const change = (col: string, width: number) => {
    const next = {
      ...prefs,
      [col]: col === "pin" ? width : Math.max(90, Math.min(600, width)),
    };
    set({ key, prefs: next });
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const style = (col: string) =>
    prefs[col] ? { minWidth: prefs[col], width: prefs[col] } : undefined;
  const handle = (col: string) => (
    <button
      type="button"
      aria-label={"Ridimensiona " + col}
      title="Trascina per ridimensionare · doppio clic per ripristinare"
      className="absolute inset-y-0 end-0 w-2 touch-none cursor-col-resize border-e hover:border-primary focus-visible:border-primary"
      onDoubleClick={() => change(col, col === "titolo" ? 260 : 150)}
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
    pinned: !!prefs.pin,
    toggle: () => change("pin", prefs.pin ? 0 : 1),
  };
}
