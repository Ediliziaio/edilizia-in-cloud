import type { DisegnoCommercialeFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { versoNelDisegno } from "../../../../supabase/functions/_shared/fvOmbreTetto";
import type { EdificioReale } from "./tettoReale";
import type { VicinoNelMondo } from "./VistaTettoReale3D";

/** Alberi e palazzi delle ombre messi attorno alla casa in 3D, e la direzione del sud. */
export function intornoAllaCasa(piano: DisegnoCommercialeFv | null, edificio: EdificioReale | undefined): { vicini: VicinoNelMondo[]; sud: { x: number; y: number } | null } {
  const verso = (azimut: number) => {
    const a = azimut * Math.PI / 180;
    if (piano?.mappa) return { x: Math.sin(a), y: Math.cos(a) };
    // Il foglio ha la y che scende: nel mondo del 3D si gira, come in schemaDalDisegno.
    const d = piano ? versoNelDisegno(piano, azimut) : null;
    return d && { x: d.x, y: -d.y };
  };
  const punti = edificio?.facce.filter((f) => f.tipo === "RoofSurface").flatMap((f) => f.anelli[0]) ?? [];
  const sud = verso(180);
  if (!sud || !punti.length) return { vicini: [], sud: null };
  const xs = punti.map((p) => p.x), ys = punti.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return {
    sud,
    vicini: (piano?.vicini ?? []).map((v) => {
      const d = verso(v.azimut)!, profondita = v.tipo === "albero" ? v.larghezza : Math.max(6, v.larghezza / 2);
      const l = Math.max(...punti.map((p) => (p.x - cx) * d.x + (p.y - cy) * d.y)) + v.distanza + profondita / 2;
      return { id: v.id, tipo: v.tipo, x: cx + d.x * l, y: cy + d.y * l, giro: Math.atan2(d.x, -d.y), larghezza: v.larghezza, profondita, altezza: v.altezza };
    }),
  };
}
