import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TimbraturaKiosk from "@/pages/azienda/personale/TimbraturaKiosk";

const m = vi.hoisted(() => ({
  timbra: vi.fn(),
  posizione: vi.fn(),
  timbrature: [] as unknown[] | undefined,
  registro: { isError: false, isFetching: false, isPaused: false, failureCount: 0, refetch: vi.fn() },
}));
vi.mock("@/hooks/useTimbratura", () => ({
  useMyHrProfilo: () => ({ data: { id: "p", nome: "Anna", cognome: "Bianchi" }, isLoading: false }),
  useMyTodayTimbrature: () => ({ data: m.timbrature, isLoading: false, ...m.registro }),
  useTimbra: () => ({ mutateAsync: m.timbra, isPending: false }),
}));
// Come l'hook vero: lo stato si aggiorna solo al disegno dopo, la posizione letta la dà la promessa.
vi.mock("@/hooks/useGPS", () => ({ useGPS: () => ({ status: "idle", lat: 0, lng: 0, in_sede: false, requestPosition: m.posizione }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));

beforeEach(() => {
  vi.clearAllMocks();
  m.timbrature = [];
  m.registro.failureCount = 0;
  m.registro.isError = m.registro.isFetching = m.registro.isPaused = false;
  m.timbra.mockResolvedValue(undefined);
});
afterEach(cleanup);

it("la prima timbratura parte con la posizione appena letta, e due tocchi ne fanno una", async () => {
  const letta = { lat: 45.07, lng: 7.68, accuracy: 9, in_sede: true, sede_nome: "Torino", status: "success" };
  let arriva: (v: unknown) => void = () => undefined;
  m.posizione.mockImplementation(() => new Promise((r) => { arriva = r; }));
  render(<TimbraturaKiosk />);
  const entra = screen.getByRole("button", { name: /Timbra Entrata/i });
  fireEvent.click(entra); fireEvent.click(entra);
  await waitFor(() => expect(entra).toBeDisabled());
  expect(m.timbra).not.toHaveBeenCalled();
  arriva(letta);
  await waitFor(() => expect(entra).toBeEnabled());
  expect(m.posizione).toHaveBeenCalledTimes(1);
  expect(m.timbra).toHaveBeenCalledTimes(1);
  expect(m.timbra).toHaveBeenCalledWith({ companyId: "az", profiloId: "p", tipo: "entrata", gps: letta });
});

it("a giornata chiusa le ore lavorate restano scritte", () => {
  m.timbrature = [["entrata", "08:00"], ["pausa_inizio", "12:00"], ["pausa_fine", "13:00"], ["uscita", "17:15"]].map(([tipo, ora], i) => ({ id: String(i), tipo, timestamp: `2026-12-24T${ora}:00Z` }));
  render(<TimbraturaKiosk />);
  expect(document.body.textContent).toContain("8h 15m");
});

it("un errore non equivale a zero ingressi e Riprova rilegge solo il registro", () => {
  m.timbrature = undefined;
  m.registro.isError = true;
  const { rerender } = render(<TimbraturaKiosk />);
  expect(screen.queryByText("Pronto per iniziare la giornata")).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Timbrature non caricate");
  expect(screen.queryByRole("button", { name: /Timbra/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(m.registro.refetch).toHaveBeenCalledTimes(1);
  m.registro.isFetching = true;
  rerender(<TimbraturaKiosk />);
  expect(screen.getByRole("button", { name: "Riprova" })).toBeDisabled();
  m.registro.isError = m.registro.isFetching = false;
  m.timbrature = [{ id: "1", tipo: "entrata", timestamp: "2026-12-24T08:00:00Z" }];
  rerender(<TimbraturaKiosk />);
  expect(screen.getByRole("button", { name: /Timbra Uscita/ })).toBeEnabled();
  expect(m.posizione).not.toHaveBeenCalled();
  expect(m.timbra).not.toHaveBeenCalled();
});

it("dopo un ingresso blocca la vecchia azione durante la rilettura e in caso di errore", async () => {
  m.posizione.mockResolvedValue(null);
  const { rerender } = render(<TimbraturaKiosk />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Timbra Entrata/ })); });
  expect(m.timbra).toHaveBeenCalledTimes(1);
  m.registro.isFetching = true;
  rerender(<TimbraturaKiosk />);
  const entra = screen.getByRole("button", { name: /Timbra Entrata/ });
  expect(entra).toBeDisabled();
  fireEvent.click(entra);
  m.registro.isFetching = false;
  m.registro.isError = true;
  rerender(<TimbraturaKiosk />);
  expect(screen.queryByRole("button", { name: /Timbra/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(m.timbra).toHaveBeenCalledTimes(1);
});

it("se il registro fallisce durante il GPS non invia la timbratura", async () => {
  let arriva!: () => void;
  m.posizione.mockImplementation(() => new Promise<void>((resolve) => { arriva = resolve; }));
  const { rerender } = render(<TimbraturaKiosk />);
  fireEvent.click(screen.getByRole("button", { name: /Timbra Entrata/ }));
  m.registro.isError = true;
  rerender(<TimbraturaKiosk />);
  await act(async () => { arriva(); });
  expect(m.timbra).not.toHaveBeenCalled();
});

it("un registro sospeso senza dati non autorizza il primo ingresso", () => {
  m.timbrature = undefined;
  m.registro.isPaused = true;
  render(<TimbraturaKiosk />);
  expect(screen.queryByRole("button", { name: /Timbra Entrata/ })).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Timbrature non caricate");
});

it("durante i tentativi automatici dopo un errore non propone l’uscita dai dati precedenti", () => {
  m.timbrature = [{ id: "1", tipo: "entrata", timestamp: "2026-12-24T08:00:00Z" }];
  m.registro.isFetching = true;
  m.registro.failureCount = 1;
  render(<TimbraturaKiosk />);
  expect(screen.queryByRole("button", { name: /Timbra Uscita/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Riprova" })).toBeDisabled();
});
