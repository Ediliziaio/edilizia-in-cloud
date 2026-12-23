import { describe, expect, it } from "vitest";
import { aggiungiApertura, aggiungiParete } from "@/components/planimetrie/editor/comandi";
import { piantaVuota } from "@/components/planimetrie/editor/adattatore";
import {
  cameraAdattata, cameraDi, cameraIntera, riquadroDi, riquadroSelezione, sistemaInquadratura,
  type Inquadratura, type PostoTela, type Riquadro,
} from "@/components/planimetrie/editor/inquadratura";

const casa: Riquadro = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
const tela: PostoTela = { x: 0, y: 90, w: 1100, h: 700, coperto: 0 };
const adattata = (posto: PostoTela): Inquadratura => ({
  base: cameraAdattata(casa, 100, { w: posto.w - posto.coperto, h: posto.h }), scarto: { x: 0, y: 0 }, adattata: true, tela: posto,
});
/** Un passaggio come lo fa l'editor: la camera è quella dell'ultima inquadratura, salvo che chi disegna l'abbia mossa. */
const passa = (ultima: Inquadratura, prima: PostoTela, ora: PostoTela, oggetto: Riquadro | null = null, vista = cameraDi(ultima)) =>
  sistemaInquadratura({ vista, ultima, prima, ora, intera: { disegno: casa, camera: adattata(ora).base }, oggetto });
/** Dove cade un punto della pianta, contando dall'angolo dell'editor. */
const suSchermo = (i: Inquadratura, posto: PostoTela, x: number, y: number) => {
  const c = cameraDi(i);
  return { x: posto.x + c.tx + x * c.s, y: posto.y + c.ty + y * c.s };
};

describe("il disegno non salta", () => {
  it("una riga di comandi che compare e poi sparisce lascia la pianta dov’è", () => {
    const inizio = adattata(tela);
    const conRiga = { ...tela, y: tela.y + 44, h: tela.h - 44 };
    const aperta = passa(inizio, tela, conRiga);
    expect(suSchermo(aperta, conRiga, 500, 300)).toEqual(suSchermo(inizio, tela, 500, 300));
    expect(aperta.base.s).toBe(inizio.base.s);
    expect(cameraDi(passa(aperta, conRiga, tela))).toEqual(cameraDi(inizio));
  });

  it("reinquadra da solo se la pianta non ci sta più, e quando torna lo spazio", () => {
    const inizio = adattata(tela);
    const bassa = { ...tela, h: 330 };
    const piccola = passa(inizio, tela, bassa);
    expect(piccola.base).toEqual(adattata(bassa).base);
    expect(passa(piccola, bassa, tela).base).toEqual(inizio.base);
  });

  it("a schermo intero la pianta diventa più grande, ma un guadagno minimo non la muove", () => {
    const inizio = adattata(tela);
    const intero = { ...tela, w: 1500, h: 950 };
    expect(passa(inizio, tela, intero).base.s).toBeGreaterThan(inizio.base.s);
    const poco = { ...tela, w: tela.w + 60, h: tela.h + 30 };
    expect(passa(inizio, tela, poco).base).toEqual(inizio.base);
  });

  it("chi ha ingrandito o spostato la pianta la ritrova dov’era, anche se non si vede tutta", () => {
    const inizio = adattata(tela);
    const zoom = { s: 2, tx: -600, ty: -300 };
    const conRiga = { ...tela, y: tela.y + 44, h: tela.h - 44 };
    const dopo = passa(inizio, tela, conRiga, null, zoom);
    expect(cameraDi(dopo)).toEqual({ s: 2, tx: -600, ty: -344 });
    expect(dopo.adattata).toBe(false);
    expect(cameraDi(passa(dopo, conRiga, { ...conRiga, w: 500, h: 300 }))).toEqual(cameraDi(dopo));
  });

  it("se si apre un pannello intero di fianco, resta al centro ciò che si stava guardando", () => {
    const zoom = { s: 2, tx: -600, ty: -300 };
    const conFoto = { ...tela, x: 420, w: tela.w - 420 };
    const dopo = passa(adattata(tela), tela, conFoto, null, zoom);
    const alCentro = (c: { s: number; tx: number }, w: number) => (w / 2 - c.tx) / c.s;
    expect(alCentro(cameraDi(dopo), conFoto.w)).toBeCloseTo(alCentro(zoom, tela.w));
    expect(cameraDi(passa(dopo, conFoto, tela))).toEqual(zoom);
  });
});

