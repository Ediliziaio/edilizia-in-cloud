import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * In `.or()` una virgola o una parentesi separano le condizioni: «Rossi, (srl)» scritto in una ricerca che mette il
 * testo così com'è fa rispondere 400 al server, e chi cerca vede un elenco vuoto. Il testo passa da
 * `filtriRicercaParole`, `filtriRicercaContatti`, `ricercaCommesse` o `termineDiRicerca`.
 */
const GREZZO = /ilike\.[%*]?\$\{\s*(?:\w+\??\.\w+(?:\.\w+)*|search|searchQuery|debouncedSearch|testo|query|value|input|ricerca\.trim\(\))\s*\}/;
// Già ripuliti poco sopra, nella stessa funzione.
const VERIFICATI = new Set(["src/lib/treasury.ts", "src/lib/fatturazione/salvataggioFattura.ts"]);

function* sorgenti(cartella: string): Generator<string> {
  for (const voce of readdirSync(cartella, { withFileTypes: true })) {
    const percorso = join(cartella, voce.name);
    if (voce.isDirectory()) { if (voce.name !== "test") yield* sorgenti(percorso); }
    else if (/\.tsx?$/.test(voce.name)) yield percorso;
  }
}

it("nessuna ricerca mette il testo scritto dall'utente così com'è dentro .or()", () => {
  const trovate = [...sorgenti("src")].filter((f) => !VERIFICATI.has(f)).flatMap((f) =>
    readFileSync(f, "utf8").split("\n").flatMap((riga, i) => (GREZZO.test(riga) ? [`${f}:${i + 1}`] : [])));
  expect(trovate).toEqual([]);
}, 60_000);

it("il controllo riconosce il difetto che cerca", () => {
  expect(GREZZO.test("`nome.ilike.%${filtri.search}%`")).toBe(true);
  expect(GREZZO.test("`nome.ilike.%${parola}%`")).toBe(false);
});
