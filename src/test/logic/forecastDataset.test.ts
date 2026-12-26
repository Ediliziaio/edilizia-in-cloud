import { describe, expect, it, vi } from "vitest";
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "company" } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  FORECAST_PAGE_SIZE,
  loadForecastDataset,
  readForecastPages,
} from "@/hooks/useForecastLedger";
import { fontiNonLette, letturaCompleta } from "@/lib/finance/caricaPrevisionale";

type PageQuery = ReturnType<Parameters<typeof readForecastPages>[0]>;
type Client = NonNullable<Parameters<typeof loadForecastDataset>[2]>;
function fakeClient(
  tables: Record<string, unknown[]>,
  failures: string[] = [],
  pn: unknown = { saldo: 1234.56, entry_count: 3 },
) {
  const filters: { table: string; column: string; value: unknown }[] = [];
  const client = {
    from(table: string) {
      const chain = {
        select: () => chain,
        order: () => chain,
        neq: () => chain,
        is: () => chain,
        not: () => chain,
        gte: () => chain,
        lte: () => chain,
        or(value: string, options?: { referencedTable?: string }) {
          filters.push({ table, column: `or:${options?.referencedTable ?? ""}`, value });
          return chain;
        },
        in: () => chain,
        like: () => chain,
        eq(column: string, value: unknown) {
          filters.push({ table, column, value });
          return chain;
        },
        range(from: number, to: number) {
          return Promise.resolve({
            data: failures.includes(table)
              ? null
              : (tables[table] ?? []).slice(from, to + 1),
            error: failures.includes(table) ? { message: "Read failed" } : null,
          });
        },
      };
      return chain;
    },
    // Il saldo della Prima Nota è un aggregato; le altre RPC restituiscono righe a pagine.
    rpc: vi.fn((name: string, args: Record<string, string>) => {
      if (name === "previsionale_letture_uniche") {
        return Promise.resolve({ data: tables["blocco_" + args.p_fonte] ?? null,
          error: failures.includes(args.p_fonte) ? { message: "Read failed", code: "42501" } : null });
      }
      if (name !== "get_prima_nota_saldo")
        filters.push({
          table: name,
          column: "p_company_id",
          value: args.p_company_id,
        });
      return name === "get_prima_nota_saldo"
        ? Promise.resolve({
            data: pn,
            error: failures.includes("rpc")
              ? { message: "Aggregate failed" }
              : null,
          })
        : client.from(name);
    }),
  };
  return { client: client as unknown as Client, filters };
}
describe("forecast sources", () => {
  it("riusa mutui e blocchi completi senza rileggere le stesse pagine", async () => {
    const mutuo = { id: "m", is_active: false };
    const { client, filters } = fakeClient({
      blocco_items: [], blocco_installments: [], blocco_incassiRate: [],
      rate_fornitori: [{ id: "r", stato: "aperta", importo: 5 }],
      blocco_residui: Array.from({ length: 1041 }, (_, i) => ({ id: i === 1040 ? "r" : String(i), residuo: 5 })),
      cg_loans: [mutuo],
    });
    const data = await loadForecastDataset("company", "2026-12-15", client);
    expect(data.loans).toEqual([mutuo]);
    expect(data.issues).not.toContain("Residui fornitori da verificare");
    for (const p_fonte of ["items", "installments", "incassiRate", "residui"]) {
      expect(client.rpc).toHaveBeenCalledWith("previsionale_letture_uniche", { p_company_id: "company", p_fonte });
    }
    expect(filters.some(f => ["order_items", "previsionale_rate_commesse", "cruscotto_rate_incassi", "scadenzario_rate_fornitori"].includes(f.table))).toBe(false);
  });
  it("segnala il permesso negato senza riprovare la stessa fonte", async () => {
    const { client, filters } = fakeClient({}, ["items"]);
    const data = await loadForecastDataset("company", "2026-12-15", client);
    expect(data.issues).toContain("Pagamenti fornitori");
    expect(filters.some(f => f.table === "order_items")).toBe(false);
  });

  // A chi non ha «Importi di vendita» il database manda le rate con l'importo vuoto: contarle zero direbbe che non c'è niente da incassare.
  it.each([
    ["Rate da incassare", { cruscotto_rate_da_incassare: [{ id: "r", order_id: "o", expected_date: "2026-12-20", amount: null }] }],
    ["Incassi delle rate", { blocco_incassiRate: [{ id: "i", order_id: "o", data: "2026-12-01", importo: null }] }],
    ["Rate delle commesse", { blocco_installments: [{ id: "r", order_id: "o", amount: 1200, is_paid: false }, { id: "s", order_id: "o", amount: null, is_paid: false }] }],
  ])("%s senza importo: la fonte risulta nascosta, non a zero e non da rileggere", async (fonte, tabelle) => {
    const { client } = fakeClient({ blocco_items: [], blocco_installments: [], blocco_incassiRate: [], blocco_residui: [], ...tabelle } as Record<string, unknown[]>);
    const data = await loadForecastDataset("company", "2026-12-15", client);
    expect(data.importiNascosti).toBe(true);
    expect(data.issues).toEqual([fonte]);
    expect([letturaCompleta(data), fontiNonLette(data)]).toEqual([true, []]);
    expect(data.movements.concat(data.collected)).toEqual([]);
  });

  it("un importo a zero è un importo: niente risulta nascosto, e una lettura fallita resta da rifare", async () => {
    const zero = { blocco_items: [] as unknown[], blocco_residui: [] as unknown[], blocco_incassiRate: [] as unknown[], blocco_installments: [{ id: "r", order_id: "o", amount: 0, is_paid: false }] };
    const data = await loadForecastDataset("company", "2026-12-15", fakeClient(zero).client);
    expect([data.importiNascosti, data.issues]).toEqual([undefined, []]);
    const fallita = await loadForecastDataset("company", "2026-12-15", fakeClient({ ...zero, blocco_installments: [{ id: "r", order_id: "o", amount: null }] }, ["items"]).client);
    expect([fallita.importiNascosti, letturaCompleta(fallita), fontiNonLette(fallita)]).toEqual([true, false, ["Pagamenti fornitori"]]);
  });

  it("verifica i residui senza attendere il saldo e pubblica il registro solo alla fine", async () => {
    const { client, filters } = fakeClient({ rate_fornitori: [{ id: "r", stato: "aperta", importo: 5 }] });
    const originale = client.rpc.bind(client);
    let sblocca!: () => void;
    const attesa = new Promise<void>((resolve) => { sblocca = resolve; });
    const lento = { ...client, rpc: (nome: string, args: Record<string, string>) =>
      nome === "get_prima_nota_saldo" ? attesa.then(() => ({ data: { saldo: 1, entry_count: 1 }, error: null as null }))
        : originale(nome, args) } as Client;
    const finito = vi.fn();
    const risultato = loadForecastDataset("company", "2026-12-15", lento).then(finito);
    try {
      await vi.waitFor(() => expect(filters.some(f => f.table === "scadenzario_rate_fornitori")).toBe(true));
      expect(finito).not.toHaveBeenCalled();
    } finally {
      sblocca();
      await risultato;
    }
    expect(finito).toHaveBeenCalledWith(expect.objectContaining({ opening: expect.objectContaining({ cents: 100 }) }));
  });

  it("legge la garanzia anche di una fattura contabilizzata da anni, senza ripeterla nel residuo", async () => {
    const { client, filters } = fakeClient({
      company_costs: [
        {
          id: "sal",
          name: "SAL Aurora",
          amount: 40000,
          vat_rate: 0,
          due_date: "2026-12-10",
          is_paid: false,
        },
      ],
      prima_nota_entries: [
        {
          id: "acconto",
          cost_id: "sal",
          amount: 20000,
          direction: "uscita",
          entry_date: "2025-01-10",
        },
      ],
      fatture_ricevute: [
        {
          id: "f",
          company_cost_id: "sal",
          trattenuta_garanzia: 2000,
          tipo_documento: "TD01",
          stato: "contabilizzata",
          data_fattura: "2023-01-10",
        },
      ],
      ritenute_garanzia: [
        {
          id: "g",
          direzione: "passiva",
          importo: 2000,
          stato: "trattenuta",
          data_svincolo_prevista: "2028-06-30",
        },
      ],
    });
    const result = await loadForecastDataset("company", "2026-11-11", client);
    expect(result.movements.find((m) => m.id === "costo:sal")?.cents).toBe(
      1800000,
    );
    expect(result.movements.find((m) => m.id === "garanzia:g")?.cents).toBe(
      200000,
    );
    expect(filters).toContainEqual({
      table: "fatture_ricevute",
      column: "or:cost",
      value: "is_paid.eq.false,is_paid.is.null",
    });
    expect(filters).toContainEqual({
      table: "fatture_ricevute",
      column: "company_id",
      value: "company",
    });
  });
  it("porta nel previsionale il residuo delle spese anche con acconti registrati oltre un anno fa", async () => {
    const { client } = fakeClient({
      company_costs: [
        {
          id: "costo-aperto",
          name: "Fornitura Aurora",
          amount: 100000,
          vat_rate: 10,
          due_date: "2026-11-30",
          is_paid: false,
        },
      ],
      prima_nota_entries: [
        {
          id: "acconto-storico",
          cost_id: "costo-aperto",
          amount: 55000,
          direction: "uscita",
          entry_date: "2025-01-10",
          reversal_of: null,
        },
      ],
    });
    const result = await loadForecastDataset("company", "2026-11-11", client);
    expect(
      result.movements.find((m) => m.id === "costo:costo-aperto")?.cents,
    ).toBe(5500000);
  });
  it("suspends the VAT estimate if purchases or fiscal sources fail, even when external sales are available", async () => {
    const { client } = fakeClient(
      {
        documenti_fiscali_elenco_operativo: [
          {
            id: "i",
            total: 12200,
            paid_amount: 0,
            due_date: "2026-11-01",
            status: "sent",
            issue_date: "2026-09-01",
            tax_amount: 2200,
          },
        ],
      },
      ["fatture_ricevute"],
    );
    const result = await loadForecastDataset("company", "2026-10-14", client);
    expect(result.movements.some((m) => m.source === "Stima IVA")).toBe(false);
    expect(result.warnings.join(" ")).toMatch(/Stima IVA non disponibile/);
    expect(result.movements.some((m) => m.source === "Fattura")).toBe(true);
  });
  it("paginates beyond the default API limit without dropping any rows", async () => {
    const rows = Array.from({ length: 1253 }, (_, id) => ({ id }));
    const offsets: number[] = [];
    const result = await readForecastPages<{ id: number }>(
      () =>
        ({
          range(from: number, to: number) {
            offsets.push(from);
            return Promise.resolve({
              data: rows.slice(from, to + 1),
              error: null,
            });
          },
        }) as unknown as PageQuery,
    );
    expect(offsets).toEqual([0, FORECAST_PAGE_SIZE, FORECAST_PAGE_SIZE * 2]);
    expect(result).toHaveLength(1253);
    expect(result.at(-1)?.id).toBe(1252);
  });
  it("fails the source if a later page fails instead of publishing a partial list", async () => {
    let page = 0;
    await expect(
      readForecastPages(
        () =>
          ({
            range() {
              page++;
              return Promise.resolve({
                data: page === 1 ? Array(500).fill({ id: 1 }) : null,
                error: page === 1 ? null : { message: "Next page unavailable" },
              });
            },
          }) as unknown as PageQuery,
      ),
    ).rejects.toThrow("Next page unavailable");
  });
  it("uses the full Prima Nota aggregate when no accounts exist", async () => {
    const { client } = fakeClient({
      prima_nota_entries: [
        {
          id: "recent",
          direction: "entrata",
          amount: 10,
          entry_date: "2026-10-14",
        },
      ],
    });
    const data = await loadForecastDataset("company", "2026-10-14", client);
    expect(data.opening).toMatchObject({ source: "prima-nota", cents: 123456 });
    expect(client.rpc).toHaveBeenCalledWith("get_prima_nota_saldo", {
      p_company_id: "company",
      p_to_date: "2026-10-14",
    });
    expect(data.issues).toEqual([]);
  });
  it("porta sulla commessa la quota pagata con bonifico parlante, e segnala se i bonus non si leggono", async () => {
    const tabelle = {
      orders: [{ id: "o", has_building_bonus: true }, { id: "senza", has_building_bonus: true }],
      cruscotto_rate_da_incassare: ["o", "senza"].map((id) => ({ id: "r-" + id, order_id: id, expected_date: "2026-12-20", amount: 12200 })),
      order_bonus_lines: [
        { id: "1", order_id: "o", preset_id: "ristrutturazione_50", imponibile: 7500 },
        { id: "2", order_id: "o", preset_id: "bonus_mobili", imponibile: 2500 },
      ],
    };
    // Su 12.200 € la banca trattiene 1.100 € se è tutto parlante, 825 € se lo sono solo tre quarti.
    const letto = await loadForecastDataset("company", "2026-10-14", fakeClient(tabelle).client);
    expect(Object.fromEntries(letto.movements.map((m) => [m.orderId, m.cents]))).toEqual({ o: 1137500, senza: 1110000 });
    const rotto = await loadForecastDataset("company", "2026-10-14", fakeClient(tabelle, ["order_bonus_lines"]).client);
    expect(rotto.issues).toContain("Bonus delle commesse");
  });
  it("keeps the zero bank balance ahead of a positive Prima Nota", async () => {
    const { client } = fakeClient({
      bank_accounts_operativi: [
        {
          id: "b",
          current_balance: 0,
          available_balance: null,
          balance_updated_at: null,
        },
      ],
    });
    expect(
      (await loadForecastDataset("company", "2026-10-14", client)).opening,
    ).toMatchObject({ source: "banca", cents: 0 });
  });
  it("surfaces failed bank and cost reads, without pretending the bank returned zero", async () => {
    const { client } = fakeClient({}, [
      "bank_accounts_operativi",
      "company_costs",
      "rpc",
    ]);
    const data = await loadForecastDataset("company", "2026-10-14", client);
    expect(data.issues).toEqual(["Conti bancari", "Saldo Prima Nota", "Spese"]);
    expect(data.opening.cents).toBeNull();
  });
  it("scopes every direct or joined read to the selected company", async () => {
    const { client, filters } = fakeClient({});
    await loadForecastDataset("company-A", "2026-10-14", client);
    expect(
      new Set(
        filters
          .filter((f) => f.column.endsWith("company_id"))
          .map((f) => f.value),
      ),
    ).toEqual(new Set(["company-A"]));
    const tables = new Set(filters.map((f) => f.table));
    expect(tables.size).toBe(28);
    expect(tables.has("order_bonus_lines")).toBe(true);
    expect(tables.has("f24_versamenti")).toBe(true);
    expect(tables.has("effetti_elenco")).toBe(true);
    expect(tables.has("previsionale_liquidazioni_iva")).toBe(true);
    expect(tables.has("previsionale_compensazioni_anticipi")).toBe(true);
    for (const table of tables)
      expect(
        filters.some(
          (f) => f.table === table && f.column.endsWith("company_id"),
        ),
      ).toBe(true);
  });
  it("does not start unscoped reads without an effective company", async () => {
    const { client, filters } = fakeClient({});
    await expect(loadForecastDataset("", "2026-10-14", client)).rejects.toThrow(
      "Seleziona",
    );
    expect(filters).toHaveLength(0);
  });
});
it('Scadenzario-only senza Billing conserva unico saldo500 senza inventare InvoiceRow o data',async()=>{
 const invoice='invoice-unreadable';const {client}=fakeClient({scadenze_saldi_operativi:[1,2].map(n=>({id:`deadline${n}`,invoice_id:invoice,description:'Rata autorizzata',amount:n===1?300:500,paid_amount:n===1?300:0,status:n===1?'pagata':'da_pagare',due_date:'2026-03-01',direction:'entrata',piano_nc_da_verificare:true,credit_note_applied:false,fattura_netto_canonico:800,fattura_incassato_canonico:300}))});
 const result=await loadForecastDataset('company','2026-01-04',client);const rows=result.movements.filter(m=>m.id===`scadenza-fonte:${invoice}`);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({cents:50000,date:null,source:'Scadenzario'});expect(result.warnings.some(w=>w.includes('Piano rate'))).toBe(true);
});
it('Scadenzario operativo non nasconde il diniego tornando a scadenze legacy',async()=>{
 const {client,filters}=fakeClient({scadenze:[{id:'stale',amount:1000,paid_amount:0,due_date:'2026-03-01',direction:'entrata',status:'da_pagare'}]},['scadenze_saldi_operativi']);const result=await loadForecastDataset('company','2026-01-04',client);expect(result.issues).toContain('Scadenzario');expect(result.movements.some(m=>m.id==='scadenza:stale')).toBe(false);expect(filters.some(f=>f.table==='scadenze')).toBe(false);
});
