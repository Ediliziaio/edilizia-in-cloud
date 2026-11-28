import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ARREDI_CATALOGO } from "../../../shared/planimetrie/catalogoArredi";
import { SimboloArredo } from "@/components/planimetrie/editor/SimboloArredo";
import { aPlanimetria, daPlanimetria, datiVista, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiElemento, modificaElemento, ruotaElemento } from "@/components/planimetrie/editor/comandi";
import { tipoElemento, vistaDaPlanimetria } from "@/lib/planimetrie/esporta/adattatore";
import { pianificaPdf } from "@/lib/planimetrie/esporta/pdf";
import { formeSimbolo, simboloElemento } from "@/lib/planimetrie/esporta/simboli";

describe("arredi di catalogo nella pianta e nella tavola", () => {
  it.each(ARREDI_CATALOGO)("mantiene il tipo $tipo anche nel PDF", ({ tipo }) => {
    expect(tipoElemento(tipo)).toBe(tipo);
  });

  it.each([
    ["letto_singolo", 75, 180], ["letto_matrimoniale", 185, 205],
    ["wc", 34, 49], ["bidet", 35, 52], ["doccia", 85, 120],
    ["sedia", 40, 42], ["tavolino", 101, 58],
  ] as const)("rispetta l'ingombro ridimensionato di %s", (tipo, l, p) => {
    const punti = formeSimbolo(tipo, l, p).flatMap(f => f.punti);
    for (const [asse, misura] of [["x", l], ["y", p]] as const) {
      expect(Math.min(...punti.map(q => q[asse]))).toBeCloseTo(-misura / 2);
      expect(Math.max(...punti.map(q => q[asse]))).toBeCloseTo(misura / 2);
    }
  });

  it.each([0, 90, 180, 270, 34])("dopo la riapertura conserva sul foglio la testata del letto ruotato di %s°", angolo => {
    const voce = ARREDI_CATALOGO.find(e => e.tipo === "letto_matrimoniale")!;
    const centro = { x: 350, y: 140 };
    const inserito = aggiungiElemento(piantaVuota(), voce, centro);
    const documento = aPlanimetria(ruotaElemento(inserito.pianta, inserito.id, angolo));
    const letto = daPlanimetria(documento).elementi![0];
    const editor = new DOMParser().parseFromString(renderToStaticMarkup(createElement(SimboloArredo, {
      tipo: letto.tipo, larghezza: letto.larghezza, profondita: letto.profondita, colore: "#555", spessore: 1,
    })), "image/svg+xml");
    const vista = vistaDaPlanimetria(documento, { modo: "fatto" });
    const elementiPdf = pianificaPdf(vista, { scala: 50 }).scena.primitive
      .filter(p => p.layer === "ARREDI" && p.tipo === "poligono");
    const formeEditor = [...editor.querySelectorAll("polygon, polyline")];
    expect(formeEditor.length).toBeGreaterThan(10);
    expect(elementiPdf).toHaveLength(formeEditor.length);
    const rad = angolo * Math.PI / 180;
    for (const [i, forma] of formeEditor.entries()) {
      const locale = forma.getAttribute("points")!.split(" ").map(p => p.split(",").map(Number));
      const sulFoglio = elementiPdf[i];
      if (sulFoglio.tipo !== "poligono") throw new Error("Arredo non vettoriale");
      expect(sulFoglio.punti).toHaveLength(locale.length);
      for (const [j, [x, y]] of locale.entries()) {
        expect(Math.abs(sulFoglio.punti[j].x - (centro.x + x * Math.cos(rad) - y * Math.sin(rad)))).toBeLessThan(.08);
        expect(Math.abs(sulFoglio.punti[j].y - (centro.y + x * Math.sin(rad) + y * Math.cos(rad)))).toBeLessThan(.08);
      }
    }
    // Entrambi i cuscini stanno dalla parte della testata (in alto a zero gradi).
    const cuscini = formeSimbolo(letto.tipo, letto.larghezza, letto.profondita).filter(f => f.riempimento === "#FFFFFF");
    expect(cuscini).toHaveLength(2);
    expect(cuscini.every(f => f.punti.every(p => p.y < -letto.profondita / 4))).toBe(true);
  });

  it("un tappeto aggiunto dopo il matrimoniale viene disegnato sotto il letto (Foto 4)", () => {
    const base = piantaVuota();
    const centro = { x: 120, y: 210 };
    const letto = aggiungiElemento(base, ARREDI_CATALOGO.find(e => e.tipo === "letto_matrimoniale")!, centro);
    const tappeto = aggiungiElemento(letto.pianta, ARREDI_CATALOGO.find(e => e.tipo === "tappeto")!, centro);
    const vista = vistaDaPlanimetria(aPlanimetria(tappeto.pianta), { modo: "fatto" });
    const ordineSalvato = vista.elementi.map(e => e.tipo);
    expect(ordineSalvato).toEqual(["letto_matrimoniale", "tappeto"]);
    const forme = pianificaPdf(vista, { scala: 50 }).scena.primitive.filter(p => p.layer === "ARREDI");
    const simboliAttesi = [...vista.elementi].reverse().flatMap(e => simboloElemento(e, "tecnico"));
    expect(forme).toEqual(simboliAttesi);
    expect(vista.elementi.map(e => e.tipo)).toEqual(ordineSalvato);
  });

  it("il bordo del tappeto lascia visibile il pavimento anche nella tavola tecnica", () => {
    const tappeto = ARREDI_CATALOGO.find(e => e.tipo === "tappeto")!;
    for (const stile of ["tecnico", "presentazione"] as const) {
      expect(simboloElemento({ ...tappeto, id: "t", posizione: { x: 0, y: 0 } }, stile)
        .every(p => p.tipo === "poligono" && p.chiuso && !p.riempimento)).toBe(true);
    }
  });
});

