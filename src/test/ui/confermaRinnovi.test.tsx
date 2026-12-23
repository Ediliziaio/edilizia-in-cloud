/** La finestra che conferma le date: un rinnovo si registra solo con una data nuova. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import type { CartaDaLeggere } from "@/types/documentiAzienda";

const s = vi.hoisted(() => ({ applica: vi.fn(), togli: vi.fn(), leggi: vi.fn(), avviso: vi.fn() }));
vi.mock("sonner", () => ({ toast: { warning: s.avviso, success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/useDocumentiAzienda", () => ({
  useApplicaLettureDocumenti: () => ({ isPending: false, mutate: s.applica }), rimuoviFileDocumento: s.togli,
}));
vi.mock("@/lib/documentiAzienda/letturaAI", async (vero) => ({ ...(await vero<object>()), leggiCartaConAI: s.leggi }));
import ConfermaDateLette from "@/components/documentiAzienda/ConfermaDateLette";
import { LETTURA_VUOTA, type LetturaCarta } from "@/lib/documentiAzienda/letturaAI";

const carta: CartaDaLeggere = {
  documentoId: "d1", nomeFile: "durc.pdf", path: "az/nuovo.pdf", mime: "application/pdf", titolo: "DURC", ente: "INPS",
  numero: null, data_documento: null, categoria: "appalti_pubblici", titoloDalNome: false,
  rinnovo: { scadenzaAttuale: "2026-12-12", fileAttuale: "az/vecchio.pdf", vistaIl: "t1", numeroAttuale: "V-1", serveScadenza: true },
};
const chiudi = vi.fn();
beforeEach(() => { vi.clearAllMocks(); s.togli.mockResolvedValue(undefined); });
afterEach(cleanup);
const apri = (data_scadenza: string | null, altro: Partial<LetturaCarta> = {}) => {
  s.leggi.mockResolvedValue({ ...LETTURA_VUOTA, data_scadenza, ...altro });
  render(<ConfermaDateLette carte={[carta]} onChiudi={chiudi} />);
  return screen.findByLabelText("Scadenza di DURC");
};

it("letta una data nuova, il rinnovo è già spuntato e si conferma", async () => {
  await apri("2027-04-09");
  await waitFor(() => expect(screen.getByRole("button", { name: "Conferma (1)" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Conferma (1)" }));
  expect(s.applica.mock.calls[0][0][0]).toMatchObject({
    documentoId: "d1", dati: { data_scadenza: "2027-04-09" }, file: { modo: "rinnova", path: "az/nuovo.pdf" },
  });
  s.applica.mock.calls[0][1].onSuccess();
  expect(s.togli).not.toHaveBeenCalled();
  expect(chiudi).toHaveBeenCalledOnce();
});

it("se la data non si legge la scrive chi ha caricato il file", async () => {
  const campo = await apri(null);
  expect(screen.getByText(/Scrivi la nuova scadenza/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Conferma (0)" })).toBeDisabled();
  fireEvent.change(campo, { target: { value: "2027-04-09" } });
  expect(screen.getByRole("button", { name: "Conferma (1)" })).toBeEnabled();
});

it("la stessa data di adesso non è un rinnovo", async () => {
  await apri("2026-12-12");
  expect(await screen.findByText(/non sembra il rinnovo/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Conferma (0)" })).toBeDisabled();
});

it("lasciando stare, il file nuovo esce dall’archivio e lo si dice", async () => {
  await apri("2027-04-09");
  fireEvent.click(screen.getByRole("button", { name: "Lascia stare" }));
  expect(s.togli).toHaveBeenCalledWith("az/nuovo.pdf");
  expect(s.avviso).toHaveBeenCalledWith("Un rinnovo non è registrato: la carta è rimasta com’era.");
  expect(s.applica).not.toHaveBeenCalled();
});

it("numero e data letti si vedono, e vale quello che si corregge", async () => {
  await apri("2027-04-09", { numero: "N-2", data_documento: "2026-12-10" });
  await waitFor(() => expect(screen.getByLabelText("Numero di DURC")).toHaveValue("N-2"));
  expect(screen.getByLabelText("Data di emissione di DURC")).toHaveValue("2026-12-10");
  expect(screen.queryByText(/ho messo oggi/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Numero di DURC"), { target: { value: "N-3" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma (1)" }));
  expect(s.applica.mock.calls[0][0][0].dati).toEqual({ data_scadenza: "2027-04-09", data_documento: "2026-12-10", numero: "N-3" });
});

it("numero e data non letti partono da quelli di prima e lo dicono; il numero si può cancellare", async () => {
  await apri("2027-04-09");
  expect(screen.getByText("Non letta: ho messo oggi.")).toBeInTheDocument();
  expect(screen.getByText("Non letto: è quello di prima.")).toBeInTheDocument();
  expect(screen.getByLabelText("Numero di DURC")).toHaveValue("V-1");
  fireEvent.change(screen.getByLabelText("Numero di DURC"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma (1)" }));
  expect(s.applica.mock.calls[0][0][0].dati.numero).toBe("");
});
