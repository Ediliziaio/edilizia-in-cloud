import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { ARREDI_KHRONOS, CREDITI_KHRONOS } from "../../../../shared/planimetrie/arrediKhronos";
import { vociCatalogoArredi } from "../../../components/planimetrie/editor/catalogo";
import { esportaGlb } from "./esporta";
import { scenaConModelliDettagliati } from "./modelliDettagliati";
import { costruisciScena } from "./scena";

afterEach(() => vi.restoreAllMocks());

it.each(ARREDI_KHRONOS)("$nome mantiene tessuto, proporzioni e attribuzione passando dal selettore al GLB", async scheda => {
  const { id, tipo, misure } = scheda;
  expect(vociCatalogoArredi("velluto", true).find(v => v.modello === id)).toMatchObject(misure);
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader, url) {
    const file = readFileSync(resolve("public", url.replace(/^\//, "")));
    return this.parseAsync(Uint8Array.from(file).buffer, "");
  });
  const scena = await scenaConModelliDettagliati(costruisciScena({
    muri: [], aperture: [], locali: [],
    elementi: [{ id: "imbottito", tipo, modello: id, centro: { x: 0, y: 0 }, rotazione: 0, ...misure }],
  }));
  expect(scena.avvisi).not.toContainEqual(expect.stringMatching(/non disponibile/));
  const parti = scena.mesh.filter(m => m.riferimento === "imbottito");
  for (const [asse, attesa] of [misure.larghezza, misure.altezza, misure.profondita].entries()) {
    let min = Infinity, max = -Infinity;
    for (const parte of parti) {
      for (let i = asse; i < parte.posizioni.length; i += 3) {
        min = Math.min(min, parte.posizioni[i]);
        max = Math.max(max, parte.posizioni[i]);
      }
    }
    expect((max - min) * 100).toBeCloseTo(attesa, 1);
  }
  expect(Object.values(scena.materiali).some(m => m.velluto)).toBe(true);
  const glb = Buffer.from(esportaGlb(scena));
  const documento = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  expect(documento.extensionsUsed).toContain("KHR_materials_sheen");
  if (tipo === "divano") expect(documento.extensionsUsed).toContain("KHR_materials_specular");
  expect(documento.asset.extras.crediti).toContainEqual(expect.objectContaining({ licenza: CREDITI_KHRONOS[id].licenza }));
});
