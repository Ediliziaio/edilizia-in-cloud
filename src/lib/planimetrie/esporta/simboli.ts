import { DISPOSITIVI_ENERGIA } from "../../../../shared/planimetrie/energiaVilla";
import { DISPOSITIVI_SICUREZZA, TIPI_ACCESSORI, FINITURE_ELEMENTI } from "../../../../shared/planimetrie/accessoriParete";
import { bloccoCadLibero } from "../../../../shared/planimetrie/blocchiCadLiberi";
import { formeBloccoCad } from "./simboliCadLiberi";
import { formeKenney } from "./simboliKenney";
import { partiPranzo } from "../../../../shared/planimetrie/geometriaPranzo";
import { formePranzo } from "./simboliPranzo";
import { varianteNotteLiving } from "../../../../shared/planimetrie/collezioneNotteLiving";
import { formeNotteLiving } from "./simboliNotteLiving";
/**
 * Sanitari e arredi come disegno vettoriale.
 *
 * Ogni simbolo nasce in coordinate proprie, centrato, con l'attacco al muro (lo
 * scarico del wc, lo schienale del divano, la testata del letto) in alto, cioè
 * verso y negativo; poi si ruota e si sposta dove sta nella pianta. Nel disegno
 * tecnico sono linee sottili su fondo bianco, nella presentazione prendono colore.
 */
import { formeArredoImportato } from "./contorniArrediImportati";
import { formeStationWagonTevy } from "./stationWagonTevy";
import { formeAuto, haSimboloAuto } from "./simboliAuto";
import { composizioneCucinaBagno } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import { formeComposizione } from "./simboliCucinaBagno";
import { ellisse, rettangoloArrotondato, ruota, somma } from "./geometria";
import { definizioneCampo, disegnoCampo, eCampo } from "../campiSport";
import { MODELLO_AUTO_DA_TAVOLA, disposizioneIsola, profonditaBracciCucina, quoteDivanoAngolare } from "../../../../shared/planimetrie/modelliArredo";
import { contornoPouf, contornoTavolinoOrganico, quotePiantanaArco } from "../../../../shared/planimetrie/formeLiving";
import type { Primitiva, Tratto } from "./scena";
import type { ElementoVista, Punto, StileDisegno } from "./tipi";

interface Pennello {
  presentazione: boolean;
  tratto: Tratto;
  sottile: Tratto;
}

export type Forma = {
  punti: Punto[]; chiuso: boolean; riempimento?: string; sottile?: boolean;
  /** Campito scuro anche nel disegno tecnico (pilastri, simboli pieni). */ pieno?: boolean;
  /** Colore della linea nella presentazione e nell'editor (le linee bianche dei campi). */ colore?: string;
  /** Il riempimento resta anche nell'editor (i campi sportivi hanno il loro colore). */ colorato?: boolean;
};

