import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HrExportDialog } from "@/components/personale/HrExportDialog";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";

const app = vi.hoisted(() => ({
  company: "azienda-a", user: "utente-a", revision: 1, preview: "", costs: true, sites: true, people: true, giornale: true,
  failure: false, hrFailure: false, warmHr: false, links: true, incomplete: true, homonyms: false, invalidIds: false, future: false,
  read: vi.fn(), model: vi.fn(), xlsx: vi.fn(), pdf: vi.fn(), save: vi.fn(), retry: vi.fn(), sources: vi.fn(), summary: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: app.company, name: "Demo" }, user: { id: app.user }, viewAsUserId: app.preview }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isLoading: false, actionPermissionsRevision: app.revision, canViewPersone: app.people, canViewCosts: app.costs,
    canViewOrders: app.sites, canViewEmployees: app.sites, canViewGiornaleLavori: app.giornale,
  }),
}));
vi.mock("@/hooks/useHrFestivita", () => ({ useHrFestivita: () => ({ data: [{ data: "2026-09-19", descrizione: "Santo patrono", ricorrente: true }], isLoading: false }) }));
vi.mock("@/hooks/useHrMonthClosure", () => ({
  useHrMonthClosure: () => ({ query: { isSuccess: true, data: { company_id: app.company, mese: "2026-09-01", stato: "aperto", revisione: 2 } } }),
}));
vi.mock("@/lib/personale/leggiAnagraficaHrExport", () => ({ leggiAnagraficaHrExport: app.read }));
vi.mock("@/lib/personale/hrExportModel", () => ({ preparaPacchettoHr: app.model }));
vi.mock("@/lib/personale/hrExportDocuments", () => ({ creaHrXlsx: app.xlsx, creaHrPdf: app.pdf }));
vi.mock("@/lib/personale/hrExportSummary", () => ({ preparaSintesiHr: app.summary }));
vi.mock("@/components/orders/generali/vendita/scarica", () => ({ scaricaBlob: app.save }));

const giorno = "2026-09-10";
const query = <T,>(data: T) => ({ data, isSuccess: true, isError: false });
const ufficio: DailyHoursLine = {
  key: "a1", reportId: "con-ana", employeeId: "e1", orderId: "c1", day: giorno, hours: 8,
  cost: 120, pending: false, office: true, updatedAt: "rev", note: null,
};
const irrisolta: DailyHoursLine = { ...ufficio, key: "i1", reportId: "irrisolto", employeeId: "senza-profilo" };
vi.mock("@/hooks/useHrMensile", () => ({
  useHrMensile: (mese: string, options: { includeHr?: boolean; includeCantiere?: boolean }) => {
    app.sources(mese, options);
    const giornoInCache = { profilo_id: "p2", data: giorno, stato: "malattia", ore_lavorate: 0 };
    const hrError = { data: undefined as undefined, isSuccess: false, isError: true };
    const hrDisabled = { data: undefined as undefined, isSuccess: false, isError: false };
    const hrRows = app.warmHr ? query([giornoInCache]) : options.includeHr ? query([]) : hrDisabled;
    const altreFontiHr = app.hrFailure ? hrError : options.includeHr ? query([]) : hrDisabled;
    const ostacoli = [{ tipo: "rapportino_senza_persona", profilo_id: null as string | null, data: giorno, record_id: "irrisolto", order_id: "c1" }];
    return {
      allowed: app.people, isAdmin: true,
      persone: query([
        { id: "p1", employee_id: "e1", nome: "Anna", cognome: "Rossi", attivo: true, data_assunzione: "2020-01-01", data_cessazione: null },
        { id: app.invalidIds ? "p1" : "p2", employee_id: "e2", nome: app.homonyms ? "Anna" : "Luca", cognome: app.homonyms ? "Rossi" : "Verdi", attivo: app.future, data_assunzione: app.future ? "2027-01-01" : "2020-01-01", data_cessazione: app.future ? null : "2025-01-01" },
      ]),
      sedi: query([]), giornate: app.hrFailure ? hrError : hrRows, richieste: altreFontiHr, timbrature: altreFontiHr,
      verifiche: app.warmHr || options.includeHr ? query({ totale: app.incomplete ? 2 : 1, ostacoli }) : hrDisabled,
      cantiere: { allowed: app.sites && app.giornale, showCosts: app.costs, loading: false, error: app.failure ? "Rete" : null, retry: app.retry, data: {
        orders: [{ id: "c1", name: "Cantiere Rossi" }], lines: app.links ? [ufficio, irrisolta] : [],
        unassigned: [{ key: "g1", reportId: "anonimo", count: 3, hours: 24 }],
      } },
    };
  },
}));

