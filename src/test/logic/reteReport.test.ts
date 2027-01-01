import { describe, expect, it } from "vitest";
import { costoRete, giornoRoma, ripetizioni, serieRoma } from "@/lib/reteReport";

describe("report della rete", () => {
  it("conta solo le ripetizioni, al massimo una volta per evento", () => {
    type Visita = Parameters<typeof ripetizioni>[0][number];
    const a: Visita = {device_hash:"a",dedupe_key:"b"};
    const b: Visita = {device_hash:"b",dedupe_key:null};
    const c: Visita = {device_hash:null,dedupe_key:null};
    expect(ripetizioni([a,b,c,c])).toBe(0);
    expect(ripetizioni([a,b,a,{...a, device_hash:null},b])).toBe(3);
  });
  it("attribuisce le visite alla giornata italiana anche al cambio d'ora", () => {
    expect(giornoRoma("2026-03-29T22:30:00Z")).toBe("2026-03-30");
    expect(giornoRoma("2026-12-31T23:30:00Z")).toBe("2027-01-01");
  });
  it("mantiene entrambi gli estremi del periodo ed esclude il traffico esterno", () => {
    const da = new Date("2026-10-24T21:00:00Z");
    const a = new Date("2026-10-25T23:30:00Z");
    const righe = [da,a,new Date(+da-1),new Date(+a+1)].map(d => ({created_at:d.toISOString(),converted:true}));
    expect(serieRoma(da,a,righe).map(r=>r.click)).toEqual([1,0,1]);
    expect(serieRoma(da,a,righe,[]).map(r=>r.conversioni)).toEqual([0,0,0]);
    expect(serieRoma(da,a,righe,[{...righe[1],revenue:49}])[2]).toMatchObject({revenue:49,conversioni:1});
  });
  it("arrotonda ogni piano al centesimo prima della somma", () => {
    expect(costoRete(49.99,25)).toBe(37.49);
    expect(costoRete(49.99,100)).toBe(0);
    expect(costoRete(12.35,0)).toBe(12.35);
  });
});
