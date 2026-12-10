/**
 * Simboli di arredi e sanitari nell'editor (fase 3): disegno da pianta architettonica, in cm,
 * centrato sull'origine. A 0° il lato «attacco» (schienale, cassetta del WC, muro) è in alto (y negativo).
 */
import type { Punto } from "@/lib/planimetrie/esporta/tipi";
import { formeSimbolo, type Forma } from "@/lib/planimetrie/esporta/simboli";

/** Acqua e ripiani appena colorati anche nell'editor: si capisce subito cos'è. */
const TINTE: Record<string, string> = { "#D6ECF5": "#e6f3f9", "#3F3F46": "#e5e7eb", "#EEF0F2": "#f3f4f6" };

function tintaEditor(forma: Forma, fondo: string, colore: string): string {
  if (!forma.chiuso || forma.riempimento === "none") return "none";
  if (forma.pieno || forma.colorato) return forma.riempimento ?? colore;
  return fondo === "#ffffff" && forma.riempimento ? TINTE[forma.riempimento] ?? fondo : fondo;
}

export function SimboloArredo({ tipo, larghezza, profondita, colore, spessore, trattiSimbolo, modello, riempimento = "#ffffff" }: {
  tipo: string; larghezza: number; profondita: number; colore: string; spessore: number; riempimento?: string; modello?: string; trattiSimbolo?: Punto[][];
}) {
  return (
    <g>
      {formeSimbolo(tipo, larghezza, profondita, trattiSimbolo, modello).map((forma, i) => {
        const Tag = forma.chiuso ? "polygon" : "polyline";
        return (
          <Tag
            key={i}
            points={forma.punti.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}
            fill={tintaEditor(forma, riempimento, colore)}
            stroke={forma.colore ?? colore}
            strokeWidth={forma.sottile ? spessore * .6 : spessore}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        );
      })}
    </g>
  );
}
