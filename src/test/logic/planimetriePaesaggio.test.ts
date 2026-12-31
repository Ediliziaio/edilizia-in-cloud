import { expect, it } from "vitest";
import { Matrix4 } from "three";
import { readFileSync } from "node:fs";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred";
import { contatti, lucePanorama } from "@/components/planimetrie/tred/paesaggio";
import { sole } from "@/components/planimetrie/tred/aspetto";
import { allestisciVideo } from "@/components/planimetrie/tred/allestisciVideo";

function esempio() {
  const doc = JSON.parse(readFileSync("shared/planimetrie/esempi/bilocale.json", "utf8"));
  const pianta = pianteDaPlanimetria(doc).fatto;
  const scene = pianta.locali.map(l => ({ id:l.id, nome:l.nome, locale:l.id, piano:doc.livelli[0].id, pianta, movimento:"destra" as const }));
  return { doc, pianta, scene };
}

it("attenua il prato al crepuscolo e compensa l'esposizione dagli interni", () => {
  const st = sole(16);
  const giorno = lucePanorama(st, "giorno", true);
  const sera = lucePanorama(st, "sera", true);
  expect(sera.b).toBeGreaterThan(sera.r);
  expect(sera.b).toBeLessThan(giorno.b);
  expect(giorno.r).toBeGreaterThan(lucePanorama(st, "giorno", false).r);
  expect(readFileSync("public/planimetrie/prato.jpg").length).toBeLessThan(512000);
});

it("segue quota, centro e rotazione senza ombra per i mobili sospesi", () => {
  const { pianta } = esempio();
  const base = { id:"a", tipo:"divano", larghezza:200, profondita:80, rotazione:90, centro:{ x:400, y:125 } };
  pianta.elementi = [base, { ...base, id:"b", quotaDaPavimento:60 }];
  const ombre = contatti(pianta, 3)!;
  expect(ombre.count).toBe(1);
  const m = new Matrix4();
  ombre.getMatrixAt(0, m);
  expect(m.elements[2]).toBeCloseTo(2.26);
  expect(m.elements[12]).toBe(4);
  expect(m.elements[13]).toBeCloseTo(3.003, 4);
  expect(m.elements[14]).toBe(1.25);
  expect(ombre.material.depthWrite).toBe(false);
  expect(ombre.geometry.getAttribute("color").getW(0)).toBe(0);
});

it.each(["organico", "contemporaneo"] as const)("cucina %s solo sul video illustrativo", stile => {
  const { doc, pianta, scene } = esempio();
  const cucina = pianta.elementi.find(e => e.tipo.startsWith("cucina"))!;
  const proposta = () => allestisciVideo(doc, scene, stile)[0].pianta.elementi.find(e => e.id === cucina.id);
  expect(proposta()?.modello).toBe(stile === "organico" ? "rovere_nicchie" : "pensili_led");
  expect(cucina.modello).toBeUndefined();
  expect(proposta()?.rotazione).toBe(180);
  const finestra = pianta.aperture.find(a => a.muroId === "m1")!;
  const prima = finestra.posizione;
  finestra.posizione = 400;
  expect(proposta()).toEqual(cucina);
  finestra.posizione = prima;
  cucina.colore = "#fafafa";
  expect(proposta()).toEqual(cucina);
});
