/**
 * Guardia dell'08/12/2026: la scelta del modulo sulla commessa deve essere RILEGGIBILE.
 *
 * Il difetto trovato dal vivo: il browser non legge mai `orders` — `protectedOrderRequests`
 * riscrive ogni GET verso `orders_visibili` —, e quella vista elenca le colonne una per una.
 * Il GRANT sulla tabella (`20290827110000`) non bastava: senza la colonna nella vista
 * PostgREST risponde 42703, e il `catch` del hook lo trasformava in «quello che decide
 * l'azienda». L'ufficio sceglieva, salvava, ricaricava, e la tendina era tornata indietro.
 *
 * Tre cose vanno tenute ferme insieme: la colonna nella vista, il GRANT per colonna sulla
 * vista (là i permessi sono per colonna: una colonna nuova nasce senza SELECT), e il hook che
 * NON inghiotte più il 42703.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrazione = readFileSync("supabase/migrations/20290827130000_orders_visibili_modulo_scelto.sql", "utf8");
const hook = readFileSync("src/hooks/useModuliCantiere.ts", "utf8");

describe("il modulo scelto sulla commessa si rilegge", () => {
  it("la migrazione aggiunge le due colonne alla vista che il browser legge", () => {
    expect(migrazione).toContain("orders_visibili");
    expect(migrazione).toContain("o.modulo_rapportino_id");
    expect(migrazione).toContain("o.modulo_verbale_id");
  });

  it("usa l'alias vero della vista, non `orders.<colonna>` che non compilerebbe", () => {
    // La definizione viva è `FROM (orders o LEFT JOIN LATERAL …)`: con l'alias in mezzo,
    // la forma della migrazione della sigla del protocollo non compila.
    expect(migrazione).not.toMatch(/,\s*orders\.modulo_/);
    expect(migrazione).toMatch(/FROM\\M\\s\*\\\(\?\\s\*\(public\\\.\)\?orders\\s\+o/);
  });

  it("ridà il permesso per colonna, o il 42703 diventerebbe un 42501", () => {
    expect(migrazione).toMatch(/GRANT SELECT \(modulo_rapportino_id, modulo_verbale_id\) ON public\.orders_visibili TO authenticated, service_role/);
  });

  it("fallisce da sé se la colonna o il permesso mancano", () => {
    expect(migrazione).toContain("has_column_privilege('authenticated', 'public.orders_visibili', 'modulo_rapportino_id', 'SELECT')");
    expect(migrazione).toMatch(/RAISE EXCEPTION/);
  });

  it("il hook non inghiotte più il 42703", () => {
    const fn = hook.slice(hook.indexOf("export function useModuloScelto"), hook.indexOf("export function useScegliModulo"));
    expect(fn).toContain("if (error) throw error;");
    expect(fn).not.toMatch(/error\?\.code === "42703"/);
  });
});
