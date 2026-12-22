import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20290901190000_contabilita_f24_versamenti_per_tributo.sql", "utf8");

describe("F24 caricato dal PDF: la scrittura di pagamento è per codice tributo", () => {
  it("aggiorna entrambe le copie della funzione di generazione", () => {
    expect(sql).toContain("'public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure::oid::text");
    expect(sql).not.toContain("1159044");
    expect(sql).toContain("private.commercial_rls_rpc_' || v_oid || '(uuid,integer,uuid)");
    expect(sql).toContain("private.commercial_raw_rpc_' || v_oid || '(uuid,integer,uuid)");
  });
  it("legge le righe dell'F24 collegate alla scadenza, solo se il saldo coincide con il movimento", () => {
    expect(sql).toContain("v.scadenza_id = r.scadenza_id");
    expect(sql).toContain("abs(v.saldo - abs(r.amount)) < 0.01");
    expect(sql).toContain("round(l.debito - l.credito, 2)");
  });
  it("usa la causale INPS e porta i crediti 1701 e 1704 sul conto delle ritenute", () => {
    expect(sql).toMatch(/l\.sezione = ''inps'' AND coalesce\(l\.causale/);
    expect(sql).toMatch(/l\.codice IN \(''1701'', ''1704''\) THEN ''1001''/);
  });
  it("non cambia nulla se il punto di aggancio non è unico", () => {
    expect(sql).toContain("punto di aggancio non trovato o non unico");
  });
});
