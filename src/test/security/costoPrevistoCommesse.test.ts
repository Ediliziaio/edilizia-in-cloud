import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * costo_previsto_commesse (20290817100000): il ramo veloce legge le tabelle da definer, quindi i
 * diritti li controlla la funzione. Questo test tiene fermi i controlli: una riscrittura che li
 * perde darebbe i costi previsti a chi non ha il permesso, senza che nessuno se ne accorga.
 */
// Il ramo rls in vigore è quello della correzione 20290817110000: si leggono i file in ordine e
// vale l'ultima definizione, come nel database.
const sql = [
  "supabase/migrations/20290817100000_costo_previsto_commesse.sql",
  "supabase/migrations/20290817110000_costo_previsto_commesse_ramo_rls_senza_orders.sql",
].map((f) => readFileSync(f, "utf8")).join("\n");
const corpo = (nome: string) => {
  const inizio = sql.lastIndexOf(`create or replace function ${nome}(`);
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
    expect(rls).toMatch(/private\.office_visible_order\(x\.id\)/);
    expect(rls).toMatch(/\(r\.rights->>'costs'\)::boolean/);
  });

  it("il ramo invoker non legge orders (07/12/2026)", () => {
    // Una funzione non definer che legge orders e nomina una sua colonna protetta finisce in
    // private.commessa_importi_lettori_scoperti, e il guardiano zz_commessa_importi_guardia
    // rifiuta l'attivazione delle regole commerciali: CI rossa, pubblicazione di main ferma.
    const testo = corpo("private.costo_previsto_commesse_rls");
    const sqlDelCorpo = testo.slice(testo.indexOf("as $$") + 5);
    expect(sqlDelCorpo).not.toMatch(/\borders\b/i);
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
