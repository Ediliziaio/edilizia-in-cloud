import { expect, it } from "vitest";
import { ACCESSORI_PARETE } from "../../../../shared/planimetrie/accessoriParete";
import { CATALOGO_ARREDI_3D, vociCatalogoArredi } from "@/components/planimetrie/editor/catalogo";
import { tipoElemento } from "../esporta/adattatore";
import { formeSimbolo } from "../esporta/simboli";
import { CostruttoreMesh } from "./costruttore";
import { costruisciElemento } from "./elementi";
import { percorsiDaElementi } from "../../../../shared/planimetrie/impianti";

it.each(ACCESSORI_PARETE)("sceglie $nome e ne esporta ingombro, quota e materiali dopo la rotazione", a => {
  expect(vociCatalogoArredi(a.nome, false)).toContainEqual(a);
  expect(CATALOGO_ARREDI_3D).toContainEqual(a);
  expect(tipoElemento(a.tipo)).toEqual(a.tipo);
  const forme = formeSimbolo(a.tipo, a.larghezza, a.profondita);
  expect(forme.length).toBeGreaterThanOrEqual(3);
  expect(forme.flatMap(f => f.punti).every(p => Math.abs(p.x) <= a.larghezza/2+.001 && Math.abs(p.y) <= a.profondita/2+.001)).toBe(true);
  const mesh = new Map<string, CostruttoreMesh>();
  const centro = { x: 2.13, z: -.81 }, r = Math.PI * .34;
  costruisciElemento(a.tipo, centro, r, {}, mat => {
    if (!mesh.has(mat)) mesh.set(mat, new CostruttoreMesh());
    return mesh.get(mat)!;
  });
  const y: number[] = [];
  for (const m of mesh.values()) {
    expect(m.normali.every(Number.isFinite)).toBe(true);
    expect(m.indici.length).toBeGreaterThan(0);
    for (let i=0; i<m.posizioni.length; i+=3) {
      const x=m.posizioni[i]-centro.x, z=m.posizioni[i+2]-centro.z;
      y.push(m.posizioni[i+1]);
      expect(Math.abs(x*Math.cos(r)+z*Math.sin(r))).toBeLessThanOrEqual(a.larghezza/200+.00001);
      expect(Math.abs(-x*Math.sin(r)+z*Math.cos(r))).toBeLessThanOrEqual(a.profondita/200+.00001);
    }
  }
  expect(Math.min(...y)).toBeGreaterThan(.45);
  expect(Math.max(...y)).toBeLessThanOrEqual(a.altezza/100+.00001);
});

it("collega la cappa selezionata evitando un secondo circuito implicito in cucina", () => {
  const punti = ["quadro_elettrico","cucina","cappa"].map((tipo, i) => ({id:tipo,tipo,posizione:{x:70+i*15,y:60}}));
  const contorno = [{x:0,y:0},{x:500,y:0},{x:500,y:500},{x:0,y:500}];
  const linee = percorsiDaElementi(punti,[{contorno}]).percorsi.filter(p=>p.circuito==="cappa");
  expect(linee).toHaveLength(1);
  expect(linee[0]).toMatchObject({daId:"quadro_elettrico",aId:"cappa"});
});
