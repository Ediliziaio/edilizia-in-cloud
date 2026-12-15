import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const queries = vi.hoisted(() => ({ keys: [] as unknown[][] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => (queries.keys.push(queryKey), { isLoading: false, isError: false, data: [
    { id: "1", parent_id: null as null, nome: "Diagnosi", stato: "da_fare", assigned_to: null as null, squadra_id: null as null, dal: "2026-12-01", al: null as null, posizione: 0, versione: 1 },
    { id: "2", parent_id: "1", nome: "Verifica serratura", stato: "in_corso", assigned_to: "p1", squadra_id: null as null, posizione: 0, versione: 1 },
    { id: "3", parent_id: null as null, nome: "Riparazione", al:"2000-01-01", stato: "da_fare", assigned_to: null as null, squadra_id: null as null, posizione: 1, versione: 1 },
  ] }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
import { LavorazioniAssistenza } from "@/components/tickets/LavorazioniAssistenza";

afterEach(() => { cleanup(); queries.keys.length = 0; });
describe("lavorazioni assistenza", () => {
  it("cerca le sottofasi e consente di aprire e chiudere le fasi", () => {
    render(<LavorazioniAssistenza ticketId="t1" companyId="c1" canEdit staff={[{ id: "p1", first_name: "Mario", last_name: "Rossi" }]} squadre={[]} />);
    expect(screen.queryByText("Verifica serratura")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Cerca e filtra"));
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca una lavorazione" }), { target: { value: "serratura" } });
    expect(screen.getByText("Verifica serratura")).toBeVisible();
    expect(screen.queryByText("Riparazione",{selector:"span"})).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Chi svolge Verifica serratura" })).toHaveValue("u:p1");
    fireEvent.click(screen.getByRole("button", { name: "Chiudi Diagnosi" }));
    expect(screen.queryByText("Verifica serratura")).not.toBeInTheDocument();
  });
  it("filtra le lavorazioni per stato senza nascondere la fase della sottofase", () => {
    render(<LavorazioniAssistenza ticketId="t1" companyId="c1" canEdit staff={[]} squadre={[]} />);
    fireEvent.click(screen.getByText("Cerca e filtra"));
    fireEvent.change(screen.getByRole("combobox", { name: "Filtra per stato" }), { target: { value: "in_corso" } });
    expect(screen.getByText("Diagnosi")).toBeVisible();
    expect(screen.getByText("Verifica serratura")).toBeVisible();
    expect(screen.queryByText("Riparazione",{selector:"span"})).not.toBeInTheDocument();
    expect(screen.getByLabelText("Inizio Verifica serratura")).toBeEnabled();
  });
  it("calcola l'avanzamento sulle voci senza contare anche la fase contenitore", () => {
    render(<LavorazioniAssistenza ticketId="t1" companyId="c1" canEdit staff={[]} squadre={[]} />);
    expect(screen.getByText('2 fasi · 0/2 lavorazioni completate')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Avanzamento lavorazioni' })).toHaveAttribute('aria-valuenow', '0');
  });
  it("usa una sorgente distinta per le fasi proprie della manutenzione", () => {
    render(<LavorazioniAssistenza impiantoId="i1" companyId="c1" canEdit staff={[]} squadre={[]} />);
    expect(queries.keys).toContainEqual(["manutenzione-lavorazioni", "c1", "i1"]);
    expect(screen.getByRole("textbox", { name: "Nome fase" })).toBeEnabled();
  });
  it("apre la programmazione nella data salvata solo se il ruolo può vederla", () => {
    const { rerender } = render(<LavorazioniAssistenza impiantoId="i1" companyId="c1" canEdit staff={[]} squadre={[]} />);
    expect(screen.queryByRole("link", { name: /Programmazione per Diagnosi/ })).not.toBeInTheDocument();
    rerender(<LavorazioniAssistenza impiantoId="i1" companyId="c1" canEdit staff={[]} squadre={[]} puoVedereProgrammazione />);
    expect(screen.getByRole("link", { name: /Programmazione per Diagnosi/ })).toHaveAttribute("href", "/azienda/ordini?tab=programmazione&giorno=2026-12-01");
  });
});

it("filtra le singole lavorazioni e conserva il contesto della fase", () => {
  render(<LavorazioniAssistenza ticketId="t1" companyId="c1" canEdit={false} staff={[{ id: "p1", first_name: "Mario", last_name: "Rossi" }]} squadre={[]} />);
  fireEvent.click(screen.getByRole("button", {name: "Da assegnare · 1"}));
  expect(screen.queryByText("Diagnosi")).toBeNull();
  expect(screen.getByText("Riparazione",{selector:"span"})).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name: "Scadute · 1"}));
  expect(screen.getByText("Scaduta")).toBeVisible();
  fireEvent.click(screen.getByText("Azzera filtri"));
  fireEvent.click(screen.getByText("Cerca e filtra"));
  fireEvent.change(screen.getByLabelText("Cerca una lavorazione"), {target:{value:"rossi"}});
  expect(screen.getByText("Diagnosi")).toBeVisible();
  expect(screen.getByLabelText("Stato Verifica serratura")).toBeDisabled();
  expect(screen.queryByText("Riparazione",{selector:"span"})).toBeNull();
});

it("prepara le fasi della manutenzione e blocca date invertite", () => {
  render(<LavorazioniAssistenza impiantoId="i1" companyId="c1" canEdit staff={[]} squadre={[]} />);
  expect(screen.queryByLabelText("Cerca una lavorazione")).toBeNull();
  fireEvent.click(screen.getByText("Manutenzione periodica"));
  expect(screen.getByLabelText("Fase 1")).toHaveValue("Controllo iniziale");
  fireEvent.click(screen.getByText(/Tecnico e date per tutte/));
  fireEvent.change(screen.getByLabelText("Inizio previsto"),{target:{value:"2026-12-20"}});
  fireEvent.change(screen.getByLabelText("Fine prevista"),{target:{value:"2026-12-19"}});
  expect(screen.getByText("Aggiungi lavorazioni (4)")).toBeDisabled();
});

it("esclude le fasi presenti e permette di cambiare il modello senza perdere la bozza",()=>{
  render(<LavorazioniAssistenza ticketId="t1" companyId="c1" canEdit staff={[]} squadre={[]} />);
  fireEvent.change(screen.getByLabelText("Nome fase"),{target:{value:"Misure"}});
  fireEvent.click(screen.getByRole("button",{name:"Riparazione"}));
  expect(screen.getByLabelText("Fase 1")).toHaveValue("Preparazione materiali");
  fireEvent.click(screen.getByLabelText("Rimuovi fase 1"));
  expect(screen.getByLabelText("Fase 1")).toHaveValue("Collaudo");
  fireEvent.click(screen.getByText("Annulla"));
  expect(screen.getByLabelText("Nome fase")).toHaveValue("Misure");
});
