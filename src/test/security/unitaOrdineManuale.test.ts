import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * generale_unita_ordina (20290820100000): il ramo definer scrive su unita_immobiliari, quindi i
 * controlli stanno nella funzione. Questo test li tiene fermi.
 */
const sql = readFileSync("supabase/migrations/20290820100000_unita_ordine_manuale.sql", "utf8");
const corpo = (nome: string) => {
  const inizio = sql.indexOf(`create or replace function ${nome}(`);
  expect(inizio, nome).toBeGreaterThan(-1);
  return sql.slice(inizio, sql.indexOf("$$;", inizio));
};

describe("generale_unita_ordina: diritti", () => {
  it("il ramo definer pretende il permesso di modifica e scrive solo sulle unità della generale", () => {
    const raw = corpo("private.generale_unita_ordina_raw");
    expect(raw).toMatch(/security definer/);
    expect(raw).toMatch(/has_permission_for_company\(auth\.uid\(\), 'can_edit_orders', v_azienda\)/);
    expect(raw).toMatch(/f\.commessa_generale_id = p_generale_id/);
    expect(raw).toMatch(/u\.company_id = v_azienda/);
  });

  it("l'ingresso pubblico non è definer, pretende un utente e rifiuta con le regole commerciali", () => {
    const ingresso = corpo("public.generale_unita_ordina");
    expect(ingresso).not.toMatch(/security definer/);
    expect(ingresso).toMatch(/auth\.uid\(\) is null/);
    expect(ingresso).toMatch(/private\.commercial_rpc_restricted/);
    expect(ingresso).toMatch(/private\.commercial_rpc_assert_legacy/);
    // Non legge orders: una funzione non definer che lo fa finisce fra i lettori scoperti.
    expect(ingresso.slice(ingresso.indexOf("as $$") + 5)).not.toMatch(/\borders\b/i);
  });

  it("niente esecuzione per anon", () => {
    expect(sql).toContain("revoke all on function private.generale_unita_ordina_raw(uuid, uuid[]) from public, anon;");
    expect(sql).toContain("revoke all on function public.generale_unita_ordina(uuid, uuid[]) from public, anon;");
  });
});
