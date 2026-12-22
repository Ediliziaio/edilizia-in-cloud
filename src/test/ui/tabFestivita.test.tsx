import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TabFestivita } from "@/pages/azienda/personale/tabs/TabFestivita";
import { giorniFra } from "@/lib/personale/calendarioAziendale";
import { italianHolidays } from "@/lib/personale/calendarioLavorativo";
import type { HrFestivita } from "@/types/hr";

const m = vi.hoisted(() => ({ righe: [] as unknown[], citta: "Milano" as string | null, automatiche: false, solaLettura: false, importa: vi.fn(), festa: vi.fn(), chiusura: vi.fn(), togli: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuthCompany: () => ({ effectiveCompany: { id: "a", operational_city: m.citta, legal_city: null as string | null } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, solaLettura: m.solaLettura, isAdmin: true, canEditPersone: true }) }));
vi.mock("@/hooks/useRegolePersonale", () => ({ useRegolePersonale: () => ({ disponibile: m.automatiche, isLoading: false }) }));
vi.mock("@/hooks/useHrFestivita", () => ({
  useHrFestivita: () => ({ data: m.righe, isLoading: false, isError: false, refetch: vi.fn() }),
  useImportHrFestivita: () => ({ mutate: m.importa, isPending: false }), useSalvaFesta: () => ({ mutate: m.festa, isPending: false }),
  useSalvaChiusura: () => ({ mutate: m.chiusura, isPending: false }), useTogliFeste: () => ({ mutate: m.togli, isPending: false }),
}));

const anno = new Date().getFullYear();
const riga = (id: string, data: string, descrizione: string, ricorrente = false): HrFestivita => ({ id, company_id: "a", data, descrizione, ricorrente, created_at: "" });
const nazionali = () => italianHolidays(anno).map((h, i) => riga(`n${i}`, h.data, h.descrizione, h.ricorrente));
const scrivi = (nome: string, value: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value } });
const premi = (nome: string | RegExp) => fireEvent.click(screen.getByRole("button", { name: nome }));
beforeEach(() => { vi.clearAllMocks(); Object.assign(m, { righe: nazionali(), citta: "Milano", automatiche: false, solaLettura: false }); });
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
  premi("Santo patrono");
  expect(screen.getByText(/Data proposta per Milano/)).toBeInTheDocument();
  expect(screen.getByLabelText("Giorno")).toHaveValue(`${anno}-12-07`);
  premi("Salva");
  expect(m.festa.mock.calls[0][0]).toMatchObject({ data: `${anno}-12-07`, descrizione: "Santo patrono · Sant’Ambrogio", ricorrente: true });
  premi("Annulla");
  m.righe = [...nazionali(), riga("p", `${anno}-12-07`, "Santo patrono · Sant’Ambrogio", true)];
  rerender(<TabFestivita />);
  expect(screen.queryByRole("button", { name: "Santo patrono" })).toBeNull();
});

it("città sconosciuta: la data la scrive la persona", () => {
  m.citta = "Carugate";
  render(<TabFestivita />);
  premi("Santo patrono");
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
