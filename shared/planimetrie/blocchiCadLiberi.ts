import type { ModelloArredo } from "./modelliArredo.ts";

/** Simboli architettonici Floor Planner, pjm4github. La licenza riguarda specificamente assets/furnishings. */
export const FONTE_BLOCCHI_CAD = "https://github.com/pjm4github/FloorPlanner/tree/bb63f658867fbe039cca49ee62696acf7831d319/assets/furnishings";
export const LICENZA_BLOCCHI_CAD = "https://github.com/pjm4github/FloorPlanner/blob/bb63f658867fbe039cca49ee62696acf7831d319/assets/furnishings/LICENSE";
export type SegnoCad =
  | readonly [tipo: "line", x1: number, y1: number, x2: number, y2: number, spessore: number]
  | readonly [tipo: "rect", x: number, y: number, larghezza: number, profondita: number, raggio: number, colore: string, spessore: number]
  | readonly [tipo: "circle", cx: number, cy: number, raggio: number, colore: string, spessore: number];

type TipoBloccoCad = "divano" | "poltrona" | "sedia" | "tavolino" | "scrivania" | "libreria" | "cassettiera" | "comodino" | "frigorifero" | "vasca" | "banco_lavoro";

export interface BloccoCadLibero extends ModelloArredo {
  tipo: TipoBloccoCad;
  file: string;
  polliciL: number;
  polliciP: number;
  misure: { larghezza: number; profondita: number; altezza: number };
  segni: readonly SegnoCad[];
}
const cm = (pollici: number) => Math.round(pollici * 254) / 100;

function blocco(file: string, tipo: TipoBloccoCad, nome: string, polliciL: number, polliciP: number, altezza: number, segni: readonly SegnoCad[]): BloccoCadLibero {
  return {
    id: "cad_" + file, tipo, file, nome: nome + " · CAD 2D", polliciL, polliciP,
    anteprima: "planimetrie/blocchi-cad/" + file + ".svg",
    misure: { larghezza: cm(polliciL), profondita: cm(polliciP), altezza: cm(altezza) }, segni,
    descrizione: "Simbolo vettoriale Floor Planner. Misure nominali di catalogo. La vista 3D usa il modello indicativo della categoria.",
    render: "Use the supplied nominal dimensions and preserve the architectural symbol's footprint.",
  };
}

/** Coordinate del viewBox originale in pollici. Ultimo campo = spessore della linea. */
export const BLOCCHI_CAD_LIBERI: readonly BloccoCadLibero[] = [
  blocco("sofa", "divano", "Divano tre posti", 84, 36, 32, [
    ["rect", 0.75, 0.75, 82.5, 34.5, 3, "#f8fafc", 1.2],
    ["rect", 0.75, 0.75, 82.5, 6.25, 3, "#f8fafc", 0.7],
    ["rect", 0.75, 7, 6.25, 28.25, 2, "#f8fafc", 0.7],
    ["rect", 77, 7, 6.25, 28.25, 2, "#f8fafc", 0.7],
    ["line", 30.333333, 7, 30.333333, 35.25, 0.55],
    ["line", 53.666667, 7, 53.666667, 35.25, 0.55]
  ]),
  blocco("loveseat", "divano", "Divano due posti", 58, 36, 32, [
    ["rect", 0.75, 0.75, 56.5, 34.5, 3, "#f8fafc", 1.2],
    ["rect", 0.75, 0.75, 56.5, 6.25, 3, "#f8fafc", 0.7],
    ["rect", 0.75, 7, 6.25, 28.25, 2, "#f8fafc", 0.7],
    ["rect", 51, 7, 6.25, 28.25, 2, "#f8fafc", 0.7],
    ["line", 29, 7, 29, 35.25, 0.55]
  ]),
  blocco("armchair", "poltrona", "Poltrona con braccioli", 33, 33, 32, [
    ["rect", 0.75, 0.75, 31.5, 31.5, 3, "#f8fafc", 1.2],
    ["rect", 0.75, 0.75, 31.5, 6.25, 3, "#f8fafc", 0.7],
    ["rect", 0.75, 7, 5.25, 25.25, 2, "#f8fafc", 0.7],
    ["rect", 27, 7, 5.25, 25.25, 2, "#f8fafc", 0.7]
  ]),
  blocco("office_chair", "sedia", "Sedia operativa", 24, 24, 40, [
    ["rect", 4, 1, 16, 4, 2, "#ffffff", 0.8],
    ["circle", 12, 13, 8.5, "#f8fafc", 1],
    ["circle", 12, 13, 3, "none", 0.5]
  ]),
  blocco("coffee_table", "tavolino", "Tavolino da salotto", 48, 24, 18, [
    ["rect", 0.6, 0.6, 46.8, 22.8, 3, "#f8fafc", 1]
  ]),
  blocco("desk", "scrivania", "Scrivania rettangolare", 60, 30, 30, [
    ["rect", 0.75, 0.75, 58.5, 28.5, 1, "#f8fafc", 1.2],
    ["line", 2, 4, 58, 4, 0.5]
  ]),
  blocco("bookshelf", "libreria", "Libreria a tre campate", 36, 12, 72, [
    ["rect", 0.6, 0.6, 34.8, 10.8, 0.5, "#f8fafc", 1],
    ["line", 12, 0.6, 12, 11.4, 0.5],
    ["line", 24, 0.6, 24, 11.4, 0.5]
  ]),
  blocco("dresser", "cassettiera", "Cassettiera larga", 60, 18, 34, [
    ["rect", 0.75, 0.75, 58.5, 16.5, 1, "#f8fafc", 1.2],
    ["line", 20, 0.75, 20, 17.25, 0.6],
    ["line", 40, 0.75, 40, 17.25, 0.6],
    ["circle", 10, 9, 0.9, "none", 0.7],
    ["circle", 30, 9, 0.9, "none", 0.7],
    ["circle", 50, 9, 0.9, "none", 0.7]
  ]),
  blocco("nightstand", "comodino", "Comodino rettangolare", 20, 16, 26, [
    ["rect", 0.6, 0.6, 18.8, 14.8, 1, "#f8fafc", 1]
  ]),
  blocco("refrigerator", "frigorifero", "Frigorifero a due ante", 36, 30, 70, [
    ["rect", 0.75, 0.75, 34.5, 28.5, 1, "#f8fafc", 1.2],
    ["line", 18, 1.5, 18, 28.5, 0.7]
  ]),
  blocco("bathtub", "vasca", "Vasca rettangolare", 30, 60, 20, [
    ["rect", 0.75, 0.75, 28.5, 58.5, 2.5, "#f8fafc", 1.2],
    ["rect", 3.5, 3.5, 23, 53, 8, "#ffffff", 0.8],
    ["circle", 15, 10, 1.5, "none", 0.6]
  ]),
  blocco("workbench", "banco_lavoro", "Banco da officina", 72, 24, 36, [
    ["rect", 0.75, 0.75, 70.5, 22.5, 1, "#f8fafc", 1.2],
    ["rect", 3, 3, 66, 18, 0.5, "none", 0.5],
    ["circle", 64, 7, 3, "none", 0.8]
  ]),
];
const perId = new Map(BLOCCHI_CAD_LIBERI.map(b => [b.id, b]));
export function bloccoCadLibero(tipo: string, modello?: string) {
  if (!modello) return;
  const voce = perId.get(modello);
  return voce?.tipo === tipo ? voce : undefined;
}