const rett = (x0: number, y0: number, x1: number, y1: number, riempimento?: string, r = 0): Forma => ({
  punti: r > 0 ? rettangoloArrotondato(x0, y0, x1, y1, r) : [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  chiuso: true,
  riempimento,
});
const ell = (cx: number, cy: number, rx: number, ry: number, riempimento?: string): Forma => ({
  punti: ellisse({ x: cx, y: cy }, rx, ry, 32), chiuso: true, riempimento,
});
const linea = (x0: number, y0: number, x1: number, y1: number): Forma => ({
  punti: [{ x: x0, y: y0 }, { x: x1, y: y1 }], chiuso: false, sottile: true,
});

/** I colori della presentazione; nel tecnico tutto bianco. */
const C = {
  ceramica: "#FFFFFF",
  acqua: "#D6ECF5",
  legno: "#C9A47E",
  legnoChiaro: "#E2CBAE",
  tessuto: "#8E9CAD",
  tessutoChiaro: "#B4C0CD",
  lenzuolo: "#F6F2EA",
  piano: "#D8D3CB",
  metallo: "#EEF0F2",
  scuro: "#3F3F46",
  piscina: "#9FD3EA",
  verde: "#B9D7A0",
  verdeScuro: "#8DBA72",
  pietra: "#E7E1D6",
};

/**
 * Uovo: la forma delle tazze di WC e bidet. Centro (cx, cy), mezza larghezza rx, raggio verso
 * il muro `su` e verso la stanza `giu` (la parte davanti è più lunga e più stretta).
 */
function uovo(cx: number, cy: number, rx: number, su: number, giu: number, riempimento?: string, n = 40): Forma {
  const punti: Punto[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const sin = Math.sin(t);
    const verso = sin >= 0 ? giu : su;
    // davanti si stringe un po': la tazza è a uovo, non a ellisse
    const stringi = sin > 0 ? 1 - 0.18 * sin * sin : 1;
    punti.push({ x: cx + rx * Math.cos(t) * stringi, y: cy + verso * sin });
  }
  return { punti, chiuso: true, riempimento };
}
const cerchio = (cx: number, cy: number, r: number, riempimento?: string): Forma => ell(cx, cy, r, r, riempimento);
/** Rubinetto visto dall'alto: un tondino sulla piastra e la canna verso la vasca. */
const rubinetto = (cx: number, cy: number, canna: number): Forma[] => [cerchio(cx, cy, 2.2, C.metallo), linea(cx, cy + 2.2, cx, cy + canna)];

/** Le forme di un simbolo, nel suo riferimento (cm, attacco al muro in alto). Serve anche all'editor. */
/** Campo sportivo: fascia esterna, campo di gioco, linee bianche, rete, porte, canestri, pareti. */
function formeCampo(tipo: string, L: number, P: number): Forma[] {
  const d = definizioneCampo(tipo), g = disegnoCampo(tipo, L, P);
  if (!d || !g) return [];
  const w = L / 2, h = P / 2;
  const out: Forma[] = [
    { ...rett(-w, -h, w, h, d.colori.fuori), colorato: true },
    { ...rett(g.gioco.x0, g.gioco.y0, g.gioco.x1, g.gioco.y1, d.colori.gioco), colorato: true, colore: d.colori.linee },
    ...g.linee.map((l): Forma => ({ punti: l, chiuso: false, colore: d.colori.linee })),
  ];
  for (const p of g.porte) out.push({ ...rett(p.x0, p.y0, p.x1, p.y1, "#FFFFFF"), colore: "#334155" });
  for (const pr of g.pareti) out.push({ punti: [pr.a, pr.b], chiuso: false, colore: pr.vetro ? "#7DD3FC" : "#475569" });
  if (g.rete) out.push({ punti: g.rete, chiuso: false, colore: "#1F2937" });
  for (const c of g.canestri) out.push({ ...cerchio(c.x, c.y, 23, "#F97316"), colorato: true, colore: "#9A3412" });
  for (const p of g.pali) out.push({ ...cerchio(p.x, p.y, 8, "#1F2937"), pieno: true });
  return out;
}

export function formeSimbolo(tipo: string, L: number, P: number, trattiSimbolo?: Punto[][], modello?: string): Forma[] {
  const importato = formeArredoImportato(tipo, modello, L, P);
  if (importato) return importato;
  const cad = bloccoCadLibero(tipo, modello);
  if (cad) return formeBloccoCad(cad, L, P);
  const kenney = formeKenney(tipo, modello, L, P);
  if (kenney) return kenney;
  const pranzo = partiPranzo(tipo, modello);
  const w = L / 2, h = P / 2;
  const interno = varianteNotteLiving(tipo, modello);
  if (interno?.misure) return formeNotteLiving(tipo, interno.id, L, P, interno.misure.altezza);
  if (eCampo(tipo)) return formeCampo(tipo, L, P);
  const composizione = composizioneCucinaBagno(tipo, modello);
  if (composizione) return formeComposizione(composizione, L, P);
  switch (tipo) {
    case "wc":
    case "bidet": {
      // Corpo filomuro con raccordo semicircolare sul davanti.
      const r = P * .32, spalla = h - r;
      const corpo: Forma = {
        punti: [
          { x: -w, y: -h }, { x: w, y: -h },
          ...Array.from({ length: 25 }, (_, i) => {
            const a = i * Math.PI / 24;
            return { x: w * Math.cos(a), y: spalla + r * Math.sin(a) };
          }),
        ],
        chiuso: true, riempimento: C.ceramica,
      };
      const catino = uovo(0, P * .11, w * .76, P * .34, P * .33, C.acqua);
      if (tipo === "bidet") return [
        corpo, catino, cerchio(0, -P * .11, Math.min(L, P) * .043, C.metallo),
        ...rubinetto(0, -h + P * .11, P * .15),
      ];
      return [
        corpo, linea(-w, -P * .27, w, -P * .27),
        ell(0, -P * .385, L * .11, P * .035, C.metallo),
        uovo(0, P * .105, w * .90, P * .36, P * .355, C.ceramica),
        uovo(0, P * .115, w * .63, P * .265, P * .26, C.acqua),
      ];
    }
    case "lavabo": {
      // piano col bordo, catino ovale, piletta, miscelatore dietro
      return [
        rett(-w, -h, w, h, C.ceramica, 5),
        ell(0, P * 0.08, w * 0.74, h * 0.66, C.acqua),
        { ...ell(0, P * 0.08, w * 0.66, h * 0.56, C.acqua), sottile: true },
        cerchio(0, P * 0.12, 1.8, C.metallo),
        ...rubinetto(0, -h + P * 0.11, P * 0.12),
      ];
    }
    case "doccia": {
      const m = Math.min(L, P), bordo = m * .045;
      const x = w - m * .18, y = -h + m * .18, r = m * .055;
      return [
        rett(-w, -h, w, h, C.ceramica, bordo * .45),
        { ...rett(-w + bordo, -h + bordo, w - bordo, h - bordo, C.acqua, bordo), sottile: true },
        rett(x - r, y - r, x + r, y + r, C.metallo),
        ...[-.5, 0, .5].map(k => linea(x + k * r, y - r * .7, x + k * r, y + r * .7)),
        linea(-w + bordo, h - 2 * bordo, w - L * .32, h - 2 * bordo),
      ];
    }
    case "vasca": {
      const m = Math.min(L, P);
      return [
        rett(-w, -h, w, h, C.ceramica, 6),
        // interno più largo alla testa (a destra), piletta ai piedi (a sinistra)
        rett(-w + 7, -h + 7, w - 7, h - 7, C.acqua, m * 0.32),
        cerchio(-w + L * 0.13, 0, 2.6, C.metallo),
        ...[-1, 1].map((k) => cerchio(-w + 4, k * 6, 1.8, C.metallo)),
        rett(w - L * 0.16, -h * 0.35, w - 9, h * 0.35, C.ceramica, 6),
      ];
    }
    case "cucina": {
      // piano di lavoro, lavello con gocciolatoio, piano cottura a 4 fuochi
      if (L < 115 || P < 35) return [rett(-w, -h, w, h, C.piano)];
      const lavL = Math.min(L * 0.36, 80);
      const xl = -w + 8;
      const vasca = rett(xl, -h + P * 0.18, xl + lavL * 0.55, h - P * 0.16, C.metallo, 4);
      const goccia = [0.2, 0.4, 0.6, 0.8].map((k) => linea(xl + lavL * 0.62, -h + P * (0.2 + 0.6 * k), xl + lavL, -h + P * (0.2 + 0.6 * k)));
      const cx = w - Math.min(L * 0.22, 40), r = Math.min(P * 0.12, 8);
      const fuochi = [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [
        cerchio(cx + sx * r * 1.6, sy * r * 1.5, r, C.scuro), cerchio(cx + sx * r * 1.6, sy * r * 1.5, r * 0.45),
      ]));
      return [
        rett(-w, -h, w, h, C.piano),
        linea(-w, h - 3, w, h - 3),
        rett(xl - 2, -h + P * 0.14, xl + lavL + 2, h - P * 0.12, C.metallo, 3),
        vasca,
        cerchio(xl + lavL * 0.27, 0, 2, C.scuro),
        ...goccia,
        ...rubinetto(xl + lavL * 0.27, -h + 5, P * 0.1),
        rett(cx - r * 3.2, -r * 3.1, cx + r * 3.2, r * 3.1, C.scuro, 2),
        ...fuochi,
      ];
    }
    case "divano_angolare": {
      const { schienale: sch, bracciolo: br, penisola: pen, profonditaCorpo, posti } = quoteDivanoAngolare(L, P);
      if (profonditaCorpo >= P) return formeSimbolo("divano", L, P);
      const bordo = Math.min(4, pen * .08, (profonditaCorpo - sch) * .08);
      const fronte = -h + profonditaCorpo;
      const contorno: Punto[] = [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: w - pen, y: h }, { x: w - pen, y: fronte }, { x: -w, y: fronte }];
      const seduta: Punto[] = [{ x: -w + br, y: -h + sch }, { x: w - br, y: -h + sch }, { x: w - br, y: h - bordo },
        { x: w - pen + bordo, y: h - bordo }, { x: w - pen + bordo, y: fronte - bordo }, { x: -w + br, y: fronte - bordo }];
      const passo = (L - pen - br) / posti;
      const cuscino = Math.min(24, passo * .44, (profonditaCorpo - sch) * .45);
      return [
        { punti: contorno, chiuso: true, riempimento: C.tessuto },
        { punti: seduta, chiuso: true, riempimento: C.tessutoChiaro },
        ...Array.from({ length: posti }, (_, i) => linea(-w + br + passo * (i + 1), -h + sch + bordo, -w + br + passo * (i + 1), fronte - bordo)),
        rett(-w + br + bordo, -h + sch + bordo, -w + br + bordo + cuscino, -h + sch + bordo + cuscino, C.lenzuolo, cuscino * .23),
      ];
    }
    case "pouf": {
      const rettangolare = modello === "rettangolare_imbottito";
      return [{ punti: contornoPouf(L, P, rettangolare), chiuso: true, riempimento: C.tessuto },
        { punti: contornoPouf(L * .92, P * .92, rettangolare), chiuso: true, riempimento: C.tessutoChiaro, sottile: true }];
    }
    case "poltrona": {
      const braccio = L * .13;
      return [
        rett(-w, -h, w, h, C.tessuto, braccio * .8),
        rett(-w + braccio, -h + P * .22, w - braccio, h - P * .04, C.tessutoChiaro, braccio * .65),
        rett(-w + braccio, -h + P * .025, w - braccio, -h + P * .21, C.tessuto, braccio * .55),
      ];
    }
    case "mobile_tv": {
      // Il pannello è centrale sul piedistallo, arretrato nelle varianti a parete.
      const oled = modello === "oled_55", boiserie = modello === "boiserie" || modello === "boiserie_led";
      const larghezzaTv = oled ? Math.min(122.2, L * .95) : boiserie ? Math.min(155, L * .65) : Math.min(130, L * .72);
      const spessore = oled ? .9 : boiserie ? 6 : 3.5;
      const yTv = oled ? -h + 1.1 + 1.05 * Math.min(4.51, P * .22) :
        boiserie ? -h + Math.min(5.5, P * .22) + 2.9 : 0;
      const fronte = yTv + spessore / 2;
      return [
        rett(-w, -h, w, h, C.legnoChiaro, 2),
        ...[1, 2].map(i => linea(-w + L * i / 3, h - Math.min(3, P * .1), -w + L * i / 3, h)),
        rett(-larghezzaTv / 2, yTv - spessore / 2, larghezzaTv / 2, fronte, C.scuro),
      ];
    }
    case "libreria":
      return [rett(-w, -h, w, h, C.legnoChiaro), ...Array.from({ length: Math.max(1, Math.round(L / 80)) - 1 }, (_, i) => linea(-w + (L * (i + 1)) / Math.max(1, Math.round(L / 80)), -h, -w + (L * (i + 1)) / Math.max(1, Math.round(L / 80)), h)), linea(-w, 0, w, 0)];
    case "tavolo_rotondo": {
      const r = Math.min(w, h);
      const sedie = [0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 2 + Math.PI / 4; const cx = Math.cos(a) * (r + 14), cy = Math.sin(a) * (r + 14); return ell(cx, cy, 15, 15, C.legno); });
      return [...sedie, ell(0, 0, r, r, C.legnoChiaro), ell(0, 0, r - 4, r - 4)];
    }
    case "cucina_angolare": {
      // a L: il lato lungo contro il muro in alto, il ritorno sul muro di sinistra
      const pr = profonditaBracciCucina(L, P);
      if (pr === L || pr === P) return formeSimbolo("cucina", L, P);
      const contorno: Punto[] = [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: -h + pr }, { x: -w + pr, y: -h + pr }, { x: -w + pr, y: h }, { x: -w, y: h }];
      if (L < 170 || P < pr + 30 || pr < 35) return [{ punti: contorno, chiuso: true, riempimento: C.piano }];
      const r = Math.min(pr * 0.12, 8), cx = w - Math.min(L * 0.18, 40), cy = -h + pr / 2;
      const fuochi = [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [cerchio(cx + sx * r * 1.6, cy + sy * r * 1.5, r, C.scuro), cerchio(cx + sx * r * 1.6, cy + sy * r * 1.5, r * 0.45)]));
      const lx = -w + pr + 30;
      return [
        { punti: contorno, chiuso: true, riempimento: C.piano },
        rett(lx, -h + 10, lx + 46, -h + pr - 10, C.metallo, 4),
        ...rubinetto(lx + 23, -h + 4, 6),
        rett(cx - r * 3.2, cy - r * 3.1, cx + r * 3.2, cy + r * 3.1, C.scuro, 2),
        ...fuochi,
        rett(-w + 2, h - Math.min(P * 0.3, 65), -w + pr - 2, h - 2, C.metallo, 2),
      ];
    }
    case "isola_cucina": {
      const { banco, diametro, sedute, zSeduta } = disposizioneIsola(L, P);
      return [rett(-w, -h, w, -h + banco, C.piano, Math.min(3, banco * .1)),
        ...sedute.map(x => ell(x, zSeduta, diametro / 2, diametro / 2, C.legno))];
    }
    case "lavastoviglie":
      return [rett(-w, -h, w, h, C.metallo, 2), linea(-w, h - 5, w, h - 5), rett(-w * 0.5, h - 4, w * 0.5, h - 2, C.scuro, 1)];
    case "auto": {
      if (modello === MODELLO_AUTO_DA_TAVOLA && trattiSimbolo?.length) {
        const tratti = trattiSimbolo.filter(tratto => tratto.length >= 2);
        if (tratti.length) return tratti.map(tratto => ({
          punti: tratto.map(q => ({ x: q.x * L, y: -q.y * P })),
          chiuso: false,
        }));
      }
      if (modello === "station_wagon_tevy") return formeStationWagonTevy(L, P);
      if (haSimboloAuto(modello)) return formeAuto(modello, L, P);
      // Curve simmetriche della carrozzeria viste in pianta. Il cofano è in alto.
      type Coppia = [number, number];
      const simmetrica = (lato: Coppia[], tinta: string): Forma => ({
        punti: [...lato, ...lato.slice().reverse().map(([x, y]): Coppia => [-x, y])]
          .map(([x, y]) => ({ x: x * L, y: y * P })),
        chiuso: true, riempimento: tinta,
      });
      const dettaglio = (lato: number, punti: Coppia[], riempimento?: string): Forma => ({
        punti: punti.map(([x, y]) => ({ x: lato * x * L, y: y * P })),
        chiuso: !!riempimento, sottile: true, riempimento,
      });
      return [
        simmetrica([[.21,-.5],[.33,-.486],[.397,-.453],[.427,-.4],[.447,-.28],
          [.45,.26],[.443,.384],[.42,.442],[.36,.478],[.29,.493],[.19,.5]], C.metallo),
        simmetrica([[.22,-.254],[.34,-.237],[.395,-.207],[.374,-.065],[.302,-.099],[.18,-.116]], C.acqua),
        simmetrica([[.18,.23],[.305,.222],[.361,.2],[.383,.313],[.324,.342],[.203,.356]], C.acqua),
        ...[-1, 1].flatMap(lato => [
          dettaglio(lato, [[.4,-.212],[.413,-.197],[.423,.285],[.388,.306],[.349,.17],[.346,-.07]], C.acqua),
          dettaglio(lato, [[.405,-.16],[.493,-.18],[.5,-.16],[.486,-.142],[.41,-.127]], C.metallo),
          dettaglio(lato, [[.355,.042],[.421,.057]]),
          dettaglio(lato, [[.375,-.225],[.354,-.335],[.299,-.431]]),
          dettaglio(lato, [[.402,-.418],[.376,-.454],[.264,-.48],[.289,-.458]], C.ceramica),
          dettaglio(lato, [[.422,.418],[.363,.453],[.26,.466],[.279,.448]], C.ceramica),
        ]),
      ];
    }
    case "scaffale":
      return [rett(-w, -h, w, h), linea(-w, 0, w, 0), ...Array.from({ length: Math.max(1, Math.floor(L / 100)) }, (_, i) => linea(-w + (L * (i + 1)) / (Math.floor(L / 100) + 1), -h, -w + (L * (i + 1)) / (Math.floor(L / 100) + 1), h)), linea(-w, -h, w, h)];
    case "banco_lavoro":
      return [rett(-w, -h, w, h, C.legno, 2), rett(-w + 4, -h + 4, w - 4, h - 4), rett(w - L * 0.18, -h + 4, w - 6, -h + P * 0.45, C.metallo, 1)];
    // ─── impianti e struttura (prima solo nell'editor: ora anche in PDF e DXF) ───
    case "presa": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.ceramica), linea(-r, 0, r, 0), linea(0, -r, 0, -r * 1.6)]; }
    case "interruttore": { const r = Math.min(w, h); return [cerchio(0, 0, r * 0.6, C.ceramica), linea(0, 0, r * 1.2, -r * 1.2), linea(r * 1.2, -r * 1.2, r * 1.6, -r * 0.8)]; }
    case "punto_luce": { const r = Math.min(w, h); const k = r * 0.7; return [cerchio(0, 0, r, C.ceramica), linea(-k, -k, k, k), linea(k, -k, -k, k)]; }
    case "punto_acqua": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.ceramica), { punti: [...ellisse({ x: 0, y: 0 }, r, r, 32).filter((q) => q.y >= -0.01)], chiuso: true, pieno: true, riempimento: "#2563EB" }]; }
    case "scarico": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.ceramica), { ...cerchio(0, 0, r * 0.35), pieno: true, riempimento: "#92400E" }]; }
    case "quadro_elettrico": return [rett(-w, -h, w, h, C.ceramica), { punti: [{ x: -w, y: -h }, { x: w, y: -h }, { x: -w, y: h }], chiuso: true, pieno: true, riempimento: "#DC2626" }];
    case "termosifone": { const n = Math.max(2, Math.floor(L / 10)); return [rett(-w, -h, w, h, C.metallo), ...Array.from({ length: n }, (_, i) => linea(-w + ((i + 1) * L) / (n + 1), -h, -w + ((i + 1) * L) / (n + 1), h))]; }
    case "split": return [rett(-w, -h, w, h, C.ceramica, 3), linea(-w + L * 0.08, h - P * 0.3, w - L * 0.08, h - P * 0.3), linea(-w + L * 0.08, h - P * 0.15, w - L * 0.08, h - P * 0.15)];
    case "unita_esterna": return [rett(-w, -h, w, h, C.metallo, 2), cerchio(-w + L * 0.35, 0, Math.min(L * 0.28, P * 0.42)), linea(-w + L * 0.7, -h + P * 0.25, w - L * 0.08, -h + P * 0.25), linea(-w + L * 0.7, h - P * 0.25, w - L * 0.08, h - P * 0.25)];
    case "collettore": return [rett(-w, -h, w, h, C.metallo), ...[0.2, 0.4, 0.6, 0.8].map((k) => ({ ...cerchio(-w + L * k, 0, Math.min(P * 0.3, 4)), pieno: true, riempimento: "#2563EB" }))];
    case "colonna_scarico": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.ceramica), { ...cerchio(0, 0, r * 0.55), pieno: true, riempimento: "#92400E" }]; }
    case "pilastro": return [{ ...rett(-w, -h, w, h), pieno: true, riempimento: "#52525B" }];
    case "scala": {
      const n = Math.max(3, Math.floor(P / 28));
      return [rett(-w, -h, w, h, C.legnoChiaro), ...Array.from({ length: n - 1 }, (_, i) => linea(-w, -h + ((i + 1) * P) / n, w, -h + ((i + 1) * P) / n)), linea(0, h - P * 0.08, 0, -h + P * 0.1), { punti: [{ x: -L * 0.12, y: -h + P * 0.18 }, { x: 0, y: -h + P * 0.08 }, { x: L * 0.12, y: -h + P * 0.18 }], chiuso: false }];
    }
    case "muro_contenimento": {
      // in pianta: suola tratteggiata, fusto pieno vicino al lato davanti, terreno trattenuto con il tratteggio obliquo sul retro
      const zf = h - P * 0.3, t = Math.min(40, P * 0.18);
      const tratti: Forma[] = [];
      for (let x = -w + 20; x < w - 10; x += 40) tratti.push({ ...linea(x, -h + 6, x - 14, zf - t - 4), sottile: true });
      return [{ ...rett(-w, -h, w, h), sottile: true }, ...tratti, { ...rett(-w, zf - t, w, zf), pieno: true, riempimento: "#52525B" }];
    }
    // trave: lati tratteggiati (è sopra di noi); solaio: solo il perimetro, per non coprire il resto
    case "trave": return [{ ...rett(-w, -h, w, h), sottile: true }, linea(-w, 0, w, 0)];
    case "solaio": return [{ ...rett(-w, -h, w, h), sottile: true }, linea(-w, -h, w, h), linea(w, -h, -w, h)];
    case "scala_u": {
      // due rampe affiancate (si sale dal basso), pianerottolo in cima, freccia lungo la rampa di sinistra
      const pian = Math.min(100, P * 0.35), lungo = P - pian, n = Math.max(3, Math.round(lungo / 25));
      return [rett(-w, -h, w, h, C.legnoChiaro), linea(0, h, 0, -h + pian), linea(-w, -h + pian, w, -h + pian),
        ...Array.from({ length: n - 1 }, (_, i) => { const y = -h + pian + ((i + 1) * lungo) / n; return [linea(-w, y, -10, y), linea(10, y, w, y)]; }).flat(),
        linea(-w / 2, h - lungo * 0.08, -w / 2, -h + pian + lungo * 0.1),
        { punti: [{ x: -w / 2 - L * 0.06, y: -h + pian + lungo * 0.2 }, { x: -w / 2, y: -h + pian + lungo * 0.1 }, { x: -w / 2 + L * 0.06, y: -h + pian + lungo * 0.2 }], chiuso: false }];
    }
    case "scala_chiocciola": {
      const r = Math.min(w, h), n = 14;
      return [cerchio(0, 0, r, C.legnoChiaro), { ...cerchio(0, 0, r * 0.12), pieno: true, riempimento: "#52525B" },
        ...Array.from({ length: n }, (_, i) => linea(Math.cos((i * 2 * Math.PI) / n) * r * 0.12, Math.sin((i * 2 * Math.PI) / n) * r * 0.12, Math.cos((i * 2 * Math.PI) / n) * r, Math.sin((i * 2 * Math.PI) / n) * r)),
        { punti: [{ x: r * 0.55, y: r * 0.25 }, { x: r * 0.7, y: -r * 0.05 }, { x: r * 0.42, y: -r * 0.05 }], chiuso: false }];
    }
    case "ascensore": return [rett(-w, -h, w, h, C.metallo), linea(-w, -h, w, h), linea(w, -h, -w, h)];
    // ─── energia ───
    case "piscina": {
      // bordo in pietra, vasca, scaletta all'angolo
      const bordo = Math.min(30, L * 0.08, P * 0.08);
      return [rett(-w, -h, w, h, C.pietra, 4), rett(-w + bordo, -h + bordo, w - bordo, h - bordo, C.piscina, 6),
        linea(-w + bordo + 12, -h + bordo + 10, -w + bordo + 12, -h + bordo + 50), linea(-w + bordo + 32, -h + bordo + 10, -w + bordo + 32, -h + bordo + 50),
        linea(-w + bordo + 12, -h + bordo + 24, -w + bordo + 32, -h + bordo + 24), linea(-w + bordo + 12, -h + bordo + 38, -w + bordo + 32, -h + bordo + 38)];
    }
    case "idromassaggio": {
      const r = Math.min(w, h);
      return [rett(-w, -h, w, h, C.pietra, 10), cerchio(0, 0, r * 0.82, C.piscina), cerchio(0, 0, r * 0.5), ...[0, 1, 2, 3, 4, 5].map((i) => cerchio(Math.cos((i * Math.PI) / 3) * r * 0.66, Math.sin((i * Math.PI) / 3) * r * 0.66, r * 0.05, C.scuro))];
    }
    case "pergola": {
      // quattro pilastri e le lamelle del tetto
      const n = Math.max(3, Math.round(P / 40));
      const p0 = 8;
      return [rett(-w, -h, w, h), ...[-1, 1].flatMap((sx) => [-1, 1].map((sy): Forma => ({ ...rett(sx * w - (sx > 0 ? 2 * p0 : 0), sy * h - (sy > 0 ? 2 * p0 : 0), sx * w + (sx < 0 ? 2 * p0 : 0), sy * h + (sy < 0 ? 2 * p0 : 0)), pieno: true, riempimento: C.scuro }))),
        ...Array.from({ length: n - 1 }, (_, i) => ({ ...linea(-w, -h + (P * (i + 1)) / n, w, -h + (P * (i + 1)) / n), sottile: true }))];
    }
    case "albero": {
      const r = Math.min(w, h);
      const lobi = Array.from({ length: 9 }, (_, i) => ({ x: Math.cos((i * 2 * Math.PI) / 9) * r * 0.62, y: Math.sin((i * 2 * Math.PI) / 9) * r * 0.62 }));
      return [cerchio(0, 0, r, C.verde), ...lobi.map((q) => ({ ...cerchio(q.x, q.y, r * 0.36, C.verdeScuro), sottile: true })), cerchio(0, 0, r * 0.1, C.legno)];
    }
    case "siepe": {
      const n = Math.max(2, Math.round(L / 50));
      return [rett(-w, -h, w, h, C.verde, Math.min(h, 20)), ...Array.from({ length: n }, (_, i) => ({ ...cerchio(-w + (L * (i + 0.5)) / n, 0, Math.min(h * 0.7, L / n / 2), C.verdeScuro), sottile: true }))];
    }
    case "aiuola": return [rett(-w, -h, w, h, C.verde, 6), rett(-w + 6, -h + 6, w - 6, h - 6), ...[-0.5, 0, 0.5].map((k) => ({ ...cerchio(k * w, 0, Math.min(h * 0.4, 25), C.verdeScuro), sottile: true }))];
    case "ombrellone": {
      const r = Math.min(w, h);
      const spicchi = Array.from({ length: 8 }, (_, i) => ({ ...linea(0, 0, Math.cos((i * Math.PI) / 4) * r, Math.sin((i * Math.PI) / 4) * r), sottile: true }));
      return [{ punti: Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4) * r, y: Math.sin((i * Math.PI) / 4) * r })), chiuso: true, riempimento: C.lenzuolo }, ...spicchi, cerchio(0, 0, r * 0.06, C.scuro)];
    }
    case "lettino": return [rett(-w, -h, w, h, C.legnoChiaro, 6), rett(-w + 5, -h + 5, w - 5, -h + P * 0.32, C.lenzuolo, 4), linea(-w, -h + P * 0.34, w, -h + P * 0.34), ...[0.5, 0.65, 0.8].map((k) => ({ ...linea(-w + 6, -h + P * k, w - 6, -h + P * k), sottile: true }))];
    case "tavolo_esterno": {
      const sedie = Math.max(2, Math.floor(L / 60));
      return [rett(-w, -h, w, h, C.legno, 4), ...Array.from({ length: sedie }, (_, i) => -w + (L * (i + 0.5)) / sedie).flatMap((x) => [rett(x - 20, -h - 48, x + 20, -h - 8, C.legnoChiaro, 4), rett(x - 20, h + 8, x + 20, h + 48, C.legnoChiaro, 4)])];
    }
    case "barbecue": return [rett(-w, -h, w, h, C.pietra, 2), rett(-w * 0.45, -h * 0.6, w * 0.45, h * 0.6, C.scuro, 2), ...[-0.3, -0.1, 0.1, 0.3].map((k) => ({ ...linea(k * w, -h * 0.5, k * w, h * 0.5), sottile: true })), rett(-w + 6, -h + 6, -w * 0.55, h - 6), rett(w * 0.55, -h + 6, w - 6, h - 6)];
    case "cancello_pedonale":
    case "cancello_carrabile": {
      // anta (o due ante) in pianta con l'arco di apertura verso l'interno
      const due = tipo === "cancello_carrabile";
      const pezzi: Forma[] = [rett(-w, -h, w, h, C.metallo)];
      const ante = due ? [[-w, 1], [w, -1]] as const : [[-w, 1]] as const;
      for (const [x0, verso] of ante) {
        const l = due ? w : L;
        const a0 = verso > 0 ? 0 : Math.PI, a1 = verso > 0 ? Math.PI / 2 : Math.PI / 2;
        const passi = 10;
        pezzi.push({ ...linea(x0, h, x0, h + l), sottile: true });
        pezzi.push({ punti: Array.from({ length: passi + 1 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / passi; return { x: x0 + Math.cos(t) * l, y: h + Math.sin(t) * l }; }), chiuso: false, sottile: true });
      }
      return pezzi;
    }
    case "lampione": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.metallo), cerchio(0, 0, r * 0.4, "#FDE68A"), ...[0, 1, 2, 3].map((i) => ({ ...linea(Math.cos(i * Math.PI / 2) * r * 1.2, Math.sin(i * Math.PI / 2) * r * 1.2, Math.cos(i * Math.PI / 2) * r * 1.7, Math.sin(i * Math.PI / 2) * r * 1.7), sottile: true }))]; }
    case "faretto_giardino": { const r = Math.min(w, h); return [cerchio(0, 0, r, "#FDE68A"), linea(-r * 0.7, -r * 0.7, r * 0.7, r * 0.7), linea(r * 0.7, -r * 0.7, -r * 0.7, r * 0.7)]; }
    case "irrigatore": { const r = Math.min(w, h); return [cerchio(0, 0, r * 0.4, C.piscina), ...[0, 1, 2, 3, 4, 5].map((i) => ({ ...linea(0, 0, Math.cos(i * Math.PI / 3) * r, Math.sin(i * Math.PI / 3) * r), sottile: true }))]; }
    case "pozzetto": return [rett(-w, -h, w, h, C.pietra), rett(-w * 0.7, -h * 0.7, w * 0.7, h * 0.7), linea(-w * 0.7, 0, w * 0.7, 0), linea(0, -h * 0.7, 0, h * 0.7)];
    case "pompa_calore": {
      // unità esterna con due ventilatori
      const r = Math.min(L * 0.2, P * 0.42);
      return [rett(-w, -h, w, h, C.metallo, 2), ...[-1, 1].flatMap((k) => [cerchio(k * L * 0.24, 0, r), cerchio(k * L * 0.24, 0, r * 0.25, C.scuro), linea(k * L * 0.24 - r, 0, k * L * 0.24 + r, 0), linea(k * L * 0.24, -r, k * L * 0.24, r)])];
    }
    case "bollitore": { const r = Math.min(w, h); return [cerchio(0, 0, r, C.metallo), cerchio(0, 0, r * 0.7), linea(-r * 0.5, -r * 0.2, r * 0.5, -r * 0.2), linea(-r * 0.5, r * 0.2, r * 0.5, r * 0.2)]; }
    case "camino_gas": case "camino_legna": case "camino_pellet": case "camino_elettrico":
      return [rett(-w,-h,w,h,C.pietra,h*.07),rett(-w*.85,-h*.6,w*.85,h*.85,C.scuro,h*.06),
        ...(tipo==="camino_legna" ? [-.42,0,.42].map(x=>ell(w*x,h*.2,w*.2,h*.28,C.legno)) :
          [rett(-w*.68,h*.05,w*.68,h*.25,tipo==="camino_elettrico"?C.metallo:C.legno,h*.05)]),linea(-w*.9,h*.89,w*.9,h*.89)];
    case "terminale_fumi": return [rett(-w,-h,w,h,C.metallo),ell(0,0,w*.8,h*.8,C.scuro),ell(0,0,w*.56,h*.56,C.metallo)];
    case "campo_fotovoltaico": return [rett(-w,-h,w,h,C.metallo),rett(-w*.7,-h*.55,w*.7,h*.55,C.scuro),linea(0,-h,0,h)];
    case "unita_canalizzata": return [rett(-w,-h,w,h,C.metallo),rett(-w*.9,-h*.8,w*.15,h*.8,C.piano),ell(w*.54,0,w*.29,h*.60,C.scuro)];
    case "bocchetta_mandata": case "bocchetta_ripresa":
      return [rett(-w,-h,w,h,C.metallo),rett(-w*.91,-h*.8,w*.91,h*.8,C.scuro),
        ...[-.6,-.3,0,.3,.6].map(y=>linea(-w*.88,h*y,w*.88,h*y)),
        ...(tipo==="bocchetta_ripresa" ? [-.5,0,.5].map(x=>linea(w*x,-h*.8,w*x,h*.8)) : [])];
    case "inverter": {
      const onda: Punto[] = Array.from({ length: 13 }, (_, i) => ({ x: -w * 0.6 + (i * w * 1.2) / 12, y: Math.sin((i / 12) * Math.PI * 2) * h * 0.45 }));
      return [rett(-w, -h, w, h, C.ceramica, 2), { punti: onda, chiuso: false, sottile: true }];
    }
    case "batteria_accumulo": return [rett(-w, -h, w, h, C.metallo, 2), rett(-w * 0.6, -h * 0.4, w * 0.6, h * 0.4), linea(-w * 0.3, 0, w * 0.3, 0), linea(w * 0.15, -h * 0.25, w * 0.15, h * 0.25)];
    case "wallbox": return [rett(-w, -h, w, h, C.ceramica, 2), { punti: [{ x: w * 0.15, y: -h * 0.8 }, { x: -w * 0.3, y: h * 0.1 }, { x: w * 0.1, y: h * 0.1 }, { x: -w * 0.15, y: h * 0.8 }], chiuso: false }];
    case "termostato": return [rett(-w, -h, w, h, C.ceramica, 1), cerchio(0, 0, Math.min(w, h) * 0.6)];
    // lucernario: la finestra vista da sopra, a tratto sottile, con la croce dell'anta
    case "lucernario": return [rett(-w, -h, w, h, "#e0f2fe", 1), rett(-w * 0.8, -h * 0.85, w * 0.8, h * 0.85), linea(-w * 0.8, -h * 0.85, w * 0.8, h * 0.85), linea(w * 0.8, -h * 0.85, -w * 0.8, h * 0.85)];
    // punto quotato: cerchio con la croce (la quota la scrive la scena accanto)
    case "quota_terreno": return [cerchio(0, 0, Math.min(w, h) * 0.9), linea(-w, 0, w, 0), linea(0, -h, 0, h)];
    case "vmc": return [rett(-w, -h, w, h, C.metallo, 2), cerchio(0, 0, Math.min(w, h) * 0.6), linea(-w, -h, w, h), linea(w, -h, -w, h)];
    case "bocchetta_vmc_mandata":
    case "bocchetta_vmc_estrazione":
    case "presa_aria_esterna":
    case "espulsione_aria": return [rett(-w,-h,w,h,C.ceramica,1),...[-.6,-.2,.2,.6].map(t=>linea(-w*.8,h*t,w*.8,h*t)),
      linea(0,-h*.7,0,h*.7),linea(0,h*.7,-w*.3,h*.4),linea(0,h*.7,w*.3,h*.4)];
    case "frigorifero":
      return [rett(-w, -h, w, h, C.metallo, 2), linea(-w, h - 5, w, h - 5), rett(w - 6, -h * 0.4, w - 3, h * 0.4, C.scuro, 1)];
    case "lavatrice":
      return [rett(-w, -h, w, h, C.metallo, 3), linea(-w, -h + P * 0.18, w, -h + P * 0.18), cerchio(0, P * 0.08, Math.min(L, P) * 0.32, C.acqua), cerchio(0, P * 0.08, Math.min(L, P) * 0.22)];
    case "caldaia":
      return [rett(-w, -h, w, h, C.metallo, 2), cerchio(0, 0, Math.min(w, h) * 0.45, C.scuro), linea(-w * 0.6, h - 4, w * 0.6, h - 4)];
    case "letto_matrimoniale":
    case "letto_singolo": {
      const n = tipo === "letto_matrimoniale" ? 2 : 1;
      const bordo = Math.min(L, P) * .022;
      const x = w - bordo, piede = h - bordo;
      const passo = 2 * x / n;
      const piega = -h + P * .24;
      const telo = rett(-x, piega, x, piede, C.tessutoChiaro, bordo);
      // Due fasce in trama e due in ordito, tagliate dal risvolto alla testata.
      const ordito = [-.58, -.47, .48, .59].map(k => linea(k * x, piega, k * x, piede));
      const trama = [.25, .30, .69, .74].map(k => {
        const y = piega + k * (piede - piega);
        return linea(-x, y, x, y);
      });
      const risvolto: Punto[] = [
        { x: -x, y: piega }, { x, y: piega }, { x, y: piega + P * .145 },
        { x: x * .56, y: piega + P * .12 }, { x: -x * .48, y: piega + P * .034 },
      ];
      return [
        rett(-w, -h, w, h, C.legnoChiaro, bordo),
        rett(-x, -h + bordo, x, piede, C.lenzuolo, bordo),
        ...Array.from({ length: n }, (_, i) => rett(-x + passo * i + bordo, -h + 2 * bordo,
          -x + passo * (i + 1) - bordo, piega - bordo, C.ceramica, Math.min(passo * .12, P * .04))),
        telo, ...ordito, ...trama,
        { punti: risvolto, chiuso: true, riempimento: C.lenzuolo },
      ];
    }
    case "tappeto":
      if (modello === "ovale_tessuto") {
        const bordo = Math.min(4.5, L * .08, P * .08);
        return [ell(0, 0, w, h, "none"), { ...ell(0, 0, w - bordo, h - bordo, "none"), sottile: true }];
      }
      return [rett(-w, -h, w, h, "none", 3), { ...rett(-w * .95, -h * .93, w * .95, h * .93, "none", 2), sottile: true }];
    case "lampada_piantana":
    case "lampada_sospensione": {
      if (tipo === "lampada_piantana" && modello === "arco_metallo") {
        const { xBase, rBase, xCalotta, rCalotta } = quotePiantanaArco(L, P);
        return [cerchio(xBase, 0, rBase, C.pietra), rett(xBase, -rBase * .055, xCalotta, rBase * .055, C.metallo),
          cerchio(xCalotta, 0, rCalotta, C.piano), cerchio(xCalotta, 0, rCalotta * .14, C.metallo)];
      }
      if (tipo === "lampada_piantana" && modello === "stelo_paralume") {
        const r = Math.min(w, h);
        const pieghe = Array.from({ length: 16 }, (_, i) => {
          const a = i * Math.PI / 8, x = r * Math.cos(a), y = r * Math.sin(a);
          return linea(x * .65, y * .65, x, y);
        });
        return [cerchio(0, 0, r, C.lenzuolo), ...pieghe, cerchio(0, 0, r * .65, C.pietra), cerchio(0, 0, r * .11, C.legno)];
      }
      const apertura = tipo === "lampada_piantana" ? .65 : .22;
      return [ell(0, 0, w, h, C.lenzuolo), ell(0, 0, w * apertura, h * apertura, C.metallo),
        cerchio(0, 0, Math.min(w, h) * .095, C.scuro)];
    }
    case "tavolino":
      if (modello === "pietra_organico") {
        const contorno = contornoTavolinoOrganico(L, P);
        return [{ punti: contorno, chiuso: true, riempimento: C.pietra }];
      }
      return [
        rett(-w, -h, w, h, C.legnoChiaro, Math.min(w, h) * .21),
        ...[-.55, .24].flatMap(k => [-.06, .06].map(delta => linea((k + delta) * w, -h, (k + delta + .48) * w, h))),
      ];
    case "divano": {
      const bracciolo = Math.min(L * 0.11, 22), schienale = P * 0.26;
      const posti = Math.max(2, Math.round((L - 2 * bracciolo) / 65));
      const seduta = (L - 2 * bracciolo) / posti;
      return [
        rett(-w, -h, w, h, C.tessuto, 8),
        rett(-w + bracciolo, -h + schienale, w - bracciolo, h - 2, C.tessutoChiaro, 5),
        ...Array.from({ length: posti - 1 }, (_, i) => linea(-w + bracciolo + seduta * (i + 1), -h + schienale + 3, -w + bracciolo + seduta * (i + 1), h - 4)),
        ...Array.from({ length: posti }, (_, i) => rett(-w + bracciolo + seduta * i + 4, -h + 4, -w + bracciolo + seduta * (i + 1) - 4, -h + schienale - 2, C.tessuto, 6)),
      ];
    }
    case "tavolo":
      if (pranzo) return formePranzo(pranzo, L, P);
      if (modello === "ovale_rovere") {
        const bordo = Math.min(1.7, .035 * L, .035 * P);
        return [ell(0, 0, w, h, C.legnoChiaro), { ...ell(0, 0, w - bordo, h - bordo, "none"), sottile: true }];
      }
      // le sedie sono elementi a sé (si mettono, si spostano e si contano una per una)
      return [rett(-w, -h, w, h, C.legnoChiaro, 3), rett(-w + 4, -h + 4, w - 4, h - 4)];
    case "sedia":
      if (pranzo) return formePranzo(pranzo, L, P);
      if (modello === "operativa_rete") {
        const piedi = Array.from({length: 5}, (_, i) => {
          const a = Math.PI*2*i/5 + Math.PI/2;
          const x = L*.435*Math.cos(a), y = P*.435*Math.sin(a);
          return [linea(0, 0, x, y), ell(x, y, L*.035, P*.045, C.scuro)];
        }).flat();
        const bordo = Array.from({length: 17}, (_, i) => {
          const u = i/8-1;
          return { x: u*L*.36, y: P*(-.444+.086*u*u) };
        });
        return [...piedi, rett(-L*.395, -P*.385, L*.395, P*.385, C.tessuto, L*.12),
          ...[-1,1].map(k=>rett((k*.433-.047)*L,-P*.185,(k*.433+.047)*L,P*.185,C.scuro,L*.035)),
          { punti: [...bordo,...bordo.slice().reverse().map(q=>({x:q.x,y:q.y+P*.048}))], chiuso: true, riempimento: C.scuro }];
      }
      if (modello === "guscio_curvo") {
        // La scocca si allarga verso la seduta. Il bordo dello schienale abbraccia i fianchi.
        const lato = [[.453, .375], [.5, .19], [.493, -.02], [.465, -.143], [.452, -.185],
          [.446, -.24], [.43, -.301]];
        const curva = (retro: boolean) => Array.from({ length: 19 }, (_, i) => {
          const u = i / 9 - 1;
          return retro ? [-.385 * u, -.5 + .15 * u * u] : [.37 * u, .5 - .046 * u * u];
        });
        const scocca = [...curva(false), ...lato, ...curva(true), ...lato.slice().reverse().map(([x, y]) => [-x, y])];
        const schienale = Array.from({ length: 25 }, (_, i) => {
          const a = i * Math.PI / 24;
          return { x: L * .47 * Math.cos(a), y: P * (-.09 - .302 * Math.sin(a)) };
        });
        return [
          { punti: scocca.map(([x, y]) => ({ x: L * x, y: P * y })), chiuso: true, riempimento: C.tessutoChiaro },
          { punti: schienale, chiuso: false, sottile: true },
        ];
      }
      return [
        rett(-w * .96, -h + P * .10, w * .96, h, C.legnoChiaro, L * .1),
        rett(-w, -h, w, -h + P * .16, C.legno, L * .07),
      ];
    case "armadio": {
      // ante e appendiabiti (le grucce viste dall'alto)
      const ante = Math.max(1, Math.round(L / 50));
      const grucce = Math.max(3, Math.floor(L / 12));
      return [
        rett(-w, -h, w, h, C.legnoChiaro),
        linea(-w + 4, 0, w - 4, 0),
        ...Array.from({ length: ante - 1 }, (_, i) => linea(-w + (L * (i + 1)) / ante, h - 4, -w + (L * (i + 1)) / ante, h)),
        ...Array.from({ length: grucce }, (_, i) => linea(-w + 6 + ((L - 12) * (i + 0.5)) / grucce - 3, -h * 0.55, -w + 6 + ((L - 12) * (i + 0.5)) / grucce + 3, h * 0.55)),
        linea(-w, h - 4, w, h - 4),
      ];
    }
    case "cassettiera": {
      const b = Math.min(w, h) * .075;
      const alta = modello === "settimino_cannettato";
      return [rett(-w, -h, w, h, alta ? C.pietra : C.legnoChiaro, b),
        linea(-w * .96, h * .925, w * .96, h * .925),
        ...(alta ? Array.from({ length: 17 }, (_, i) => linea((i - 8) * w * .11, h * .925, (i - 8) * w * .11, h * .995))
          : [rett(-w * .27, h * .966, w * .27, h * .996, "#B39767")])];
    }
    case "comodino":
      if (modello === "quercia_globo") {
        const raggio = Math.min(L, P) * .22;
        return [rett(-w, -h, w, h, C.legnoChiaro, Math.min(w,h)*.08),
          linea(-w * .93, h * .92, w * .93, h * .92),
          cerchio(-L * .18, -P * .12, raggio, "#FFF1DB")];
      }
      if (modello === "tondo_travertino") return [ell(0, 0, w, h, C.pietra), ell(0, 0, w * .97, h * .97, C.pietra)];
      return [rett(-w, -h, w, h, C.legno, 2), cerchio(0, 0, Math.min(w, h) * 0.45, C.lenzuolo), cerchio(0, 0, Math.min(w, h) * 0.15)];
    case "scrivania":
      if (modello === "rovere_monitor") {
        const monitor = Math.min(68, L*.64), tastiera = Math.min(43,L*.36), profTasti = Math.min(14.5,P*.28);
        const tastX = -L*.015, tastY = P*.16;
        return [rett(-w,-h,w,h,C.legnoChiaro,1.8), rett(-monitor*.18,-P*.365,monitor*.18,-P*.155,C.metallo,1),
          rett(-monitor/2,-P*.278,monitor/2,-P*.242,C.scuro,.5),
          rett(tastX-tastiera/2,tastY-profTasti/2,tastX+tastiera/2,tastY+profTasti/2,C.tessuto,1),
          ...[-1,0,1].map(i=>linea(tastX-tastiera*.44,tastY+i*profTasti*.22,tastX+tastiera*.44,tastY+i*profTasti*.22)),
          ell(L*.212,tastY,Math.min(3.1,L*.0375),Math.min(5.3,P*.09),C.scuro)];
      }
      if (modello === "scrittoio_cannettato") {
        return [rett(-w,-h,w,h,C.legno,1.8), rett(-L*.30,-P*.23,L*.24,P*.35,"#829180",.8),
          rett(-L*.377,-P*.345,-L*.211,-P*.035,"#65775F",.8),
          linea(L*.32,P*.11,L*.35,-P*.13), linea(-L*.405,P*.412,L*.405,P*.412)];
      }
      return [rett(-w, -h, w, h, C.legnoChiaro, 2), rett(-w * 0.35, -h + 4, w * 0.35, -h + 8, C.scuro, 1), ell(w * 0.55, h * 0.3, 5, 4)];
    case "tenda":
      return [linea(-w, -h * .8, w, -h * .8), {
        punti: Array.from({ length: 49 }, (_, i) => ({ x: -w + L * i / 48, y: h * .65 * Math.sin(i * Math.PI / 4) })),
        chiuso: false,
      }];
    case "vetrinetta":
      return [rett(-w, -h, w, h, C.legnoChiaro, 2), rett(-w * .94, h * .61, w * .94, h * .85, C.acqua),
        linea(0, h * .5, 0, h), linea(-w * .16, h * .5, -w * .16, h), linea(w * .16, h * .5, w * .16, h)];
    case "portarotolo":
      return [rett(-w*.99,-h,w*-.60,-h*.80,C.metallo), linea(-w*.8,-h*.8,-w*.8,h*.15),
        linea(-w*.8,h*.15,w*.89,h*.15), rett(-w*.56,-h*.67,w*.68,h*.97,C.ceramica,h*.14),
        linea(-w*.54,h*.76,w*.65,h*.76)];
    case "portasciugamani":
      return [...[-.90,.90].map(x => rett(w*(x-.09),-h,w*(x+.09),h*.54,C.metallo)),
        rett(-w*.96,h*.45,w*.96,h*.68,C.metallo,h*.08), rett(-w*.69,h*.15,w*.41,h*.95,C.lenzuolo),
        linea(-w*.55,h*.2,-w*.55,h*.90)];
    case "appendino":
      return [rett(-w*.94,-h,w*.94,-h*.80,C.legno,h*.05), rett(-w*.34,-h*.80,w*.34,h*.68,C.metallo,h*.12),
        ell(0,h*.70,w*.40,h*.24,C.metallo)];
    case "cestello_doccia":
      return [rett(-w*.98,-h*.96,w*.98,h*.97,C.metallo,h*.25),
        rett(-w*.90,-h*.8,w*.90,h*.79,C.ceramica,h*.18),
        ...Array.from({length:9},(_,i) => linea(w*(i-4)*.19,-h*.8,w*(i-4)*.19,h*.79))];
    case "soglia": return [rett(-w,-h,w,h,C.piano),linea(-w,-h*.78,w,-h*.78),linea(-w,h*.78,w,h*.78)];
    case "coprifilo": return [rett(-w,-h,w,h,C.legnoChiaro),linea(-w*.87,-h,-w*.87,h),linea(w*.87,-h,w*.87,h)];
    case "controsoffitto": return [rett(-w,-h,w,h,C.ceramica),linea(-w,-h,w,h),linea(-w,h,w,-h)];
    case "rilevatore_fumo":
      return [ell(0,0,w,h,C.ceramica), ell(0,0,w*.66,h*.66,C.metallo), ell(0,0,w*.16,h*.16,C.scuro)];
    case "rilevatore_co":
      return [rett(-w,-h,w,h,C.ceramica,w*.12), rett(-w*.55,-h*.65,w*.55,h*.1,C.scuro), linea(-w*.35,h*.55,w*.35,h*.55)];
    case "sensore_allagamento":
      return [rett(-w,-h,w,h,C.metallo,h*.65),ell(0,0,w*.13,h*.2,C.acqua),ell(-w*.55,h*.32,w*.09,h*.12),ell(w*.55,h*.32,w*.09,h*.12)];
    case "nicchia_doccia": return [rett(-w,-h,w,h,C.piano),rett(-w*.9,-h*.77,w*.9,h*.86,C.ceramica),linea(-w*.9,h*.75,w*.9,h*.75)];
    case "cappa_integrata": return [rett(-w,-h,w,h,C.metallo),rett(-w*.78,-h*.72,w*.78,h*.72,C.scuro),
      ...Array.from({length:11},(_,i)=>linea((i-5)*w*.13,-h*.64,(i-5)*w*.13,h*.64))];
    case "cappa":
      return [rett(-w,-h,w,h,C.metallo,h*.045), rett(-w*.34,-h,w*.34,-h*.21,C.metallo,h*.03),
        linea(-w,-h,-w*.34,-h*.21),linea(w,-h,w*.34,-h*.21),
        linea(-w,h*.86,w,h*.86), ...[.55,.66,.77].map(x=>ell(w*x,h*.93,w*.027,h*.022,C.scuro))];
    case "quadro": case "specchio_parete":
      return [rett(-w, -h, w, h, C.legnoChiaro), linea(-w * .90, h * .54, w * .90, h * .54)];
    case "scaldasalviette":
      return [rett(-w, -h * .38, w, h * .44, C.metallo, Math.min(w, h) * .22),
        ...[-.81, .81].map(x => linea(w * x, -h, w * x, h * .44))];
    case "pianta_vaso":
      return [ell(0, 0, w * .56, h * .56, C.legno), ...Array.from({ length: 8 }, (_, i) => {
        const a = i * Math.PI / 4;
        return uovo(Math.cos(a) * w * .58, Math.sin(a) * h * .58, w * .24, h * .23, h * .23, C.verde);
      })];
    default:
      return [rett(-w, -h, w, h, C.piano), linea(-w, -h, w, h)];
  }
}