describe("ciò che si è scelto resta in vista", () => {
  const coperta = { ...tela, coperto: 288 };
  const stanzaADestra: Riquadro = { minX: 700, minY: 100, maxX: 1000, maxY: 400 };
  const stanzaASinistra: Riquadro = { minX: 0, minY: 100, maxX: 300, maxY: 400 };

  it("il pannello coprirebbe la stanza: il disegno si sposta del minimo e poi torna dov’era", () => {
    const inizio = adattata(tela);
    const aperta = passa(inizio, tela, coperta, stanzaADestra);
    expect(aperta.base).toEqual(inizio.base);
    expect(aperta.scarto.y).toBe(0);
    expect(suSchermo(aperta, tela, stanzaADestra.maxX, 0).x).toBeCloseTo(tela.w - 288 - 24);
    // Un altro oggetto che si vede già, o la selezione tolta: nessun movimento finché il pannello è aperto.
    expect(cameraDi(passa(aperta, coperta, coperta, { minX: 500, minY: 100, maxX: 600, maxY: 200 }))).toEqual(cameraDi(aperta));
    expect(cameraDi(passa(aperta, coperta, coperta))).toEqual(cameraDi(aperta));
    expect(cameraDi(passa(aperta, coperta, tela, stanzaADestra))).toEqual(cameraDi(inizio));
    expect(cameraDi(passa(aperta, coperta, tela))).toEqual(cameraDi(inizio));
  });

  it("una stanza che si vede già non muove niente", () => {
    const inizio = adattata(tela);
    expect(cameraDi(passa(inizio, tela, coperta, stanzaASinistra))).toEqual(cameraDi(inizio));
  });

  it("se nel frattempo la pianta è stata spostata a mano, chiudere il pannello non la tocca", () => {
    const aperta = passa(adattata(tela), tela, coperta, stanzaADestra);
    const aMano = { ...cameraDi(aperta), tx: cameraDi(aperta).tx - 37 };
    expect(cameraDi(passa(aperta, coperta, tela, null, aMano))).toEqual(aMano);
  });

  it("telefono: il pannello in basso accorcia il foglio e l’oggetto scelto sale quanto basta", () => {
    const foglio: PostoTela = { x: 0, y: 60, w: 390, h: 560, coperto: 0 };
    const corto = { ...foglio, h: 300 };
    const zoom = { s: 1, tx: -300, ty: -100 };
    const porta: Riquadro = { minX: 420, minY: 560, maxX: 500, maxY: 580 };
    const aperto = passa(adattata(foglio), foglio, corto, porta, zoom);
    expect(cameraDi(aperto).s).toBe(1);
    expect(suSchermo(aperto, { ...corto, y: 0 }, 420, 580).y).toBeCloseTo(300 - 24);
    expect(cameraDi(passa(aperto, corto, foglio, porta))).toEqual(zoom);
  });

  it("di una stanza più grande dello schermo conta solo la parte che si guardava", () => {
    const zoom = { s: 3, tx: -200, ty: -900 };
    const dopo = passa(adattata(tela), tela, coperta, casa, zoom);
    // Occupa già tutto lo spazio libero: spostarla porterebbe altrove.
    expect(dopo.scarto.x).toBeLessThanOrEqual(0);
    expect(-dopo.scarto.x).toBeLessThan(288);
    expect(dopo.scarto.y).toBe(0);
  });

  it("un oggetto fuori dallo schermo, scelto dall’elenco, non trascina via la vista", () => {
    const zoom = { s: 3, tx: 0, ty: 0 };
    const dopo = passa(adattata(tela), tela, coperta, { minX: 900, minY: 500, maxX: 1000, maxY: 600 }, zoom);
    expect(cameraDi(dopo)).toEqual(zoom);
  });
});

