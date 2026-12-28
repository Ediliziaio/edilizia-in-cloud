import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BankMovement } from "@/lib/finance/bankWorkspace";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), aggiorna: vi.fn(), filtri: [] as unknown[][], riga: { id: "po1" } as unknown }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: finto.rpc,
  from: (tabella: string) => {
    const q: Record<string, unknown> = {};
    Object.assign(q, { update: (v: unknown) => { finto.aggiorna(tabella, v); return q; }, insert: () => Promise.resolve({ error: null }), select: () => q,
      eq: (...a: unknown[]) => { finto.filtri.push(a); return q; }, is: (...a: unknown[]) => { finto.filtri.push(a); return q; },
      maybeSingle: () => Promise.resolve({ data: finto.riga, error: null }) });
    return q;
  },
} }));
vi.mock("@/components/warehouse/OrderSelectCombobox", () => ({
  OrderSelectCombobox: ({ ariaLabel, onChange }: { ariaLabel: string; onChange: (id: string, o: { order_code: string }) => void }) =>
    <button type="button" onClick={() => onChange("c1", { order_code: "C-1" })}>{ariaLabel}</button>,
}));
import { BankContextEditor } from "@/components/tesoreria/BankContextEditor";
import { CommessaDellOrdine } from "@/components/fatturazione/CommessaDellOrdine";
import { toast } from "sonner";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(cleanup);
/** Le letture della banca passano da `.abortSignal()`. */
const conSegnale = (r: unknown) => Object.assign(Promise.resolve(r), { abortSignal: () => Promise.resolve(r) });
const dentro = (figli: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{figli}</QueryClientProvider></MemoryRouter>);

