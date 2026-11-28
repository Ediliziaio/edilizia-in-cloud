import { AUTO_FAMILIARI, autoFamiliare, type AutoFamiliare } from "../../../../shared/planimetrie/autoFamiliari";
import type { CostruttoreMesh } from "./costruttore";
import type { Punto2, V3 } from "./tipi";

type AutoConProfilo = "fiat_500e" | "model_y" | AutoFamiliare;

function cabinaFamiliare(auto: (typeof AUTO_FAMILIARI)[AutoFamiliare]) {
  // Stesse quattro sezioni vetrate della pianta. Il tetto resta quasi piano sopra il bagagliaio.
  const [muso, tettoAnt, tettoPost, coda] = auto.vetri.map(y => .5 - y / 100);
  const spalla = auto.carrozzeria === "suv" ? .675 : .64;
  const tetto = auto.barre ? .985 : 1;
  return [
    [coda, .34, .62, .645], [(coda+tettoPost)/2, .38, spalla, .83],
    [tettoPost, .396, spalla, tetto-.02], [tettoPost+.04, .40, spalla, tetto-.005],
    [(tettoPost+tettoAnt)/2, .40, spalla, tetto], [tettoAnt-.04, .398, spalla, tetto],
    [tettoAnt, .389, spalla, tetto-.022], [(tettoAnt+muso)/2, .37, .63, .80], [muso, .34, .60, .62],
  ];
}

/** Carrozzeria indicativa per un'auto di cui la tavola documenta soltanto la pianta.
 * Larghezze trasversali lette dalle linee del simbolo, profilo in alzato stimato. */
export function haProfiloAuto3D(modello?: string): modello is AutoConProfilo {
  return modello === "fiat_500e" || modello === "model_y" || autoFamiliare(modello);
}

