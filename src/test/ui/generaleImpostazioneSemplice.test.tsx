import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

/** Impostazioni → Tipi di commessa, e la finestra che crea una commessa generale. */
const m = vi.hoisted(() => ({
  modelli: [] as string[], commessaCliente: true, disponibile: true, appaltatore: false, margini: true, salva: vi.fn(), rileggi: vi.fn(),
  avvia: vi.fn(), navigate: vi.fn(), cambia: vi.fn(), piano: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: undefined as undefined }) }));
vi.mock("@/hooks/useAppaltatoreModule", () => ({ useAppaltatoreModuleEnabled: () => m.appaltatore }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewMargins: m.margini }) }));
vi.mock("@/hooks/useCommesseGenerali", () => ({
  messaggioGenerale: () => "errore",
  useImpostazioniCommesseGenerali: () => ({ modelli: m.modelli, disponibile: m.disponibile, isLoading: false, refetch: m.rileggi, salva: { mutate: m.salva, isPending: false }, commessaCliente: m.commessaCliente, commessaInterna: false, salvaCommessaInterna: { mutate: vi.fn(), isPending: false }, salvaCommessaCliente: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock("@/hooks/useAvviaGenerale", () => ({ useAvviaGenerale: () => ({ mutate: m.avvia, isPending: false }) }));
vi.mock("@/hooks/useGeneralePiano", () => ({ messaggioPiano: () => "errore", useNuovaVersionePiano: () => ({ mutate: m.piano, isPending: false }) }));
vi.mock("@/components/orders/generali/ScegliCliente", () => ({ ScegliCliente: ({ onCambia }: { onCambia: (v: string) => void }): ReactElement => <button type="button" onClick={() => onCambia("cli")}>Cliente</button> }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => m.navigate,
}));
import { NuovaGeneraleDialog } from "@/components/orders/generali/NuovaGeneraleDialog";
import { PrimoPiano } from "@/components/orders/generali/piano/PrimoPiano";
import { valoreDaMostrare, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import CommesseGeneraliConfig from "@/components/settings/CommesseGeneraliConfig";

// Il mondo finto dei test non ha ResizeObserver: gli interruttori nel dialogo lo chiedono.
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  m.modelli = []; m.commessaCliente = true; m.disponibile = true; m.appaltatore = false; m.margini = true;
});

const disegna = () => render(<MemoryRouter><CommesseGeneraliConfig puoModificare /></MemoryRouter>);

const crea = (iniziale: "sviluppo" | "appalto" | "compravendita") => render(<MemoryRouter><NuovaGeneraleDialog open onOpenChange={vi.fn()} iniziale={iniziale} onCambiaTipo={m.cambia} /></MemoryRouter>);

describe("tipi di commessa in Impostazioni", () => {
  it("dice a chi serve ogni tipo, senza elencare commesse e senza offrire di crearne", () => {
    m.modelli = ["appalto", "sviluppo"];
    disegna();
    expect(screen.getAllByRole("switch")).toHaveLength(7);
    expect(screen.getByText(/Un contratto con un committente/)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Manutenzioni" })).not.toBeChecked();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/azienda/impostazioni/cartelle-documenti#documenti-generali"]);
  });

  it("i documenti richiesti si propongono solo se c'è almeno un tipo di commessa generale", () => {
    disegna();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("il lavoro per appaltatore si vede solo a chi ce l'ha, e non finge di potersi spegnere", () => {
    disegna();
    expect(screen.queryByText("Lavoro per appaltatore")).not.toBeInTheDocument();
    cleanup();
    m.appaltatore = true;
    disegna();
    expect(screen.getByText("Lavoro per appaltatore")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Lavoro per appaltatore" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Attivo");
  });

  it("se le scelte non si leggono non mostra interruttori spenti: lo dice e si riprova", () => {
    m.disponibile = false;
    disegna();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(m.rileggi).toHaveBeenCalled();
  });

  it("l'ultima scelta accesa non si può spegnere, da qualunque parte stia", () => {
    disegna();
    expect(screen.getByRole("switch", { name: "Commessa cliente" })).toBeDisabled();
    cleanup();
    m.commessaCliente = false;
    m.modelli = ["sviluppo"];
    disegna();
    expect(screen.getByRole("switch", { name: "Sviluppo immobiliare" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Commessa cliente" })).toBeEnabled();
    expect(screen.getByText(/Deve restare accesa almeno una/)).toBeInTheDocument();
  });
});

describe("creare una commessa generale", () => {
  it("sviluppo: bastano nome e unità; incassi, costi e voci del piano non si chiedono e non si inventano", () => {
    crea("sviluppo");
    expect(screen.queryByLabelText(/Incassi stimati/)).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("incassi e costi previsti, anche da Excel")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Codice commessa"), { target: { value: "  INT-02 " } });
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Residenza" } });
    fireEvent.change(screen.getByLabelText(/Quante unità/), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea commessa generale" }));
    const [{ unita, voci, nuova, dati }, callback] = m.avvia.mock.calls[0];
    expect(nuova).toMatchObject({ codice: "INT-02", clienteId: null, modello: "sviluppo", nome: "Residenza", valore: null });
    expect(unita.map((u: { sigla: string }) => u.sigla)).toEqual(["A1", "A2", "A3", "A4"]);
    expect(voci).toBeNull();
    expect(dati).toEqual({});
    callback.onSuccess({ id: "nuova-operazione", rimasti: [] });
    expect(m.navigate).toHaveBeenCalledWith("/azienda/ordini/nuova-operazione");
  });

  it("a chi non vede i margini non dice di compilare il piano", () => {
    m.margini = false;
    crea("sviluppo");
    expect(screen.queryByText("incassi e costi previsti, anche da Excel")).not.toBeInTheDocument();
  });

  it("si torna alla scelta del tipo senza creare niente", () => {
    crea("compravendita");
    fireEvent.click(screen.getByRole("button", { name: "Cambia tipo" }));
    expect(m.cambia).toHaveBeenCalledOnce();
    expect(m.avvia).not.toHaveBeenCalled();
  });

  it("un numero sbagliato di unità ferma la creazione e lo dice", () => {
    crea("sviluppo");
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Residenza" } });
    fireEvent.change(screen.getByLabelText(/Quante unità/), { target: { value: "tante" } });
    expect(screen.getByRole("button", { name: "Crea commessa generale" })).toBeDisabled();
    expect(screen.getByText(/numero da 1 a 100/)).toBeInTheDocument();
  });

  it("appalto: senza committente non si crea; il tipo e la consegna lavori vanno nei dati", () => {
    crea("appalto");
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Scuole 2027" } });
    expect(screen.getByRole("button", { name: "Crea commessa generale" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Per creare manca il committente.");
    fireEvent.click(screen.getByRole("button", { name: "Cliente" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("radio", { name: "Pubblico" }));
    fireEvent.change(screen.getByLabelText(/Consegna lavori/), { target: { value: "2027-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea commessa generale" }));
    const [payload] = m.avvia.mock.calls[0];
    expect(payload.nuova).toMatchObject({ modello: "appalto", clienteId: "cli" });
    expect(payload.dati).toEqual({ inizio: "2027-01-10", appalto: { tipo: "Pubblico" } });
  });

  it("compravendita: immobile, prezzo e rogito vanno nei dati, da dove li riprende il piano", () => {
    crea("compravendita");
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Corso Italia" } });
    fireEvent.change(screen.getByLabelText(/Indirizzo dell'immobile/), { target: { value: "Corso Italia 10, Torino" } });
    fireEvent.change(screen.getByLabelText(/Prezzo d'acquisto/), { target: { value: "185.000" } });
    fireEvent.change(screen.getByLabelText("Rogito d'acquisto"), { target: { value: "2027-02-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea commessa generale" }));
    const [payload] = m.avvia.mock.calls[0];
    expect(payload.dati).toEqual({
      indirizzo: "Corso Italia 10, Torino",
      immobile: { indirizzo: "Corso Italia 10, Torino", prezzo: 185000, data_rogito: "2027-02-15" },
    });
    expect(payload.voci).toBeNull();
    expect(payload.nuova.valore).toBeNull();
  });

  it("l'esempio del nome è un nome, senza l'importo dentro", () => {
    crea("appalto");
    expect(screen.getByLabelText(/^Nome/)).toHaveAttribute("placeholder", "Appalto manutenzione scuole 2027");
  });

  it("crea l'appalto con l'originale da 26 MB senza passare dall'AI e apre il contratto", () => {
    crea("appalto");
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Accordo quadro" } });
    fireEvent.click(screen.getByRole("button", { name: "Cliente" }));
    const file = new File(["originale"], "Contratto registrato.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "size", { value: 26_056_111 });
    fireEvent.change(screen.getByLabelText(/Contratto d’appalto originale/), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Crea commessa generale" }));
    expect(m.avvia).toHaveBeenCalledTimes(1);
    const [p, callback] = m.avvia.mock.calls[0];
    expect(p.contratto).toBe(file);
    callback.onSuccess({ id: "appalto", rimasti: [] });
    expect(m.navigate).toHaveBeenCalledWith("/azienda/ordini/appalto?scheda=contratto");
  });

  it("se il file supera 50 MB ferma la creazione prima di salvare e si può rimuoverlo", () => {
    crea("appalto");
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: "Accordo quadro" } });
    fireEvent.click(screen.getByRole("button", { name: "Cliente" }));
    const file = new File(["x"], "Contratto.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "size", { value: 50_000_001 });
    fireEvent.change(screen.getByLabelText(/Contratto d’appalto originale/), { target: { files: [file] } });
    expect(screen.getByRole("alert")).toHaveTextContent("supera 50 MB");
    expect(screen.getByRole("button", { name: "Crea commessa generale" })).toBeDisabled();
    expect(m.avvia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi file selezionato" }));
    expect(screen.getByRole("button", { name: "Crea commessa generale" })).toBeEnabled();
  });
});

describe("il primo piano riparte da quello scritto alla nascita", () => {
  const voce = (voci: { categoria: string; mese: string; importo: number }[], categoria: string) => voci.find((v) => v.categoria === categoria);
  const primo = (generale: Record<string, unknown>, importi = true) => {
    render(<PrimoPiano puoModificare mese="2026-12" onCreato={vi.fn()} onImportaFile={vi.fn()}
      riepilogo={{ generale: { id: "g", valore: null, ...generale }, figlie: [], permessi: { importi, costi: true, margini: true } } as unknown as RiepilogoGenerale} />);
    fireEvent.click(screen.getByRole("button", { name: "Parti con queste voci" }));
    return m.piano.mock.calls[0][0];
  };
  it("appalto: dalla consegna lavori", () => {
    const voci = primo({ modello: "appalto", inizio: "2027-01-10" });
    expect(voce(voci, "materiali")?.mese).toBe("2027-01");
    expect(voce(voci, "lavori")?.mese).toBe("2027-02");
  });
  it("sviluppo: la costruzione sull'inizio lavori, il terreno prima", () => {
    const voci = primo({ modello: "sviluppo", inizio: "2027-03-01", dati: {} });
    expect(voce(voci, "costruzione")?.mese).toBe("2027-03");
    expect(voce(voci, "terreno")?.mese).toBe("2026-11");
  });
  it("compravendita: rogito e prezzo sulla voce d'acquisto, la ristrutturazione sul suo inizio", () => {
    const voci = primo({ modello: "compravendita", inizio: "2027-05-01", dati: { immobile: { prezzo: 185000, data_rogito: "2027-02-15" } } });
    expect(voce(voci, "terreno")).toMatchObject({ mese: "2027-02", importo: 185000 });
    expect(voce(voci, "costruzione")?.mese).toBe("2027-05");
    expect(voce(voci, "vendite")?.mese).toBe("2027-10");
  });
  it("senza permesso sugli importi il prezzo d'acquisto non si vede", () => {
    const voci = primo({ modello: "compravendita", dati: { immobile: { prezzo: 185000, data_rogito: "2027-02-15" } } }, false);
    expect(voce(voci, "terreno")).toMatchObject({ mese: "2027-02", importo: 0 });
  });
  it("senza date parte da questo mese", () => {
    expect(voce(primo({ modello: "sviluppo" }), "terreno")?.mese).toBe("2026-12");
  });
});

describe("un valore che manca non è zero euro", () => {
  it("scritto vince, la somma vale se c'è, altrimenti manca", () => {
    expect(valoreDaMostrare(100, 40)).toBe(100);
    expect(valoreDaMostrare(null, 40)).toBe(40);
    expect(valoreDaMostrare(null, 0)).toBeNull();
    expect(valoreDaMostrare(null, null)).toBeNull();
    expect(valoreDaMostrare(0, 40)).toBe(0);
  });
});
