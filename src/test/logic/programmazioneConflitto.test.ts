/**
 * Il codice del conflitto deve essere lo stesso di qua e di là (29/11/2026).
 *
 * `programmazione_salva` e `programmazione_pubblica` alzano `PT409` quando un
 * altro ha cambiato la giornata; il client cercava `40001`, e il conflitto
 * diventava «Non salvato: controlla la connessione» — senza il pulsante per
 * ricaricare, e con tutti i salvataggi successivi destinati a fallire.
 * Se qualcuno cambia il codice SQL senza cambiare il client, qui si rompe.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { conflittoDiVersione } from "@/hooks/useProgrammazioneGiornata";

const radice = resolve(__dirname, "../../..");
const sql = readFileSync(resolve(radice, "supabase/migrations/20290613150000_programmazione_giornata.sql"), "utf8");

describe("conflitto di versione della programmazione", () => {
  it("ogni codice alzato dalle funzioni della programmazione è riconosciuto dal client", () => {
    const codici = [...sql.matchAll(/errcode\s*=\s*'([^']+)'/g)]
      .map((m) => m[1])
      .filter((c) => c !== "P0002" && c !== "42501" && c !== "22023");
    expect(codici.length).toBeGreaterThan(0);
    for (const c of codici) expect(conflittoDiVersione({ code: c }), `codice SQL ${c}`).toBe(true);
  });

  it("un errore qualunque non viene scambiato per un conflitto", () => {
    for (const c of ["42501", "P0002", "PGRST202", undefined]) {
      expect(conflittoDiVersione({ code: c })).toBe(false);
    }
    expect(conflittoDiVersione(null)).toBe(false);
  });

  it("il conflitto si riconosce solo con `conflittoDiVersione`, non col codice scritto a mano", () => {
    const pagina = readFileSync(resolve(radice, "src/components/programmazione/ProgrammazioneGiornata.tsx"), "utf8");
    expect(pagina).not.toMatch(/code\s*===\s*"(40001|PT409)"/);
    const hook = readFileSync(resolve(radice, "src/hooks/useProgrammazioneGiornata.ts"), "utf8");
    // L'unico confronto letterale ammesso è dentro la funzione stessa.
    expect([...hook.matchAll(/code\s*===\s*"(40001|PT409)"/g)]).toHaveLength(2);
    expect(hook).toMatch(/setSalvataggio\(conflittoDiVersione\(error\)/);
  });

  it("dopo un conflitto si può tenere la propria versione, non solo ricaricare quella dell'altro", () => {
    const pagina = readFileSync(resolve(radice, "src/components/programmazione/ProgrammazioneGiornata.tsx"), "utf8");
    const hook = readFileSync(resolve(radice, "src/hooks/useProgrammazioneGiornata.ts"), "utf8");
    // Riparte dalla versione appena riletta, altrimenti il salvataggio ritorna in conflitto.
    expect(hook).toMatch(/const tieniLaMia = useCallback[\s\S]*refetchQueries\(\{ queryKey: chiaveQ, exact: true \}\)[\s\S]*versione: fresca\?\.versione \?\? 0[\s\S]*erroriSalvataggio\.current\.delete\(chiave\)[\s\S]*daSalvare\.current = g;\s*await salvaOra\(\)/);
    expect(hook).toMatch(/pubblicando, ricarica, tieniLaMia,/);
    expect(pagina).toMatch(/onTieniLaMia=\{\(\) => void dati\.tieniLaMia\(\)/);
    expect(pagina).toContain(">Tieni la mia</button>");
  });
});
