import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { dxfModello, ifcModello, modelloScambio } from "@/lib/planimetrie/scambio3d";

const esempio = () => JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json","utf8")) as Planimetria;
describe("modello per scambio con il tecnico",()=>{
  it("mantiene identità, aperture, superfici e quote anche dopo la rinomina",async()=>{
    const d=esempio();
    d.livelli.push({...structuredClone(d.livelli[0]),id:"primo",quota:310});
    const m=modelloScambio(d,"fatto");
    const a=await ifcModello(m,"p1","Città d'Italia");
    const b=await ifcModello(m,"p1","Nuovo titolo");
    const ids=(s:string)=>Array.from(s.matchAll(/\('([0-3][0-9A-Za-z_$]{21})',/g),x=>x[1]);
    expect(ids(a)).toEqual(ids(b));
    expect(new Set(ids(a)).size).toBe(ids(a).length);
    expect(a.match(/=IFCRELVOIDSELEMENT/g)).toHaveLength(22);
    expect(a.match(/=IFCSPACE\(/g)).toHaveLength(12);
    expect(a.match(/'NetFloorArea'/g)).toHaveLength(12);
    expect(a).toContain("3.100000");
    expect(a).toContain("d''Italia");
    expect(a).not.toContain("$guid");
    const cad=dxfModello(m);
    expect(cad).toContain("P2_MURI");
    expect(cad).toContain("P2_LOCALI");
    expect(cad.match(/\r\n3DFACE\r\n/g)).toHaveLength(432);
  });
  it("blocca vani esterni alla parete e disegni vuoti",()=>{
    const d=esempio();
    d.livelli[0].fatto.aperture[0].offset=1e6;
    expect(()=>modelloScambio(d,"fatto")).toThrow(/aperture/);
    expect(()=>modelloScambio({...d,livelli:[]},"fatto")).toThrow(/vuoto/);
  });
});
