/**
 * Una nota di credito parziale senza commessa, collegata alla fattura della commessa (29/12/2026): il residuo la
 * contava, il «Fatturato emesso» no, e la commessa segnalava uno scarto che non c'era.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

type Riga = Record<string, unknown>;
const stato = vi.hoisted(() => ({ native: [] as Riga[], note: [] as Riga[], legami: [] as Riga[], letture: [] as string[], errore: null as Error | null }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: () => ({ setHeader: async () => ({ error: null as Error | null, data: {
    native: stato.native, importate: [] as Riga[],
    attribuzioni: stato.native.map((f) => ({ fattura_id: f.id, stato: "intera", importo: null as number | null })),
    incassi: [{ fattura_id: "f", credito_quota: 550, incassato_quota: 300 }],
  } }) }),
  from: (tabella: string) => {
    stato.letture.push(tabella);
    const q: Riga = {};
    for (const m of ["select", "eq", "is", "in"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabella === "fattura_ordine" ? stato.legami : stato.note, error: stato.errore }).then(ok);
    return q;
  },
} }));
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { riepilogoFattureCommessa } from "@/lib/orders/fattureCommessa";
import { scartoDocumenti } from "@/lib/orders/consuntivoCommessa";

const fattura = { id: "f", numero: "FT-1", tipo: "fattura", stato: "parzialmente_pagata", totale_documento: 660, totale_da_pagare: 660, importo_pagato: 300, stornato: 110 };
const nota = { id: "n", numero: "NC-1", tipo: "nota_credito", stato: "emessa", totale_documento: 110, totale_da_pagare: 110, importo_pagato: 0 };
beforeEach(() => { stato.native = [fattura]; stato.note = [nota]; stato.legami = []; stato.letture = []; stato.errore = null; });
afterEach(cleanup);
const leggi = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useFattureByOrdine("o"), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result.current;
};

it("la nota entra nei documenti: fatturato 550, residuo 250, nessuno scarto", async () => {
  const riepilogo = riepilogoFattureCommessa((await leggi()).data!);
  expect(riepilogo).toEqual({ fatturato: 550, incassato: 300, residuo: 250 });
  expect(scartoDocumenti(riepilogo)).toBe(0);
});
it("la nota che ha già la commessa non si conta due volte", async () => {
  stato.native = [fattura, nota];
  expect(riepilogoFattureCommessa((await leggi()).data!).fatturato).toBe(550);
});
it("una nota legata a un'altra commessa resta a quella", async () => {
  stato.legami = [{ fattura_id: "n" }];
  expect((await leggi()).data).toHaveLength(1);
});
it("senza storni non si legge niente in più", async () => {
  stato.native = [{ ...fattura, stornato: 0 }];
  await leggi();
  expect(stato.letture).toEqual([]);
});
it("se la lettura fallisce lo dice, non mostra un fatturato sbagliato", async () => {
  stato.errore = new Error("non disponibile");
  const r = await leggi();
  expect(r.isError).toBe(true);
  expect(r.data).toBeUndefined();
});
