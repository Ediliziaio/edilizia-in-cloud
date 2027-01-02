/**
 * I campi propri dell'azienda nell'elenco dei rapportini (08/12/2026, Lotto 6): colonne
 * scegliibili e ordinabili, filtri per valore, totale del periodo guardato.
 *
 * Qui si controlla la cosa che i tipi non vedono: che la colonna compaia davvero, che la
 * cella finisca sotto la sua intestazione (il modo tipico di rompere una tabella) e che la
 * scelta resti scritta nella preferenza con **entrambi** gli elenchi, `ordine` e `nascoste`:
 * con uno solo una colonna aggiunta domani non comparirebbe più a chi ha toccato le
 * impostazioni, senza nessun errore.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrdineRapportiniCampo } from "@/components/orders/OrdineRapportiniCampo";
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

const campo = (p: Partial<CampoModulo> & { chiave: string; etichetta: string }): CampoModulo => ({
  tipo: "text", obbligatorio: false, chi: "tutti", ditte: "tutti", quando: "sempre",
  livello: "rapportino", stampa: "interno", ...p,
});

const SCHEMA: ModuloSchema = {
  ...SCHEMA_COME_OGGI,
  campi: [
    campo({ chiave: "mq", etichetta: "Mq posati", tipo: "number", unita: "mq", livello: "fase" }),
    campo({ chiave: "ditta", etichetta: "Ditta in cantiere", tipo: "select", opzioni: ["Alfa", "Beta"] }),
  ],
};

const RAPPORTINI = [
  {
    id: "r1", stato: "approvato", data_lavoro: "2026-12-04", ore_lavorate: 8, descrizione_lavori: "Fondazioni",
    autore: { first_name: "Chiara", last_name: "V" },
    campi_extra: [
      { chiave: "mq", etichetta: "Mq posati", tipo: "number", valore: 12, unita: "mq", stampa: "interno", phase_id: "f1", fase_nome: "Scavo" },
      { chiave: "mq", etichetta: "Mq posati", tipo: "number", valore: 3, unita: "mq", stampa: "interno", phase_id: "f2", fase_nome: "Getto" },
      { chiave: "ditta", etichetta: "Ditta in cantiere", tipo: "select", valore: "Alfa", stampa: "interno" },
    ],
  },
  {
    id: "r2", stato: "inviato", data_lavoro: "2026-12-02", ore_lavorate: 6, descrizione_lavori: "Muratura",
    autore: { first_name: "Sauro", last_name: "S" },
    campi_extra: [{ chiave: "ditta", etichetta: "Ditta in cantiere", tipo: "select", valore: "Beta", stampa: "interno" }],
  },
];

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" }, role: "company_staff", profile: { company_id: "azienda" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: false, canViewCosts: false, canViewOrderAmounts: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
// Dall'unione col lotto 1 l'elenco contiene anche il selettore del modulo della commessa:
// qui l'azienda ha un modulo solo, e quel selettore non si disegna nemmeno.
vi.mock("@/hooks/useModuliCantiere", () => ({
  useModuloRapportino: () => ({ schema: SCHEMA, isLoading: false, isError: false }),
  useModuliAzienda: () => ({ data: [] as { id: string; nome: string }[] }),
  useModuloScelto: () => ({ data: null as { id: string; nome: string } | null }),
  useScegliModulo: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "order-campo-rapportini" ? RAPPORTINI : queryKey[0] === "order-campo-fasi-nomi" ? new Map() : [],
    isLoading: false, isError: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));

const CHIAVE = "colonne-commessa_rapportini-v1:utente:azienda";
const mostra = () => render(<OrdineRapportiniCampo orderId="commessa" />);
const teste = () => screen.getAllByRole("columnheader").map((t) => t.textContent?.trim());
const apriColonne = () => fireEvent.click(screen.getByRole("button", { name: "Colonne" }));

beforeEach(() => localStorage.clear());

function scegliFiltro(campo: string, valore: string) {
  Element.prototype.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("combobox", { name: campo }));
  fireEvent.click(screen.getByRole("option", { name: valore }));
}
afterEach(cleanup);

describe("le colonne dei campi propri", () => {
  it("di serie sono spente: l'elenco è quello di prima", () => {
    mostra();
    expect(teste()).toEqual(["Giorno", "Chi", "Lavori", "Ore", "Avanzamento", "Allegati", "Stato", "Azioni"]);
    expect(localStorage.getItem(CHIAVE)).toBeNull();
  });

  it("si accendono dal pannellino, al loro posto, e la scelta si salva con i due elenchi", () => {
    mostra();
    apriColonne();
    fireEvent.click(screen.getByLabelText("Mq posati"));
    expect(teste()).toContain("Mq posati");
    const salvata = JSON.parse(localStorage.getItem(CHIAVE) ?? "{}");
    expect(salvata.ordine).toContain("campo:mq");
    // L'altro campo resta fra le nascoste: domani una colonna nuova si vedrà comunque.
    expect(salvata.nascoste).toContain("campo:ditta");
  });

  it("la cella sta sotto la sua intestazione, con i valori di tutte le fasi", () => {
    localStorage.setItem(CHIAVE, JSON.stringify({ ordine: ["giorno", "campo:mq", "campo:ditta"], nascoste: ["chi", "lavori", "ore", "avanzamento", "allegati", "stato"] }));
    mostra();
    expect(teste()).toEqual(["Giorno", "Mq posati", "Ditta in cantiere", "Azioni"]);
    const righe = screen.getAllByRole("row").filter((r) => within(r).queryAllByRole("cell").length > 0);
    const celle = within(righe[0]).getAllByRole("cell").map((c) => c.textContent?.trim());
    expect(celle[1]).toBe("12 mq (Scavo) · 3 mq (Getto)");
    expect(celle[2]).toBe("Alfa");
    // Il rapportino che non ha quel campo mostra un trattino, non una cella fuori posto.
    expect(within(righe[1]).getAllByRole("cell")[1].textContent?.trim()).toBe("—");
  });

  /* Chiesto al collaudo dell'unione (08/12/2026): accesa, la colonna deve anche ORDINARE.
     Una colonna che si vede ma non si clicca è un elenco a metà, e nessun tipo lo direbbe. */
  it("accesa, ordina l'elenco per il valore del campo", () => {
    localStorage.setItem(CHIAVE, JSON.stringify({ ordine: ["giorno", "campo:ditta"], nascoste: ["chi", "lavori", "ore", "avanzamento", "allegati", "stato"] }));
    mostra();
    const primaColonna = () => screen.getAllByRole("row")
      .filter((r) => within(r).queryAllByRole("cell").length > 0)
      .map((r) => within(r).getAllByRole("cell")[1].textContent?.trim());
    // Di partenza l'elenco è per data, dal più recente: Alfa (04/12) prima di Beta (02/12).
    expect(primaColonna()).toEqual(["Alfa", "Beta"]);
    fireEvent.click(screen.getByRole("button", { name: /Ditta in cantiere/ }));
    expect(primaColonna()).toEqual(["Alfa", "Beta"]);
    fireEvent.click(screen.getByRole("button", { name: /Ditta in cantiere/ }));
    expect(primaColonna()).toEqual(["Beta", "Alfa"]);
  });

  it("si riordinano con le frecce del pannellino", () => {
    localStorage.setItem(CHIAVE, JSON.stringify({ ordine: ["giorno", "campo:mq", "campo:ditta"], nascoste: ["chi", "lavori", "ore", "avanzamento", "allegati", "stato"] }));
    mostra();
    apriColonne();
    fireEvent.click(screen.getByRole("button", { name: "Sposta Ditta in cantiere a sinistra" }));
    expect(teste()).toEqual(["Giorno", "Ditta in cantiere", "Mq posati", "Azioni"]);
  });
});