/** I tipi che hanno un disegno qui (gli altri, come i punti impianto, li disegna l'editor). */
export const TIPI_CON_FORME = new Set([
  ...TIPI_ACCESSORI, ...DISPOSITIVI_SICUREZZA.map(d => d.tipo), ...DISPOSITIVI_ENERGIA.map(d=>d.tipo), ...FINITURE_ELEMENTI.map(e => e.tipo),
  "divano_angolare", "poltrona", "pouf", "mobile_tv", "libreria", "tavolo_rotondo", "cucina_angolare", "isola_cucina", "lavastoviglie", "auto", "scaffale", "banco_lavoro",
  "presa", "interruttore", "punto_luce", "punto_acqua", "scarico", "quadro_elettrico", "termosifone", "split", "unita_esterna", "collettore", "colonna_scarico", "pilastro", "muro_contenimento", "trave", "solaio", "scala", "scala_u", "scala_chiocciola", "ascensore",
  "pompa_calore", "bollitore", "inverter", "batteria_accumulo", "wallbox", "termostato", "vmc", "lucernario", "quota_terreno",
  "piscina", "idromassaggio", "pergola", "albero", "siepe", "aiuola", "ombrellone", "lettino", "tavolo_esterno", "barbecue",
  "lampada_piantana", "lampada_sospensione", "tavolino", "tappeto", "tenda", "vetrinetta", "quadro", "pianta_vaso", "scaldasalviette", "specchio_parete",
  "cancello_pedonale", "cancello_carrabile", "lampione", "faretto_giardino", "irrigatore", "pozzetto",
  "campo_tennis", "campo_padel", "campo_calcio5", "campo_calcio7", "campo_calcio11", "campo_basket", "campo_pallavolo", "campo_beach_volley", "campo_pickleball", "campo_bocce",
  "wc", "bidet", "lavabo", "doccia", "vasca", "cucina", "frigorifero", "lavatrice", "caldaia", "letto_matrimoniale", "letto_singolo", "divano", "tavolo", "sedia", "armadio", "comodino", "cassettiera", "scrivania"]);

