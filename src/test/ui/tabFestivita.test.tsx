import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TabFestivita } from "@/pages/azienda/personale/tabs/TabFestivita";
import { giorniFra } from "@/lib/personale/calendarioAziendale";
import { italianHolidays } from "@/lib/personale/calendarioLavorativo";
import { notaChiusura } from "@/lib/personale/chiusuraFerie";
import type { HrFestivita, HrProfilo } from "@/types/hr";

const m = vi.hoisted(() => ({ righe: [] as unknown[], citta: "Milano" as string | null, automatiche: false, solaLettura: false, importa: vi.fn(), festa: vi.fn(), chiusura: vi.fn(), togli: vi.fn(),
  richieste: [] as unknown[], profili: [] as unknown[], scala: vi.fn(), rendi: vi.fn(), feste: vi.fn(() => "prima") }));
vi.mock("@/contexts/AuthContext", () => ({ useAuthCompany: () => ({ effectiveCompany: { id: "a", operational_city: m.citta, legal_city: null as string | null } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, solaLettura: m.solaLettura, isAdmin: true, canEditPersone: true }) }));
vi.mock("@/hooks/useRegolePersonale", () => ({ useRegolePersonale: () => ({ disponibile: m.automatiche, isLoading: false }) }));
vi.mock("@/hooks/useHrFestivita", () => ({
  useHrFestivita: () => ({ data: m.righe, isLoading: false, isError: false, refetch: vi.fn() }),
  useImportHrFestivita: () => ({ mutate: m.importa, isPending: false }), useSalvaFesta: () => ({ mutate: m.festa, isPending: false }),
  useSalvaChiusura: () => ({ mutate: m.chiusura, isPending: false }), useTogliFeste: () => ({ mutate: m.togli, isPending: false }),
}));

vi.mock("@/hooks/useRichieste", () => ({ useRichieste: () => ({ data: m.richieste }) }));
vi.mock("@/hooks/useChiusuraFerie", () => ({
  useDatiChiusura: (dal: string, al: string) => ({ isError: false, rileggi: vi.fn(), dati: { dal, al, oggi: "2020-01-01", profili: m.profili, richieste: m.richieste, assenze: [] as unknown[], lavorato: new Set<string>(), festivita: m.righe, registri: {}, contratti: [] as unknown[] } }),
  useScalaFerie: () => ({ mutate: m.scala, isPending: false, fatte: 0 }), useRestituisciFerie: () => ({ mutate: m.rendi, isPending: false, fatte: 0 }), aggiungiFeste: m.feste,
}));

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
const anno = new Date().getFullYear();
const persona = (id: string, ferie_residue: number) => ({ id, nome: id, cognome: "Rossi", attivo: true, ferie_residue, ore_giornaliere: 8, giorni_lavorativi: ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"] }) as HrProfilo;
const riga = (id: string, data: string, descrizione: string, ricorrente = false): HrFestivita => ({ id, company_id: "a", data, descrizione, ricorrente, created_at: "" });
const nazionali = () => italianHolidays(anno).map((h, i) => riga(`n${i}`, h.data, h.descrizione, h.ricorrente));
const scrivi = (nome: string, value: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value } });
const premi = (nome: string | RegExp) => fireEvent.click(screen.getByRole("button", { name: nome }));
/** I comandi secondari stanno nel menu «…» della testata. */
const dalMenu = (nome: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: nome }));
};
beforeEach(() => { vi.clearAllMocks(); Object.assign(m, { righe: nazionali(), citta: "Milano", automatiche: false, solaLettura: false, richieste: [], profili: [] }); });
afterEach(cleanup);

it("propone le feste nazionali solo se mancano, e non le ripropone quando arrivano da sole", () => {
  const { rerender } = render(<TabFestivita />);
  expect(screen.queryByRole("button", { name: /nazional/ })).toBeNull();
  m.righe = nazionali().slice(2);
  rerender(<TabFestivita />);
  premi("Aggiungi 2 feste nazionali");
  expect(m.importa).toHaveBeenCalledWith(anno);
  m.automatiche = true;
  rerender(<TabFestivita />);
  expect(screen.queryByRole("button", { name: /nazional/ })).toBeNull();
});

