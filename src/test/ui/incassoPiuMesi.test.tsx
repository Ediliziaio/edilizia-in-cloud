import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const stato = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc } }));
import { toast } from "sonner";
import { IncassoPiuMesiDialog } from "@/components/admin/settings/IncassoPiuMesiDialog";
import { PagamentoModificabile } from "@/components/admin/settings/PagamentoModificabile";
import type { ClienteRegistro } from "@/components/admin/settings/SchedaClienteServizi";
import type { ContrattoRiga } from "@/components/admin/settings/formatoServizi";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const contratto: ContrattoRiga = { id: "c", contact_id: "k", company_id: null, cliente_nome: "Alfa", commerciale: null, product_line_id: "l", provvigione_pct: null, provvigione_scaglioni: null, billing_model: "retainer_fisso", ricorrenza: "mensile", importo: 400, stato: "attivo", data_inizio: "2026-10-01" };
const cliente: ClienteRegistro<ContrattoRiga> = { id: "k", nome: "Alfa", righe: [contratto], attivi: 1, mancanti: 1, alMese: 400, ritardo: 52, promessa: null, sollecitato: null, daSollecitare: false, eventi: [], scadenza: null, conto: { incassatoTot: 0, daIncassare: 700, inRitardo: 700, scopertoDa: "2026-10-01", registrati: 2 } };
const mese = (id: string, periodo: string, importo_incassato: number) => ({ id, service_client_id: "c", periodo, importo_dovuto: 400, importo_incassato });
const conQuery = (figlio: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{figlio}</QueryClientProvider>);
const apri = (onClose = vi.fn()) => {
  conQuery(<IncassoPiuMesiDialog cliente={cliente} onClose={onClose} incassi={new Map([["c", [mese("ott", "2026-10-01", 100), mese("nov", "2026-11-01", 0)]]])} meseCorrente="2026-12" servizi={new Map()} onFatto={vi.fn()} />);
  return onClose;
};

describe("incassare più mesi", () => {
  beforeEach(() => vi.clearAllMocks());

  it("propone i mesi in ritardo e divide il pagamento dal più vecchio", async () => {
    stato.rpc.mockResolvedValue({ data: { pagamenti: ["p1", "p2"], mesi_nuovi: [] }, error: null });
    const onClose = apri();
    fireEvent.change(screen.getByLabelText("Totale entrato €"), { target: { value: "450" } });
    fireEvent.click(screen.getByRole("button", { name: /^Segna/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(stato.rpc).toHaveBeenCalledWith("aedix_incassa_mesi", expect.objectContaining({ p_righe: [{ billing_id: "ott", prima: 100, importo: 300 }, { billing_id: "nov", prima: 0, importo: 150 }] }));
  });

  it("un mese mai registrato nasce insieme al pagamento", async () => {
    stato.rpc.mockResolvedValue({ data: { pagamenti: ["p"], mesi_nuovi: ["m"] }, error: null });
    apri();
    fireEvent.click(screen.getAllByRole("checkbox")[2]);
    fireEvent.click(screen.getByRole("button", { name: /^Segna/ }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalled());
    expect(stato.rpc.mock.calls[0][1].p_righe[2]).toEqual({ service_client_id: "c", periodo: "2026-12-01", dovuto: 400, importo: 400 });
  });

  it("non accetta più soldi dei mesi scelti", () => {
    apri();
    fireEvent.change(screen.getByLabelText("Totale entrato €"), { target: { value: "701" } });
    expect(screen.getByRole("alert").textContent).toContain("in più");
    expect(screen.getByRole("button", { name: /^Segna/ })).toHaveProperty("disabled", true);
  });

  it("si chiude se i mesi sono cambiati, resta aperta se manca la rete", async () => {
    stato.rpc.mockResolvedValueOnce({ data: null, error: { code: "08006", message: "Failed to fetch" } });
    const onClose = apri();
    fireEvent.click(screen.getByRole("button", { name: /^Segna/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    stato.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "Un mese è stato modificato nel frattempo: non ho registrato niente." } });
    fireEvent.click(screen.getByRole("button", { name: /^Segna/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("un pagamento si toglie solo al secondo tocco", async () => {
    stato.rpc.mockResolvedValue({ data: null, error: null });
    conQuery(<PagamentoModificabile pagamento={{ id: "p", importo: 150, data: "2026-11-12" }} disabled={false} onFatto={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Correggi il pagamento/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Togli" }));
    expect(stato.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sì, toglilo" }));
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("aedix_correggi_pagamento", { p_id: "p", p_importo: 0, p_data: "2026-11-12", p_prima_importo: 150, p_prima_data: "2026-11-12" }));
  });
});
