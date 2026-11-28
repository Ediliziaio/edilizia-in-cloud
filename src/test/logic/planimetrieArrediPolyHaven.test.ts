import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARREDI_POLY_HAVEN, CREDITI_POLY_HAVEN } from "../../../shared/planimetrie/arrediPolyHaven";
import { modelloArredo } from "../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "@/lib/planimetrie/esporta/simboli";
import { CANALI_PBR, urlMappaPbr } from "@/lib/planimetrie/tred/campioniPbr";

describe("Arredi Poly Haven nel catalogo", () => {
  it.each(ARREDI_POLY_HAVEN)("$id collega sagoma quotata, anteprima, modello e mappe originali", (scheda) => {
    const { id, tipo, misure } = scheda;
    const crediti = CREDITI_POLY_HAVEN[id];
    expect(modelloArredo(tipo, id)).toMatchObject({ misure, schedaModello: crediti.fonte });
    const anteprima = readFileSync(join("public", scheda.anteprima));
    expect(anteprima.toString("ascii", 8, 12)).toBe("WEBP");
    const forme = formeSimbolo(tipo, misure.larghezza, misure.profondita, undefined, id);
    const punti = forme.flatMap(f => f.punti);
    const x = punti.map(p => p.x), y = punti.map(p => p.y);
    expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(misure.larghezza);
    expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(misure.profondita);
    const file = readFileSync(join("public/planimetrie/modelli", id + ".glb"));
    const gltf = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
    expect(gltf.materials).toHaveLength(crediti.parti);
    for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
      // Le tessiture sono esterne al GLB. Le UV devono mantenere le coordinate
      // dell'atlante anche quando il compressore quantizza posizioni e normali.
      const uv = gltf.accessors[p.attributes.TEXCOORD_0];
      expect(uv).toMatchObject({ componentType: 5126, type: "VEC2" });
      expect(uv.count).toBe(gltf.accessors[p.attributes.POSITION].count);
    }
    for (const mat of gltf.materials) for (const canale of CANALI_PBR) {
      const url = urlMappaPbr(mat.extras.trama, canale);
      expect(url).toBeTruthy();
      const mappa = readFileSync(join("public", url!));
      expect(mappa.length).toBeGreaterThan(100);
    }
  });
});