describe("i filtri sui campi propri", () => {
  const apriFiltri = () => fireEvent.click(screen.getByRole("button", { name: /Filtra per campo/ }));

  it("una regola su una scelta lascia solo i rapportini che la soddisfano", () => {
    mostra();
    apriFiltri();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un filtro" }));
    scegliFiltro("Campo da filtrare", "Ditta in cantiere");
    scegliFiltro("Valore", "Beta");
    expect(screen.getByText("1 di 2 rapportini con questi filtri")).toBeInTheDocument();
    expect(screen.getByText("Muratura")).toBeInTheDocument();
    expect(screen.queryByText("Fondazioni")).toBeNull();
  });

  it("l'intervallo su un numero per fase prende chi ha una fase dentro l'intervallo", () => {
    mostra();
    apriFiltri();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un filtro" }));
    fireEvent.change(screen.getByLabelText("Da"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("A"), { target: { value: "20" } });
    expect(screen.getByText("1 di 2 rapportini con questi filtri")).toBeInTheDocument();
    expect(screen.getByText("Fondazioni")).toBeInTheDocument();
  });

  it("una regola senza valore non filtra e non si conta", () => {
    mostra();
    apriFiltri();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un filtro" }));
    expect(screen.queryByText(/rapportini con questi filtri/)).toBeNull();
    expect(screen.getByText("Fondazioni")).toBeInTheDocument();
    expect(screen.getByText("Muratura")).toBeInTheDocument();
  });

  it("il totale del periodo compare solo con un filtro attivo", () => {
    mostra();
    expect(screen.queryByText("Con questi filtri")).toBeNull();
    apriFiltri();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un filtro" }));
    scegliFiltro("Campo da filtrare", "Ditta in cantiere");
    scegliFiltro("Valore", "Alfa");
    expect(screen.getByText("Con questi filtri")).toBeInTheDocument();
    expect(screen.getByText("15 mq")).toBeInTheDocument();
    expect(screen.getByText("su 1 rapportini")).toBeInTheDocument();
  });
});
