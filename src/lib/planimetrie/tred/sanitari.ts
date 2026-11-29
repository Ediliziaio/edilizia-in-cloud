import { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Fabbrica = (materiale: string) => CostruttoreMesh;
type Anello = { rx: number; rz: number; quota: number; forma?: number; centroZ?: number };

function scolpisciBacino(c: CostruttoreMesh, centro: Centro, rotazione: number, anelli: Anello[], offset = 0, chiudiEstremita = true) {
  const cos = Math.cos(rotazione), sin = Math.sin(rotazione);
  const passi = 64;
  const trasformato = (x: number, z: number, y: number): V3 => [centro.x + x * cos - z * sin, y, centro.z + x * sin + z * cos];
  const arrotonda = (v: number, forma = 1) => Math.sign(v) * Math.abs(v) ** forma;
  const angolo = (i: number) => i * 2 * Math.PI / passi;
  const punti = anelli.map(a => Array.from({ length: passi }, (_, i) => {
    const t = angolo(i);
    return trasformato(a.rx * arrotonda(Math.cos(t), a.forma), offset + (a.centroZ ?? 0) + a.rz * arrotonda(Math.sin(t), a.forma), a.quota);
  }));
  c.anelliOrizzontali(punti, chiudiEstremita);
}

/** Profilo a D: retro piano raccordato, fianchi pieni e fronte ovale, senza cambiare l'ingombro. */
const SAGOMA_D: Array<[[number, number], [number, number], [number, number], [number, number]]> = [
  [[0, -1], [.25, -1], [.55, -1], [.74, -1]],
  [[.74, -1], [.94, -1], [1, -.8], [1, -.5]],
  [[1, -.5], [1, .12], [1, .57], [.7, .78]],
  [[.7, .78], [.51, .94], [.26, 1], [0, 1]],
  [[0, 1], [-.26, 1], [-.51, .94], [-.7, .78]],
  [[-.7, .78], [-1, .57], [-1, .12], [-1, -.5]],
  [[-1, -.5], [-1, -.8], [-.94, -1], [-.74, -1]],
  [[-.74, -1], [-.55, -1], [-.25, -1], [0, -1]],
];
type SezioneVaso = { rx: number; rz: number; y: number; z?: number; ovale?: number };
const puntoLocale = (centro: Centro, r: number) => (x: number, y: number, z: number): V3 =>
  [centro.x + x * Math.cos(r) - z * Math.sin(r), y, centro.z + x * Math.sin(r) + z * Math.cos(r)];

/** La superficie è continua dall'esterno alla conca. I tappi sono ventagli centrali,
 * non ventagli dal bordo: anche il retro piano resta privo di triangoli degeneri. */
function scolpisciVaso(c: CostruttoreMesh, centro: Centro, r: number, sezioni: SezioneVaso[], chiudi = true) {
  const punto = puntoLocale(centro, r), passi = 64;
  const anelli = sezioni.map(a => Array.from({ length: passi }, (_, i): V3 => {
    const segmento = Math.floor(i / 8), t = (i % 8) / 8, u = 1 - t;
    const q = SAGOMA_D[segmento];
    const d = [0, 1].map(k => u ** 3 * q[0][k] + 3 * u * u * t * q[1][k] + 3 * u * t * t * q[2][k] + t ** 3 * q[3][k]);
    const angolo = i / passi * Math.PI * 2, ovale = a.ovale ?? 0;
    return punto(a.rx * (d[0] * (1 - ovale) + Math.sin(angolo) * ovale), a.y,
      (a.z ?? 0) + a.rz * (d[1] * (1 - ovale) - Math.cos(angolo) * ovale));
  }));
  c.anelliOrizzontali(anelli, false);
  if (chiudi) for (const k of [0, anelli.length - 1]) {
    const centroTappo = punto(0, sezioni[k].y, sezioni[k].z ?? 0);
    for (let i = 0; i < passi; i++) c.poligono([centroTappo, anelli[k][i], anelli[k][(i + 1) % passi]], [0, k === 0 ? -1 : 1, 0]);
  }
}

export function costruisciSanitario(tipo: "wc" | "bidet", centro: Centro, r: number, l: number, p: number, h: number, fabbrica: Fabbrica, modello?: string) {
  const wc = tipo === "wc", compatto = modello === "sospeso_soft", sospeso = modello === "sospeso" || compatto;
  const filoMuro = modello === "filo_muro", cassetta = wc && (!modello || modello === "cassetta_vista");
  const ceramica = fabbrica(compatto ? "ceramica_satinata" : "ceramica");
  const punto = puntoLocale(centro, r), profonditaCassetta = Math.min(.16, p * .29);
  const retro = -p / 2 + (cassetta ? profonditaCassetta * .9 : 0);
  const profiloP = p / 2 - retro, asse = (p / 2 + retro) / 2;
  const zConca = asse + profiloP * .065, fondo = h * (wc ? .56 : .60);
  const base = sospeso ? h * .38 : 0;
  scolpisciVaso(ceramica, centro, r, [
    { rx: l * (filoMuro ? .43 : .30), rz: profiloP * (filoMuro ? .445 : .29), y: base, z: filoMuro ? -p * .055 : asse - profiloP * .035, ovale: cassetta ? .6 : 0 },
    { rx: l * (filoMuro ? .45 : .37), rz: profiloP * .40, y: base + (h - base) * .16, z: filoMuro ? -p * .10 : asse - profiloP * .04, ovale: .1 },
    { rx: l * .465, rz: profiloP * .475, y: h * .67, z: asse - profiloP * .025 },
    { rx: l * .495, rz: profiloP * .497, y: h * .84, z: asse - profiloP * .003 },
    { rx: l * .5, rz: profiloP * .5, y: h * .945, z: asse },
    { rx: l * .497, rz: profiloP * .498, y: h * .985, z: asse },
    { rx: l * .485, rz: profiloP * .485, y: h, z: asse },
    { rx: l * .355, rz: profiloP * (wc ? .325 : .32), y: h, z: zConca, ovale: .92 },
    { rx: l * .345, rz: profiloP * .31, y: h * .97, z: zConca, ovale: .95 },
    { rx: l * .29, rz: profiloP * .255, y: h * .82, z: zConca, ovale: 1 },
    { rx: l * .20, rz: profiloP * .16, y: h * .66, z: zConca - profiloP * .015, ovale: 1 },
    { rx: l * (wc ? .083 : .072), rz: profiloP * (wc ? .072 : .06), y: fondo, z: zConca - profiloP * .04, ovale: 1 },
  ]);
  if (cassetta) {
    const z = -p / 2 + profonditaCassetta / 2, altezza = .38;
    ceramica.scatola(centro.x, centro.z, h, l * .93, profonditaCassetta, altezza - .012, r, 0, z, 0, .018);
    ceramica.scatola(centro.x, centro.z, h + altezza - .012, l * .95, profonditaCassetta, .012, r, 0, z, 0, .004);
    const metallo = fabbrica("metallo");
    for (const [i, x] of [-.045, .045].entries()) metallo.tubo([punto(x * l, h + altezza, z), punto(x * l, h + altezza + .003, z)], Math.min(l * (i ? .04 : .055), .022), 24);
  }
  if (wc) {
    const bordo = Math.min(.018, h * .045), sedile = fabbrica("ceramica_smalto");
    // Sezione chiusa ad anello: nessun coperchio o triangolo attraversa l'apertura.
    scolpisciVaso(sedile, centro, r, [
      { rx: l * .472, rz: profiloP * .473, y: h + .003, z: asse },
      { rx: l * .482, rz: profiloP * .483, y: h + bordo * .48, z: asse },
      { rx: l * .478, rz: profiloP * .48, y: h + bordo * .86, z: asse },
      { rx: l * .46, rz: profiloP * .465, y: h + bordo, z: asse },
      { rx: l * .345, rz: profiloP * .315, y: h + bordo, z: zConca, ovale: .92 },
      { rx: l * .331, rz: profiloP * .302, y: h + bordo * .62, z: zConca, ovale: .95 },
      { rx: l * .333, rz: profiloP * .304, y: h + .003, z: zConca, ovale: .95 },
      { rx: l * .472, rz: profiloP * .473, y: h + .003, z: asse },
    ], false);
    const inox = fabbrica("inox"), z = asse - profiloP * .39;
    for (const x of [-l * .17, l * .17]) {
      inox.tubo([punto(x, h + .001, z), punto(x, h + bordo * .57, z)], Math.min(.012, l * .032), 20);
      inox.scatola(centro.x, centro.z, h + bordo * .45, l * .075, profiloP * .10, bordo * .37, r, x, z + profiloP * .025, 0, .002);
    }
  } else {
    const metallo = fabbrica("metallo"), scaricoZ = zConca - profiloP * .04;
    // Piletta nella parte più bassa e miscelatore sul ponte posteriore, non nel vuoto della conca.
    metallo.tubo([punto(0, fondo, scaricoZ), punto(0, fondo + .003, scaricoZ)], Math.min(.021, l * .055), 24);
    rubinetto(metallo, centro, r, p, h);
    fabbrica("grafite").tubo([punto(0, h * .89, zConca - profiloP * .272), punto(0, h * .89, zConca - profiloP * .268)], Math.min(.007, l * .02), 20);
  }
  if (wc && (sospeso || filoMuro)) {
    const placca = fabbrica(compatto ? "grafite" : "inox");
    const y = Math.max(1.03, h * 2.24), larghezza = Math.min(.23, l * .68), z = -p / 2 + .009;
    placca.scatola(centro.x, centro.z, y, larghezza, .014, .142, r, 0, z, 0, .006);
    for (const [i, x] of [-.18, .18].entries()) fabbrica("metallo").scatola(centro.x, centro.z, y + .047,
      larghezza * .238, .007, i ? .035 : .044, r, larghezza * x, z + .009, 0, .004);
  }
}

function rubinetto(c: CostruttoreMesh, centro: Centro, r: number, p: number, base: number, altezza = .135) {
  const punto = puntoLocale(centro, r), z = -p * .39, scala = Math.min(1, p / .3);
  const raggio = .014 * scala, bocca = -p * .12;
  c.tubo([punto(0, base + .001, z), punto(0, base + .009, z)], .023 * scala, 24);
  c.tubo([punto(0, base + .006, z), punto(0, base + altezza * .63, z), punto(0, base + altezza * .76, z + .006),
    punto(0, base + altezza * .80, z + .020), punto(0, base + altezza * .80, bocca - .015), punto(0, base + altezza * .74, bocca)], raggio, 20);
  c.scatola(centro.x, centro.z, base + altezza * .84, .017 * scala, Math.min(.065, p * .15), .009 * scala, r, 0, z + .018, 0, .003);
  c.tubo([punto(0, base + altezza * .74, bocca), punto(0, base + altezza * .71, bocca)], .009 * scala, 20);
}

export function costruisciLavabo(centro: Centro, r: number, l: number, p: number, h: number, fabbrica: Fabbrica, modello: string) {
  const appoggio = modello === "appoggio", sospeso = modello === "sospeso";
  const piano = appoggio ? h - Math.min(.16, h * .18) : h;
  const bordo = Math.min(.012, h * .025), spessore = Math.min(appoggio ? .036 : .115, h * .25);
  const fondo = appoggio ? piano + (h - piano) * .14 : h - spessore * .83;
  if (!sospeso) {
    const mobile = fabbrica(modello === "incasso_rovere" ? "rovere_chiaro" : modello === "appoggio" ? "legno" : "laccato");
    const base = h * .29, sottopiano = piano - spessore, corpo = sottopiano - base;
    const sp = Math.min(.018, l * .035, p * .05), frontale = p * .476;
    // Fianchi e schiena del mobile, frontali distinti e gola arretrata realmente visibile.
    for (const x of [-1, 1]) mobile.scatola(centro.x, centro.z, base, sp, p * .92, corpo, r, x * (l * .475 - sp / 2), -p * .025, 0, .003);
    mobile.scatola(centro.x, centro.z, base, l * .95 - sp * 2, p * .92, sp, r, 0, -p * .025, 0, .003);
    mobile.scatola(centro.x, centro.z, base, l * .95 - sp * 2, sp, corpo, r, 0, -p * .485 + sp / 2, 0, .002);
    const gola = Math.min(.012, corpo * .055), fuga = Math.min(.003, corpo * .02), meta = corpo / 2;
    fabbrica("grafite").scatola(centro.x, centro.z, base + fuga, l * .91, .006, corpo - fuga * 2, r, 0, frontale - .022, 0, .001);
    for (const i of [0, 1]) {
      const y = base + meta * i + fuga;
      mobile.scatola(centro.x, centro.z, y, l * .94, Math.min(.02, p * .04), meta - gola - fuga, r, 0, frontale, 0, .003);
      mobile.scatola(centro.x, centro.z, y + meta - gola - fuga, l * .90, .010, .004, r, 0, frontale - .016, 0, .001);
    }
  }
  const ceramica = fabbrica("ceramica");
  if (appoggio) {
    ceramica.scatola(centro.x, centro.z, piano - spessore, l, p, spessore, r, 0, 0, 0, .006);
    scolpisciBacino(ceramica, centro, r, [
      { rx: l * .29, rz: p * .26, quota: piano },
      { rx: l * .37, rz: p * .33, quota: piano + (h - piano) * .36 },
      { rx: l * .424, rz: p * .38, quota: h - bordo },
      { rx: l * .422, rz: p * .378, quota: h - bordo * .3 },
      { rx: l * .413, rz: p * .37, quota: h },
      { rx: l * .395, rz: p * .344, quota: h, centroZ: p * .002 },
      { rx: l * .39, rz: p * .34, quota: h - bordo * .65, centroZ: p * .002 },
      { rx: l * .29, rz: p * .255, quota: piano + (h - piano) * .33 },
      { rx: l * .12, rz: p * .11, quota: fondo },
    ], p * .025);
  } else {
    scolpisciBacino(ceramica, centro, r, [
      { rx: l * .475, rz: p * .475, quota: h - spessore, forma: .23 },
      { rx: l * .495, rz: p * .495, quota: h - bordo * 1.8, forma: .23 },
      { rx: l * .5, rz: p * .5, quota: h - bordo * .75, forma: .23 },
      { rx: l * .496, rz: p * .496, quota: h, forma: .23 },
      { rx: l * .36, rz: p * .32, quota: h, forma: .60, centroZ: p * .055 },
      { rx: l * .35, rz: p * .31, quota: h - bordo * .9, forma: .65, centroZ: p * .055 },
      { rx: l * .29, rz: p * .26, quota: h - spessore * .47, forma: .85, centroZ: p * .06 },
      { rx: l * .12, rz: p * .12, quota: fondo, centroZ: p * .075 },
    ]);
  }
  const metallo = fabbrica("metallo"), zScarico = p * (appoggio ? .025 : .075), punto = puntoLocale(centro, r);
  metallo.tubo([punto(0, fondo, zScarico), punto(0, fondo + .004, zScarico)], Math.min(.023, l * .05, p * .05), 24);
  rubinetto(metallo, centro, r, p, piano, appoggio ? h - piano + .13 : .145);
  if (sospeso) {
    const tubo = Math.min(.018, p * .038);
    metallo.tubo([punto(0, h - spessore, zScarico), punto(0, h - spessore - .08, zScarico),
      punto(0, h - spessore - .11, zScarico - .025), punto(0, h - spessore - .11, -p * .46)], tubo, 20);
    metallo.tubo([punto(0, h - spessore - .13, zScarico), punto(0, h - spessore - .04, zScarico)], tubo * 1.45, 24);
  }
}

export function costruisciVasca(centro: Centro, r: number, l: number, p: number, h: number, fabbrica: Fabbrica, modello: string) {
  const incasso = modello === "incasso", forma = incasso ? .22 : 1;
  const spa = modello === "spa_freestanding" && l >= 1.20 && p >= .52 && h >= .32;
  const c = Math.cos(r), s = Math.sin(r);
  const punto = (x: number, quota: number, z: number): V3 => [centro.x + x * c - z * s, quota, centro.z + x * s + z * c];
  const asse = spa ? l * .043 : 0, larghezza = l * (spa ? .914 : 1);
  const [x0, , z0] = punto(asse, 0, 0);
  scolpisciBacino(fabbrica("ceramica"), { x: x0, z: z0 }, r, [
    { rx: larghezza * (incasso ? .5 : .392), rz: p * (incasso ? .5 : .357), quota: 0, forma },
    { rx: larghezza * .5, rz: p * .5, quota: h - Math.min(.034, h * .1), forma },
    { rx: larghezza * .491, rz: p * .488, quota: h, forma },
    { rx: larghezza * (spa ? .459 : .433), rz: p * (spa ? .448 : .401), quota: h, forma: incasso ? .4 : .85 },
    { rx: larghezza * .337, rz: p * .301, quota: h * .21, forma: incasso ? .57 : .95 },
  ]);
  if (!spa) return;
  const acciaio = fabbrica("inox"), x = -l * .464, y = h + .165, bocca = -l * .295;
  acciaio.tubo([punto(x, .001, 0), punto(x, .015, 0)], Math.min(.038, l * .034), 18);
  acciaio.tubo([punto(x, .014, 0), punto(x, y - .058, 0),
    punto(x + .010, y - .017, 0), punto(x + .045, y, 0), punto(bocca - .022, y, 0),
    punto(bocca, y - .013, 0), punto(bocca, y - .036, 0)], .015, 14);
  acciaio.tubo([punto(x, h + .017, 0), punto(x, h + .017, .076), punto(x, h + .056, .080)], .008, 12);
  acciaio.tubo([punto(asse - l * .16, h * .21, 0), punto(asse - l * .16, h * .21 + .005, 0)], .024, 20);
  const troppoPieno = -l * .365;
  acciaio.tubo([punto(troppoPieno, h * .83, 0), punto(troppoPieno + .012, h * .83, 0)], .021, 18);
}
