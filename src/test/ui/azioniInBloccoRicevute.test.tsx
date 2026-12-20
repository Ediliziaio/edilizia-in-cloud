// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RicevutaInBlocco } from "@/lib/fatturazione/azioniInBlocco";

type EsitoRpc = { data?: { annullamento: string }; error: { message: string } | null };
const finto = vi.hoisted(() => ({ rpc: vi.fn(async (_f: string, a: Record<string, unknown>): Promise<EsitoRpc> => ({ data: { annullamento: `saldo-${a.p_id}` }, error: null })) }));
// Un solo conto corrente: «Segna pagate» lo sceglie da sé (11/12/2026).
const tabelle: Record<string, unknown[]> = { bank_accounts_operativi: [{ id: "b1", display_name: "Conto Intesa", currency: "EUR" }], contabilita_conti: [] };
const lettura = (righe: unknown[]): unknown => new Proxy({}, {
  get: (_o, k) => k === "then" ? (ok: (v: unknown) => void) => ok({ data: righe, error: null }) : () => lettura(righe),
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc, from: (t: string) => lettura(tabelle[t] ?? []) } }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({ OrderSelectCombobox: (): null => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { AzioniInBloccoRicevute } from "@/components/fatturazione/AzioniInBloccoRicevute";

const riga = (patch: Partial<RicevutaInBlocco>): RicevutaInBlocco => ({
  id: "f1", numero: "1", totale: 100, stato: "non_letta", tipo: "TD01", pagataIl: null, pagataSulCosto: false, verificata: false,
  stornata: false, storico: false, notaSenzaOrdine: false, conOrdine: false, scadenze: [], ...patch,
});
const monta = (righe: RicevutaInBlocco[], onSvuota = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AzioniInBloccoRicevute companyId="c1" righe={righe} filtrate={5} onSelezionaTutte={vi.fn()} onSvuota={onSvuota} />
    </QueryClientProvider>,
  );
  return onSvuota;
};

describe("barra delle modifiche in blocco", () => {
  it("segna pagate solo le idonee, dice quante restano fuori e poi svuota la selezione", async () => {
    finto.rpc.mockClear();
    const onSvuota = monta([riga({ id: "a" }), riga({ id: "b", numero: "2" }), riga({ id: "n", tipo: "TD04" })]);
    fireEvent.click(screen.getByRole("button", { name: /Segna pagate \(2\)/ }));
    expect(await screen.findByText(/1 fattura: non si paga/)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Segna pagate" }).at(-1)).toBeEnabled());
    fireEvent.click(screen.getAllByRole("button", { name: "Segna pagate" }).at(-1)!);
    await waitFor(() => expect(onSvuota).toHaveBeenCalled());
    expect(finto.rpc).toHaveBeenCalledTimes(2);
    expect(finto.rpc.mock.calls.map((c) => c[1].p_id).sort()).toEqual(["a", "b"]);
    expect(finto.rpc.mock.calls[0][0]).toBe("registra_saldo_fattura_ricevuta_con_conto");
    expect(finto.rpc.mock.calls[0][1]).toMatchObject({ p_metodo: "bonifico", p_conto_banca: "b1", p_conto_liquidita: null });
    const action = vi.mocked(toast.success).mock.lastCall?.[1]?.action;
    expect(action).toMatchObject({ label: "Annulla" });
    if (action && typeof action === "object" && "onClick" in action) {
      render(<button onClick={action.onClick}>Annulla saldi</button>);
      fireEvent.click(screen.getByRole("button", { name: "Annulla saldi" }));
    }
    await waitFor(() => expect(finto.rpc.mock.calls.slice(2)).toEqual([
      ["annulla_saldo_fattura_ricevuta_con_banca", { p_id: "a", p_richiesta: "saldo-a" }],
      ["annulla_saldo_fattura_ricevuta_con_banca", { p_id: "b", p_richiesta: "saldo-b" }],
    ]));
  });

  it("se una fallisce la mostra col motivo e non svuota la selezione", async () => {
    finto.rpc.mockReset();
    finto.rpc.mockImplementation(async (_f, a): Promise<EsitoRpc> => ({ error: a.p_fattura_id === "b" ? { message: "Non permesso" } : null }));
    const onSvuota = monta([riga({ id: "a" }), riga({ id: "b", numero: "22" })]);
    fireEvent.click(screen.getByRole("button", { name: /^Verificate \(2\)/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Segna verificate" }));
    expect(await screen.findByText("22: Non permesso")).toBeTruthy();
    expect(onSvuota).not.toHaveBeenCalled();
  });

  it("un'azione che non vale per nessuna è spenta", () => {
    monta([riga({ pagataIl: "2026-01-01" })]);
    expect((screen.getByRole("button", { name: /Segna pagate/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

it.each(["rid", "carta"] as const)("propone %s e scadenza senza registrare prima della conferma", async metodo => {
  finto.rpc.mockClear();
  render(<QueryClientProvider client={new QueryClient()}>
    <AzioniInBloccoRicevute metodoAddebito={metodo} companyId="c1" filtrate={2}
      righe={[riga({id:"a",scadenze:["2025-01-02"]}),riga({id:"b",bloccoAddebito:"Verifica i pagamenti già presenti"})]}
      onSvuota={vi.fn()} onSelezionaTutte={vi.fn()} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button",{name:/Segna pagate/}));
  await waitFor(() => expect(screen.getAllByRole("button",{name:"Segna pagate"}).at(-1)).toBeEnabled());
  expect(finto.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button",{name:"Segna pagate"}).at(-1)!);
  await waitFor(() => expect(finto.rpc).toHaveBeenCalledTimes(1));
  expect(finto.rpc.mock.calls[0][1]).toMatchObject({p_id:"a",p_metodo:metodo});
  expect(Object.values(finto.rpc.mock.calls[0][1])).toContain("2025-01-02");
});
