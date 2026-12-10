import { expect, it } from "vitest";
import { conFinitureSuggeriteCliente } from "./finitureCliente";
import type { LocalePer3D, PiantaPer3D } from "./tipi";

it("propone pavimenti per ambiente e conserva finiture, geometria e giardino del progetto", () => {
  const locale = (id: string, destinazione: string, finiture?: LocalePer3D["finiture"]): LocalePer3D => ({
    id, nome: id, destinazione, contorno: [], altezza: 270, finiture,
  });
  const pianta: PiantaPer3D = { muri: [], aperture: [], elementi: [], locali: [
    locale("letto", "camera", { pareti: "salvia" }), locale("servizio", "bagno"),
    locale("scelto", "camera", { pavimento: "cotto" }), locale("verde", "giardino"),
  ] };
  const prima = structuredClone(pianta);
  const vista = conFinitureSuggeriteCliente(pianta);
  expect(vista.locali[0].finiture).toEqual({ pareti: "salvia", pavimento: "rovere" });
  expect(vista.locali[1].finiture?.pavimento).toBe("travertino");
  expect(vista.locali[2]).toBe(pianta.locali[2]);
  expect(vista.locali[3]).toBe(pianta.locali[3]);
  expect(pianta).toEqual(prima);
});

it("coordina le finiture di presentazione al bagno arredato e rispetta i materiali scelti", () => {
  const bagno: LocalePer3D = { id:"b", nome:"Bagno", destinazione:"bagno", contorno:[], altezza:270 };
  const pianta: PiantaPer3D = { muri:[], aperture:[], locali:[bagno], elementi:[
    { id:"d", tipo:"doccia", localeId:"b", modello:"walk_in", centro:{x:30,y:50}, rotazione:0 },
  ] };
  const vista=conFinitureSuggeriteCliente(pianta);
  expect(vista.locali[0].finiture).toMatchObject({pavimento:"gres_grande",rivestimento:{materiale:"marmo_calacatta"}});
  const proprie: NonNullable<LocalePer3D["finiture"]> = {pavimento:"cotto",pareti:"salvia",rivestimento:null};
  expect(conFinitureSuggeriteCliente({...pianta,locali:[{...bagno,finiture:proprie}]}).locali[0].finiture).toEqual(proprie);
  expect(bagno.finiture).toBeUndefined();
});
