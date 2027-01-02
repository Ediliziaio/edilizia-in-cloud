import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("pubblica ogni risposta breve nella guida e nella sua anteprima di ricerca", () => {
  const righe = readFileSync("scripts/guide/risposteBrevi.txt", "utf8").trim().split(/\r?\n/);
  const risposte = new Map(righe.map(riga => {
    const spazio = riga.indexOf(" ");
    return [riga.slice(0, spazio), riga.slice(spazio + 1)] as const;
  }));
  expect(risposte.size).toBe(righe.length);
  expect(new Set(risposte.values()).size).toBe(righe.length);
  const { guide }: { guide: { id: string; blocco: number; testo: string }[] } =
    JSON.parse(readFileSync("public/guide/indice.json", "utf8"));
  const blocchi = new Map<number, Record<string, { risposta: string; passi: string[] }>>();
  for (const { id, blocco, testo } of guide) {
    if (!blocchi.has(blocco)) {
      blocchi.set(blocco, JSON.parse(readFileSync(`public/guide/blocco-${blocco}.json`, "utf8")));
    }
    const { risposta, passi } = blocchi.get(blocco)![id];
    expect(risposta, id).toMatch(/\S/);
    if (!risposte.has(id)) continue;
    expect(risposta, id).toBe(risposte.get(id));
    expect(risposta, id).not.toMatch(/@\d|«»/);
    expect(testo, id).toBe([risposta, ...passi].join(" ").slice(0, 500));
    risposte.delete(id);
  }
  expect([...risposte.keys()]).toEqual([]);
});