function dialog(initialDestination?: "cantiere" | "consulente") {
  return <HrExportDialog mese="2026-09" initialDestination={initialDestination} onClose={vi.fn()} />;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(ok => { resolve = ok; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(app, {
    company: "azienda-a", user: "utente-a", revision: 1, preview: "", costs: true, sites: true, people: true, giornale: true,
    failure: false, hrFailure: false, warmHr: false, links: true, incomplete: true, homonyms: false, invalidIds: false, future: false,
  });
  app.read.mockResolvedValue([{ id: "p1", company_id: "azienda-a" }]);
  app.model.mockReturnValue({});
  app.summary.mockImplementation((p: Record<string, unknown>) => ({ ...p, title: "Sintesi" }));
  app.xlsx.mockResolvedValue(new ArrayBuffer(8));
  app.pdf.mockResolvedValue(new Uint8Array(8));
});
afterEach(cleanup);

it("un cambio di mese e ritorno non lascia occupato un vecchio download annullato", async () => {
  const pending = deferred<{ id: string; company_id: string }[]>(); app.read.mockReturnValueOnce(pending.promise);
  const view = render(dialog());
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.read).toHaveBeenCalledOnce());
  view.rerender(<HrExportDialog mese="2026-10" onClose={vi.fn()} />);
  view.rerender(dialog());
  expect(screen.getByRole("button", { name: "Scarica Excel" })).toBeEnabled();
  await act(async () => pending.resolve([{ id: "p1", company_id: "azienda-a" }]));
  expect(app.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
});

