import { describe, expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import { controllaPlanimetria } from "../../../shared/planimetrie/controllo.ts";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { vociDelDisegno } from "@/lib/planimetrie/daSistemare";

const pianta = () => structuredClone(bilocale) as unknown as Planimetria;
const voci = (d: Planimetria) => vociDelDisegno(d, "fatto", controllaPlanimetria(d));

describe("cosa manca o non torna nel disegno", () => {
  it("una pianta in ordine non segnala niente", () => {
    expect(voci(pianta())).toEqual([]);
  });

  it("una porta senza la sua parete è un errore e porta alla porta", () => {
    const d = pianta();
    const porta = d.livelli[0].fatto.aperture[0];
    porta.muroId = "parete-che-non-c-e";
    const v = voci(d).find((x) => x.oggetto?.id === porta.id);
    expect(v?.gravita).toBe("errore");
    expect(v?.oggetto?.tipo).toBe("apertura");
  });

  it("tolto un tramezzo dice fra quali stanze manca la parete e non tocca il documento", () => {
    const d = pianta();
    const stato = d.livelli[0].fatto;
    const trovato = stato.muri.some((m) => {
      const prova = pianta();
      const s = prova.livelli[0].fatto;
      s.muri = s.muri.filter((x) => x.id !== m.id);
      s.aperture = s.aperture.filter((a) => a.muroId !== m.id);
      const prima = JSON.stringify(prova);
      const v = voci(prova).find((x) => x.testo.startsWith("Fra {stanze}"));
      expect(JSON.stringify(prova)).toBe(prima);
      return !!v?.parti?.stanze.includes(", ") && v.oggetto?.tipo === "locale";
    });
    expect(trovato).toBe(true);
  });
});