describe("commesse di un movimento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    finto.rpc.mockImplementation((nome: string) => conSegnale({ error: null, data: nome === "bank_context_save" ? 8
      : [{ kind: "commessa", id: "c1", label: "C-1 · Rossi" }, { kind: "commessa", id: "c2", label: "C-2 · Bianchi" }, { kind: "commessa", id: "c3", label: "C-3 · Verdi" }] }));
  });
  const movimento = { id: "tx", amount: -100, currency: "EUR", links: { contexts: [{ kind: "mezzo", id: "m1", label: "Furgone", amount: 40, note: "gasolio" }] } } as unknown as BankMovement;
  const salvate = () => (finto.rpc.mock.calls.find((c) => c[0] === "bank_context_save")![1] as { p_rows: unknown[] }).p_rows;

  it("si spuntano dalla tendina, le quote si dividono al centesimo e il mezzo già collegato resta", async () => {
    dentro(<BankContextEditor company="co" movement={movimento} revision={7} tipi={["commessa"]} canPersonnel canMezzi onDirty={vi.fn()} onSaved={vi.fn()} onAnnulla={vi.fn()} />);
    for (const n of ["C-1 · Rossi", "C-2 · Bianchi", "C-3 · Verdi"]) fireEvent.click(await screen.findByRole("checkbox", { name: `Scegli ${n}` }));
    expect(screen.getByLabelText("Quota C-1 · Rossi")).toHaveValue("33,34");
    expect(screen.getByLabelText("Quota C-3 · Verdi")).toHaveValue("33,33");
    expect(screen.queryByLabelText("Quota Furgone")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva collegamenti" }));
    await waitFor(() => expect(salvate()).toEqual([
      { kind: "mezzo", target_id: "m1", amount: 40, note: "gasolio" },
      { kind: "commessa", target_id: "c1", amount: 33.34, note: "" },
      { kind: "commessa", target_id: "c2", amount: 33.33, note: "" },
      { kind: "commessa", target_id: "c3", amount: 33.33, note: "" },
    ]));
  });
  it("una quota scritta a mano non viene ricalcolata: la nuova prende il resto", async () => {
    dentro(<BankContextEditor company="co" movement={movimento} revision={7} tipi={["commessa"]} canPersonnel canMezzi onDirty={vi.fn()} onSaved={vi.fn()} onAnnulla={vi.fn()} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli C-1 · Rossi" }));
    fireEvent.change(screen.getByLabelText("Quota C-1 · Rossi"), { target: { value: "70,50" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Scegli C-2 · Bianchi" }));
    expect(screen.getByLabelText("Quota C-1 · Rossi")).toHaveValue("70,50");
    expect(screen.getByLabelText("Quota C-2 · Bianchi")).toHaveValue("29,50");
  });
});

describe("quote automatiche", () => {
  it("togliendo una commessa l'altra torna a prendere tutto il movimento", async () => {
    finto.rpc.mockImplementation(() => conSegnale({ error: null, data: [{ kind: "commessa", id: "c1", label: "C-1" }, { kind: "commessa", id: "c2", label: "C-2" }] }));
    dentro(<BankContextEditor company="co" movement={{ id: "tx", amount: -1000, currency: "EUR", links: { contexts: [] } } as unknown as BankMovement} revision={1} tipi={["commessa"]} canPersonnel canMezzi onDirty={vi.fn()} onSaved={vi.fn()} onAnnulla={vi.fn()} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Scegli C-1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Scegli C-2" }));
    expect(screen.getByLabelText("Quota C-1")).toHaveValue("500,00");
    fireEvent.click(screen.getByRole("checkbox", { name: "Scegli C-2" }));
    expect(screen.getByLabelText("Quota C-1")).toHaveValue("1000,00");
  });
});

describe("la commessa dell'ordine, scelta dalla fattura", () => {
  const ordini = [{ id: "po1", oda_number: "ODA-65", commessa: null as null }];
  beforeEach(() => { vi.clearAllMocks(); finto.filtri = []; finto.riga = { id: "po1" }; });
  const scegliESalva = () => {
    fireEvent.click(screen.getByRole("button", { name: "Commessa di ODA-65" }));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  };
  it("la scrive sull'ordine della propria azienda e solo se non ne ha già una", async () => {
    const fatto = vi.fn();
    dentro(<CommessaDellOrdine companyId="co" fatturaId="f1" ordini={ordini} contabilizzata={false} puoModificareOrdine onFatto={fatto} />);
    scegliESalva();
    await waitFor(() => expect(fatto).toHaveBeenCalled());
    expect(finto.aggiorna).toHaveBeenCalledWith("purchase_orders", { order_id: "c1" });
    expect(finto.filtri).toEqual([["id", "po1"], ["company_id", "co"], ["order_id", null]]);
  });
  it("se nessuna riga è stata aggiornata lo dice e non finge di aver salvato", async () => {
    finto.riga = null;
    const fatto = vi.fn();
    dentro(<CommessaDellOrdine companyId="co" fatturaId="f1" ordini={ordini} contabilizzata puoModificareOrdine onFatto={fatto} />);
    expect(screen.queryByRole("button", { name: /Stacca/ })).toBeNull();
    scegliESalva();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(fatto).not.toHaveBeenCalled();
  });
  it("senza il permesso sulle commesse, o con le destinazioni sulle righe, non si sceglie e il motivo è scritto", () => {
    dentro(<CommessaDellOrdine companyId="co" fatturaId="f1" ordini={ordini} contabilizzata puoModificareOrdine={false} onFatto={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Commessa di ODA-65" })).toBeNull();
    expect(screen.getByText(/serve il permesso di modificare le commesse/)).toBeInTheDocument();
    cleanup();
    dentro(<CommessaDellOrdine companyId="co" fatturaId="f1" ordini={[{ ...ordini[0], destinazioni: true }]} contabilizzata puoModificareOrdine onFatto={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Commessa di ODA-65" })).toBeNull();
    expect(screen.getByText("Le destinazioni sono sulle righe dell’ordine.")).toBeInTheDocument();
  });
});
