import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ARREDI_PRODUTTORI, CREDITI_PRODUTTORI } from "../../../shared/planimetrie/arrediProduttori";
import { modelloArredo, modelloCatalogo3D } from "../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "@/lib/planimetrie/esporta/simboli";
import { CANALI_PBR, urlMappaPbr } from "@/lib/planimetrie/tred/campioniPbr";
import { esportaGlb } from "@/lib/planimetrie/tred/esporta";
import { costruisciScena } from "@/lib/planimetrie/tred/scena";

const attesi: Record<string, number> = { "muuto-fiber-chair": 8504, "muuto-midst-table": 24584, "kaldewei-oyo-duo": 16779, "bette-air": 4204 };
const leggiGlb = (b: Buffer) => JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));

describe("Modelli originali dei produttori", () => {
  it.each(ARREDI_PRODUTTORI)("$id collega originale, sagoma, misure, anteprima e diritti corretti", scheda => {
    const { id, tipo, misure } = scheda;
    expect(modelloArredo(tipo, id)).toMatchObject({ misure, schedaModello: scheda.schedaModello });
    expect(modelloCatalogo3D(tipo, id)).toBe(id);
    const b = readFileSync(`public/planimetrie/modelli/${id}.glb`), g = leggiGlb(b);
    const p = JSON.parse(readFileSync(`public/planimetrie/modelli/${id}.provenienza.json`, "utf8"));
    expect(createHash("sha256").update(b).digest("hex")).toBe(p.sha256 ?? p.sha256GLB);
    let triangles = 0;
    for (const mesh of g.meshes) for (const part of mesh.primitives) {
      triangles += g.accessors[part.indices].count / 3;
      const position = g.accessors[part.attributes.POSITION];
      expect(position.min.every(Number.isFinite)).toBe(true);
      expect(position.max.every(Number.isFinite)).toBe(true);
      expect(g.accessors[part.attributes.NORMAL].count).toBe(position.count);
    }
    expect(triangles).toBe(attesi[id]);
    expect(readFileSync("public/" + scheda.anteprima).toString("ascii", 8, 12)).toBe("WEBP");
    const points = formeSimbolo(tipo, misure.larghezza, misure.profondita, undefined, id).flatMap(f => f.punti);
    expect(Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x))).toBeCloseTo(misure.larghezza);
    expect(Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y))).toBeCloseTo(misure.profondita);
    expect(CREDITI_PRODUTTORI[id].licenza).toContain("non CC0");
    if (p.license) expect(p.license.isCC0).toBe(false);
    else expect(p.licenza).toContain("non CC0");
    for (const m of g.materials) if (m.extras?.trama) for (const channel of CANALI_PBR) {
      const url = urlMappaPbr(m.extras.trama, channel);
      expect(url).toBeTruthy();
      expect(readFileSync("public/" + url!).length).toBeGreaterThan(50);
    }
  });
  it("il GLB esportato attribuisce il produttore senza applicare CC0 di default", () => {
    const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [] });
    const material = { ...scena.materiali[Object.keys(scena.materiali)[0]], nome: "Produttore", colore: "#ffffff", opacita: 1, ruvidita: .3 };
    const resolved = { ...scena, materiali: { "catalogo:bette-air:originale": material }, mesh: [{ id: "b:originale", nome: "BetteAir", riferimento: "b", genere: "elemento" as const, materiale: "catalogo:bette-air:originale", posizioni: [0, 0, 0, 1, 0, 0, 0, 0, 1], normali: [0, 1, 0, 0, 1, 0, 0, 1, 0], indici: [0, 1, 2], facce: 1 }] };
    const gltf = leggiGlb(Buffer.from(esportaGlb(resolved)));
    expect(gltf.asset.extras.crediti[0]).toMatchObject({ autore: "Bette", licenza: CREDITI_PRODUTTORI["bette-air"].licenza });
    expect(gltf.asset.extras.crediti[0].licenza).not.toContain("publicdomain/zero");
  });
});
