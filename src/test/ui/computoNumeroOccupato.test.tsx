/**
 * Computo → preventivo col numero già usato (28/12/2026): il computo prende il numero nuovo e il PDF si rifà,
 * così il documento del cliente e l'elenco dicono lo stesso numero.
 */
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { bozzaVuota, leggiBozzaComputo, voceVuota } from "@/lib/computo/editorNativo";

type Dati = { bozza: { numero: string }; generaPdf: () => Promise<Blob> };
const s = vi.hoisted(() => {
  class NumeroOccupatoError extends Error { constructor(readonly numero: string) { super("occupato"); } }
  return { NumeroOccupatoError, prepara: vi.fn(), genera: vi.fn(), esito: vi.fn() };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "a" }));
vi.mock("@/lib/computo/commessaDaComputo", () => ({ NumeroOccupatoError: s.NumeroOccupatoError, preparaCommessaDaComputo: s.prepara }));
vi.mock("@/lib/computo/esportaComputo", () => ({ esportaComputoPdf: vi.fn(), generaDocumentoComputo: s.genera }));
vi.mock("@/components/computo/CommessaDelComputo", () => ({ CommessaDelComputo: (): null => null }));
vi.mock("@/components/moduli/StatoCommercialeModulo", () => ({
  StatoCommercialeModulo: ({ prepara }: { prepara: () => Promise<string> }) => <button onClick={() => void prepara().then(s.esito, s.esito)}>Vinto</button>,
}));
vi.mock("@/components/moduli/InviaFirmaCard", () => ({
  InviaFirmaCard: ({ generaPdfBlob, preparaPreventivo, numeroDocumento }: { generaPdfBlob: () => Promise<Blob>; preparaPreventivo: (i: unknown) => Promise<{ id: string }>; numeroDocumento: string }) =>
    <button onClick={() => void generaPdfBlob().then((pdfBlob) => preparaPreventivo({ companyId: "a", userId: "u", progettoId: "d", pdfBlob, numeroDocumento })).then(s.esito, s.esito)}>Invia</button>,
}));

import ComputoNativoEditor from "@/components/computo/ComputoNativoEditor";

const CHIAVE = "numero-occupato";
const monta = () => {
  localStorage.setItem(CHIAVE, JSON.stringify({ ...bozzaVuota(), titolo: "Bagno", numero: "OFF-2026-043", voci: [{ ...voceVuota(), descrizione: "Posa", quantita: "1", prezzo: "100" }] }));
  render(<QueryClientProvider client={new QueryClient()}><ComputoNativoEditor initialFase={4} storageKey={CHIAVE} firmaOnline={{ companyId: "a", draftId: "d", userId: "u" }} /></QueryClientProvider>);
};
const numeriPdf = () => s.genera.mock.calls.filter((c) => (c[1] as { stato?: string }).stato === "").map((c) => (c[1] as { numero: string }).numero);
const numeroSalvato = () => leggiBozzaComputo(localStorage.getItem(CHIAVE)!).numero;

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks(); HTMLElement.prototype.scrollIntoView = vi.fn();
  s.genera.mockResolvedValue(new Blob(["%PDF-test"]));
  s.prepara.mockImplementation(async (d: Dati) => {
    await d.generaPdf();
    if (d.bozza.numero === "OFF-2026-043") throw new s.NumeroOccupatoError("OFF-2026-051");
    return "q";
  });
});

it("segnato vinto: computo e PDF prendono il numero nuovo, senza chiedere niente", async () => {
  monta();
  fireEvent.click(screen.getByRole("button", { name: "Vinto" }));
  await waitFor(() => expect(s.esito).toHaveBeenCalledWith("q"));
  expect(numeriPdf()).toEqual(["OFF-2026-043", "OFF-2026-051"]);
  await waitFor(() => expect(numeroSalvato()).toBe("OFF-2026-051"));
});

it("invio: il PDF col numero vecchio non parte; al secondo clic parte quello giusto", async () => {
  monta();
  const invia = await screen.findByRole("button", { name: "Invia" });
  fireEvent.click(invia);
  await waitFor(() => expect(s.esito).toHaveBeenCalled());
  expect((s.esito.mock.calls[0][0] as Error).message).toBe("Il numero di questo preventivo era già usato: ora è OFF-2026-051. Riprova.");
  fireEvent.click(screen.getByRole("button", { name: "Invia" }));
  await waitFor(() => expect(s.esito).toHaveBeenLastCalledWith({ id: "q" }));
  expect(numeriPdf()).toEqual(["OFF-2026-043", "OFF-2026-051"]);
  await waitFor(() => expect(numeroSalvato()).toBe("OFF-2026-051"));
});
