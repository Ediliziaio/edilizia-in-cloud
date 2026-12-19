import { useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  direzione,
  lungo,
  valido,
  type PuntoRegia,
} from "@/lib/planimetrie/trattoCamera";
import { movimenti, type FormatoCasa } from "@/lib/planimetrie/regiaCasa";
import { useBlobRef } from "./useBlobRef";
export function MatitaVideo({
  blob,
  formato,
  iniziale,
  applica,
  chiudi,
}: {
  blob: Blob;
  formato: FormatoCasa;
  iniziale?: PuntoRegia[];
  applica: (t: PuntoRegia[]) => void;
  chiudi: () => void;
}) {
  const foto = useBlobRef<HTMLImageElement>(blob, "src");
  const [t, set] = useState<PuntoRegia[]>(iniziale ?? []);
  const [pos, tempo] = useState(0);
  const attivo = useRef<number | null>(null);
  const w = formato === "16:9" ? 640 : 360,
    h = 1000 - w;
  const ok = Boolean(valido(t));
  const p = ok ? lungo(t, pos * pos * (3 - 2 * pos), w / h) : null;
  function punto(e: PointerEvent<SVGSVGElement>): PuntoRegia {
    const rect = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return [
      clamp((e.clientX - rect.left) / rect.width),
      clamp((e.clientY - rect.top) / rect.height),
    ];
  }
  function estendi(e: PointerEvent<SVGSVGElement>) {
    if (attivo.current !== e.pointerId) return;
    const q = punto(e);
    set((prev) => {
      const a = prev[prev.length - 1];
      if (!a || Math.hypot(q[0] - a[0], q[1] - a[1]) < 0.006) return prev;
      return [
        ...(prev.length >= 256 ? prev.filter((_, i) => i % 2 === 0) : prev),
        q,
      ];
    });
  }
  return (
    <div className="space-y-2 rounded-lg bg-muted/50 p-3 text-sm">
      <strong>Disegna la ripresa</strong>
      <p>
        Trascina dal primo dettaglio all’ultimo. La camera ruota sul posto.
        Ridisegna per correggere.
      </p>
      <div
        className="relative mx-auto overflow-hidden rounded-md"
        style={{ aspectRatio: w / h, maxWidth: w === 360 ? 230 : 640 }}
      >
        <img
          ref={foto}
          alt="Vista di riferimento"
          className="absolute inset-0 w-full"
          draggable={false}
        />
        <svg
          aria-label="Traccia il movimento della camera"
          viewBox={`0 0 ${w} ${h}`}
          className="absolute inset-0 w-full cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            if (attivo.current !== null || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            attivo.current = e.pointerId;
            tempo(0);
            set([punto(e)]);
          }}
          onPointerMove={estendi}
          onPointerUp={(e) => {
            if (attivo.current === e.pointerId) {
              estendi(e);
              attivo.current = null;
            }
          }}
          onLostPointerCapture={(e) => {
            if (attivo.current === e.pointerId) attivo.current = null;
          }}
          onPointerCancel={(e) => {
            if (attivo.current === e.pointerId) {
              attivo.current = null;
              set(iniziale ?? []);
            }
          }}
        >
          {["white", "#0f766e"].map((c, i) => (
            <polyline
              key={c}
              points={t.map(([x, y]) => x * w + "," + y * h).join(" ")}
              fill="none"
              stroke={c}
              strokeWidth={i ? 4 : 8}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {ok &&
            [t[0], t[t.length - 1]].map(([x, y], i) => (
              <g key={i} transform={`translate(${x * w} ${y * h})`}>
                <circle r="14" fill="#134e4a" stroke="white" strokeWidth="2" />
                <text fill="white" textAnchor="middle" y="5" fontSize="15">
                  {i + 1}
                </text>
              </g>
            ))}
          {p && pos > 0 && pos < 1 && (
            <circle
              cx={p[0] * w}
              cy={p[1] * h}
              r="9"
              stroke="white"
              strokeWidth="3"
              fill="#ea580c"
            />
          )}
        </svg>
      </div>
      {ok ? (
        <label className="block">
          {movimenti[direzione(t)]} · {Math.round(pos * 100)}%
          <input
            aria-label="Scorri la traiettoria"
            className="w-full accent-teal-700"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={pos}
            onChange={(e) => tempo(Number(e.target.value))}
          />
        </label>
      ) : t.length > 0 ? (
        <p>Traccia una linea più lunga.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!ok} onClick={() => applica(t)}>
          Usa movimento
        </Button>
        <Button size="sm" variant="outline" onClick={() => set([])}>
          Cancella tratto
        </Button>
        <Button size="sm" variant="ghost" onClick={chiudi}>
          Annulla
        </Button>
      </div>
    </div>
  );
}
