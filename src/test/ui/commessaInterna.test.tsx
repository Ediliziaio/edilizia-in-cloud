import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), budget: null as number | null, consuntivo: 0 as number | null, costi: true, fasi: 0 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: m.costi }) }));
vi.mock("@/lib/economiaCommesse", () => ({ leggiEconomiaCommesse: async () => [{ consuntivo: m.consuntivo }] }));
vi.mock("@/hooks/useCostoPrevistoCommessa", () => ({ useCostoPrevistoCommessa: () => ({ costo: m.fasi, isLoading: false, isError: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: m.rpc,
  from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: m.budget === null ? null : { budget: m.budget }, error: null as null | Error }) }; return q; },
} }));

import { CommessaInternaDialog } from "@/components/orders/CommessaInternaDialog";
import { OrderTypeChoiceDialog } from "@/components/orders/OrderTypeChoiceDialog";
import { SpesoSuPrevisto } from "@/components/orders/SpesoSuPrevisto";
import { eInterna, quotaSpesa } from "@/lib/orders/commessaInterna";

const mostra = (ui: React.ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => { m.rpc.mockReset().mockResolvedValue({ data: "nuova", error: null }); m.budget = null; m.consuntivo = 0; m.costi = true; m.fasi = 0; });

describe("creazione", () => {
  it("due campi: nome e budget scritto all'italiana", async () => {
    const salvata = vi.fn();
    mostra(<CommessaInternaDialog onClose={() => {}} onSalvata={salvata} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Crea commessa" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome del lavoro"), { target: { value: " Capannone " } });
    fireEvent.change(screen.getByLabelText(/Quanto pensi di spendere/), { target: { value: "50.000" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea commessa" }));
    await waitFor(() => expect(salvata).toHaveBeenCalledWith("nuova"));
    expect(m.rpc).toHaveBeenCalledWith("commessa_interna_salva", { p_azienda: "azienda", p_nome: "Capannone", p_commessa: null, p_budget: 50000, p_con_budget: true, p_indirizzo: null });
  });
  it("un importo sbagliato non si salva; senza budget sì", async () => {
    mostra(<CommessaInternaDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Nome del lavoro"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText(/Quanto pensi/), { target: { value: "abc" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Scrivi un importo valido.");
    expect(screen.getByRole("button", { name: "Crea commessa" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Quanto pensi/), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Crea commessa" })).toBeEnabled();
  });
  it("chi non vede i costi non vede né tocca il budget", async () => {
    m.costi = false;
    mostra(<CommessaInternaDialog commessa={{ id: "c", nome: "Ufficio", budget: null, indirizzo: "Via Po" }} onClose={() => {}} />);
    expect(screen.queryByLabelText(/Quanto pensi/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("commessa_interna_salva", expect.objectContaining({ p_commessa: "c", p_con_budget: false, p_indirizzo: "Via Po" })));
  });
});

describe("speso su previsto", () => {
  it("sotto il budget: quanto resta", async () => {
    m.budget = 50000; m.consuntivo = 12500;
    mostra(<SpesoSuPrevisto orderId="c" onApriCosti={() => {}} onModificaBudget={() => {}} />);
    expect(await screen.findByText(/su .*50\.000.* previsti/)).toBeInTheDocument();
    expect(screen.getByText(/restano .*37\.500/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
  });
  it("oltre il budget lo dice", async () => {
    m.budget = 1000; m.consuntivo = 1200;
    mostra(<SpesoSuPrevisto orderId="c" onApriCosti={() => {}} />);
    expect(await screen.findByText(/200.* oltre il previsto/)).toBeInTheDocument();
  });
  it("senza budget usa il previsto delle lavorazioni, e senza niente mostra solo lo speso", async () => {
    m.fasi = 800; m.consuntivo = 400;
    const { unmount } = mostra(<SpesoSuPrevisto orderId="c" onApriCosti={() => {}} onModificaBudget={() => {}} />);
    expect(await screen.findByText(/su .*800.* previsti/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scrivi il budget" })).toBeInTheDocument();
    unmount(); m.fasi = 0;
    mostra(<SpesoSuPrevisto orderId="c" onApriCosti={() => {}} />);
    expect(await screen.findByText(/400/)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
  it("se il conto non si legge non finge zero", async () => {
    m.consuntivo = null;
    mostra(<SpesoSuPrevisto orderId="c" onApriCosti={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere");
  });
  it("la quota", () => {
    expect(quotaSpesa(10, 0)).toBeNull();
    expect(quotaSpesa(10, null)).toBeNull();
    expect(quotaSpesa(150, 100)).toEqual({ percento: 150, resta: 0, oltre: 50 });
    expect(eInterna({ order_type: "interna" })).toBe(true);
    expect(eInterna(null)).toBe(false);
  });
});

describe("«Nuova commessa» in tre gruppi", () => {
  it("ogni tipo nel suo gruppo, e la commessa interna si apre", () => {
    const interna = vi.fn();
    mostra(<OrderTypeChoiceDialog open onOpenChange={() => {}} appaltatore modelliGenerali={["appalto", "manutenzione", "sviluppo"]} commessaInterna onScegliInterna={interna} />);
    const gruppo = (nome: string) => within(screen.getByRole("region", { name: nome })).getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(gruppo("Per un cliente")).toEqual(["Commessa cliente", "Lavoro per appaltatore"]);
    expect(gruppo("Più lavori insieme")).toHaveLength(2);
    expect(gruppo("Per te")[0]).toBe("Commessa interna");
    fireEvent.click(screen.getByRole("button", { name: /Commessa interna/ }));
    expect(interna).toHaveBeenCalled();
  });
  it("i gruppi vuoti non si vedono", () => {
    mostra(<OrderTypeChoiceDialog open onOpenChange={() => {}} commessaInterna />);
    expect(screen.queryByRole("region", { name: "Più lavori insieme" })).toBeNull();
  });
});
