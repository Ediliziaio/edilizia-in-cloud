/**
 * Tre bagni di prova per i prospetti interni e le schede di mestiere: rettangolare, a L, con una
 * parete obliqua. Misure inventate (cm, y in su): servono alle prove e all'anteprima locale.
 */
import type { Apertura, Elemento, Locale, Muro, Punto, StatoPianta } from "../../../shared/planimetrie/modello.ts";

export interface EsempioBagno { locale: Locale; stato: StatoPianta }

const SPESSORE = 10;

/** Una parete per lato del contorno, con l'asse a mezzo spessore verso l'esterno. */
function muriAttorno(contorno: Punto[], altezza: number, nomi?: string[]): Muro[] {
  let area = 0;
  contorno.forEach((p, i) => { const q = contorno[(i + 1) % contorno.length]; area += p.x * q.y - q.x * p.y; });
  const segno = area > 0 ? 1 : -1; // antiorario: l'esterno è a destra del verso di percorrenza
  return contorno.map((p, i) => {
    const q = contorno[(i + 1) % contorno.length], l = Math.hypot(q.x - p.x, q.y - p.y);
    const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l }, n = { x: d.y * segno * SPESSORE / 2, y: -d.x * segno * SPESSORE / 2 };
    return {
      id: nomi?.[i] ?? `m${i + 1}`, p1: { x: p.x + n.x - d.x * SPESSORE / 2, y: p.y + n.y - d.y * SPESSORE / 2 }, p2: { x: q.x + n.x + d.x * SPESSORE / 2, y: q.y + n.y + d.y * SPESSORE / 2 },
      spessore: SPESSORE, altezza, tipo: "tramezzo" as const, stato: "esistente" as const, origine: "rilevata" as const,
    };
  });
}

const apertura = (a: Partial<Apertura> & Pick<Apertura, "id" | "muroId" | "tipo" | "offset" | "larghezza" | "altezza">): Apertura =>
  ({ davanzale: 0, manovra: "battente", stato: "esistente", origine: "rilevata", ...a });
const elemento = (e: Partial<Elemento> & Pick<Elemento, "id" | "tipo" | "posizione" | "larghezza" | "profondita">): Elemento =>
  ({ rotazione: 0, origine: "rilevata", stato: "nuovo", ...e });

/**
 * Bagno 167 x 232, alto 281. Porta da 67,5 sul lato sud, finestra a ribalta (72,5, davanzale 147)
 * a nord. Parete ovest: doccia, muretto nuovo h 120, wc e bidet sospesi. Parete est: mobile lavabo
 * con specchio e termoarredo. Rivestimento h 220, con una zona a formato diverso nella doccia.
 */
