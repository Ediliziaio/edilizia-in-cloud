import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const letture = vi.hoisted(() => ({ n: 0, righe: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => {
      const q = {
        select: () => q, order: () => q, abortSignal: () => q,
        range: () => q,
        then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
          letture.n += 1;
          return Promise.resolve({ data: letture.righe, error: null }).then(ok, ko);
        },
      };
      return q;
    },
  },
}));

import { filtraRigheScadenzario, leggiRicerca } from "@/lib/finance/ricercaScadenzario";
import { caricaRiepilogoPeriodo } from "@/lib/finance/riepilogoPeriodoScadenzario";
import { segnaPagataInCache } from "@/lib/finance/pagamentoSubito";
import type { Scadenza } from "@/hooks/useScadenzario";

const riga = (p: Partial<Scadenza>) => ({
  id: "a", direction: "uscita", status: "da_pagare", amount: 300, paid_amount: 0, due_date: "2026-12-10",
  payment_method: null, tipo: "costo_aziendale", notes: null, invoice_id: null, cost_id: null, supplier_id: null, order_id: null, ...p,
}) as Scadenza;

const righe = [
  riga({ id: "riba", payment_method: "Ri.Ba 30gg" }),
  riga({ id: "mp12", payment_method: "MP12", due_date: "2027-01-05" }),
  riga({ id: "pagata", status: "pagata", paid_amount: 300, due_date: "2026-12-01" }),
  riga({ id: "annullata", status: "annullata" }),
  riga({ id: "senza", due_date: null, direction: "entrata", notes: "x", cost_id: "c1" }),
];
const id = (f: Parameters<typeof filtraRigheScadenzario>[1]) => filtraRigheScadenzario(righe, f, "2026-12-28").map((r) => r.id);

describe("filtri sulle righe della ricerca", () => {
  it("come il server: annullate fuori, ordine per data, senza data in fondo", () => {
    expect(id({})).toEqual(["pagata", "riba", "mp12", "senza"]);
  });
  it("periodo, linguette, modo di pagamento e collegamenti", () => {
    const dicembre = { dateFrom: "2026-12-01", dateTo: "2026-12-31" };
    expect(id(dicembre)).toEqual(["pagata", "riba"]);
    expect(id({ ...dicembre, includiSenzaData: true })).toEqual(["pagata", "riba", "senza"]);
    expect(id({ soloScadute: true })).toEqual(["riba"]);
    expect(id({ soloSenzaData: true })).toEqual(["senza"]);
    expect(id({ metodo: "riba" })).toEqual(["riba", "mp12"]);
    expect(id({ metodo: "non_indicata", status: "pagata" })).toEqual(["pagata"]);
    expect(id({ soloConNote: true, soloConDocumento: true })).toEqual(["senza"]);
    expect(id({ orderId: "o", orderCostIds: ["c1"] })).toEqual(["senza"]);
    expect(id({ direction: "entrata", importoMin: 301 })).toEqual([]);
    expect(id({ escludiIds: ["riba"], soloAperte: true })).toEqual(["mp12", "senza"]);
  });
});

it("con un testo cercato la ricerca parte una volta sola per elenco, riquadri e arretrato", async () => {
  letture.n = 0;
  letture.righe = righe;
  const client = new QueryClient();
  const [, riepilogo] = await Promise.all([
    leggiRicerca(client, "azienda", " PG-001 "),
    caricaRiepilogoPeriodo("azienda", { search: "PG-001", dateFrom: "2026-12-01", dateTo: "2026-12-31" }, undefined, client),
  ]);
  expect(letture.n).toBe(1);
  expect(riepilogo.uscite.totale.n).toBe(2);
});

it("la riga pagata cambia subito, nell'elenco e nella ricerca", async () => {
  const client = new QueryClient();
  client.setQueryData(["scadenzario", "list", "x"], { data: [riga({})], totalCount: 1 });
  client.setQueryData(["scadenzario", "ricerca", "x"], [riga({})]);
  await segnaPagataInCache(client, "a", 300, { new_status: "pagata", paid_amount: 300 });
  expect(client.getQueryData<{ data: Scadenza[] }>(["scadenzario", "list", "x"])!.data[0].status).toBe("pagata");
  expect(client.getQueryData<Scadenza[]>(["scadenzario", "ricerca", "x"])![0]).toMatchObject({ status: "pagata", paid_amount: 300 });
  client.setQueryData(["scadenzario", "ricerca", "x"], [riga({})]);
  await segnaPagataInCache(client, "a", 100, null);
  expect(client.getQueryData<Scadenza[]>(["scadenzario", "ricerca", "x"])![0]).toMatchObject({ status: "parziale", paid_amount: 100 });
});
