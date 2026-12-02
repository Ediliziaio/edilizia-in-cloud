import { describe, expect, it } from "vitest";
import { SILVIO_TOOLS } from "../../../supabase/functions/_shared/silvioTools";
import { DbMinimo } from "../helpers/edgeFinto";

const documento = "10000000-0000-4000-a000-000000000001";

function ambiente(nativa: boolean, pagata = false) {
  const db = new DbMinimo();
  db.tabelle.orders = [{ id: "ordine-1", company_id: "azienda-1", order_code: "QA-001" }];
  db.tabelle.order_installments = [{
    id: "rata-1", order_id: "ordine-1", position: 1, label: "Saldo", type: "balance",
    amount: 100, is_paid: pagata, paid_date: pagata ? "2026-12-01" : null,
    documento_fiscale_id: nativa ? documento : null,
  }];
  return { db, ctx: { supabase: db, companyId: "azienda-1", userId: "utente-1", primaryRole: "company_admin" } };
}

describe("incasso Silvio di una rata collegata a fattura", () => {
  it.each([
    { rata_numero: 1, importo: 75, metodo: "contanti", registra_comunque: true },
    { importo: 100, metodo: "bonifico" },
    { rata_numero: 1 },
  ])("indirizza alla fattura prima di cambiare rata o Prima Nota: %j", async (args) => {
    const { db, ctx } = ambiente(true);
    const risultato = await SILVIO_TOOLS.registra_pagamento_commessa.executor({
      commessa_codice: "QA-001", data_pagamento: "2026-12-02", ...args,
    }, ctx);

    expect(risultato).toMatchObject({ error: expect.stringMatching(/dalla fattura/), link: `/azienda/documenti/${documento}/dettaglio` });
    expect(risultato).toMatchObject({ error: expect.stringContaining(`(/azienda/documenti/${documento}/dettaglio)`) });
    expect(db.scritture).toEqual([]);
    expect(db.tabelle.order_installments[0].is_paid).toBe(false);
    expect(db.tabelle.prima_nota_entries ?? []).toEqual([]);
  });

  it("conserva il diniego di una rata già pagata", async () => {
    const { db, ctx } = ambiente(true, true);
    const risultato = await SILVIO_TOOLS.registra_pagamento_commessa.executor({
      commessa_codice: "QA-001", rata_numero: 1,
    }, ctx);
    expect(risultato).toMatchObject({ error: expect.stringMatching(/GIÀ pagata/) });
    expect(db.scritture).toEqual([]);
  });

  it("mantiene il percorso della rata senza fattura", async () => {
    const { db, ctx } = ambiente(false);
    const risultato = await SILVIO_TOOLS.registra_pagamento_commessa.executor({
      commessa_codice: "QA-001", rata_numero: 1, data_pagamento: "2026-12-02",
    }, ctx);
    expect(risultato).toMatchObject({ prima_nota_id: expect.any(String) });
    expect(db.tabelle.order_installments[0].is_paid).toBe(true);
    expect(db.tabelle.prima_nota_entries).toHaveLength(1);
    expect(db.tabelle.prima_nota_entries[0]).toMatchObject({ amount: 100, order_id: "ordine-1" });
  });
});
