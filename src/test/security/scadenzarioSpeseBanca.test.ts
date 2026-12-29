/** 29/12/2026: le commissioni già prese dalla banca non sono scadenze. Chi resta fuori e chi no. */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20300131220000_scadenzario_senza_spese_banca.sql", "utf8");

it("lascia fuori solo le spese della banca già addebitate", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create schema private;");
    await db.exec(sql.slice(sql.indexOf("create or replace function private.spesa"), sql.indexOf("do $fuori$")));
    const segno = "[BANCA:00000000-0000-4000-8000-000000000001] nota";
    const fuori = async (nota: string | null, categoria: string | null, nome: string, pagato: boolean | null, fornitore: string | null = null) =>
      (await db.query<{ f: boolean }>("select private.spesa_banca_gia_addebitata($1,$2,$3,$4,$5) f", [nota, categoria, nome, pagato, fornitore])).rows[0].f;

    expect(await fuori(segno, "struttura_servizi", "Commissioni su bonifico tramite in", true)).toBe(true);
    expect(await fuori(segno, "spese bancarie", "Canone conto", true)).toBe(true);
    expect(await fuori(segno, null, "COMM. BON. ISTANTANEO", true)).toBe(true);
    // Restano: da pagare, scritte a mano, con un fornitore, di altra natura, nomi che cominciano solo per «comm».
    expect(await fuori(segno, "spese bancarie", "Commissioni", false)).toBe(false);
    expect(await fuori(segno, "spese bancarie", "Commissioni", null)).toBe(false);
    expect(await fuori(null, "provvigioni", "Commissioni agente", true)).toBe(false);
    expect(await fuori(segno, "spese bancarie", "Commissioni", true, "00000000-0000-4000-8000-000000000002")).toBe(false);
    expect(await fuori(segno, "tasse", "F24 novembre", true)).toBe(false);
    expect(await fuori(segno, "consulenze", "Commercialista", true)).toBe(false);
  } finally { await db.close(); }
});

it("corregge insieme la lettura completa, quella per periodo e l'impronta che le lega", () => {
  for (const f of ["public.scadenzario_fonti(uuid)", "private.scadenzario_intervallo(uuid,date,date)", "public.scadenzario_periodo(uuid,date,date)"])
    expect(sql).toContain(`pg_get_functiondef('${f}'`);
});
