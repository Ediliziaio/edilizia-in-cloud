/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BLOCCHI_CAD_LIBERI, bloccoCadLibero } from "../../../shared/planimetrie/blocchiCadLiberi";
import { modelloArredo } from "../../../shared/planimetrie/modelliArredo";
import { formeSimbolo, simboloElemento, TIPI_CON_FORME } from "@/lib/planimetrie/esporta/simboli";

it.each(BLOCCHI_CAD_LIBERI)("porta il blocco $id dal catalogo al disegno tecnico ruotato", blocco => {
  expect(modelloArredo(blocco.tipo, blocco.id)).toBe(blocco);
  expect(bloccoCadLibero("auto", blocco.id)).toBeUndefined();
  expect(TIPI_CON_FORME.has(blocco.tipo)).toBe(true);
  const { larghezza, profondita } = blocco.misure;
  expect(larghezza).toBeCloseTo(blocco.polliciL * 2.54);
  expect(profondita).toBeCloseTo(blocco.polliciP * 2.54);
  const forme = formeSimbolo(blocco.tipo, larghezza, profondita, undefined, blocco.id);
  expect(forme.length).toBe(blocco.segni.length);
  const stampa = simboloElemento({
    id: "1", tipo: blocco.tipo, modello: blocco.id, larghezza, profondita,
    posizione: { x: 120, y: 80 }, rotazione: 90,
  }, "tecnico");
  expect(stampa.length).toBe(forme.length);
  for (const [i, forma] of forme.entries()) {
    const segno = stampa[i];
    if (segno.tipo !== "poligono") throw new Error("Primitiva CAD inattesa");
    expect(segno.layer).toBe("ARREDI");
    for (const [j, p] of forma.punti.entries()) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(larghezza / 2 + 1e-6);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(profondita / 2 + 1e-6);
      expect(segno.punti[j].x).toBeCloseTo(120 - p.y);
      expect(segno.punti[j].y).toBeCloseTo(80 + p.x);
    }
  }
});

it.each(BLOCCHI_CAD_LIBERI)("fornisce SVG metrico e DXF R12 di $id", blocco => {
  const base = "public/planimetrie/blocchi-cad/" + blocco.file;
  const svg = readFileSync(base + ".svg", "utf8");
  const dxf = readFileSync(base + "-mm.dxf", "ascii");
  const radice = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  expect(radice.getAttribute("viewBox")).toBe(`0 0 ${blocco.polliciL} ${blocco.polliciP}`);
  for (const [chiave, pollici] of [["width", blocco.polliciL], ["height", blocco.polliciP]] as const) {
    const misura = radice.getAttribute(chiave)!;
    expect(misura.endsWith("mm")).toBe(true);
    expect(Number.parseFloat(misura)).toBeCloseTo(pollici * 25.4);
  }
  expect(Array.from(radice.children).map(el => el.localName)).toEqual(blocco.segni.map(s => s[0]));
  expect(dxf).toContain("AC1009");
  expect(dxf).toContain("ARREDI_MM");
  expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
  if (blocco.segni.some(s => s[0] === "circle")) expect(dxf).toContain("CIRCLE");
  if (blocco.segni.some(s => s[0] === "rect" && s[5] > 0)) expect(dxf).toContain("ARC");
});
