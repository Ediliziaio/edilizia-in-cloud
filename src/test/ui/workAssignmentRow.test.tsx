import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkAssignmentRow } from "@/components/orders/WorkAssignmentRow";
import { assignment } from "../fixtures/workPlanning";
import { setupRadixMenus, scegliNelMenu } from "@/test/helpers/radixMenus";
setupRadixMenus();

const permissions = vi.hoisted(() => ({ canEditOrders: true, canViewCosts: true, canManagePayments: true, canViewEmployees: true, canViewPersone: true, canManagePurchasing: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permissions }));
const contratti = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: contratti } }));
const update = vi.fn();
const remove = vi.fn();
const props = () => ({ assignment: assignment(), employees: [{ id: "e1", label: "Mario Rossi" }], externalTeams: [{ id: "s1", label: "Edil Alfa" }],
  phases: [{ id: "p1", name: "Opere murarie" }], onUpdate: update, onDelete: remove });
const edit = () => fireEvent.click(screen.getByRole("button", { name: "Gestisci Mario Rossi" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); Object.assign(permissions, { canEditOrders: true, canViewCosts: true, canManagePayments: true, canViewEmployees: true, canViewPersone: true, canManagePurchasing: false }); update.mockResolvedValue(undefined); remove.mockResolvedValue(undefined); });

