import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import type { DettaglioGuida, VoceArchivio } from "@/lib/guide/archivio";
import { creaRicercaPassaggi, evidenzia, preparaPassaggi } from "@/lib/guide/passaggi";

const legge = (f: string) => JSON.parse(readFileSync(`public/guide/${f}.json`, "utf8"));
const motore = creaRicercaPassaggi();
beforeAll(() => {
  const blocchi = new Map<number, Record<string, DettaglioGuida>>();
  for (const g of legge("indice").guide as VoceArchivio[]) {
    if (!blocchi.has(g.blocco)) blocchi.set(g.blocco, legge(`blocco-${g.blocco}`));
    motore.aggiungi(g, blocchi.get(g.blocco)![g.id]);
  }
}, 120_000);

// Informazioni scritte solo dentro le guide: cercando nei titoli non si trovavano.
it.each([
  ["codice destinatario 0000000", /0000000/],
  ["password minimo caratteri", /8 caratteri/],
  ["il pulsante salva è grigio", /resta inattivo|grigio/],
  ["la foto è troppo grande quanti mega", /50 MB|troppo grande/i],
  ["il cliente vede i costi nel pdf?", /non compaiono nel PDF/],
  ["dove metto il codice cig", /CIG/],
  ["split payment ente pubblico", /split payment/i],
  ["ritenu", /ritenut/i],
])("trova dentro le guide «%s»", (domanda, frase) => {
  expect(motore.cerca(domanda, 3).map(t => `${t.domanda ?? ""} ${t.testo}`).join("\n")).toMatch(frase);
});

it("non inventa risultati e non ripete la stessa frase", () => {
  expect(motore.cerca("xyzzy qwertz")).toEqual([]);
  const testi = motore.cerca("pulsante salva grigio", 8).map(t => t.testo);
  expect(new Set(testi).size).toBe(testi.length);
});

it("evidenzia le parole cercate e accorcia i testi lunghi attorno a loro", () => {
  expect(evidenzia("Premi «Salva» in alto.", "salvare").filter(p => p.trovata).map(p => p.testo)).toEqual(["Salva"]);
  const corto = evidenzia("parola ".repeat(80) + "bonifico " + "coda ".repeat(80), "bonifico");
  expect(corto.some(p => p.trovata && p.testo === "bonifico")).toBe(true);
  expect(corto.map(p => p.testo).join("").length).toBeLessThan(260);
});

it("se un file non si scarica usa gli altri e lo dice", async () => {
  const voci = [{ id: "a", titolo: "Uno", blocco: 0 }, { id: "b", titolo: "Due", blocco: 1 }] as VoceArchivio[];
  const archivio = { guide: voci, dettaglio: async (v: VoceArchivio) => {
    if (v.blocco) throw new Error("rete");
    return { passi: ["Registra il bonifico."], errori: [], faq: [] } as unknown as DettaglioGuida;
  } };
  const m = await preparaPassaggi(archivio as never, voci, () => true);
  expect(m.completo).toBe(false);
  expect(m.cerca("bonifico").map(t => t.voce.id)).toEqual(["a"]);
});