it("aggiunge una chiusura in un colpo solo, con il nome proposto", () => {
  render(<TabFestivita />);
  premi("Chiusura aziendale");
  const finestra = within(screen.getByRole("dialog"));
  expect(finestra.getByRole("button", { name: "Salva" })).toBeDisabled();
  scrivi("Dal", `${anno}-12-24`); scrivi("Al", `${anno}-12-20`);
  expect(finestra.getByRole("alert")).toHaveTextContent("La fine viene prima dell’inizio.");
  scrivi("Al", `${anno + 1}-01-06`);
  expect(finestra.getByText(/^14 giorni/)).toBeInTheDocument();
  expect(screen.getByLabelText("Nome")).toHaveValue("Chiusura natalizia");
  premi("Salva");
  expect(m.chiusura.mock.calls[0][0]).toEqual({ aggiungi: giorniFra(`${anno}-12-24`, `${anno + 1}-01-06`), rinomina: [], togli: [], descrizione: "Chiusura natalizia" });
});

it("una chiusura salvata è una riga sola e si toglie tutta insieme, dopo la conferma", () => {
  m.righe = [...nazionali(), ...giorniFra(`${anno}-08-10`, `${anno}-08-21`).map((g, i) => riga(`c${i}`, g, "Chiusura estiva"))];
  render(<TabFestivita />);
  expect(screen.getAllByText("Chiusura estiva")).toHaveLength(1);
  premi(/Chiusura estiva/);
  premi("Togli");
  expect(m.togli).not.toHaveBeenCalled();
  premi("Sì, togli");
  expect(m.togli.mock.calls[0][0]).toHaveLength(12);
});

it("propone il patrono della città, da confermare; una volta messo il pulsante sparisce", () => {
  const { rerender } = render(<TabFestivita />);
  dalMenu("Santo patrono");
  expect(screen.getByText(/Data proposta per Milano/)).toBeInTheDocument();
  expect(screen.getByLabelText("Giorno")).toHaveValue(`${anno}-12-07`);
  premi("Salva");
  expect(m.festa.mock.calls[0][0]).toMatchObject({ data: `${anno}-12-07`, descrizione: "Santo patrono · Sant’Ambrogio", ricorrente: true });
  premi("Annulla");
  m.righe = [...nazionali(), riga("p", `${anno}-12-07`, "Santo patrono · Sant’Ambrogio", true)];
  rerender(<TabFestivita />);
  expect(screen.queryByRole("button", { name: "Altre azioni" })).toBeNull();
});

it("città sconosciuta: la data la scrive la persona", () => {
  m.citta = "Carugate";
  render(<TabFestivita />);
  dalMenu("Santo patrono");
  expect(screen.getByLabelText("Giorno")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
});

it("una festa nazionale si può solo togliere", () => {
  render(<TabFestivita />);
  premi(/Ferragosto/);
  expect(screen.queryByLabelText("Giorno")).toBeNull();
  premi("Togli");
  expect(screen.getByRole("alert")).toHaveTextContent("La togli per tutti gli anni?");
  premi("No"); premi("Togli"); premi("Sì, togli");
  expect(m.togli.mock.calls[0][0]).toEqual([(m.righe as HrFestivita[]).find((r) => r.descrizione === "Ferragosto")!.id]);
});

it("in sola lettura si guarda e basta", () => {
  m.solaLettura = true;
  render(<TabFestivita />);
  expect(screen.getByText("Natale")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Natale|Chiusura|patrono|festa/ })).toBeNull();
});

const apriChiusura = (dal: string, al: string) => { premi("Chiusura aziendale"); scrivi("Dal", dal); scrivi("Al", al); };