describe("Assegnazione manodopera", () => {
  it("collega esplicitamente la ditta senza riscrivere importi né scegliere il primo contratto", async () => {
    const client = new QueryClient();
    const ditta = assignment({ executor_type: "esterno", source: "team", employee_id: null, external_team_id: "s1",
      commessaDitta: { azienda: "a", ordine: "o", ditta: "d" } });
    const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [{ id: "c", numero_contratto: "C1", descrizione_lavori: "Posa", stato: "attivo" }] }) };
    contratti.mockReturnValue(q);
    Object.assign(permissions, { canViewSubappaltatori: true, canViewSubappaltatoriAmministrazione: true });
    try {
      render(<QueryClientProvider client={client}><WorkAssignmentRow {...props()} assignment={ditta} /></QueryClientProvider>);
      expect(contratti).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /Gestisci Edil Alfa/ }));
      await screen.findByText("Nessun collegamento manuale");
      expect(q.eq).toHaveBeenCalledWith("company_id", "a");
      expect(q.eq).toHaveBeenCalledWith("order_id", "o");
      expect(q.eq).toHaveBeenCalledWith("scheda.campo_subappaltatore_id", "d");
      await scegliNelMenu("Contratto di subappalto", "C1 · Posa · attivo");
      save();
      await waitFor(() => expect(update).toHaveBeenCalledWith({ ce_contratto_id: "c" }));
    } finally {
      Object.assign(permissions, { canViewSubappaltatori: false, canViewSubappaltatoriAmministrazione: false });
      client.clear();
    }
  });
  it("ditta senza costo previsto: propone in un clic quanto valgono le voci della lavorazione", async () => {
    const ditta = assignment({ executor_type: "esterno", source: "team", employee_id: null, external_team_id: "s1", cost_preventivo: 0 } as never);
    const { rerender } = render(<WorkAssignmentRow {...props()} assignment={ditta} previstoVoci={750} />);
    expect(screen.getByText(/Senza costo previsto: le voci della lavorazione valgono 750,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Usa 750,00/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ cost_preventivo: 750, costo_origine: "preventivo" }));
    // Con un previsto già scritto, o senza voci, nessuna proposta.
    rerender(<WorkAssignmentRow {...props()} assignment={{ ...ditta, cost_preventivo: 500 }} previstoVoci={750} />);
    expect(screen.queryByRole("button", { name: /Usa 750,00/ })).not.toBeInTheDocument();
    rerender(<WorkAssignmentRow {...props()} assignment={ditta} previstoVoci={0} />);
    expect(screen.queryByText(/Senza costo previsto/)).not.toBeInTheDocument();
  });
  it("nella vista compatta distingue ore non rilevate da zero registrato", () => {
    const p = props(); const {rerender} = render(<WorkAssignmentRow {...p} compact assignment={assignment({hours: null})} />);
    expect(screen.getByText("Ore da rilevare")).toBeInTheDocument();
    rerender(<WorkAssignmentRow {...p} compact assignment={assignment({hours: 0})} />);
    expect(screen.getByText("0 h registrate")).toBeInTheDocument();
  });
  it("mostra identità e ore senza campi di costo in modifica immediata", () => {
    render(<WorkAssignmentRow {...props()} />);
    expect(screen.getByText("Dipendente")).toBeInTheDocument();
    expect(screen.getByText("4 h registrate")).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
  it("sposta una riga esistente senza ricreare o riscrivere costi", async () => {
    render(<WorkAssignmentRow {...props()} />); edit();
    await scegliNelMenu("Lavorazione assegnata", "Opere murarie"); save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ phase_id: "p1" }));
    expect(remove).not.toHaveBeenCalled();
  });
  it("annullare non salva note o costi", () => {
    render(<WorkAssignmentRow {...props()} />); edit();
    fireEvent.change(screen.getByLabelText("Attività e accordi"), { target: { value: "Bozza" } });
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(update).not.toHaveBeenCalled(); edit(); expect(screen.getByLabelText("Attività e accordi")).toHaveValue("Posa rivestimenti");
  });
  it("non riscrive costi aggiornati da un rapportino mentre il dialog è aperto", async () => {
    const p = props(); const { rerender } = render(<WorkAssignmentRow {...p} />); edit();
    rerender(<WorkAssignmentRow {...p} assignment={assignment({ cost_consuntivo: 300, hours: 10 })} />);
    fireEvent.change(screen.getByLabelText("Attività e accordi"), { target: { value: "Nuova nota" } }); save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ notes: "Nuova nota" }));
  });
  it("mantiene aperta la bozza dopo errore e consente il retry", async () => {
    update.mockRejectedValueOnce(new Error("offline"));
    render(<WorkAssignmentRow {...props()} />); edit();
    fireEvent.change(screen.getByLabelText("Attività e accordi"), { target: { value: "Nuova nota" } }); save();
    await screen.findByRole("alert"); expect(screen.getByLabelText("Attività e accordi")).toHaveValue("Nuova nota");
    save(); await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument()); expect(update).toHaveBeenCalledTimes(2);
  });
  it("rifiuta ore e costi negativi", () => {
    render(<WorkAssignmentRow {...props()} />); edit();
    fireEvent.change(screen.getByLabelText("Ore registrate"), { target: { value: "-2" } }); save();
    expect(screen.getByRole("alert")).toBeInTheDocument(); expect(update).not.toHaveBeenCalled();
  });
  it("rispetta la sola lettura", () => {
    permissions.canEditOrders = false; render(<WorkAssignmentRow {...props()} />);
    expect(screen.queryByRole("button", { name: /Gestisci/ })).not.toBeInTheDocument();
  });
  it("senza «Costi e Personale» sposta la persona di fase, ma note e costi non si vedono e non partono (14/11/2026)", async () => {
    permissions.canViewCosts = false; render(<WorkAssignmentRow {...props()} />); edit();
    expect(screen.queryByText("Costi e registrazione pagamento")).not.toBeInTheDocument();
    expect(screen.queryByText("Budget")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Attività e accordi")).not.toBeInTheDocument();
    expect(screen.getByText(/li scrive chi ha il permesso «Costi e Personale»/)).toBeInTheDocument();
    await scegliNelMenu("Lavorazione assegnata", "Opere murarie"); save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ phase_id: "p1" }));
  });
  it("con le note di «Costi e Personale» la nota si salva", async () => {
    render(<WorkAssignmentRow {...props()} />); edit();
    fireEvent.change(screen.getByLabelText("Attività e accordi"), { target: { value: "Nota operativa" } }); save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ notes: "Nota operativa" }));
  });
  it("un rifiuto del database si legge col suo motivo, non come «riprova» (14/11/2026)", async () => {
    update.mockRejectedValueOnce(new Error("Il dato «note» lo cambia solo chi ha il permesso «Costi e Personale»."));
    render(<WorkAssignmentRow {...props()} />); edit();
    fireEvent.change(screen.getByLabelText("Attività e accordi"), { target: { value: "Nota" } }); save();
    expect(await screen.findByRole("alert")).toHaveTextContent(/«Costi e Personale»/);
  });
  it("la ditta su una fase non si gestisce senza «Costi»: il database la rifiuterebbe", () => {
    permissions.canViewCosts = false;
    render(<WorkAssignmentRow {...props()} assignment={assignment({ executor_type: "esterno", source: "team", employee_id: null as null, external_team_id: "s1" })} />);
    expect(screen.queryByRole("button", { name: "Gestisci Edil Alfa" })).not.toBeInTheDocument();
  });
  it("non abilita il pagamento senza permesso", () => {
    permissions.canManagePayments = false; render(<WorkAssignmentRow {...props()} />); edit();
    expect(screen.queryByRole("switch", { hidden: true })).not.toBeInTheDocument();
  });
  it("distingue la squadra esterna e non espone ore che non sarebbero salvate", () => {
    render(<WorkAssignmentRow {...props()} assignment={assignment({ executor_type: "esterno", source: "team", employee_id: null as null, external_team_id: "s1" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Gestisci Edil Alfa" }));
    expect(screen.queryByLabelText("Ore registrate")).not.toBeInTheDocument();
  });
  it("richiede conferma prima di rimuovere la riga economica", () => {
    render(<WorkAssignmentRow {...props()} />); edit(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument(); expect(remove).not.toHaveBeenCalled();
  });
  it("accetta costi italiani con migliaia senza troncare le cifre", async () => {
    render(<WorkAssignmentRow {...props()} />); edit(); fireEvent.click(screen.getByText("Costi e registrazione pagamento"));
    const budget=screen.getByLabelText("Costo previsto €"); const cost=screen.getByLabelText("Costo consuntivo €");
    expect(budget).toHaveAttribute("inputmode","decimal");
    for(const value of ["12","12,","12,50","1.234,56"]){fireEvent.change(budget,{target:{value}});expect(budget).toHaveValue(value);}
    fireEvent.blur(budget);expect(budget).toHaveValue("1.234,56");fireEvent.change(cost,{target:{value:"9.876,54"}});save();
    await waitFor(()=>expect(update).toHaveBeenCalledWith({cost_preventivo:1234.56,cost_consuntivo:9876.54}));
  });
  it("accetta ore con virgola senza confonderle con le migliaia", async () => {
    render(<WorkAssignmentRow {...props()} />); edit();fireEvent.change(screen.getByLabelText("Ore registrate"),{target:{value:"1,500"}});save();
    await waitFor(()=>expect(update).toHaveBeenCalledWith({hours:1.5}));
  });
  it.each(["1e3","1,5abc","10.000.000.000,00"])("non salva il costo invalido %s", value => {
    render(<WorkAssignmentRow {...props()} />);edit();fireEvent.click(screen.getByText("Costi e registrazione pagamento"));fireEvent.change(screen.getByLabelText("Costo previsto €"),{target:{value}});save();
    expect(update).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});

describe("previsto scritto diverso dalle voci (Dimora, 31/10/2026)", () => {
  it("resta quello scritto; un pallino rosso mostra la differenza", async () => {
    const ditta = assignment({ executor_type: "esterno", source: "team", employee_id: null, external_team_id: "s1", cost_preventivo: 11500, costo_origine: "manuale" } as never);
    render(<WorkAssignmentRow {...props()} assignment={ditta} previstoVoci={30234} />);
    fireEvent.click(screen.getByRole("button", { name: "Il costo previsto è diverso dalle voci della lavorazione" }));
    expect(await screen.findByText("Diverso dalle voci della lavorazione")).toBeInTheDocument();
    expect(screen.getAllByText(/30\.234,00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/18\.734,00/)).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });
  it("niente pallino se il previsto viene dalle voci o la differenza è minima", () => {
    const base = { executor_type: "esterno" as const, source: "team" as const, employee_id: null as string | null, external_team_id: "s1" };
    const { rerender } = render(<WorkAssignmentRow {...props()} assignment={assignment({ ...base, cost_preventivo: 750, costo_origine: "preventivo" } as never)} previstoVoci={850} />);
    expect(screen.queryByRole("button", { name: /diverso dalle voci/ })).not.toBeInTheDocument();
    rerender(<WorkAssignmentRow {...props()} assignment={assignment({ ...base, cost_preventivo: 750, costo_origine: "manuale" } as never)} previstoVoci={752} />);
    expect(screen.queryByRole("button", { name: /diverso dalle voci/ })).not.toBeInTheDocument();
  });
});