/** Il tappeto deve stare sotto i mobili anche quando viene aggiunto per ultimo. */
export function ordineArrediInPianta(a: { tipo: string }, b: { tipo: string }): number {
  return Number(b.tipo === "tappeto") - Number(a.tipo === "tappeto");
}

export function simboloElemento(e: ElementoVista, stile: StileDisegno): Primitiva[] {
  const presentazione = stile === "presentazione";
  const p: Pennello = {
    presentazione,
    tratto: { colore: presentazione ? "#6B7280" : "#333333", spessoreMm: 0.18 },
    sottile: { colore: presentazione ? "#6B7280" : "#555555", spessoreMm: 0.1 },
  };
  const mondo = (q: Punto) => somma(ruota(q, e.rotazione ?? 0), e.posizione);
  return formeSimbolo(e.tipo, e.larghezza, e.profondita, e.trattiSimbolo, e.modello).map((f) => ({
    tipo: "poligono" as const,
    layer: "ARREDI" as const,
    punti: f.punti.map(mondo),
    chiuso: f.chiuso,
    riempimento: f.chiuso && f.riempimento !== "none" ? (f.pieno ? (p.presentazione ? f.riempimento ?? "#3F3F46" : "#333333") : p.presentazione ? f.riempimento : "#FFFFFF") : undefined,
    tratto: f.colore && p.presentazione ? { ...(f.sottile ? p.sottile : p.tratto), colore: f.colore } : f.sottile ? p.sottile : p.tratto,
  }));
}
