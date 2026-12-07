import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * costo_previsto_commesse (20290817100000): il ramo veloce legge le tabelle da definer, quindi i
 * diritti li controlla la funzione. Questo test tiene fermi i controlli: una riscrittura che li
 * perde darebbe i costi previsti a chi non ha il permesso, senza che nessuno se ne accorga.
 */
const sql = readFileSync("supabase/migrations/20290817100000_costo_previsto_commesse.sql", "utf8");
const corpo = (nome: string) => {
  const inizio = sql.indexOf(`function ${nome}(`);
  expect(inizio, nome).toBeGreaterThan(-1);
  return sql.slice(inizio, sql.indexOf("$$;", inizio));
};

describe("costo_previsto_commesse: diritti", () => {
  it("il ramo definer filtra per commessa visibile e diritto sui costi", () => {
    const raw = corpo("private.costo_previsto_commesse_raw");
    expect(raw).toMatch(/security definer/);
    expect(raw).toMatch(/private\.office_visible_order\(o\.id\)/);
    expect(raw).toMatch(/\(r\.rights->>'costs'\)::boolean/);
  });

  it("il ramo invoker legge le voci dalla vista che nasconde i costi", () => {
    const rls = corpo("private.costo_previsto_commesse_rls");
    expect(rls).not.toMatch(/security definer/);
    expect(rls).toMatch(/order_work_phase_voci_visibili/);
    expect(rls).toMatch(/\(r\.rights->>'costs'\)::boolean/);
  });

  it("l'ingresso pubblico pretende un utente e passa dal guardiano commerciale", () => {
    const ingresso = corpo("public.costo_previsto_commesse");
    expect(ingresso).not.toMatch(/security definer/);
    expect(ingresso).toMatch(/auth\.uid\(\) is null/);
    expect(ingresso).toMatch(/private\.commercial_rpc_restricted/);
    expect(ingresso).toMatch(/private\.commercial_rpc_assert_legacy/);
  });

  it("nessuna delle tre è eseguibile da anon", () => {
    for (const nome of ["private.costo_previsto_commesse_raw", "private.costo_previsto_commesse_rls", "public.costo_previsto_commesse"]) {
      expect(sql).toContain(`revoke all on function ${nome}(uuid[]) from public, anon;`);
    }
  });
});
