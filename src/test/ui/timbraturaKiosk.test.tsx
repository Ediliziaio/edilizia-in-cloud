import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TimbraturaKiosk from "@/pages/azienda/personale/TimbraturaKiosk";

const m = vi.hoisted(() => ({ timbra: vi.fn(), posizione: vi.fn(), timbrature: [] as unknown[] }));
vi.mock("@/hooks/useTimbratura", () => ({
  useMyHrProfilo: () => ({ data: { id: "p", nome: "Anna", cognome: "Bianchi" }, isLoading: false }),
  useMyTodayTimbrature: () => ({ data: m.timbrature, isLoading: false }),
  useTimbra: () => ({ mutateAsync: m.timbra, isPending: false }),
}));
// Come l'hook vero: lo stato si aggiorna solo al disegno dopo, la posizione letta la dà la promessa.
vi.mock("@/hooks/useGPS", () => ({ useGPS: () => ({ status: "idle", lat: 0, lng: 0, in_sede: false, requestPosition: m.posizione }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));

beforeEach(() => { vi.clearAllMocks(); m.timbrature = []; m.timbra.mockResolvedValue(undefined); });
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
