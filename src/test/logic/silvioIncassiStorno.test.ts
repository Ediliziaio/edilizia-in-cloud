// Silvio «quadro incassi» e «lista scadenze» (07/12/2026): fallivano per tutti con
// «Authenticated resource-aware reader required», perché lo storno passava da
// documento_stornato, il cui controllo commerciale guarda tutte le aziende.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20290818210000_silvio_incassi_storno_per_azienda.sql", "utf8");

describe("storno calcolato nell'azienda dello strumento", () => {
  it("conta solo le note di credito della stessa azienda, valide e non nel cestino", () => {
    expect(sql).toMatch(/nc\.company_id = p_company_id/);
    expect(sql).toMatch(/nc\.tipo = 'nota_credito'/);
    expect(sql).toMatch(/NOT IN \('bozza', 'annullata'\)/);
    expect(sql).toMatch(/nc\.deleted_at IS NULL/);
  });
  it("la funzione nuova è chiusa: solo service role", () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.storno_documento_azienda\(uuid, uuid\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.storno_documento_azienda\(uuid, uuid\) TO service_role/);
  });
  it("i due strumenti non chiamano più documento_stornato, e si ferma se il testo è cambiato", () => {
    expect(sql).toMatch(/'public\.documento_stornato\(id\)', 'public\.storno_documento_azienda\(id, p_company_id\)'/);
    expect(sql).toMatch(/'public\.documento_stornato\(d\.id\)', 'public\.storno_documento_azienda\(d\.id, p_company_id\)'/);
    expect(sql.match(/RAISE EXCEPTION/g)?.length).toBe(2);
  });
  it("non richiama funzioni dal nome generato (commercial_*_rpc_<numero>)", () => {
    expect(sql.slice(sql.indexOf("CREATE OR REPLACE"))).not.toMatch(/commercial_[a-z_]*rpc_\d+/);
  });
});