describe("sul telefono il pannello si apre sotto la pianta", () => {
  // La pianta occupa la larghezza del foglio, come quando si apre.
  const foglio: PostoTela = { x: 0, y: 64, w: 390, h: 520, coperto: 0 };
  const conPannello = { ...foglio, h: 180 };
  const intera = (posto: PostoTela): Inquadratura => ({ base: cameraIntera(casa, 60, posto), scarto: { x: 0, y: 0 }, adattata: true, tela: posto });
  const cambia = (ultima: Inquadratura, prima: PostoTela, ora: PostoTela, oggetto: Riquadro | null = null) =>
    sistemaInquadratura({ vista: cameraDi(ultima), ultima, prima, ora, intera: { disegno: casa, camera: intera(ora).base }, oggetto });
  const cucina: Riquadro = { minX: 700, minY: 350, maxX: 1000, maxY: 600 };
  const torre: Riquadro = { minX: 0, minY: 0, maxX: 1000, maxY: 2400 };

  it("la pianta non rimpicciolisce: sale quanto basta a vedere la stanza, e chiudendo torna dov’era", () => {
    const inizio = intera(foglio);
    const aperto = cambia(inizio, foglio, conPannello, cucina);
    expect(cameraDi(aperto).s).toBe(inizio.base.s);
    expect(intera(conPannello).base.s).toBeLessThan(inizio.base.s);
    expect(suSchermo(aperto, { ...conPannello, y: 0 }, 0, cucina.maxY).y).toBeCloseTo(conPannello.h - 24);
    // Da un oggetto all'altro la grandezza resta la stessa, e quello toccato a metà sul bordo si vede tutto.
    expect(suSchermo(aperto, { ...conPannello, y: 0 }, 0, 0).y).toBeLessThan(0);
    const altro = cambia(aperto, conPannello, conPannello, { minX: 0, minY: 0, maxX: 300, maxY: 250 });
    expect(cameraDi(altro).s).toBe(inizio.base.s);
    expect(suSchermo(altro, { ...conPannello, y: 0 }, 0, 0).y).toBeCloseTo(24);
    expect(cameraDi(cambia(altro, conPannello, foglio))).toEqual(cameraDi(inizio));
  });

  it("chiudendo mentre compaiono gli strumenti, il disegno torna comunque al suo posto", () => {
    const inizio = intera(foglio);
    const aperto = cambia(inizio, foglio, conPannello, cucina);
    expect(aperto.scarto).not.toEqual({ x: 0, y: 0 });
    expect(cambia(aperto, conPannello, { ...foglio, h: 470 }).scarto).toEqual({ x: 0, y: 0 });
  });

  it("se la stanza non ci sta si riduce solo finché ci sta, mai fino al francobollo", () => {
    const inizio: Inquadratura = { base: cameraIntera(torre, 60, foglio), scarto: { x: 0, y: 0 }, adattata: true, tela: foglio };
    const salone: Riquadro = { minX: 0, minY: 300, maxX: 1000, maxY: 1500 };
    const tutta = cameraIntera(torre, 60, conPannello);
    const dopo = sistemaInquadratura({ vista: cameraDi(inizio), ultima: inizio, prima: foglio, ora: conPannello, intera: { disegno: torre, camera: tutta }, oggetto: salone });
    const c = cameraDi(dopo);
    expect(c.s).toBeLessThan(inizio.base.s);
    expect(c.s).toBeGreaterThan(tutta.s);
    expect(salone.minY * c.s + c.ty).toBeCloseTo(24);
    expect(salone.maxY * c.s + c.ty).toBeCloseTo(conPannello.h - 24);
  });

  it("legenda e bottoni non coprono la pianta, nemmeno quando il foglio si accorcia", () => {
    const conComandi: PostoTela = { ...foglio, h: 330, sopra: 36, sotto: 52 };
    const scoperta = (i: Inquadratura, posto: PostoTela) => {
      const c = cameraDi(i);
      return casa.minY * c.s + c.ty >= posto.sopra! - 1 && casa.maxY * c.s + c.ty <= posto.h - posto.sotto! + 1;
    };
    const inizio = intera(conComandi);
    expect(scoperta(inizio, conComandi)).toBe(true);
    const corto = { ...conComandi, h: 290 };
    expect(scoperta({ ...inizio }, corto)).toBe(false);
    expect(scoperta(cambia(inizio, conComandi, corto), corto)).toBe(true);
  });
});

it("l’ingombro di pareti e aperture comprende lo spessore", () => {
  const a = aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 400, y: 0 }, { spessore: 20 });
  const muro = a.pianta.muri[0];
  const b = aggiungiApertura(a.pianta, muro.id, "porta", 200);
  expect(riquadroSelezione({ tipo: "muro", id: muro.id }, b.pianta, [])).toEqual({ minX: -10, maxX: 410, minY: -10, maxY: 10 });
  const porta = b.pianta.aperture[0];
  expect(riquadroSelezione({ tipo: "apertura", id: porta.id }, b.pianta, []))
    .toEqual({ minX: porta.posizione - porta.larghezza / 2 - 10, maxX: porta.posizione + porta.larghezza / 2 + 10, minY: -10, maxY: 10 });
  expect(riquadroSelezione({ tipo: "locale", id: "manca" }, b.pianta, [])).toBeNull();
  expect(riquadroDi([])).toBeNull();
});