export function bagnoRettangolare(): EsempioBagno {
  const contorno = [{ x: 0, y: 0 }, { x: 167, y: 0 }, { x: 167, y: 232 }, { x: 0, y: 232 }];
  const locale: Locale = {
    id: "bagno", nome: "Bagno", destinazione: "bagno", contorno, altezza: 281, origine: "rilevata",
    finiture: { pavimento: "Gres effetto pietra", rivestimento: { materiale: "Gres effetto pietra", altezza: 220 } },
  };
  const muri: Muro[] = [
    ...muriAttorno(contorno, 281, ["sud", "est", "nord", "ovest"]),
    { id: "muretto-doccia", p1: { x: 0, y: 137 }, p2: { x: 80, y: 137 }, spessore: 10, altezza: 120, tipo: "tramezzo", stato: "nuovo", origine: "rilevata" },
  ];
  // I muri partono 5 cm prima dello spigolo interno: gli offset si contano da lì.
  const aperture: Apertura[] = [
    apertura({ id: "porta", muroId: "sud", tipo: "porta", offset: 5 + 90, larghezza: 67.5, altezza: 210, luceNettaCm: 67.5, verso: { cardine: "p2", lato: "sinistra" } }),
    apertura({ id: "finestra", muroId: "nord", tipo: "finestra", offset: 5 + 47.5, larghezza: 72.5, altezza: 105, davanzale: 147, sistema: "anta_ribalta" }),
  ];
  const elementi: Elemento[] = [
    elemento({ id: "doccia", tipo: "doccia", posizione: { x: 40, y: 187 }, larghezza: 80, profondita: 90, altezza: 200 }),
    elemento({ id: "wc", tipo: "wc", modello: "sospeso", posizione: { x: 27.5, y: 105 }, rotazione: 90, larghezza: 36, profondita: 55, altezza: 42 }),
    elemento({ id: "bidet", tipo: "bidet", modello: "sospeso", posizione: { x: 27.5, y: 45 }, rotazione: 90, larghezza: 36, profondita: 55, altezza: 42 }),
    elemento({ id: "lavabo", tipo: "lavabo", modello: "incasso_rovere", posizione: { x: 144.5, y: 150 }, rotazione: 90, larghezza: 80, profondita: 45, altezza: 85, quotaDaPavimento: 35 }),
    elemento({ id: "specchio", tipo: "specchio_parete", posizione: { x: 165, y: 150 }, rotazione: 90, larghezza: 70, profondita: 4, altezza: 190, quotaDaPavimento: 110 }),
    elemento({ id: "termoarredo", tipo: "scaldasalviette", posizione: { x: 161, y: 55 }, rotazione: 90, larghezza: 50, profondita: 12, altezza: 120, quotaDaPavimento: 70 }),
    // Punti impianto messi in pianta: gli altri attacchi sono dedotti dai sanitari (stimati).
    elemento({ id: "fredda-lavabo", tipo: "punto_acqua", etichetta: "Acqua fredda", posizione: { x: 167, y: 142.5 }, larghezza: 24, profondita: 24, quotaDaPavimento: 55 }),
    elemento({ id: "presa-lavabo", tipo: "presa", posizione: { x: 167, y: 205 }, larghezza: 24, profondita: 24, altezza: 30, quotaDaPavimento: 110 }),
    elemento({ id: "luce-specchio", tipo: "punto_luce", posizione: { x: 167, y: 150 }, larghezza: 30, profondita: 30, altezza: 270, quotaDaPavimento: 205 }),
    elemento({ id: "interruttore", tipo: "interruttore", posizione: { x: 72, y: 0 }, larghezza: 24, profondita: 24, altezza: 110 }),
    elemento({ id: "luce-soffitto", tipo: "punto_luce", posizione: { x: 83, y: 116 }, larghezza: 30, profondita: 30, altezza: 270 }),
  ];
  const stato: StatoPianta = {
    muri, aperture, locali: [locale], elementi, quote: [], testi: [],
    superficiFiniture: [
      { id: "riv-doccia", nome: "Rivestimento doccia", tipo: "parete", muroId: "ovest", faccia: "sinistra", daCm: 5, aCm: 95, quotaInferioreCm: 0, quotaSuperioreCm: 240, formatoCm: [60, 120], posaGradi: 0, fugaMm: 2, materiale: "Gres cannettato", strati: [], origine: "rilevata" },
      { id: "pav-bagno", nome: "Pavimento bagno", tipo: "pavimento", poligono: contorno, quotaCm: 0, localeId: "bagno", formatoCm: [60, 120], posaGradi: 90, fugaMm: 2, materiale: "Gres effetto pietra", strati: [], origine: "rilevata" },
    ],
  };
  return { locale, stato };
}

