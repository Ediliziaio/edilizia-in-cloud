import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QualitaDocumento } from "@/components/documenti/QualitaDocumento";
import { analizzaFotoDocumento, type QualitaFotoDocumento } from "@/lib/files/qualitaDocumento";
vi.mock("@/lib/files/qualitaDocumento", () => ({ analizzaFotoDocumento: vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => { const t = (s: string) => s; return { useT: () => t }; });
afterEach(() => { cleanup(); vi.mocked(analizzaFotoDocumento).mockReset(); });
const esito = (avvisi: string[]): QualitaFotoDocumento => ({larghezza: 1200, altezza: 1600, contrasto: 120, dettaglio: .1, avvisi});

it("mostra indicazioni comprensibili e permette un nuovo controllo", async () => {
  vi.mocked(analizzaFotoDocumento).mockResolvedValueOnce(esito(["Contrasto molto basso"])).mockResolvedValue(esito([]));
  render(<QualitaDocumento files={[new File(["foto"], "bolla.jpg")]} />);
  expect(await screen.findByText("bolla.jpg: Contrasto molto basso")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Ricontrolla le foto"}));
  expect(await screen.findByText(/Dimensioni e contrasto controllati/)).toBeInTheDocument();
  expect(analizzaFotoDocumento).toHaveBeenCalledTimes(2);
});

it("un nuovo array con gli stessi file non ricontrolla né cancella l'esito, ma una foto sostitutiva sì", async () => {
  vi.mocked(analizzaFotoDocumento).mockResolvedValue(esito([]));
  const foto = new File(["foto"], "bolla.jpg");
  const {rerender} = render(<QualitaDocumento files={[foto]} primaInvio />);
  await screen.findByText(/Dimensioni e contrasto controllati/);
  rerender(<QualitaDocumento files={[foto]} primaInvio />);
  expect(analizzaFotoDocumento).toHaveBeenCalledTimes(1);
  const sostituita = new File(["nuova"], "bolla.jpg");
  rerender(<QualitaDocumento files={[sostituita]} primaInvio />);
  await waitFor(() => expect(analizzaFotoDocumento).toHaveBeenCalledTimes(2));
});

it("prima dell'invio mostra il messaggio corretto e ricontrolla su richiesta esplicita", async () => {
  vi.mocked(analizzaFotoDocumento).mockResolvedValue(esito(["Foto piccola"]));
  render(<QualitaDocumento files={[new File(["foto"], "bolla.jpg")]} primaInvio />);
  expect(await screen.findByText("Controlla le foto prima di inviarle")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Ricontrolla le foto"}));
  await waitFor(() => expect(analizzaFotoDocumento).toHaveBeenCalledTimes(2));
  expect(vi.mocked(analizzaFotoDocumento).mock.calls[1][2]).toBe(true);
});

it("ignora il controllo precedente dopo che il documento cambia", async () => {
  let risolvi!: (q: QualitaFotoDocumento) => void;
  vi.mocked(analizzaFotoDocumento).mockImplementationOnce(() => new Promise(r => { risolvi = r; })).mockResolvedValue(esito([]));
  const {rerender} = render(<QualitaDocumento files={[new File(["a"], "vecchio.jpg")]} />);
  const segnaleVecchio = vi.mocked(analizzaFotoDocumento).mock.calls[0][1];
  rerender(<QualitaDocumento files={[new File(["b"], "nuovo.jpg")]} />);
  expect(segnaleVecchio?.aborted).toBe(true);
  expect(await screen.findByText(/Dimensioni e contrasto controllati/)).toBeInTheDocument();
  await act(async () => risolvi(esito(["Avviso vecchio"])));
  expect(screen.queryByText(/Avviso vecchio/)).not.toBeInTheDocument();
});

it("non presenta un PDF come foto controllata e offre verifica manuale se il decoder fallisce", async () => {
  vi.mocked(analizzaFotoDocumento).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("decoder"));
  const {rerender} = render(<QualitaDocumento files={[new File(["pdf"], "bolla.pdf")]} />);
  await waitFor(() => expect(analizzaFotoDocumento).toHaveBeenCalledOnce());
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
  rerender(<QualitaDocumento files={[new File(["photo"], "bolla.heic")]} />);
  expect(await screen.findByText(/Controllo automatico della foto non disponibile/)).toBeInTheDocument();
});
