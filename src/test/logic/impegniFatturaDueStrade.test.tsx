// La stessa fattura sul costo dell'ordine e divisa a quote conta una volta (A10), e la
// nota di credito semplificata TD08 vale quanto la TD04 anche a schermo (A15).
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dettaglioAcquisti, impegniAcquisti } from "@/lib/orders/impegniAcquisti";
import { useImpegniAcquisti } from "@/hooks/useImpegniAcquisti";

const stato = vi.hoisted(() => ({ righe: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/lib/ddt/documentiPersistenti", () => {
  const leggi = (riga: Record<string, unknown>, campo: string) =>
    campo.split(".").reduce<unknown>((v, k) => (v as Record<string, unknown> | null | undefined)?.[k], riga);
  // Filtra davvero le righe, come il database: un elenco troppo corto qui perde la nota.
  const from = (tabella: string) => {
    let righe = stato.righe[tabella] ?? [];
    const q = {
      select: () => q, order: () => q,
      eq: (c: string, v: unknown) => { righe = righe.filter((r) => leggi(r, c) === v); return q; },
      is: (c: string, v: unknown) => { righe = righe.filter((r) => (leggi(r, c) ?? null) === v); return q; },
      in: (c: string, v: unknown[]) => { righe = righe.filter((r) => v.includes(leggi(r, c))); return q; },
      range: (da: number, a: number) => Promise.resolve({ data: righe.slice(da, a + 1), error: null as null }),
    };
    return q;
  };
  return { documentiDb: { from } };
});

const fattura = { stato: "contabilizzata", company_cost_id: "c" };
const numeri = (r: { registrato: number; impegno: number }) => ({ registrato: r.registrato, impegno: r.impegno });

describe("stessa fattura su due strade", () => {
  it("costo sull'ordine e quota intera: 100, non 200", () => {
    expect(impegniAcquisti([{ id: "a", subtotal: 100 }], [{ id: "c", purchase_order_id: "a", amount: 100 }],
      [{ purchase_order_id: "a", importo: 100, fattura }], [])).toEqual({ registrato: 100, impegno: 0 });
  });
  it("divisa fra due ordini: resta la divisione scelta e la somma è il documento", () => {
    const righe = dettaglioAcquisti([{ id: "a", subtotal: 60 }, { id: "b", subtotal: 40 }],
      [{ id: "c", purchase_order_id: "a", amount: 100 }],
      [{ purchase_order_id: "a", importo: 60, fattura }, { purchase_order_id: "b", importo: 40, fattura }], []);
    expect(righe.map(numeri)).toEqual([{ registrato: 60, impegno: 0 }, { registrato: 40, impegno: 0 }]);
  });
  it("il resto non diviso resta sull'ordine del costo", () => {
    const righe = dettaglioAcquisti([{ id: "a", subtotal: 60 }], [{ id: "c", purchase_order_id: "a", amount: 110 }],
      [{ purchase_order_id: "a", importo: 60, fattura }, { purchase_order_id: "fuori", importo: 40, fattura }], []);
    expect(righe.map(numeri)).toEqual([{ registrato: 70, impegno: 0 }]);
  });
  it("con una nota di credito sul costo resta il netto", () => {
    expect(impegniAcquisti([{ id: "a", subtotal: 100 }], [{ id: "c", purchase_order_id: "a", amount: 80 }],
      [{ purchase_order_id: "a", importo: 100, fattura }], [{ company_cost_id: "c", imponibile_totale: 20 }]))
      .toEqual({ registrato: 80, impegno: 0 });
  });
  it("due fatture diverse sullo stesso ordine contano entrambe", () => {
    expect(impegniAcquisti([{ id: "a", subtotal: 100 }], [{ id: "altro", purchase_order_id: "a", amount: 100 }],
      [{ purchase_order_id: "a", importo: 100, fattura }], [])).toEqual({ registrato: 200, impegno: 0 });
  });
  it("una fattura non ancora contabilizzata non toglie niente", () => {
    expect(impegniAcquisti([{ id: "a", subtotal: 100 }], [{ id: "c", purchase_order_id: "a", amount: 100 }],
      [{ purchase_order_id: "a", importo: 100, fattura: { ...fattura, stato: "letta" } }], [])).toEqual({ registrato: 100, impegno: 0 });
  });
});

describe("fattura annullata e rifatta (V01)", () => {
  const ordine = [{ id: "a", subtotal: 1000 }];
  const c = (id: string, amount: number, data: string, imponibile: number) =>
    ({ id, purchase_order_id: "a", amount, fatture: [{ data, imponibile }] });
  const nota = (id: string, imponibile_totale: number, data_fattura: string) => ({ company_cost_id: id, imponibile_totale, data_fattura });
  it("rifatta: l'ordine resta aperto per il resto", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 400), c("y", 400, "2026-01-20", 400)], [], [nota("x", 400, "2026-01-20")]))
      .toEqual({ registrato: 400, impegno: 600 });
  });
  it("rifatta due volte: conta solo l'ultima", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 400), c("y", 0, "2026-01-20", 400), c("z", 400, "2026-02-01", 400)], [],
      [nota("x", 400, "2026-01-20"), nota("y", 400, "2026-02-01")])).toEqual({ registrato: 400, impegno: 600 });
  });
  it("rifatta per meno: la differenza resta un credito", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 400), c("y", 300, "2026-01-20", 300)], [], [nota("x", 400, "2026-01-20")]))
      .toEqual({ registrato: 300, impegno: 600 });
  });
  it("rifatta come fattura divisa fra ordini: vale la quota", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 400)],
      [{ purchase_order_id: "a", importo: 400, fattura: { stato: "contabilizzata", company_cost_id: "q", data_fattura: "2026-01-21" } }],
      [nota("x", 400, "2026-01-20")])).toEqual({ registrato: 400, impegno: 600 });
  });
  it("resa vera: l'altra fattura è di prima e l'ordine non si riapre", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 500), c("y", 500, "2026-01-15", 500)], [], [nota("x", 500, "2026-01-20")]))
      .toEqual({ registrato: 500, impegno: 0 });
  });
  it("reso parziale seguito da un'altra fattura: resta un reso", () => {
    expect(impegniAcquisti(ordine, [c("x", 400, "2026-01-10", 500), c("y", 500, "2026-02-01", 500)], [], [nota("x", 100, "2026-01-20")]))
      .toEqual({ registrato: 900, impegno: 0 });
  });
  it("annullata e non ancora rifatta: come prima", () => {
    expect(impegniAcquisti(ordine, [c("x", 0, "2026-01-10", 400)], [], [nota("x", 400, "2026-01-20")])).toEqual({ registrato: 0, impegno: 600 });
  });
});