describe("sagome dei modelli nella tavola arredata", () => {
  it.each([
    ["pouf", "tondo_tessuto", 56, 56], ["pouf", "rettangolare_imbottito", 72, 48],
    ["tavolo", "ovale_rovere", 182, 93], ["sedia", "guscio_curvo", 50, 53],
    ["tavolino", "pietra_organico", 104, 66], ["tappeto", "ovale_tessuto", 229, 154],
  ] as const)("mantiene %s %s fra posa, salvataggio, riapertura e tavola ruotata", (tipo, modello, larghezza, profondita) => {
    const centro = { x: 227, y: 191 };
    const scelto = aggiungiElemento(piantaVuota(), { tipo, modello, larghezza, profondita }, centro);
    const angolo = 37, rad = angolo * Math.PI / 180;
    const documento = aPlanimetria(ruotaElemento(scelto.pianta, scelto.id, angolo));
    const elemento = daPlanimetria(documento).elementi![0];
    const vista = vistaDaPlanimetria(documento, { modo: "fatto" });
    expect(elemento.modello).toBe(modello);
    expect(datiVista(scelto.pianta, documento, "fatto").elementi[0].modello).toBe(modello);
    expect(vista.elementi[0].modello).toBe(modello);
    const svg = renderToStaticMarkup(createElement(SimboloArredo, {
      tipo: elemento.tipo, modello: elemento.modello, larghezza, profondita, colore: "#444", spessore: 1,
    }));
    const editor = new DOMParser().parseFromString(svg, "image/svg+xml");
    const figure = [...editor.querySelectorAll("polygon, polyline")];
    const pdf = pianificaPdf(vista, { scala: 50 }).scena.primitive.filter(p => p.layer === "ARREDI" && p.tipo === "poligono");
    expect(pdf).toHaveLength(figure.length);
    figure.forEach((figura, i) => {
      const primitiva = pdf[i];
      if (primitiva.tipo !== "poligono") throw Error("Arredo non vettoriale");
      const locali = figura.getAttribute("points")!.split(" ").map(s => s.split(",").map(Number));
      expect(primitiva.punti).toHaveLength(locali.length);
      for (const [j,[x,y]] of locali.entries()) {
        const p = primitiva.punti[j];
        expect(Math.abs(p.x - (centro.x + x * Math.cos(rad) - y * Math.sin(rad)))).toBeLessThan(.08);
        expect(Math.abs(p.y - (centro.y + x * Math.sin(rad) + y * Math.cos(rad)))).toBeLessThan(.08);
      }
    });
    const forme = formeSimbolo(tipo, larghezza, profondita, undefined, modello);
    const base = formeSimbolo(tipo, larghezza, profondita);
    if (modello === "tondo_tessuto") expect(forme).toEqual(base);
    else expect(forme).not.toEqual(base);
    expect(formeSimbolo(tipo, larghezza, profondita, undefined, "modello-precedente")).toEqual(formeSimbolo(tipo, larghezza, profondita));
    const contorno = forme[0].punti;
    expect(Math.max(...contorno.map(p => p.x)) - Math.min(...contorno.map(p => p.x))).toBeCloseTo(larghezza);
    expect(Math.max(...contorno.map(p => p.y)) - Math.min(...contorno.map(p => p.y))).toBeCloseTo(profondita);
    if (tipo === "tappeto") expect(pdf.every(f => f.tipo === "poligono" && !f.riempimento)).toBe(true);
  });

  it("sostituisce esplicitamente il modello di un tavolo salvato e consente il ritorno al generico", () => {
    const base = aPlanimetria(aggiungiElemento(piantaVuota(), {
      tipo: "tavolo", larghezza: 150, profondita: 85, modello: "tavolo-massello",
    }, { x: 65, y: 90 }).pianta);
    const p = daPlanimetria(base);
    const nuovo = aPlanimetria(modificaElemento(p, p.elementi![0].id, { modello: "ovale_rovere" }), base);
    expect(nuovo.livelli[0].fatto.elementi[0].modello).toBe("ovale_rovere");
    const generico = aPlanimetria(modificaElemento(daPlanimetria(nuovo), p.elementi![0].id, { modello: undefined }), nuovo);
    expect(generico.livelli[0].fatto.elementi[0].modello).toBeUndefined();
    expect(base.livelli[0].fatto.elementi[0].modello).toBe("tavolo-massello");
  });
});
