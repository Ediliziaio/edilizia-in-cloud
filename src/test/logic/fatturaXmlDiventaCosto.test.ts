/**
 * Una fattura caricata da XML diventa un costo da sola (22/12/2026). Prima l'importazione salvava la
 * riga e si fermava: segnarla pagata non bastava, perché il saldo conta i pagamenti del costo.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DbFinto } from "../helpers/dbFinto";
import { salvaFatturaRicevuta } from "../../../supabase/functions/_shared/salvaFatturaRicevuta";

const letta = {
  cedente_piva: "01234567890", cedente_cf: null, cedente_ragione_sociale: "Edil Forniture", cedente_paese: "IT",
  cedente_indirizzo: null, cedente_cap: null, cedente_comune: null, cedente_provincia: null,
  tipo_documento: "TD01", numero_fattura: "42", data_fattura: "2026-12-20",
  imponibile_totale: 100, iva_totale: 22, totale_documento: 122, righe: [], riepilogo_iva: [],
  sdi_id_trasmissione: null, sdi_progressivo: null, fatture_nel_file: 1, note_import: null,
} as never;
const xml = "<FatturaElettronica><FatturaElettronicaBody/></FatturaElettronica>";
const costi = (db: DbFinto) => db.chiamateRpc.filter((c) => c.nome === "fattura_xml_diventa_costo");

describe("fattura da XML → costo", () => {
  it("la fattura nuova chiede di diventare un costo, col suo id", async () => {
    const db = new DbFinto({ fatture_ricevute: [] });
    const esito = await salvaFatturaRicevuta(db.client, { companyId: "c1", xml, letta });
    expect(esito.errore).toBeUndefined();
    expect(costi(db).map((c) => c.args)).toEqual([{ p_fattura: esito.id }]);
  });

  it("il doppione già completo non registra un secondo costo", async () => {
    const db = new DbFinto({ fatture_ricevute: [] });
    await salvaFatturaRicevuta(db.client, { companyId: "c1", xml, letta });
    const seconda = await salvaFatturaRicevuta(db.client, { companyId: "c1", xml, letta });
    expect(seconda.doppione).toBe(true);
    expect(costi(db)).toHaveLength(1);
  });

  it("se il costo non si registra, la fattura resta salvata", async () => {
    const avviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const db = new DbFinto({ fatture_ricevute: [] });
    const base = db.client;
    const client = {
      ...base,
      rpc: async (nome: string, args: Record<string, unknown>) => {
        if (nome === "fattura_xml_diventa_costo") throw new Error("database occupato");
        return base.rpc(nome, args);
      },
    };
    const esito = await salvaFatturaRicevuta(client, { companyId: "c1", xml, letta });
    expect(esito.errore).toBeUndefined();
    expect(esito.id).toBeTruthy();
    expect(db.tabelle.fatture_ricevute).toHaveLength(1);
    avviso.mockRestore();
  });

  it("la funzione del database: chiusa a tutti tranne il servizio, e non crea doppioni", () => {
    const sql = readFileSync("supabase/migrations/20291228190000_fattura_xml_diventa_costo.sql", "utf8");
    expect(sql).toMatch(/revoke all on function public\.fattura_xml_diventa_costo\(uuid\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.fattura_xml_diventa_costo\(uuid\) to service_role/);
    expect(sql).toContain("e_nota_credito_ricevuta(f.tipo_documento)");
    expect(sql).toContain("not exists (select 1 from public.fatture_ricevute x where x.company_cost_id = c.id)");
  });

  it("ritrova la copia interna: il suo numero cambia in un database ricostruito", () => {
    const sql = readFileSync("supabase/migrations/20291228190000_fattura_xml_diventa_costo.sql", "utf8");
    expect(sql).toContain("replace(v_corpo, 'private.commercial_raw_rpc_578032('");
    expect(sql).toMatch(/and p\.prosecdef/);
  });
});