describe("useImpegniAcquisti", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
  );
  const leggi = async () => {
    const { result } = renderHook(() => useImpegniAcquisti("commessa", true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    return numeri(result.current.data!);
  };
  beforeEach(() => {
    stato.righe = {
      purchase_orders: [{ id: "a", company_id: "az", order_id: "commessa", status: "confermato", subtotal: 100 }],
      company_costs: [{ id: "c", company_id: "az", purchase_order_id: "a", amount: 80 }],
    };
  });

  it.each(["TD04", "TD08", "passive_credit_note"])("la nota %s non riapre l'impegno", async (tipo) => {
    stato.righe.fatture_ricevute = [{ id: "n", company_id: "az", company_cost_id: "c", tipo_documento: tipo, imponibile_totale: 20 }];
    expect(await leggi()).toEqual({ registrato: 80, impegno: 0 });
  });
  it("una fattura normale non è una nota di credito", async () => {
    stato.righe.fatture_ricevute = [{ id: "n", company_id: "az", company_cost_id: "c", tipo_documento: "TD01", imponibile_totale: 20 }];
    expect(await leggi()).toEqual({ registrato: 80, impegno: 20 });
  });
  it("legge anche la quota finita sull'ordine di un'altra commessa", async () => {
    stato.righe.company_costs[0].amount = 100;
    const f = { ...fattura, id: "f", costo: { id: "c", annullato_il: null as null } };
    stato.righe.fattura_ricevuta_ordini = [
      { id: "1", company_id: "az", purchase_order_id: "a", importo: 60, fattura: f },
      { id: "2", company_id: "az", purchase_order_id: "altrove", importo: 40, fattura: f },
    ];
    expect(await leggi()).toEqual({ registrato: 60, impegno: 40 });
  });
});
