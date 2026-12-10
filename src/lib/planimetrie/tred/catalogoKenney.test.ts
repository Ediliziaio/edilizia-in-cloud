import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { ARREDI_KENNEY } from "../../../../shared/planimetrie/arrediKenney";
import { modelloCatalogo3D } from "../../../../shared/planimetrie/modelliArredo";
import { vociCatalogoArredi } from "../../../components/planimetrie/editor/catalogo";
import { formeKenney } from "../esporta/simboliKenney";

const varianti = vociCatalogoArredi("kenney", true);

it.each(ARREDI_KENNEY)("$nome è ricercabile, con modello locale e simbolo in scala", (scheda) => {
  const { id, tipo, misure } = scheda;
  expect(varianti.find(v => v.tipo === tipo && v.modello === id)).toMatchObject(misure);
  expect(modelloCatalogo3D(tipo, id)).toBe(id);
  expect(modelloCatalogo3D("auto", id)).toBeUndefined();
  const glb = readFileSync(resolve("public/planimetrie/modelli", id + ".glb"));
  expect(glb.toString("ascii", 0, 4)).toBe("glTF");
  expect(glb.readUInt32LE(8)).toBe(glb.length);
  const anteprima = readFileSync(resolve("public", scheda.anteprima));
  expect(anteprima.toString("ascii", 8, 12)).toBe("WEBP");
  const forme = formeKenney(tipo, id, misure.larghezza, misure.profondita);
  expect(forme?.length).toBeGreaterThan(0);
  for (const { punti } of forme!) {
    expect(punti.length).toBeGreaterThanOrEqual(3);
    expect(punti.every(p => Math.abs(p.x) <= misure.larghezza / 2 && Math.abs(p.y) <= misure.profondita / 2)).toBe(true);
  }
});