it("interroga l'anagrafica solo al download e usa il mese intero, con anomalie parziali esplicite", async () => {
  render(dialog("cantiere"));
  expect(app.read).not.toHaveBeenCalled();
  expect(screen.getByText(/controlli del mese sono incompleti/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
  expect(app.read).toHaveBeenCalledExactlyOnceWith("azienda-a", ["p1"], "cantiere", expect.any(AbortSignal));
  expect(app.model).toHaveBeenCalledWith(expect.objectContaining({
    month: "2026-09", revision: 2, preflightComplete: false, canReadCosts: false, canReadSites: true,
    siteLines: [expect.objectContaining({ key: "a1", cost: null }), expect.objectContaining({ key: "i1", cost: null })],
    unassigned: [expect.objectContaining({ count: 3, hours: 24 })],
  }));
  expect(app.save.mock.calls[0][0]).toMatchObject({ type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-cantiere.xlsx");
});

it("una persona include solo righe attribuite dal prospetto e usa PDF con MIME corretto", async () => {
  render(dialog("cantiere"));
  changeFormControl(screen.getByLabelText("Persona"), { target: { value: "p1" } });
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
  expect(app.model).toHaveBeenCalledWith(expect.objectContaining({
    siteLines: [expect.objectContaining({ key: "a1" })], unassigned: [], obstacles: [],
  }));
  expect(app.save.mock.calls[0][0]).toMatchObject({ type: "application/pdf" });
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-cantiere-sintesi.pdf");
});

it("consente inattivi senza dati su scelta esplicita e nasconde i destinatari senza permessi", async () => {
  app.giornale = false;
  render(dialog("cantiere"));
  expect(app.sources).toHaveBeenLastCalledWith("2026-09", { includeHr: true, includeCantiere: false });
  expect(screen.getByRole("radio", { name: "Consulente del lavoro" })).toBeChecked();
  expect(screen.queryByText("Responsabile di cantiere")).toBeNull();
  expect(screen.queryByText("Commercialista")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /Includi anche i profili/ }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.read).toHaveBeenCalledTimes(1));
  expect(app.read).toHaveBeenCalledWith("azienda-a", ["p1", "p2"], "consulente", expect.any(AbortSignal));
  expect(app.model).toHaveBeenCalledWith(expect.objectContaining({ siteLines: [], unassigned: [], canReadCosts: false, canReadSites: false }));
});

it("interrompe l'anagrafica al cambio azienda anche se la risposta arriva ugualmente", async () => {
  const lettura = deferred<unknown[]>();
  app.read.mockReturnValue(lettura.promise);
  const view = render(dialog("cantiere"));
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  const signal = app.read.mock.calls[0][3] as AbortSignal;
  app.company = "azienda-b";
  view.rerender(dialog("cantiere"));
  expect(signal.aborted).toBe(true);
  await act(async () => lettura.resolve([{ id: "p1", company_id: "azienda-a" }]));
  expect(app.model).not.toHaveBeenCalled();
  expect(app.save).not.toHaveBeenCalled();
});

it("blocca il download già in preparazione quando vengono revocati i costi", async () => {
  const rendering = deferred<Uint8Array>();
  app.pdf.mockReturnValue(rendering.promise);
  const view = render(dialog());
  fireEvent.click(screen.getByRole("radio", { name: "Commercialista" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF per commercialista" }));
  await waitFor(() => expect(app.pdf).toHaveBeenCalledTimes(1));
  expect(app.model).toHaveBeenCalledWith(expect.objectContaining({ canReadCosts: true }));
  expect(app.sources).toHaveBeenLastCalledWith("2026-09", { includeHr: true, includeCantiere: true });
  app.costs = false;
  view.rerender(dialog());
  await act(async () => rendering.resolve(new Uint8Array(8)));
  expect(app.save).not.toHaveBeenCalled();
  expect(screen.getByRole("radio", { name: "Consulente del lavoro" })).toBeChecked();
});

it("ferma il pacchetto cantiere se la fonte fallisce e rende disponibile il nuovo tentativo", () => {
  app.failure = true;
  render(dialog("cantiere"));
  expect(screen.getByRole("button", { name: "Scarica Excel" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(app.retry).toHaveBeenCalledOnce();
  expect(app.read).not.toHaveBeenCalled();
});

it.each([
  { destinatario: "cantiere", includeCantiere: true },
  { destinatario: "anagrafica", includeCantiere: false },
])("esporta $destinatario quando le fonti HR non pertinenti hanno fallito", async ({ destinatario, includeCantiere }) => {
  app.hrFailure = true;
  render(dialog("cantiere"));
  if (destinatario === "anagrafica") fireEvent.click(screen.getByRole("radio", { name: "Anagrafica del personale" }));
  expect(app.sources).toHaveBeenLastCalledWith("2026-09", { includeHr: false, includeCantiere });
  expect(screen.queryByRole("alert")).toBeNull();
  const download = screen.getByRole("button", { name: "Scarica Excel" });
  expect(download).toBeEnabled();
  fireEvent.click(download);
  await waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
  expect(app.read).toHaveBeenCalledWith("azienda-a", ["p1"], destinatario, expect.any(AbortSignal));
  expect(app.save.mock.calls[0][1]).toBe(`personale-2026-09-${destinatario}.xlsx`);
});

it("blocca il consulente se una delle fonti HR necessarie fallisce", () => {
  app.hrFailure = true;
  render(dialog());
  expect(app.sources).toHaveBeenLastCalledWith("2026-09", { includeHr: true, includeCantiere: true });
  expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare tutti i registri HR");
  expect(screen.getByRole("button", { name: "Scarica Excel" })).toBeDisabled();
});

it.each(["cantiere", "anagrafica"])("l'export %s usa le fonti selezionate anche se altre sono già in cache", async destinatario => {
  app.warmHr = true;
  app.incomplete = false;
  render(dialog("cantiere"));
  if (destinatario === "anagrafica") fireEvent.click(screen.getByRole("radio", { name: "Anagrafica del personale" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledTimes(1));
  expect(app.read).toHaveBeenCalledWith("azienda-a", ["p1"], destinatario, expect.any(AbortSignal));
  expect(app.model).toHaveBeenCalledWith(expect.objectContaining({
    obstacles: [], preflightComplete: false,
  }));
});


it("sceglie la sintesi PDF come default senza alterare l’Excel", async () => {
  render(dialog());
  expect(screen.getByRole("radio", { name: "Sintesi del mese" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  expect(app.summary).toHaveBeenCalledOnce();
  expect(app.pdf).toHaveBeenCalledWith({ title: "Sintesi" });
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-consulente-sintesi.pdf");
  app.save.mockClear();app.summary.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  expect(app.summary).not.toHaveBeenCalled();
  expect(app.xlsx).toHaveBeenCalledWith({});
});

it("il fascicolo completo conserva il pacchetto completo e il nome originale", async () => {
  render(dialog());
  fireEvent.click(screen.getByRole("radio", { name: "Fascicolo completo" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  expect(app.summary).not.toHaveBeenCalled();expect(app.pdf).toHaveBeenCalledWith({});
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-consulente.pdf");
});

it("distingue gli omonimi nel selettore e offre il confronto senza caricare CF prima del download", () => {
  app.homonyms = true;
  const apri = vi.fn();
  render(<HrExportDialog mese="2026-09" onClose={vi.fn()} onControllaAnagrafiche={apri} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /Includi anche i profili/ }));
  const options = document.querySelectorAll("#hr-export-person--native option");
  const etichette = Array.from(options).map(o => o.textContent);
  expect(etichette.filter(label => /Anna Rossi.*Profilo/.test(label!))).toHaveLength(2);
  expect(new Set(etichette).size).toBe(etichette.length);
  expect(app.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confronta le anagrafiche" }));
  expect(apri).toHaveBeenCalledOnce();
});

it("includere tutti i profili comprende anche un assunto fuori dal periodo e aggiorna la selezione", async () => {
  app.future = true;
  render(dialog());
  fireEvent.click(screen.getByRole("checkbox", { name: /Includi anche i profili/ }));
  expect(screen.getByRole("region", { name: "Contenuto dell’esportazione" })).toHaveTextContent("2 profili");
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.read).toHaveBeenCalledOnce());
  expect(app.read).toHaveBeenCalledWith("azienda-a", ["p1", "p2"], "consulente", expect.any(AbortSignal));
});

it("un elenco di profili non univoco impedisce il download senza far cadere il dialogo", () => {
  app.invalidIds = true;
  render(dialog());
  fireEvent.click(screen.getByRole("checkbox", { name: /Includi anche i profili/ }));
  expect(screen.getByRole("alert")).toHaveTextContent("selezione univoca");
  expect(screen.getByRole("button", { name: "Scarica PDF" })).toBeDisabled();
});

it("al consulente passano solo i totali giornalieri di cantiere autorizzati", async () => {
  render(dialog());
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  const pack = app.model.mock.calls[0][0];
  expect(pack).toMatchObject({ canReadCosts: false, siteLines: [], unassigned: [], obstacles: [] });
  expect(pack.orders.size).toBe(0);
  expect(pack.rows[0].celle.get(giorno).oreCantiere).toEqual([
    expect.objectContaining({ hours: 8, pending: false, cost: null, orderId: "", reportId: "", employeeId: "" }),
  ]);
});

it("blocca il consulente quando manca una fonte autorizzata", () => {
  app.failure = true;
  render(dialog());
  expect(screen.getByRole("button", { name: "Scarica Excel" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(app.retry).toHaveBeenCalledOnce();
});

it.each(["revision", "preview"])("annulla il PDF in corso al cambio di %s anche con gli stessi flag", async cambio => {
  const rendering = deferred<Uint8Array>();
  app.pdf.mockReturnValue(rendering.promise);
  const view = render(dialog());
  fireEvent.click(screen.getByRole("radio", { name: "Commercialista" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF per commercialista" }));
  await waitFor(() => expect(app.pdf).toHaveBeenCalledTimes(1));
  if (cambio === "revision") app.revision++;
  else app.preview = "profilo-b";
  view.rerender(dialog());
  await act(async () => rendering.resolve(new Uint8Array(8)));
  expect(app.save).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Scarica PDF per commercialista" })).toBeEnabled();
});

it("propone le commesse al commercialista e scarica il PDF dedicato", async () => {
  render(dialog());
  fireEvent.click(screen.getByRole("radio", { name: "Commercialista" }));
  expect(screen.getByRole("radio", { name: "Ore per commessa" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Scarica PDF per commercialista" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  expect(app.summary).toHaveBeenCalledWith({}, true);
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-commercialista-commesse.pdf");
});

it("scarica l’Excel dettagliato del commercialista per la sola persona selezionata", async () => {
  render(dialog());
  fireEvent.click(screen.getByRole("radio", { name: "Commercialista" }));
  changeFormControl(screen.getByLabelText("Persona"), { target: { value: "p1" } });
  fireEvent.click(screen.getByRole("button", { name: "Scarica Excel dettagliato" }));
  await waitFor(() => expect(app.save).toHaveBeenCalledOnce());
  expect(app.read).toHaveBeenCalledWith("azienda-a", ["p1"], "commercialista", expect.any(AbortSignal));
  expect(app.model.mock.calls[0][0].unassigned).toEqual([]);
  expect(app.save.mock.calls[0][1]).toBe("personale-2026-09-commercialista.xlsx");
});
