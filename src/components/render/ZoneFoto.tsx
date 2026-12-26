import { colourContour } from "@/lib/render/colourContour";
import { useState, useCallback, useRef } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import {
  photoTargets,
  readBoxes,
  type RenderBox,
} from "../../../shared/render-quality/regions";

export function useRenderHistory<T>(initial: T) {
  const [state, write] = useState<{ now: T; back: T[]; next: T[] }>({
    now: initial,
    back: [],
    next: [],
  });
  const set = useCallback(
    (value: T | ((prev: T) => T)) =>
      write((h) => {
        const now =
          typeof value === "function"
            ? (value as (prev: T) => T)(h.now)
            : value;
        return now === h.now
          ? h
          : { now, back: [...h.back.slice(-29), h.now], next: [] };
      }),
    [],
  );
  const reset = useCallback(
    (next: T | ((prev: T) => T)) =>
      write((h) => ({
        now:
          typeof next === "function" ? (next as (prev: T) => T)(h.now) : next,
        back: [],
        next: [],
      })),
    [],
  );
  const undo = () =>
    write((h) =>
      h.back.length
        ? {
            now: h.back[h.back.length - 1],
            back: h.back.slice(0, -1),
            next: [h.now, ...h.next],
          }
        : h,
    );
  const redo = () =>
    write((h) =>
      h.next.length
        ? { now: h.next[0], back: [...h.back, h.now], next: h.next.slice(1) }
        : h,
    );
  return [
    state.now,
    set,
    reset,
    { undo, redo, canUndo: !!state.back.length, canRedo: !!state.next.length },
  ] as const;
}
type Point = { x: number; y: number };
export function ZoneFoto({
  url,
  moduleId,
  zones,
  onChange,
  history,
  disabled,
  grande,
}: {
  /** La foto occupa tutta la colonna, senza riquadro intorno. */
  grande?: boolean;
  moduleId?: string;
  url: string;
  zones?: RenderBox[];
  onChange: (zones: RenderBox[]) => void;
  history: {
    undo: () => void;
    redo: () => void;
    canUndo: boolean;
    canRedo: boolean;
  };
  disabled: boolean;
}) {
  const t = useT();
  const targets = moduleId ? photoTargets[moduleId] : undefined;
  const [target, choose] = useState("");
  const boxes = readBoxes(zones);
  const [start, point] = useState<Point | null>(null);
  const [kind, mode] = useState<RenderBox["kind"]>("edit");
  const [cursor, move] = useState<Point>({ x: 50, y: 50 });
  const [active, toggle] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const [assist, enable] = useState(false);
  const [tolerance, adjust] = useState(40);
  const [message, notify] = useState("");
  const [polygon, shape] = useState(false);
  const [vertices, draw] = useState<Point[]>([]);
  function clearDraft() {
    notify("");
    enable(false);
    point(null);
    draw([]);
  }
  function closeContour() {
    const xs = vertices.map((p) => p.x),
      ys = vertices.map((p) => p.y);
    const zone = readBoxes([
      {
        kind,
        ...(target ? { target } : {}),
        points: vertices,
        x: Math.min(...xs),
        right: Math.max(...xs),
        y: Math.min(...ys),
        bottom: Math.max(...ys),
      },
    ]);
    if (zone.length && boxes.length < 6) {
      onChange([...boxes, ...zone]);
      clearDraft();
    }
  }
  const select = (p: Point) => {
    if (disabled || boxes.length >= 6) return;
    if (assist && image.current) {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 200;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image.current, 0, 0, 200, 200);
        const points = colourContour(
          ctx.getImageData(0, 0, 200, 200).data,
          p,
          tolerance,
        );
        if (points.length < 3) {
          notify(
            t("Area troppo piccola. Aumenta la tolleranza o scegli un altro punto."),
          );
          return;
        }
        draw(points);
        enable(false);
        notify(t("Verifica il contorno proposto, poi confermalo o riprova."));
      } catch {
        enable(false);
        notify(t("Foto non leggibile per colore. Disegna il contorno a mano."));
      }
      return;
    }
    if (polygon) {
      if (vertices.length < 32) draw([...vertices, p]);
      return;
    }
    if (!start) {
      point(p);
      return;
    }
    if (start.x === p.x || start.y === p.y) return;
    onChange([
      ...boxes,
      {
        kind,
        ...(target ? { target } : {}),
        x: Math.min(p.x, start.x),
        right: Math.max(p.x, start.x),
        y: Math.min(p.y, start.y),
        bottom: Math.max(p.y, start.y),
      },
    ]);
    clearDraft();
  };
  return (
    <div className={grande ? "flex flex-col gap-2" : "space-y-3 rounded-xl border bg-card p-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="mr-auto rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:bg-muted"
          aria-expanded={active}
          onClick={() => {
            toggle(!active);
            clearDraft();
          }}
        >
          {active ? t("Chiudi selezione") : t("Zone sulla foto")} · {boxes.length}
        </button>
        <button
          type="button"
          className="p-2 text-sm disabled:opacity-40"
          disabled={disabled || !history.canUndo}
          onClick={() => {
            clearDraft();
            history.undo();
          }}
        >
          {t("Annulla modifica")}
        </button>
        <button
          type="button"
          className="p-2 text-sm disabled:opacity-40"
          disabled={disabled || !history.canRedo}
          onClick={() => {
            clearDraft();
            history.redo();
          }}
        >
          {t("Ripristina")}
        </button>
      </div>
      {active && (
        <>
          <div className="flex flex-wrap gap-2">
            {(["edit", "keep"] as const).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                className={
                  "rounded-md border px-3 py-2 text-sm " +
                  (kind === k
                    ? k === "edit"
                      ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                      : "bg-emerald-700 text-white"
                    : "")
                }
                onClick={() => {
                  mode(k);
                  clearDraft();
                }}
              >
                {k === "edit" ? t("Modifica solo qui") : t("Conserva")}
              </button>
            ))}
          </div>
          {targets && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              {t("Elemento della zona")}
              <select
                className="max-w-full rounded-lg border bg-background p-2"
                value={target}
                disabled={disabled}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">{t("Intera area")}</option>
                {targets.map((nome) => (
                  <option key={nome} value={nome}>{t(nome)}</option>
                ))}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-2 text-sm">
            <button
              type="button"
              className="rounded-lg border px-3 py-2"
              aria-pressed={polygon}
              disabled={disabled}
              onClick={() => {
                shape(!polygon);
                clearDraft();
              }}
            >
              {polygon ? t("Usa rettangolo") : t("Disegna contorno")}
            </button>
            <button
              type="button"
              className="rounded-lg border px-3 py-2"
              disabled={disabled || boxes.length >= 6}
              aria-pressed={assist}
              onClick={() => {
                clearDraft();
                shape(true);
                enable(!assist);
              }}
            >
              {assist ? t("Selezione manuale") : t("Proponi per colore")}
            </button>
            {assist && (
              <label className="flex items-center gap-2">
                {t("Tolleranza {n}", { n: tolerance })}
                <input
                  type="range"
                  min="5"
                  max="125"
                  value={tolerance}
                  onChange={(e) => adjust(+e.target.value)}
                />
              </label>
            )}
            {polygon && (
              <>
                <button
                  type="button"
                  disabled={disabled || !vertices.length}
                  className="p-2 disabled:opacity-40"
                  onClick={() => {
                    notify("");
                    draw(vertices.slice(0, -1));
                  }}
                >
                  {t("Rimuovi punto")}
                </button>
                <button
                  type="button"
                  className="rounded-lg bg-primary px-3 py-2 text-primary-foreground disabled:opacity-40"
                  disabled={
                    disabled || vertices.length < 3 || boxes.length >= 6
                  }
                  onClick={closeContour}
                >
                  {t("Chiudi contorno ({n}/32)", { n: vertices.length })}
                </button>
              </>
            )}
          </div>
          <p className="text-sm" aria-live="polite">
            {message ||
              (assist
                ? t("Tocca il centro di una superficie uniforme. Le ombre possono interrompere il contorno.")
                : boxes.length >= 6
                  ? t("Sei zone selezionate. Elimina una zona per aggiungerne un’altra.")
                  : polygon
                    ? t("Segui il bordo con almeno tre punti senza incrociare i lati. Esc per ricominciare.")
                    : start
                      ? t("Seleziona l’angolo opposto.")
                      : t("Scegli il primo angolo sulla foto. Puoi usare le frecce e Invio."))}
          </p>
        </>
      )}
      <button
        type="button"
        className={cn("relative mx-auto block max-w-full overflow-hidden rounded-lg enabled:cursor-crosshair focus-visible:ring-2", grande && "-order-1 rounded-xl")}
        aria-label={t("Seleziona un angolo della zona")}
        disabled={disabled || !active || boxes.length >= 6}
        onClick={(e) => {
          if (!e.detail) {
            select(cursor);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          const p = {
            x: Math.min(
              100,
              Math.max(0, Math.round(((e.clientX - r.left) * 100) / r.width)),
            ),
            y: Math.min(
              100,
              Math.max(0, Math.round(((e.clientY - r.top) * 100) / r.height)),
            ),
          };
          move(p);
          select(p);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") clearDraft();
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault();
          const step = e.shiftKey ? 1 : 5;
          move((c) => ({
            x: Math.min(
              100,
              Math.max(
                0,
                c.x +
                  (e.key === "ArrowLeft"
                    ? -step
                    : e.key === "ArrowRight"
                      ? step
                      : 0),
              ),
            ),
            y: Math.min(
              100,
              Math.max(
                0,
                c.y +
                  (e.key === "ArrowUp"
                    ? -step
                    : e.key === "ArrowDown"
                      ? step
                      : 0),
              ),
            ),
          }));
        }}
      >
        <img
          ref={image}
          src={url}
          draggable={false}
          alt={t("Foto caricata")}
          className={
            grande
              ? "block max-h-[36dvh] max-w-full md:max-h-[64dvh]"
              : active
                ? "block max-h-[60dvh] max-w-full"
                : "block max-h-56 max-w-full"
          }
        />
        <svg
          aria-hidden
          className="absolute inset-0 h-full w-full pointer-events-none"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          {boxes.map(
            (b, i) =>
              b.points && (
                <g key={i}>
                  <polygon
                    points={b.points.map((p) => [p.x, p.y].join(",")).join(" ")}
                    fill={b.kind === "edit" ? "#2563eb" : "#059669"}
                    fillOpacity=".42"
                    stroke="white"
                    strokeWidth=".45"
                  />
                  <text
                    x={b.points[0].x}
                    y={b.points[0].y}
                    fill="white"
                    stroke="black"
                    strokeWidth=".08"
                    fontSize="4"
                  >
                    {i + 1}
                  </text>
                </g>
              ),
          )}
          <polyline
            points={vertices.map((p) => p.x + "," + p.y).join(" ")}
            fill="none"
            stroke="#f97316"
            strokeWidth=".6"
          />
          {vertices.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r=".9"
              fill="#fff"
              stroke="#111"
              strokeWidth=".25"
            />
          ))}
        </svg>
        {boxes.map((b, i) =>
          b.points ? null : (
            <span
              key={i}
              style={{
                left: b.x + "%",
                top: b.y + "%",
                width: b.right - b.x + "%",
                height: b.bottom - b.y + "%",
              }}
              className={
                "absolute border-2 text-left text-xs font-bold text-white " +
                (b.kind === "edit"
                  ? "border-blue-500 bg-blue-600/30"
                  : "border-emerald-400 bg-emerald-600/30")
              }
            >
              <span className="bg-black/70 px-1">{i + 1}</span>
            </span>
          ),
        )}
        {active &&
          [cursor, start].map(
            (p, i) =>
              p && (
                <span
                  key={i}
                  style={{ left: p.x + "%", top: p.y + "%" }}
                  className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-white"
                />
              ),
          )}
      </button>
      {active && (
        <div className="flex flex-wrap gap-2">
          {start && (
            <button type="button" onClick={() => point(null)}>
              {t("Annulla punto")}
            </button>
          )}
          {boxes.map((b, i) => (
            <button
              type="button"
              className="rounded border p-2 text-xs"
              disabled={disabled}
              key={i}
              onClick={() => {
                clearDraft();
                onChange(boxes.filter((_, j) => i !== j));
              }}
            >
              {t("Rimuovi zona {n}", { n: i + 1 })} · {b.kind === "keep" ? t("Conserva") : t("Modifica")}
              {b.target && " · " + t(b.target)}
            </button>
          ))}
        </div>
      )}
      {(active || boxes.length > 0) && (
        <p className="text-xs text-muted-foreground">
          {t("Le zone guidano l’AI e il controllo del risultato. Le zone da conservare hanno precedenza. Verifica i bordi prima di condividere.")}
        </p>
      )}
    </div>
  );
}
