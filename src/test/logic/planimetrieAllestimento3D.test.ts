import { tourAutomatico } from "@/lib/planimetrie/regiaCasa";
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { pianteDaPlanimetria } from "@/lib/planimetrie/tred";
import { allestisciVideo } from "@/components/planimetrie/tred/allestisciVideo";
import { CAMPIONI_PBR, CANALI_PBR, urlMappaPbr } from "@/lib/planimetrie/tred/campioniPbr";

function esempio() {
  const doc = JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json", "utf8"));
  const pianta = pianteDaPlanimetria(doc).fatto;
  const scene = pianta.locali.map(l => ({ id:l.id, nome:l.nome, locale:l.id, piano:doc.livelli[0].id, pianta, movimento:"destra" as const }));
  return { doc, pianta, scene };
}
it.each(["organico","contemporaneo"] as const)("allestimento %s reversibile e senza nuove utenze bagno", stile => {
  const { doc, pianta, scene } = esempio();
  const prima = JSON.stringify([doc, pianta]);
  const proposte = allestisciVideo(doc, [...scene, scene[0]], stile);
  const nuova = proposte[0].pianta;
  expect(proposte.every(p => p.pianta === nuova)).toBe(true);
  expect(nuova.elementi.length).toBeGreaterThan(pianta.elementi.length);
  expect(new Set(nuova.elementi.map(e=>e.id)).size).toBe(nuova.elementi.length);
  expect(nuova.elementi.slice(pianta.elementi.length).some(e=>["wc","lavabo","doccia","vasca","bidet","lavatrice"].includes(e.tipo))).toBe(false);
  for (const e of pianta.elementi) {
    expect(nuova.elementi.find(o=>o.id===e.id)).toMatchObject({ centro:e.centro, rotazione:e.rotazione, tipo:e.tipo });
  }
  expect(JSON.stringify([doc, pianta])).toBe(prima);
  expect(allestisciVideo(doc, scene, "originale")).toBe(scene);
});
it("rispetta il modello scelto dall'utente", () => {
  const { doc, pianta, scene } = esempio();
  const divano = pianta.elementi.find(e=>e.tipo==="divano")!;
  divano.modello = "lino_base_rovere";
  const nuova = allestisciVideo(doc, scene, "contemporaneo")[0].pianta;
  expect(nuova.elementi.find(e=>e.id===divano.id)?.modello).toBe(divano.modello);
});
it.each(["boucle","lino"])("carica le tre mappe locali %s", nome => {
  expect(CAMPIONI_PBR[nome].fonte).toMatch(/^Fabric/);
  for (const c of CANALI_PBR) expect(readFileSync("public/"+urlMappaPbr(nome,c)).length).toBeGreaterThan(10000);
});
it("il tour mantiene le scelte manuali, alterna le panoramiche e rispetta il limite di cinque scene", () => {
  const { scene } = esempio();
  const prima = { ...scene[2], movimento: "zoom" as const };
  const elenco = tourAutomatico(scene, [prima]);
  expect(elenco).toHaveLength(5);
  expect(elenco[0]).toBe(prima);
  expect(new Set(elenco.map(s => s.id)).size).toBe(5);
  expect(elenco[1].movimento).toBe("sinistra");
  expect(elenco[2].movimento).toBe("destra");
});
