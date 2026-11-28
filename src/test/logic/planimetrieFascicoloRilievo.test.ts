import { expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { superficiDiConfronto } from "@/lib/planimetrie/fascicoloRilievo";

it("confronta le superfici di ciascun locale mantenendo distinto il dato scritto, compresi i vani rimossi e nuovi", () => {
  const doc = structuredClone(bilocale) as unknown as Planimetria;
  const piano = doc.livelli[0], locale = piano.fatto.locali[0];
  locale.superficieDichiarataMq = 7.5;
  const stanza = { ...locale, contorno: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }] };
  const balcone: typeof stanza = { ...stanza, id: "terrazzo", nome: "Terrazzo", destinazione: "terrazzo" as const, superficieDichiarataMq: undefined };
  const stato = { ...piano.fatto, locali: [stanza, balcone] };
  const righe = superficiDiConfronto(doc, piano, stato);
  expect(righe.find(r => r.id === locale.id)).toMatchObject({ interno: true, scritta: 7.5, disegno: 9, differenza: 1.5 });
  expect(righe.find(r => r.id === balcone.id)).toMatchObject({ interno: false, scritta: undefined, fatto: undefined, disegno: 9, differenza: undefined });
  expect(righe.find(r => r.id === piano.fatto.locali[1].id)).toMatchObject({ disegno: undefined });
});

it("la legenda delle letture precedenti si usa solo quando l'identificativo individua un piano", () => {
  const doc = structuredClone(bilocale) as unknown as Planimetria;
  const piano = doc.livelli[0], id = piano.fatto.locali[0].id;
  doc.letturaDocumento = { avvisiIniziali: [], superficiScritteMq: { [id]: 12.25 } };
  expect(superficiDiConfronto(doc, piano, piano.fatto)[0].scritta).toBe(12.25);
  doc.livelli.push({ ...structuredClone(piano), id: "altro" });
  expect(superficiDiConfronto(doc, piano, piano.fatto)[0].scritta).toBeUndefined();
});