it("«Scala le ferie di tutti» è spenta; accesa mostra chi scala, e a parte chi non può", () => {
  m.profili = [persona("Anna", 20), persona("Bruno", 20), persona("Carlo", 2)];
  render(<TabFestivita />);
  apriChiusura(`${anno}-08-03`, `${anno}-08-07`);
  const interruttore = screen.getByRole("switch", { name: /Scala le ferie di tutti/ });
  expect(interruttore).not.toBeChecked();
  expect(screen.queryByText("Rossi Anna")).toBeNull();
  fireEvent.click(interruttore);
  expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  expect(screen.getAllByText("saldo 20 → 15 giorni")).toHaveLength(2);
  expect(within(screen.getByRole("region", { name: "Da vedere a mano" })).getByText("Non bastano: servono 5 giorni, ne ha 2")).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Rossi Carlo" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Rossi Bruno" }));
  premi("Scala le ferie a 1 persona");
  expect(m.scala.mock.calls[0][0]).toEqual({ voci: ["Anna"], prima: undefined });
  expect(m.chiusura).not.toHaveBeenCalled();
});

it("se nel periodo manca una festa nazionale lo dice e la aggiunge prima", () => {
  m.righe = nazionali().filter((r) => r.descrizione !== "Ferragosto");
  m.profili = [persona("Anna", 20)];
  render(<TabFestivita />);
  apriChiusura(`${anno}-08-14`, `${anno}-08-16`);
  fireEvent.click(screen.getByRole("switch", { name: /Scala le ferie di tutti/ }));
  expect(screen.getByText(/Non sono ancora in calendario: Ferragosto/)).toBeInTheDocument();
  expect(screen.getByText("saldo 20 → 18 giorni")).toBeInTheDocument();
  premi("Scala le ferie a 1 persona");
  expect(m.scala.mock.calls[0][0]).toEqual({ voci: ["Anna"], prima: "prima" });
});

it("se una persona non passa la finestra resta aperta con il motivo", () => {
  m.profili = [persona("Anna", 20), persona("Bruno", 20)];
  m.scala.mockImplementation((_, opzioni) => { opzioni.onSuccess({ riuscite: 1, errori: { Bruno: "Il mese è chiuso" } }); opzioni.onSettled(); });
  render(<TabFestivita />);
  apriChiusura(`${anno}-08-03`, `${anno}-08-07`);
  fireEvent.click(screen.getByRole("switch", { name: /Scala le ferie di tutti/ }));
  premi("Scala le ferie a 2 persone");
  expect(screen.getByRole("alert")).toHaveTextContent("Il mese è chiuso");
});

it("la chiusura con ferie è una riga sola e si annulla ridando i giorni, dopo la conferma", () => {
  m.richieste = ["Anna", "Bruno"].map((nome) => ({ id: `r-${nome}`, tipo: "ferie", stato: "approvata", profilo_id: nome, data_inizio: `${anno}-08-03`, data_fine: `${anno}-08-07`, note_risposta: notaChiusura("Chiusura estiva"), profilo: { nome, cognome: "Rossi" } }));
  render(<TabFestivita />);
  expect(screen.getByText("ferie scalate a 2 persone")).toBeInTheDocument();
  premi(/Chiusura estiva/);
  expect(screen.getByText("Rossi Bruno")).toBeInTheDocument();
  premi("Togli");
  expect(screen.getByRole("alert")).toHaveTextContent("Annullare la chiusura e ridare le ferie a 2 persone?");
  expect(m.rendi).not.toHaveBeenCalled();
  premi("Sì, togli");
  expect((m.rendi.mock.calls[0][0] as { voci: { id: string }[] }).voci.map((r) => r.id)).toEqual(["r-Anna", "r-Bruno"]);
});

it("modificando una chiusura già salvata l'interruttore non c'è", () => {
  m.righe = [...nazionali(), ...giorniFra(`${anno}-08-10`, `${anno}-08-14`).map((g, i) => riga(`c${i}`, g, "Chiusura estiva"))];
  render(<TabFestivita />);
  premi(/Chiusura estiva/);
  expect(screen.queryByRole("switch")).toBeNull();
});
