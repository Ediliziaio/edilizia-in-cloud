import { AUTO_FAMILIARI, autoFamiliare, type AutoFamiliare } from "../../../../shared/planimetrie/autoFamiliari";
import type { Forma } from "./simboli";
import type { Punto } from "./tipi";

type Nodo = [x: number, y: number];
type Curva = [controlloX: number, controlloY: number, fineX: number, fineY: number];

/** X in centesimi della semilarghezza della scocca, Y dal muso (0) alla coda (100). */
function curva(inizio: Nodo, ...archi: Curva[]): Nodo[] {
  const punti: Nodo[] = [inizio];
  for (const [cx, cy, x, y] of archi) {
    const [x0, y0] = punti[punti.length - 1];
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, u = 1 - t;
      punti.push([u*u*x0 + 2*u*t*cx + t*t*x, u*u*y0 + 2*u*t*cy + t*t*y]);
    }
  }
  return punti;
}

const specchia = ([x,y]: Nodo): Nodo => [-x,y];
function simmetrica(meta: Nodo[]) {
  return [...meta, ...meta.filter(([x]) => x !== 0).reverse().map(specchia)];
}

/** Per un tratto aperto da fianco a fianco la mezzeria è il punto di raccordo. */
function traversa(dalCentro: Nodo[]) {
  return [...dalCentro.slice(1).reverse().map(specchia), ...dalCentro];
}

interface Profilo {
  larghezzaCorpo: number;
  larghezzaConSpecchi: number;
  carrozzeria: Nodo[];
  /** Posizioni longitudinali del parabrezza, estremi del tetto e bordo del lunotto. */
  parabrezza: number;
  inizioTetto: number;
  fineTetto: number;
  lunotto: number;
}

const PROFILI = {
  fiat_500e: {
    larghezzaCorpo: 168.3, larghezzaConSpecchi: 190,
    carrozzeria: curva([0,0], [48,0,74,3.7], [95,6.8,98,16], [100,21,100,31],
      [98,51,99,64], [100,79,96,87], [92,94,75,97.1], [56,100,0,100]),
    parabrezza: 22.5, inizioTetto: 37, fineTetto: 68, lunotto: 85,
  },
  highland: {
    larghezzaCorpo: 185, larghezzaConSpecchi: 208.9,
    carrozzeria: curva([0,0], [43,0,70,2.8], [92,5.5,96,12], [100,18,100,25],
      [96,49,98,66], [100,75,99,83], [98,91,86,96], [73,100,0,100]),
    parabrezza: 24, inizioTetto: 41.5, fineTetto: 64.5, lunotto: 84,
  },
  model_y: {
    larghezzaCorpo: 192, larghezzaConSpecchi: 212.9,
    carrozzeria: curva([0,0], [62,0,82,2.7], [96,5,98,12], [100,18,100,25],
      [97,49,98,65], [100,78,99,85], [99,94,87,97.6], [75,100,0,100]),
    parabrezza: 21, inizioTetto: 38, fineTetto: 68, lunotto: 87,
  },
} satisfies Record<string, Profilo>;

function profiloFamiliare(id: AutoFamiliare): Profilo {
  const auto = AUTO_FAMILIARI[id];
  const [parabrezza, inizioTetto, fineTetto, lunotto] = auto.vetri;
  const suv = auto.carrozzeria === "suv";
  return { larghezzaCorpo: auto.corpo, larghezzaConSpecchi: auto.misure.larghezza,
    parabrezza, inizioTetto, fineTetto, lunotto,
    carrozzeria: curva([0,0], [suv ? 69 : 56,0,84,2.4], [97,4.3,99,12],
      [100,19,100,parabrezza], [97,50,99,fineTetto-8], [100,86,98,lunotto],
      [97,97.3,84,98.7], [68,100,0,100]) };
}

export function haSimboloAuto(modello: string | undefined): modello is keyof typeof PROFILI | AutoFamiliare {
  return !!modello && (Object.hasOwn(PROFILI, modello) || autoFamiliare(modello));
}

