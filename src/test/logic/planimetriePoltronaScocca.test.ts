import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POLTRONA_SCOCCA } from "../../../shared/planimetrie/poltronaScocca";
import { modelloArredo, modelloCatalogo3D } from "../../../shared/planimetrie/modelliArredo";
import { formeArredoImportato } from "@/lib/planimetrie/esporta/contorniArrediImportati";

const file = readFileSync("public/planimetrie/modelli/poltrona-scocca.glb");
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
const binary = file.subarray(28 + jsonLength, 28 + jsonLength + gltf.buffers[0].byteLength);
const provenienza = JSON.parse(readFileSync("public/planimetrie/modelli/poltrona-scocca.provenienza.json", "utf8"));
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe("Modern Arm Chair 01 originale nel gestionale", () => {
  it("mantiene identità, fonte, licenza e proporzioni originali per i nuovi inserimenti", () => {
    expect(modelloArredo("poltrona", "poltrona-scocca")).toEqual(POLTRONA_SCOCCA);
    expect(modelloCatalogo3D("poltrona", "poltrona-scocca")).toBe("poltrona-scocca");
    expect(POLTRONA_SCOCCA.schedaModello).toBe("https://polyhaven.com/a/modern_arm_chair_01");
    expect(gltf.asset.extras.licenza).toBe("https://creativecommons.org/publicdomain/zero/1.0/");
    const primitives = gltf.meshes.flatMap((m: { primitives: { attributes: { POSITION: number } }[] }) => m.primitives);
    const dimensions = ["larghezza", "altezza", "profondita"] as const;
    for (let axis = 0; axis < 3; axis++) {
      const positions = primitives.map((p: { attributes: { POSITION: number } }) => gltf.accessors[p.attributes.POSITION]);
      const size = Math.max(...positions.map((p: { max: number[] }) => p.max[axis])) - Math.min(...positions.map((p: { min: number[] }) => p.min[axis]));
      expect(Math.abs(size * 100 - POLTRONA_SCOCCA.misure[dimensions[axis]])).toBeLessThanOrEqual(.05);
    }
  });
  it("conserva la mesh sorgente e le sei mappe PBR senza modifiche nascoste", () => {
    expect(sha(file)).toBe(provenienza.sha256GLB);
    expect(sha(binary)).toBe(provenienza.sha256BufferGeometrico);
    expect(provenienza.bufferOriginaleInvariato).toBe(true);
    expect(provenienza.triangoli).toBe(8916);
    expect(provenienza.mappeLocali).toHaveLength(6);
    for (const map of provenienza.mappeLocali) expect(sha(readFileSync("public/" + map.file))).toBe(map.sha256);
    expect(gltf.materials).toHaveLength(2);
    for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
      const position = gltf.accessors[p.attributes.POSITION], uv = gltf.accessors[p.attributes.TEXCOORD_0];
      expect(uv.count).toBe(position.count);
      expect(gltf.accessors[p.attributes.NORMAL].count).toBe(position.count);
      expect(gltf.accessors[p.indices].count % 3).toBe(0);
    }
  });
  it("mostra la sagoma reale in pianta e una miniatura derivata dal modello nativo", () => {
    const { larghezza, profondita } = POLTRONA_SCOCCA.misure;
    const forme = formeArredoImportato("poltrona", "poltrona-scocca", larghezza, profondita)!;
    expect(forme.length).toBeGreaterThan(1);
    expect(forme[0].punti.length).toBeGreaterThan(20);
    const points = forme.flatMap(f => f.punti);
    expect(Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x))).toBeCloseTo(larghezza);
    expect(Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y))).toBeCloseTo(profondita);
    expect(readFileSync("public/" + POLTRONA_SCOCCA.anteprima).toString("ascii", 8, 12)).toBe("WEBP");
    expect(formeArredoImportato("wc", "poltrona-scocca", larghezza, profondita)).toBeUndefined();
  });
});
