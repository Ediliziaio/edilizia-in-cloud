import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampiModuloLettura } from "@/components/campo/CampiModuloLettura";
import { RapportinoBlocchi } from "@/components/campo/RapportinoBlocchi";
import { CampiDaCompletare } from "@/components/orders/CampiDaCompletare";
import { SCHEMA_COME_OGGI, type CampoModulo, type ValoreCampo } from "../../../supabase/functions/_shared/moduliCantiere";

const db = vi.hoisted(() => ({ update: vi.fn(), condizioni: [] as Array<[string, unknown]>, risposta: { data: { id: "r1" } as unknown, error: null as unknown } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  Object.assign(q, {
    update: (v: unknown) => { db.update(v); return q; },
    eq: (c: string, v: unknown) => { db.condizioni.push([c, v]); return q; },
    select: () => q, maybeSingle: async () => db.risposta,
  });
  return q;
} } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/common/ImgRiservata", () => ({ ImgRiservata: (): null => null }));

const campo: CampoModulo = { chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", obbligatorio: true, chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno" };
const schema = { ...SCHEMA_COME_OGGI, campi: [campo] };
const report = (p = {}) => ({ id: "r1", descrizione_lavori: "Posa", role_type: "employee", lavoro_completato: false, approvato: false, stato: "inviato", campi_extra: [] as unknown[], ...p });
const avvolgi = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
beforeEach(() => { db.update.mockClear(); db.condizioni = []; db.risposta = { data: { id: "r1" }, error: null }; });
afterEach(cleanup);

describe("CampiModuloLettura", () => {
  it("con niente non mostra niente", () => {
    const { container } = render(<CampiModuloLettura valori={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("mostra etichetta e valore come erano allora", () => {
    const v: ValoreCampo[] = [{ chiave: "x", etichetta: "Nome di allora", tipo: "boolean", valore: true, stampa: "mai" }];
    render(<CampiModuloLettura valori={v} />);
    expect(screen.getByText("Nome di allora")).toBeInTheDocument();
    expect(screen.getByText("Sì")).toBeInTheDocument();
  });
});

describe("RapportinoBlocchi", () => {
  const v = [{ chiave: "x", etichetta: "Pezzi posati", tipo: "number", valore: 3, stampa: "interno" }];
  it("mostra i valori anche senza fasi, materiali né foto", () => {
    render(<RapportinoBlocchi report={{ campi_extra: v }} />);
    expect(screen.getByText("Pezzi posati")).toBeInTheDocument();
  });
  it("nella vista compatta non li elenca", () => {
    render(<RapportinoBlocchi compatto report={{ campi_extra: v }} />);
    expect(screen.queryByText("Pezzi posati")).toBeNull();
  });
});

describe("Valori per fase", () => {
  const voce = { chiave: "pz", etichetta: "Pezzi posati", tipo: "number", valore: 3, stampa: "interno", phase_id: "f1", fase_nome: "Nome di allora" };
  const fasi = [{ phase_id: "f1", percentuale: 50, nome: "Posa infissi" }];
  it("stanno nella scheda della loro fase", () => {
    render(<RapportinoBlocchi report={{ fasi_lavorate: fasi, campi_extra: [voce] }} />);
    const scheda = screen.getByText("Posa infissi").closest("section")!;
    expect(scheda).toHaveTextContent("Pezzi posati");
    expect(scheda).toHaveTextContent("3");
    expect(screen.queryByText("Altre informazioni")).toBeNull();
  });
  it("se la fase non è nel rapportino restano visibili col nome salvato", () => {
    render(<RapportinoBlocchi report={{ fasi_lavorate: [], campi_extra: [voce] }} />);
    expect(screen.getByText("Altre informazioni")).toBeInTheDocument();
    expect(screen.getByText(/Nome di allora/)).toBeInTheDocument();
  });
  it("la vista compatta non li mostra", () => {
    render(<RapportinoBlocchi compatto report={{ fasi_lavorate: fasi, campi_extra: [voce] }} />);
    expect(screen.queryByText("Pezzi posati")).toBeNull();
  });
});

describe("CampiDaCompletare", () => {
  it("senza nulla di mancante non mostra nulla", () => {
    const { container } = avvolgi(<CampiDaCompletare report={report({ campi_extra: [{ chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", valore: 2, stampa: "interno" }] })} schema={schema} puoModificare onSalvato={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("dice cosa manca e chi non può modificare non ha il pulsante", () => {
    avvolgi(<CampiDaCompletare report={report()} schema={schema} puoModificare={false} onSalvato={vi.fn()} />);
    expect(screen.getByText("Da completare: Pezzi posati")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Completa" })).toBeNull();
  });
  // Dall'08/12/2026 si completa anche dopo l'approvazione, ma senza accusare un lavoro chiuso: solo il gesto.
  it("un rapportino approvato offre il gesto, non l'avviso", () => {
    avvolgi(<CampiDaCompletare report={report({ approvato: true, stato: "approvato" })} schema={schema} puoModificare onSalvato={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Compila i campi del modulo" })).toBeInTheDocument();
    expect(screen.queryByText(/Da completare/)).toBeNull();
  });
  it("su un rapportino approvato chi guarda e basta non vede niente", () => {
    const { container } = avvolgi(<CampiDaCompletare report={report({ approvato: true, stato: "approvato" })} schema={schema} puoModificare={false} onSalvato={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("l'ufficio completa e salva senza toccare i valori già scritti", async () => {
    const onSalvato = vi.fn();
    const altro = { chiave: "tolto", etichetta: "Vecchio", tipo: "text", valore: "x", stampa: "interno" };
    avvolgi(<CampiDaCompletare report={report({ campi_extra: [altro] })} schema={schema} puoModificare onSalvato={onSalvato} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    fireEvent.change(screen.getByLabelText("Pezzi posati"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.update).toHaveBeenCalled());
    // Il PDF già generato non contiene questi valori: si rifà.
    expect(db.update).toHaveBeenCalledWith({ pdf_url: null, campi_extra: [
      { chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", valore: 7, stampa: "interno" }, altro,
    ] });
    // Nessun filtro su `approvato`: la regola `cr_update` lo permette all'ufficio anche dopo.
    expect(db.condizioni).toEqual([["id", "r1"]]);
    await waitFor(() => expect(onSalvato).toHaveBeenCalled());
  });
  it("se la riga non torna indietro lo dice invece di far credere che sia salvata", async () => {
    const { toast } = await import("sonner");
    db.risposta = { data: null, error: null };
    avvolgi(<CampiDaCompletare report={report()} schema={schema} puoModificare onSalvato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    fireEvent.change(screen.getByLabelText("Pezzi posati"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Il rapportino è cambiato nel frattempo: ricarica e riprova."));
  });

  // Un campo della riga di materiale non è del rapportino: offerto qui, chi lo riempiva scriveva a vuoto.
  it("il dialogo non chiede i campi della riga di materiale", () => {
    const diRiga = { ...campo, chiave: "lotto", etichetta: "Lotto / partita", tipo: "text" as const, livello: "riga_materiale" as const };
    avvolgi(<CampiDaCompletare report={report()} schema={{ ...SCHEMA_COME_OGGI, campi: [campo, diRiga] }} puoModificare onSalvato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    expect(screen.getByLabelText("Pezzi posati")).toBeInTheDocument();
    expect(screen.queryByLabelText("Lotto / partita")).toBeNull();
  });

  it("con i valori per fase scritti non segnala nulla", () => {
    const perFase = { ...campo, livello: "fase" as const };
    const { container } = avvolgi(<CampiDaCompletare report={report({ fasi_lavorate: [{ phase_id: "f1", nome: "Posa" }], campi_extra: [{ chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", valore: 5, stampa: "interno", phase_id: "f1", fase_nome: "Posa" }] })} schema={{ ...SCHEMA_COME_OGGI, campi: [perFase] }} puoModificare onSalvato={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("completando un altro campo non perde i valori per fase", async () => {
    const perFase = { ...campo, chiave: "pf", etichetta: "Per fase", obbligatorio: false, livello: "fase" as const };
    const scritto = { chiave: "pf", etichetta: "Per fase", tipo: "number", valore: 5, stampa: "interno", phase_id: "f1", fase_nome: "Posa" };
    avvolgi(<CampiDaCompletare report={report({ fasi_lavorate: [{ phase_id: "f1", nome: "Posa" }], campi_extra: [scritto] })} schema={{ ...SCHEMA_COME_OGGI, campi: [campo, perFase] }} puoModificare onSalvato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    expect(screen.getByLabelText("Per fase")).toHaveValue(5);
    fireEvent.change(screen.getByLabelText("Pezzi posati"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.update).toHaveBeenCalled());
    const { campi_extra } = db.update.mock.calls[0][0] as { campi_extra: Array<{ chiave: string; valore: number; phase_id?: string }> };
    expect(campi_extra).toContainEqual(expect.objectContaining({ chiave: "pf", valore: 5, phase_id: "f1" }));
    expect(campi_extra).toContainEqual(expect.objectContaining({ chiave: "pezzi", valore: 7 }));
  });
  it("il salvataggio chiede solo quello che ha segnalato", async () => {
    const delCapo = { ...campo, chiave: "c", etichetta: "Del capo", chi: "capo" as const };
    avvolgi(<CampiDaCompletare report={report()} schema={{ ...SCHEMA_COME_OGGI, campi: [campo, delCapo] }} puoModificare onSalvato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    fireEvent.change(screen.getByLabelText("Pezzi posati"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(db.update).toHaveBeenCalled());
  });
  // L'asterisco prometteva un obbligo che il Salva non pretendeva: il campo del capo si segnava in rosso e il
  // salvataggio passava lo stesso.
  it("nel dialogo il campo del capo è offerto ma non marcato obbligatorio", () => {
    const delCapo = { ...campo, chiave: "c", etichetta: "Del capo", chi: "capo" as const };
    avvolgi(<CampiDaCompletare report={report()} schema={{ ...SCHEMA_COME_OGGI, campi: [campo, delCapo] }} puoModificare onSalvato={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Completa" }));
    const etichette = [...document.querySelectorAll("label")].map(l => l.textContent);
    expect(etichette).toContain("Pezzi posati*");
    expect(etichette).toContain("Del capo");
  });
  // Un rifiutato lo rifà chi l'ha mandato, e il modulo glielo richiede lì: dall'elenco e dal popup l'ufficio non
  // viene più accusato di un campo vuoto. Un annullato non è più un documento.
  it("un rapportino rifiutato o annullato offre il gesto, non l'avviso", () => {
    for (const p of [{ stato: "rifiutato" }, { annullato_at: "2026-12-09T10:00:00Z" }]) {
      avvolgi(<CampiDaCompletare report={report(p)} schema={schema} puoModificare onSalvato={vi.fn()} />);
      expect(screen.getByRole("button", { name: "Compila i campi del modulo" })).toBeInTheDocument();
      expect(screen.queryByText(/Da completare/)).toBeNull();
      cleanup();
    }
  });
  it("su un rifiutato chi guarda e basta non vede niente", () => {
    const { container } = avvolgi(<CampiDaCompletare report={report({ stato: "rifiutato" })} schema={schema} puoModificare={false} onSalvato={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

