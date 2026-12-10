import { describe, expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { contenutoFascicolo } from "@/lib/planimetrie/fascicoloModello";
import { tagliPerFascicolo } from "@/lib/planimetrie/tagliFascicolo";
import { disegniDellaTavola, pianiProspetto } from "@/lib/planimetrie/prospetti";
function scenario() {
  const doc = structuredClone(bilocale) as unknown as Planimetria, terra = doc.livelli[0];
  terra.fatto.sezioniProgetto = [];
  const primo = structuredClone(terra); primo.id = "primo"; primo.nome = "Piano primo"; primo.quota = 300;
  primo.fatto.sezioniProgetto = [{ id: "aa", nome: "A-A", taglio: { asse: "orizzontale", valore: 250 } }];
  terra.proposte = [{ ...structuredClone(terra.fatto), id: "A", nome: "Variante A", sezioniProgetto: [{ id: "aa", nome: "Taglio PT A", taglio: { asse: "verticale", valore: 200 } }] }];
  primo.proposte = [{ ...structuredClone(primo.fatto), id: "A", nome: "Variante A", sezioniProgetto: [{ id: "aa", nome: "Taglio P1 A", taglio: { asse: "verticale", valore: 300 } }] }, { ...structuredClone(primo.fatto), id: "B", nome: "Variante B", sezioniProgetto: [{ id: "bb", nome: "Estraneo B", taglio: { asse: "verticale", valore: 500 } }] }];
  doc.livelli.push(primo);
  return doc;
}
describe("sezioni di tutti i piani nel fascicolo", () => {
  it("include il taglio del piano primo anche se il piano terra ha scelto nessuna sezione", () => {
    const d = scenario(), piani = contenutoFascicolo(d, 1, "fatto", []), tagli = tagliPerFascicolo(piani)!;
    expect(tagli).toHaveLength(1); expect(tagli[0]).toMatchObject({ id: "primo:aa", nome: "A-A · Piano primo", taglio: { asse: "orizzontale", valore: 250 } });
    const tavole = disegniDellaTavola(piani[0].stato, undefined, pianiProspetto(d, "fatto"), { tagli });
    expect(tavole.filter(t => t.titolo.startsWith("Sezione")).map(t => t.titolo)).toEqual(["Sezione A-A · Piano primo"]);
  });
  it("raccoglie i tagli di tutti i piani della sola variante richiesta con ID distinti", () => {
    const d = scenario(), piani = contenutoFascicolo(d, 1, "progetto:A", []), tagli = tagliPerFascicolo(piani)!;
    expect(tagli.map(t => t.id)).toEqual(["pt:aa", "primo:aa"]);
    expect(tagli.map(t => t.nome)).toEqual(["Taglio PT A · Piano terra", "Taglio P1 A · Piano primo"]);
    expect(JSON.stringify(tagli)).not.toContain("Estraneo B");
    tagli[0].taglio = { asse: "verticale", valore: 999 };
    expect(d.livelli[0].proposte[0].sezioniProgetto![0].taglio).toEqual({ asse: "verticale", valore: 200 });
  });
  it("distingue la rinuncia esplicita al taglio dal fallback dei documenti precedenti", () => {
    expect(tagliPerFascicolo([{ livello: { id: "pt", nome: "Terra" }, stato: {} }])).toBeUndefined();
    expect(tagliPerFascicolo([{ livello: { id: "pt", nome: "Terra" }, stato: { sezioniProgetto: [] } }, { livello: { id: "p1", nome: "Primo" }, stato: {} }])).toEqual([]);
  });
});
