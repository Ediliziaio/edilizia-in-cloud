import { useMemo } from "react";
import type { DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { geometriaTettoDocumento } from "../../../../supabase/functions/_shared/fvTettoDocumento";

export function PiantaUnita({ piano }: { piano: DisegnoCommercialeFv }) {
  const g = useMemo(() => geometriaTettoDocumento(piano), [piano]);
  if (!g) return <p>Verifica la geometria del tetto.</p>;
  const pts = g.falde.flatMap((f) => f.punti),
    xs = pts.map((p) => p.x),
    ys = pts.map((p) => -p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const poly = (ps: { x: number; y: number }[]) =>
    ps.map((p) => p.x + "," + -p.y).join(" ");
  return (
    <div className="p-3">
      <div className="flex flex-wrap justify-between text-sm">
        <strong>Pianta completa · Nord in alto</strong>
        <span>
          {g.falde.length} zone · {g.pannelli.length} pannelli
        </span>
      </div>
      <svg
        role="img"
        aria-label="Falde unite e pannelli in posizione"
        className="my-3 w-full rounded-lg bg-slate-50"
        style={{ height: "min(42vh,440px)" }}
        viewBox={[x - 1, y - 1, w + 2, h + 2].join(" ")}
      >
        {g.falde.map((f, i) => (
          <polygon
            key={i}
            points={poly(f.punti)}
            fill={i % 2 ? "#c5dee4" : "#ddebee"}
            stroke="#567787"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {g.ostacoli.map((o) => (
          <polygon key={o.id} points={poly(o.punti)} fill="#ea832f" />
        ))}
        {g.pannelli.map((p) => (
          <polygon
            key={p.id}
            points={poly(p.punti)}
            fill="#132f4d"
            stroke="#f8fafc"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <p className="text-xs text-slate-600">
        Proiezione orizzontale · Per modificare i moduli apri Pianta e posa.
      </p>
    </div>
  );
}