/** Bagno a L (sei pareti): doccia nel braccio corto, lavabo e wc sul lato lungo. */
export function bagnoAElle(): EsempioBagno {
  const contorno = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 150 }, { x: 180, y: 150 }, { x: 180, y: 260 }, { x: 0, y: 260 }];
  const locale: Locale = { id: "bagno-l", nome: "Bagno padronale", destinazione: "bagno", contorno, altezza: 270, origine: "rilevata", finiture: { rivestimento: { altezza: 120 } } };
  const muri = muriAttorno(contorno, 270);
  const stato: StatoPianta = {
    muri, locali: [locale], quote: [], testi: [],
    aperture: [apertura({ id: "porta-l", muroId: "m1", tipo: "porta", offset: 5 + 200, larghezza: 80, altezza: 210 }), apertura({ id: "finestra-l", muroId: "m6", tipo: "finestra", offset: 5 + 130, larghezza: 90, altezza: 120, davanzale: 100 })],
    elementi: [
      elemento({ id: "doccia-l", tipo: "doccia", posizione: { x: 45, y: 215 }, larghezza: 90, profondita: 90, altezza: 200 }),
      elemento({ id: "lavabo-l", tipo: "lavabo", posizione: { x: 277.5, y: 80 }, rotazione: 90, larghezza: 100, profondita: 45, altezza: 85 }),
      elemento({ id: "wc-l", tipo: "wc", posizione: { x: 215, y: 122.5 }, larghezza: 38, profondita: 55, altezza: 40 }),
    ],
  };
  return { locale, stato };
}

/** Bagno con due pareti oblique (sottotetto, vecchio centro): il lavabo è sulla parete storta. */
export function bagnoObliquo(): EsempioBagno {
  const contorno = [{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 160 }, { x: 60, y: 220 }];
  const locale: Locale = { id: "bagno-o", nome: "Bagno di servizio", destinazione: "bagno", contorno, altezza: 260, origine: "stimata", finiture: { rivestimento: { altezza: 200 } } };
  const muri = muriAttorno(contorno, 260);
  // Lavabo appoggiato alla parete obliqua in alto (da (240,160) a (60,220)).
  const l = Math.hypot(180, 60), d = { x: -180 / l, y: 60 / l }, dentro = { x: -d.y, y: d.x }, meta = l / 2;
  const centro = { x: 240 + d.x * meta, y: 160 + d.y * meta };
  const stato: StatoPianta = {
    muri, locali: [locale], quote: [], testi: [],
    aperture: [apertura({ id: "porta-o", muroId: "m1", tipo: "porta", offset: 5 + 30, larghezza: 70, altezza: 210 })],
    elementi: [
      elemento({ id: "lavabo-o", tipo: "lavabo", posizione: { x: centro.x + dentro.x * 22.5, y: centro.y + dentro.y * 22.5 }, rotazione: Math.atan2(d.y, d.x) * 180 / Math.PI, larghezza: 60, profondita: 45, altezza: 85, origine: "stimata" }),
      elemento({ id: "wc-o", tipo: "wc", posizione: { x: 212.5, y: 60 }, rotazione: 90, larghezza: 38, profondita: 55, altezza: 40 }),
      elemento({ id: "presa-o", tipo: "presa", posizione: { x: centro.x + d.x * 50, y: centro.y + d.y * 50 }, larghezza: 24, profondita: 24, altezza: 110 }),
    ],
  };
  return { locale, stato };
}

/**
 * Bagno stretto con un risvolto da 22 cm nell'angolo della doccia (come gli schizzi dei bagni
 * lunghi): la doccia tocca sia il risvolto sia la parete di fondo, ma gli attacchi vanno sul fondo.
 */
export function bagnoConRisvolto(): EsempioBagno {
  const contorno = [{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 380 }, { x: 10, y: 380 }, { x: 10, y: 358 }, { x: 0, y: 358 }];
  const locale: Locale = { id: "bagno-r", nome: "Bagno", destinazione: "bagno", contorno, altezza: 280, origine: "rilevata" };
  const stato: StatoPianta = {
    muri: muriAttorno(contorno, 280), locali: [locale], quote: [], testi: [],
    aperture: [apertura({ id: "porta-r", muroId: "m1", tipo: "porta", offset: 5 + 40, larghezza: 73, altezza: 210 })],
    elementi: [elemento({ id: "doccia-r", tipo: "doccia", posizione: { x: 60, y: 330 }, larghezza: 100, profondita: 100, altezza: 200 })],
  };
  return { locale, stato };
}
