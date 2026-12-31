import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { superficieStanza } from "@/components/planimetrie/tred/schedaStanza";
import { finestraPerLuce } from "@/components/planimetrie/tred/aspetto";
import { pianteDaPlanimetria, vistaInternaArredata } from "@/lib/planimetrie/tred";

const pianta = pianteDaPlanimetria(JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json", "utf8"))).fatto;
describe("Presentazione del trilocale", () => {
  it("ricava i metri quadrati dal perimetro reale, senza inventare misure nei passaggi", () => {
    expect(superficieStanza(pianta, "soggiorno")).toBeCloseTo(23.5, 1);
    expect(superficieStanza(pianta, "camera")).toBeCloseTo(15.6025, 4);
    expect(superficieStanza(pianta, "scala")).toBeUndefined();
    expect(superficieStanza(undefined)).toBeUndefined();
  });
  it("orienta il pannello luminoso secondo il vano e sposta la luce al piano giusto", () => {
    const a = finestraPerLuce(pianta, "soggiorno", "fatto")!;
    const b = finestraPerLuce(pianta, "soggiorno", "fatto", 3)!;
    expect(a.larghezza).toBeGreaterThan(1);
    expect(a.altezza).toBeGreaterThan(1);
    expect(Math.hypot(...a.fuori)).toBeCloseTo(1);
    expect(b.centro[1] - a.centro[1]).toBeCloseTo(3);
    expect(finestraPerLuce({...pianta, aperture: []}, "soggiorno", "fatto")).toBeUndefined();
  });
  it.each(["soggiorno","camera"])("evita di riprendere da dietro gli arredi di %s", id => {
    const e = pianta.elementi.find(e => e.localeId === id)!;
    const verticale = vistaInternaArredata(pianta, id, { panoramica: true, verticale: true, aspetto: 9/16, fov: 82 });
    expect(verticale.posizione[2]).toBeGreaterThan(e.centro.y / 100);
    const c = vistaInternaArredata(pianta, id, { panoramica: true, aspetto: 16/9 });
    expect(c.posizione[2]).toBeGreaterThan(e.centro.y / 100);
    expect(c.posizione[1]).toBeCloseTo(1.48);
    const dettaglio = { arredoId: e.id };
    expect(vistaInternaArredata(pianta, id, {...dettaglio, panoramica:true})).toEqual(vistaInternaArredata(pianta, id, dettaglio));
  });
});