export function autoDaSagoma(
  l: number,
  p: number,
  h: number,
  centro: { x: number; z: number },
  rotazione: number,
  tratti: Punto2[][],
  materiale: (nome: string) => CostruttoreMesh,
  modello?: AutoConProfilo,
) {
  const cos = Math.cos(rotazione), sin = Math.sin(rotazione);
  const verso = (x: number, y: number, z: number): V3 => [cos * x - sin * z, y, sin * x + cos * z];
  const punto = (x: number, y: number, z: number): V3 => {
    const q = verso(x * l, y * h, z * p);
    return [centro.x + q[0], q[1], centro.z + q[2]];
  };
  // Scansione delle polilinee anche lungo i segmenti lunghi privi di vertici intermedi.
  function semilarghezza(z: number, tipica: number) {
    let max = 0;
    for (const linea of tratti) {
      for (let i = 1; i < linea.length; i++) {
        const a = linea[i - 1], b = linea[i];
        if ((z - a.y) * (z - b.y) > 0 || a.y === b.y) continue;
        const x = a.x + (z - a.y) * (b.x - a.x) / (b.y - a.y);
        max = Math.max(max, Math.abs(x));
      }
    }
    // Specchietti e tratti interni non definiscono la larghezza della fiancata.
    return max < tipica * .75 ? tipica : Math.min(max, tipica + .025);
  }
  // Dal bagagliaio al muso: posizione longitudinale, semilarghezza e quota della spalla.
  const sezioni = [
    [-.50, .245, .47],
    [-.487, .33, .55],
    [-.46, .389, .61],
    [-.41, .421, .63],
    [-.345, .435, .635],
    [-.295, .443, .64],
    [-.22, .449, .642],
    [-.12, .447, .645],
    [0, .45, .643],
    [.12, .449, .626],
    [.21, .449, .606],
    [.30, .444, .565],
    [.365, .433, .533],
    [.42, .413, .50],
    [.462, .362, .465],
    [.49, .285, .426],
    [.50, .195, .397],
  ];
  const ruota = Math.min(p * .072, h * .23, l * .18);
  // Con z positivo verso il muso, il passo dei due modelli segue le schede tecniche.
  const compatta = modello === "fiat_500e", crossover = modello === "model_y";
  const familiare = autoFamiliare(modello) ? AUTO_FAMILIARI[modello] : undefined;
  const asseAnteriore = .5 - (familiare?.asseAnteriore ?? 0);
  const assi = familiare ? [asseAnteriore - familiare.passo / familiare.misure.profondita, asseAnteriore] : compatta ? [.32 - 232.2 / 363.2, .32]
    : crossover ? [.5 - (88.9 + 289) / 479, .5 - 88.9 / 479] : [-.311, .306];
  const anelli = sezioni.map(([sezioneZ, tipica, altezzaSpalla]) => {
    // Il paraurti sporge oltre il cofano; lascia visibili mascherina e targa sul muso.
    const z = familiare && sezioneZ > .46 ? sezioneZ - (sezioneZ - .46) * .22 : sezioneZ;
    const spalla = familiare?.carrozzeria === "suv" && z > .32 ? altezzaSpalla + .045 : altezzaSpalla;
    const w = familiare ? (tipica / .45) * familiare.corpo / (2 * familiare.misure.larghezza) : modello ? tipica / .45 * (compatta ? 168.3 / 380 : 192 / 425.8) : semilarghezza(z, tipica);
    const dz = Math.min(...assi.map((asse) => Math.abs(z - asse) * p));
    const passaruota = dz < ruota ? (ruota + Math.sqrt(ruota ** 2 - dz ** 2)) / h : .15;
    const y0 = Math.max(.15, passaruota);
    return [
      [-.98 * w, y0],
      [-w, Math.max(y0 + .008, spalla - .1)],
      [-.94 * w, spalla],
      [-.64 * w, spalla + .023],
      [0, spalla + .03],
      [.64 * w, spalla + .023],
      [.94 * w, spalla],
      [w, Math.max(y0 + .008, spalla - .1)],
      [.98 * w, y0],
    ]
      .map(([x, y]) => punto(x, y, z));
  });
  function normaliSuperficie(griglia: V3[][]) {
    return griglia.map((riga, i) =>
      riga.map((_, j): V3 => {
        const a = griglia[Math.max(0, i - 1)][j], b = griglia[Math.min(griglia.length - 1, i + 1)][j];
        const c = riga[Math.max(0, j - 1)], d = riga[Math.min(riga.length - 1, j + 1)];
        const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
        const dx = d[0] - c[0], dy = d[1] - c[1], dz = d[2] - c[2];
        const normale: V3 = [y * dz - z * dy, z * dx - x * dz, x * dy - y * dx];
        const lunghezza = Math.hypot(...normale) || 1;
        return [normale[0] / lunghezza, normale[1] / lunghezza, normale[2] / lunghezza];
      })
    );
  }
  function quadrilatero(griglia: V3[][], i: number, j: number): [V3, V3, V3, V3] {
    return [griglia[i - 1][j - 1], griglia[i - 1][j], griglia[i][j], griglia[i][j - 1]];
  }
  const scocca = materiale("carrozzeria"), normaliScocca = normaliSuperficie(anelli);
  for (let i = 1; i < anelli.length; i++) {
    for (let j = 1; j < anelli[i].length; j++) {
      scocca.quadLiscio(quadrilatero(anelli, i, j), quadrilatero(normaliScocca, i, j));
    }
  }
  scocca.poligono(anelli[0], verso(0, 0, -1));
  scocca.poligono(anelli[anelli.length - 1], verso(0, 0, 1));

  // Sezioni dell'abitacolo, con tre superfici distinte per fiancata, vetri e tetto.
  const cabina = familiare ? cabinaFamiliare(familiare) : compatta ? [
    [-.43, .30, .61, .65], [-.40, .36, .64, .78], [-.32, .38, .65, .91],
    [-.21, .39, .65, .98], [-.07, .39, .65, 1], [.05, .39, .64, .99],
    [.14, .38, .64, .94], [.22, .36, .62, .79], [.29, .33, .59, .60],
  ] : crossover ? [
    [-.435, .33, .63, .65], [-.36, .37, .65, .75], [-.24, .39, .66, .89],
    [-.13, .40, .66, .97], [-.015, .40, .65, 1], [.085, .39, .65, .98],
    [.17, .38, .64, .92], [.235, .37, .62, .78], [.30, .34, .58, .60],
  ] : [
    [-.34, .32, .65, .655],
    [-.28, .368, .65, .752],
    [-.18, .381, .657, .928],
    [-.11, .388, .652, .986],
    [-.035, .39, .65, 1],
    [.06, .39, .646, .977],
    [.112, .381, .64, .929],
    [.195, .372, .629, .776],
    [.258, .34, .616, .623],
  ];
  const fasce = cabina.map(([z, w, base, alto]) =>
    [
      [-w, base],
      [-.83 * w, alto - .018],
      [-.58 * w, alto - .006],
      [0, alto],
      [.58 * w, alto - .006],
      [.83 * w, alto - .018],
      [w, base],
    ].map(([x, y]) => punto(x, y, z))
  );
  const vetro = materiale("vetro_auto"), normaliCabina = normaliSuperficie(fasce);
  for (let i = 1; i < fasce.length; i++) {
    for (let j = 1; j < fasce[i].length; j++) {
      const lato = j === 1 || j === 6;
      const parabrezza = i <= 2 || i >= 7;
      const mat = lato || parabrezza || ((crossover || modello === "volvo_ex30") && j >= 3 && j <= 4) ? vetro : scocca;
      mat.quadLiscio(quadrilatero(fasce, i, j), quadrilatero(normaliCabina, i, j));
    }
  }
  const gomma = materiale("guarnizione"), cerchio = materiale("inox");
  for (const lato of [-1, 1]) {
    gomma.tubo(
      [punto(lato * .29, .656, .234), punto(lato * .14, .675, .229), punto(lato * .015, .667, .234)],
      .005,
      8,
    );
    const fianco = lato === -1 ? 0 : 6, tetto = lato === -1 ? 1 : 5;
    scocca.tubo(fasce.map((sezione) => sezione[tetto]), .013, 9);
    for (const i of (compatta ? [2, 5] : [2, 4, 6])) gomma.tubo([fasce[i][fianco], fasce[i][tetto]], .009, 8);
    scocca.tubo([punto(lato * .422, .62, .14), punto(lato * .459, .65, .135)], .022, 10);
    const specchio = punto(lato * .473, .652, .136);
    scocca.scatola(
      centro.x,
      centro.z,
      specchio[1] - .023,
      l * .054,
      p * .036,
      .065,
      rotazione,
      lato * .473 * l,
      .136 * p,
      0,
      .024,
    );
    for (const z of assi) {
      const x = lato * (familiare ? familiare.corpo / (2 * familiare.misure.larghezza) - .012 : .443);
      gomma.tubo([punto(x - lato * .075, ruota / h, z), punto(x, ruota / h, z)], ruota, 32);
      cerchio.tubo([punto(x, ruota / h, z), punto(x + lato * .003, ruota / h, z)], ruota * .68, 32);
      gomma.tubo([punto(x + lato * .003, ruota / h, z), punto(x + lato * .005, ruota / h, z)], ruota * .54, 24);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        cerchio.tubo(
          [
            punto(x + lato * .006, ruota / h, z),
            punto(x + lato * .006, (1 + Math.sin(a) * .55) * ruota / h, z + Math.cos(a) * ruota * .55 / p),
          ],
          .010,
          8,
        );
      }
    }
    for (const z of (compatta ? [-.05] : [-.154, .016])) {
      cerchio.tubo([punto(lato * .445, .553, z), punto(lato * .444, .554, z + .031)], .008, 8);
    }
    if (familiare?.barre) {
      const [, inizio, fine] = familiare.vetri;
      const da = .5 - fine/100 + .02, a = .5 - inizio/100 - .015;
      const raggio = .009 * h;
      const sommo = 1 - raggio/h;
      cerchio.tubo([punto(lato*.275,.965,da), punto(lato*.275,sommo,da+.035),
        punto(lato*.275,sommo,a-.035), punto(lato*.275,.96,a)], raggio, 8);
    }
    if (familiare) {
      // Segui i vertici del montante: il fanale è aderente anche con lunotti di pendenza diversa.
      if (modello !== "passat_variant") materiale("fanale_auto").tubo(
        [fasce[0][fianco], fasce[1][tetto], fasce[2][tetto]], .013, 8,
      );
      const fiancata = familiare.corpo / (2 * familiare.misure.larghezza);
      gomma.tubo([punto(lato*fiancata*.992,.62,-.055), punto(lato*fiancata*.996,.47,-.058),
        punto(lato*fiancata*.984,.205,-.067)], .004, 6);
      const luci = materiale("faro_auto");
      luci.tubo([punto(lato*.19,.439,.489), punto(lato*.28,.475,.463), punto(lato*.36,.518,.43)], .016, 10);
      if (modello !== "passat_variant") luci.tubo([punto(lato*.284,.48,.46), punto(lato*.285,.475,.472)], .012, 8);
    } else if (compatta) {
      const anelloFaro = Array.from({ length: 25 }, (_, i) => {
        const angolo = i * Math.PI / 12;
        return punto(lato * (.328 + .049 * Math.cos(angolo)), .445 + .060 * Math.sin(angolo), .474 - .012 * Math.cos(angolo));
      });
      materiale("faro_auto").tubo(anelloFaro, .012, 8);
    } else materiale("faro_auto").tubo(
      [punto(lato * .244, .404, .49), punto(lato * .337, .452, .469), punto(lato * .385, .484, .439)],
      .019,
      10,
    );
    materiale("fanale_auto").tubo(
      [punto(lato * .234, .495, -.492), punto(lato * .324, .524, -.485), punto(lato * .372, .547, -.466)],
      .022,
      10,
    );
  }
  if (familiare) {
    // Griglia frontale e targa seguono il paraurti. Il centro della targa delimita lo sbalzo.
    const elettrica = modello === "volvo_ex30";
    const ySup = elettrica ? .29 : modello === "volvo_xc90" ? .425 : .37;
    const basso = .185;
    scocca.scatola(centro.x, centro.z, h * .143, l * .66, p * .047, h * .085, rotazione, 0, p * .4765, 0, .018);
    for (const lato of [-1,1]) {
      gomma.quad(punto(0,basso,.498), punto(lato*.27,basso+.008,.483),
        punto(lato*.23,ySup,.484), punto(0,ySup+.008,.498), verso(0,0,1));
      if (!elettrica) {
        cerchio.tubo([punto(0,ySup+.007,.498), punto(lato*.15,ySup+.006,.495),
          punto(lato*.23,ySup,.484)], .006, 8);
        for (const y of [.235,.273,.311]) {
          cerchio.tubo([punto(0,y,.498), punto(lato*.14,y+.004,.494), punto(lato*.23,y+.008,.487)], .004, 6);
        }
      }
    }
    materiale("targa_auto").quad(punto(-.101,.221,.5), punto(.101,.221,.5),
      punto(.101,.272,.5), punto(-.101,.272,.5), verso(0,0,1));
  }
  if (crossover) {
    materiale("faro_auto").tubo([punto(-.32, .452, .469), punto(-.18, .445, .487), punto(0, .443, .491),
      punto(.18, .445, .487), punto(.32, .452, .469)], .014, 10);
    materiale("fanale_auto").tubo([punto(-.31, .52, -.485), punto(0, .525, -.496), punto(.31, .52, -.485)], .014, 10);
  }
  gomma.tubo([punto(-.17, .247, .492), punto(0, .23, .492), punto(.17, .247, .492)], .018, 10);
}
