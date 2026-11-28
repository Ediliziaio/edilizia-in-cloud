import type { ComposizioneLineare } from "./composizioniCucinaBagno";

interface Anello { l: number; p: number; y: number; forma: number }
export interface ParteComposizione {
  x: number; z: number; materiale: string; pianta: boolean;
  l: number; p: number; y: number; h: number; anelli?: Anello[];
}
export function puntiAnello(x: number, z: number, a: Anello) {
  return Array.from({ length: 32 }, (_, i) => {
    const t = 2 * Math.PI * i / 32;
    const coord = (v: number) => Math.sign(v) * Math.abs(v) ** a.forma;
    return { x: x + a.l / 2 * coord(Math.cos(t)), y: z + a.p / 2 * coord(Math.sin(t)) };
  });
}

/** Geometria in unità del chiamante. Anche il simbolo tecnico proietta i pezzi di questa composizione. */
export function partiCucinaBagno(c: ComposizioneLineare, l: number, p: number, h: number): ParteComposizione[] {
  const pezzi: ParteComposizione[] = [];
  function blocco(materiale: string, x: number, z: number, y: number, lar: number, prof: number, alt: number, pianta = true) {
    pezzi.push({ materiale, x, z, y, l: lar, p: prof, h: alt, pianta });
  }
  function tornito(materiale: string, x: number, z: number, anelli: Anello[], pianta = true) {
    const a = anelli[0];
    pezzi.push({ materiale, x, z, l: a.l, p: a.p, y: a.y, h: 0, anelli, pianta });
  }
  function disco(materiale: string, x: number, z: number, y: number, diametro: number, alt: number) {
    tornito(materiale, x, z, [y, y + alt].map(q => ({ l: diametro, p: diametro, forma: 1, y: q })));
  }
  function rubinetto(x: number, z: number, y: number, base: number) {
    disco("inox", x, z, y, base * .14, base * .53);
    blocco("inox", x, z + base * .14, y + base * .45, base * .085, base * .35, base * .075);
    blocco("inox", x, z + base * .29, y + base * .36, base * .085, base * .065, base * .11, false);
  }
  /** Il fondo, le sponde e il bordo del bacino sono vere superfici cave. */
  function bacino(materiale: string, x: number, z: number, lar: number, prof: number, fondo: number, bordo: number, forma: number) {
    const alt = bordo - fondo;
    tornito(materiale, x, z, [
      { l: lar * .70, p: prof * .65, y: fondo, forma },
      { l: lar, p: prof, y: bordo - alt * .06, forma },
      { l: lar * .98, p: prof * .98, y: bordo, forma },
      { l: lar * .86, p: prof * .83, y: bordo, forma },
      { l: lar * .55, p: prof * .50, y: fondo + alt * .13, forma },
    ]);
    disco("inox", x, z, fondo + alt * .132, Math.min(lar, prof) * .095, alt * .02);
  }
  if (c.tipo === "vasca") {
    const start = c.zoccolo ? h * .13 : 0, asse = -l * c.ripiano * .5;
    if (c.zoccolo) tornito("pietra", 0, 0, [0, start].map(y => ({ l: l * .67, p: p * .63, forma: c.forma, y })), false);
    // I centri dei profili interni si spostano per lasciare il ripiano pieno a destra.
    const esterno = { l, p, forma: c.forma };
    const interno = { l: l * (.87 - c.ripiano * 2), p: p * .81, forma: Math.max(.35, c.forma) };
    if (!c.ripiano) {
      tornito("ceramica", 0, 0, [
        { ...esterno, l: l * .78, p: p * .74, y: start },
        { ...esterno, y: h * .97 }, { ...esterno, l: l * .993, p: p * .993, y: h },
        { ...interno, y: h }, { ...interno, l: interno.l * .73, p: interno.p * .64, y: h * .22 },
      ]);
    } else {
      const corpoL = l * (1 - c.ripiano);
      bacino("ceramica", asse, 0, corpoL, p, start, h, c.forma);
      blocco("ceramica", l / 2 - l * c.ripiano / 2, 0, 0, l * c.ripiano, p, h);
    }
    if (c.seduta) blocco("ceramica_satinata", l * .235, 0, h * .23, l * .22, p * .63, h * .27);
    if (!c.ripiano) disco("inox", c.forma === .65 ? 0 : -l * .22, 0, h * .221, Math.min(l, p) * .045, h * .008);
    return pezzi;
  }
  if (c.tipo === "lavabo") {
    const piano = h * .82, spesso = h * .043;
    const front = p * .463;
    if (c.base !== "sospesa") {
      const basePiedi = c.base === "consolle" ? piano - spesso : h * .19;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        blocco(c.base === "consolle" ? "ottone" : "rovere_chiaro", sx * l * .45, sz * p * .4, 0, l * .025, p * .048, basePiedi, false);
      }
    }
    if (c.base === "consolle") blocco(c.ante, 0, 0, h * .145, l * .92, p * .85, h * .031, false);
    else {
      const y0 = c.base === "piedini" ? h * .19 : h * .33, parte = (piano - spesso - y0) / 2;
      blocco(c.ante, 0, -p * .02, y0, l * .978, p * .88, piano - spesso - y0, false);
      for (let i = 0; i < c.vasche; i++) for (let k = 0; k < 2; k++) {
        const x = ((i + .5) / c.vasche - .5) * l * .976;
        blocco(c.ante, x, front, y0 + k * parte, l * .966 / c.vasche, p * .042, parte * .94, false);
        blocco("grafite", x, front + p * .021, y0 + (k + .86) * parte, l * .15 / c.vasche, p * .018, parte * .032, false);
      }
    }
    blocco(c.top, 0, 0, piano - spesso, l, p, spesso);
    const prof = p * .66;
    const lar = c.forma === 1 ? Math.min(prof, l / c.vasche * .82) : Math.min(l * (c.lato ? .55 : .81) / c.vasche, prof * 1.8);
    for (let i = 0; i < c.vasche; i++) {
      const x = ((i + .5) / c.vasche - .5 + c.lato) * l;
      bacino("ceramica", x, p * .07, lar, c.forma === 1 ? lar : prof, piano, h, c.forma);
      rubinetto(x, -p * .38, piano, Math.min(p * .8, h * .45));
    }
    return pezzi;
  }
  const modulo = l / c.moduli.length, prof = p * (c.snack ? .68 : .98);
  const asse = c.snack ? p * .15 : 0, fronte = asse + prof / 2, retro = asse - prof / 2;
  const bordo = h * .043, zoccolo = h * .10;
  for (let i = 0; i < c.moduli.length; i++) {
    const tipo = c.moduli[i], x = (i + .5 - c.moduli.length / 2) * modulo;
    const colonna = tipo === "dispensa", aperto = tipo === "vani", sink = tipo === "lavello" || tipo === "doppio";
    const altezza = colonna ? h * 2.33 : h, sotto = altezza - bordo;
    blocco("grafite", x, asse, 0, modulo * .98, prof * .84, zoccolo, false);
    if (aperto) {
      for (const lato of [-1, 1]) blocco(c.ante, x + lato * modulo * .478, asse, zoccolo, modulo * .044, prof, sotto - zoccolo, false);
      for (const y of [zoccolo, h * .46]) blocco(c.ante, x, asse, y, modulo, prof, h * .03, false);
      if (c.tipo === "cucina") blocco(c.ante, x, retro + prof * .02, zoccolo, modulo, prof * .04, sotto - zoccolo, false);
    } else {
      // Il corpo resta sotto il fondo della vasca nel modulo lavaggio.
      const yCorpo = sink ? h * .77 : sotto;
      blocco(c.ante, x, asse - prof * .018, zoccolo, modulo * .996, prof * .945, yCorpo - zoccolo, false);
      const ante = tipo === "cassettiera" ? 3 : colonna ? 2 : 1;
      for (let k = 0; k < ante; k++) {
        const passo = (sotto - zoccolo) / ante, y = zoccolo + k * passo;
        blocco(c.ante, x, fronte - prof * .021, y, modulo * .99, prof * .036, passo * .985, false);
        blocco("inox", x, fronte - prof * .004, y + passo * .84, modulo * .31, prof * .008, h * .011, false);
      }
    }
    if (!sink) blocco(c.top, x, 0, sotto, modulo, p, bordo, false);
    else {
      // Fori passanti reali nella lastra. Le fasce dividono il piano senza coprire i bacini.
      const num = tipo === "doppio" ? 2 : 1, larg = modulo / num, lar = larg * .85, pr = prof * .59;
      for (let k=0; k<num; k++) {
        const cx = x + (k + .5 - num / 2) * larg;
        const es = (larg - lar) / 2;
        for (const s of [-1, 1]) blocco(c.top, cx + s * (larg / 2 - es / 2), 0, sotto, es, p, bordo, false);
        const dietro = p / 2 + asse - pr / 2, davanti = p / 2 - asse - pr / 2;
        blocco(c.top, cx, -p / 2 + dietro / 2, sotto, lar, dietro, bordo, false);
        blocco(c.top, cx, p / 2 - davanti / 2, sotto, lar, davanti, bordo, false);
        bacino("inox", cx, asse, lar * 1.008, pr * 1.012, h * .79, h + bordo * .08, .16);
      }
      rubinetto(x, asse - prof * .405, h, Math.min(prof * .66, modulo * .57));
    }
    if (tipo === "forno") {
      blocco("induzione", x, fronte - prof * .008, h * .235, modulo * .91, prof * .016, h * .59, false);
      blocco("schermo", x, fronte, h * .32, modulo * .73, prof * .009, h * .34, false);
      blocco("inox", x, fronte, h * .74, modulo * .74, prof * .015, h * .015, false);
    }
    if (tipo === "domino" || tipo === "induzione") {
      const lar = modulo * (tipo === "domino" ? .57 : .86), pr = prof * .74, rad = Math.min(lar * (tipo === "domino" ? .64 : .36), pr * .37);
      blocco("induzione", x, asse, h, lar, pr, h * .009);
      for (const sx of tipo === "domino" ? [0] : [-.24,.24]) for (const sz of [-.25,.25]) {
        disco("grafica_induzione", x + sx * lar, asse + sz * pr, h * 1.01, rad, h * .0015);
        disco("induzione", x + sx * lar, asse + sz * pr, h * 1.0115, rad * .92, h * .001);
      }
    }
  }
  for (let i = 0; i < c.mensole; i++) {
    const y = h * (1.57 + i * .33);
    blocco("rovere_chiaro", 0, -p * .325, y, l * .84, p * .35, h * .039);
    for (const lato of [-1, 1]) blocco("grafite", lato * l * .32, -p * .409, y - h * .12, l * .013, p * .16, h * .12, false);
  }
  return pezzi;
}
