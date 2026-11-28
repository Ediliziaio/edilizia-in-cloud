import type { Forma } from "./simboli";

type Nodo = readonly [x: number, y: number];

// Proiezione ortogonale del GLB Family Estate Car. X in millesimi di semilarghezza,
// Y in millesimi di lunghezza dal muso. Lo specchio destro e sinistro fanno parte del contorno.
const carrozzeria: Nodo[] = [
  [0, 0], [310, 2], [728, 12], [763, 17], [819, 32], [858, 61], [886, 148],
  [886, 386], [984, 389], [1000, 403], [968, 407], [882, 408], [882, 931],
  [870, 960], [846, 980], [811, 992], [787, 994], [0, 1000],
];
const parabrezza: Nodo[] = [[0, 347], [341, 348], [621, 355], [673, 389], [590, 486], [0, 483]];
const lunotto: Nodo[] = [[0, 979], [507, 977], [538, 983], [0, 986]];
const vetriFiancata: Nodo[][] = [
  [[736, 441], [736, 455], [712, 472], [677, 516], [680, 624], [740, 623]],
  [[680, 640], [677, 813], [740, 820], [740, 644]],
  [[677, 832], [669, 912], [696, 919], [736, 921], [740, 839]],
];
const mancorrente: Nodo[] = [[527, 545], [527, 936], [550, 936], [550, 545]];
const faro: Nodo[] = [[404, 6], [724, 14], [763, 28], [830, 46], [815, 31], [744, 15]];
const fanale: Nodo[] = [[858, 971], [842, 964], [822, 978], [791, 982], [511, 985], [511, 987], [822, 985], [842, 982]];

export function formeStationWagonTevy(larghezza: number, profondita: number): Forma[] {
  const forma = (nodi: Nodo[], riempimento?: string, sottile = true): Forma => ({
    punti: nodi.map(([x, y]) => ({ x: x * larghezza / 2000, y: (y / 1000 - .5) * profondita })),
    chiuso: !!riempimento, riempimento, sottile,
  });
  const specchia = ([x, y]: Nodo): Nodo => [-x, y];
  const intero = (meta: Nodo[]) => [...meta, ...meta.slice(1, -1).reverse().map(specchia)];
  const coppia = (lato: Nodo[], colore: string) => [forma(lato, colore), forma(lato.map(specchia), colore)];
  const vetro = "#B6C8D1";
  return [
    forma(intero(carrozzeria), "#ECEEF0", false),
    forma([[-673, 25], [-688, 318], [0, 319], [688, 318], [673, 25]]),
    forma(intero(parabrezza), vetro), forma(intero(lunotto), vetro),
    ...vetriFiancata.flatMap(lato => coppia(lato, vetro)),
    ...coppia(mancorrente, "#ADB2B7"), ...coppia(faro, "#F4F7F9"), ...coppia(fanale, "#C98D88"),
  ];
}