/** Simboli architettonici in pianta. Le misure d'ingombro sono di catalogo, i dettagli sono illustrativi. */
export function formeAuto(modello: keyof typeof PROFILI | AutoFamiliare, larghezza: number, lunghezza: number): Forma[] {
  const profilo = autoFamiliare(modello) ? profiloFamiliare(modello) : PROFILI[modello];
  const semilarghezza = larghezza * .5 * profilo.larghezzaCorpo / profilo.larghezzaConSpecchi;
  const scala = ([x,y]: Nodo): Punto => ({ x: x * semilarghezza / 100, y: (y/100 - .5) * lunghezza });
  const forma = (punti: Nodo[], riempimento?: string, sottile = true): Forma => ({
    punti: punti.map(scala), chiuso: !!riempimento, riempimento, sottile,
  });
  const fianchi = (punti: Nodo[], colore?: string) => [forma(punti, colore), forma(punti.map(specchia), colore)];
  const carrozzeria = "#ECEEF0", vetro = "#B6C8D1", panoramico = "#8498A4", faro = "#F4F7F9", fanale = "#C98D88";
  const { parabrezza: a, inizioTetto: b, fineTetto: c, lunotto: d } = profilo;
  const larghezzaTetto = modello === "fiat_500e" ? 75 : 70;
  const vetriAnt = curva([0,a], [57,a,85,a+4.7], [84,a+9,larghezzaTetto,b+1],
    [40,b-1,0,b-1]);
  const lunotto = curva([0,d], [57,d,82,d-4], [80,c+5,larghezzaTetto,c],
    [38,c+2,0,c+2]);
  const vetroLaterale = curva([87,a+5.3], [94,b+1,94,b+9], [95,c+1,89,d-9],
    [88,d-7,84,d-5], [80,c+1,larghezzaTetto+2,c-1], [larghezzaTetto,b+6,larghezzaTetto+2,b+1],
    [83,a+10,87,a+5.3]);
  const tetto = curva([0,b-1], [40,b-1,larghezzaTetto,b+1], [larghezzaTetto-2,b+10,larghezzaTetto,c],
    [38,c+2,0,c+2]);

  const parti = [forma(simmetrica(profilo.carrozzeria), carrozzeria, false),
    forma(simmetrica(vetriAnt), vetro), forma(simmetrica(lunotto), vetro), ...fianchi(vetroLaterale, vetro)];
  if (modello === "model_y" || modello === "highland" || modello === "volvo_ex30") parti.push(forma(simmetrica(tetto), panoramico));

  // L'estremità degli specchietti coincide con la larghezza totale a specchi aperti.
  const bordo = 100 * profilo.larghezzaConSpecchi / profilo.larghezzaCorpo;
  const m = a + 10;
  parti.push(...fianchi(curva([94,m+.8], [99,m-2,bordo-4,m-2.8], [bordo,m-3,bordo,m-1.2],
    [bordo,m+.9,bordo-3,m+1.8], [106,m+3,97,m+2.4], [95,m+1.7,94,m+.8]), carrozzeria));

  if (modello === "fiat_500e") {
    // Gruppo ottico tondo diviso dal bordo del cofano, portiera lunga, portellone corto.
    parti.push(...fianchi(curva([58,8.2], [58,5.7,71,5.5], [82,5.8,84,8.3], [85,11.4,73,12],
      [60,12.5,58,8.2]), faro),
      ...fianchi(curva([59,8.7], [72,8.5,84,7.8])),
      ...fianchi(curva([80,13.2], [82,17,85,a+3])),
      ...fianchi(curva([78,60.5], [86,60.7,94,61.4])),
      ...fianchi(curva([93,87], [95,91.8,79,94.4], [75,94.8,75,93], [86,90.8,89,87.9],
        [92,86.5,93,87]), fanale),
      forma(traversa(curva([0,92.8], [46,92.8,69,90.4]))));
  } else {
    parti.push(...fianchi(curva([81,a+3], [79,16,65,8])),
      ...fianchi(curva([larghezzaTetto+1,51], [83,51,94,52])),
      ...fianchi(curva([larghezzaTetto+4,69], [83,69.5,92,70.5])));
    if (autoFamiliare(modello)) {
      const auto = AUTO_FAMILIARI[modello];
      const pass = modello === "passat_variant";
      parti.push(...fianchi(curva([pass ? 45 : 56,5.8], [74,5.3,93,9.4], [88,10,74,8.7], [61,7.7,pass ? 45 : 56,5.8]), faro),
        ...fianchi(curva([88,d-3], [97,d-5,95,d], [94,97,72,97.6], [69,96.5,84,94.8], [89,d+1,88,d-3]), fanale),
        forma(traversa(curva([0,d+1], [51,d+1,79,d-2]))));
      if (auto.barre) parti.push(...fianchi(curva([65,b+4], [68,(b+c)/2,66,c-2], [64,c,63,c-2], [65,(b+c)/2,63,b+4], [64,b+3,65,b+4]), "#A7ADB0"));
    } else if (modello === "highland") {
      parti.push(...fianchi(curva([53,5.8], [72,5.1,90,9.2], [85,9.2,75,8.2], [66,7.2,53,5.8]), faro),
        forma(traversa(curva([0,56], [44,56,larghezzaTetto-1,57]))),
        ...fianchi(curva([52,95], [75,95,92,91], [89,94.6,79,95.7], [66,96.9,52,96],
          [50,95.6,52,95]), fanale),
        forma(traversa(curva([0,89.9], [44,90,72,88.4]))));
    } else {
      // Il restyling Model Y monta la barra luminosa trasversale e lo spoiler sul portellone.
      parti.push(forma(simmetrica(curva([0,3.1], [51,3.1,82,5.5], [85,5.8,87,6.8],
        [51,4.5,0,4.5])), faro),
        forma(simmetrica(curva([0,94.5], [58,94.5,89,91.8], [88,93.9,80,94.4],
          [46,96.2,0,96.2])), fanale),
        forma(traversa(curva([0,87.8], [49,87.8,78,84.8]))));
    }
  }
  return parti;
}
