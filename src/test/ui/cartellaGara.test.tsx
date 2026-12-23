import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DocumentoAzienda } from "@/types/documentiAzienda";

const s = vi.hoisted(() => ({ scarica: vi.fn(), salva: vi.fn() }));
vi.mock("@/hooks/useDocumentiAzienda", () => ({ scaricaFileDocumento: s.scarica }));
vi.mock("@/lib/fatturazione/originaleEmessaImportata", () => ({ scaricaFileOriginale: s.salva }));
import CartellaGara from "@/components/documentiAzienda/CartellaGara";

const carta = (id: string, titolo: string, altro: Partial<DocumentoAzienda> = {}) => ({
  id, titolo, categoria: "appalti_pubblici", ente: null, numero: null, sede_nome: null, data_documento: null,
  data_scadenza: "2099-06-30", rinnovo_mesi: 12, file_path: `az/${id}.pdf`, file_name: `${id}.pdf`, ...altro,
}) as DocumentoAzienda;
const carte = [
  carta("a", "DURC"), carta("b", "SOA", { data_scadenza: "2020-01-01" }), carta("c", "Visura", { file_path: null }),
  carta("d", "Bolletta", { categoria: "sedi_utenze" }),
];
const casella = (titolo: string) => screen.getByRole("checkbox", { name: `Metti nella cartella ${titolo}` });

beforeEach(() => { s.scarica.mockReset().mockResolvedValue(new Blob(["x"])); s.salva.mockReset(); });
afterEach(cleanup);

it("parte dalle carte pronte e dice cosa non va nelle altre", () => {
  render(<CartellaGara documenti={carte} onChiudi={vi.fn()} />);
  expect(casella("DURC")).toBeChecked();
  expect(casella("SOA")).not.toBeChecked();
  expect(casella("Bolletta")).not.toBeChecked();
  expect(casella("Visura")).toBeDisabled();
  expect(screen.getByText("Scaduta il 01/01/2020")).toBeInTheDocument();
  expect(screen.getByText("Manca il file")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Completa le carte" })).not.toBeInTheDocument();
});

it("spostando la consegna, la carta che scade prima esce da sé; rimetterla fa comparire l'avviso", () => {
  render(<CartellaGara documenti={carte} onCompleta={vi.fn()} onChiudi={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Completa le carte" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("La consegni il"), { target: { value: "2099-07-01" } });
  expect(casella("DURC")).not.toBeChecked();
  expect(screen.getAllByText("Scade il 30/06/2099, prima della consegna")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Scarica" })).toBeDisabled();
  fireEvent.click(casella("DURC"));
  expect(screen.getByText("Stai mettendo una carta che alla consegna sarà scaduta.")).toBeInTheDocument();
});

it("scarica lo ZIP col nome della gara e chiude", async () => {
  const chiudi = vi.fn();
  render(<CartellaGara documenti={carte} onChiudi={chiudi} />);
  fireEvent.change(screen.getByLabelText("Gara o cliente (facoltativo)"), { target: { value: "Scuola Forlì" } });
  fireEvent.change(screen.getByLabelText("La consegni il"), { target: { value: "2099-01-10" } });
  fireEvent.click(screen.getByRole("button", { name: "Scarica (1)" }));
  await waitFor(() => expect(chiudi).toHaveBeenCalledOnce());
  expect(s.scarica.mock.calls).toEqual([["az/a.pdf"]]);
  expect(s.salva).toHaveBeenCalledWith(expect.any(Blob), "Documenti_Scuola_Forli_2099-01-10.zip");
});

it("un file che non si scarica: niente ZIP, la finestra resta e dice quale", async () => {
  s.scarica.mockRejectedValue(new Error("rete"));
  const chiudi = vi.fn();
  render(<CartellaGara documenti={carte} onChiudi={chiudi} />);
  fireEvent.click(screen.getByRole("button", { name: "Scarica (1)" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a scaricare: DURC.");
  expect(s.salva).not.toHaveBeenCalled();
  expect(chiudi).not.toHaveBeenCalled();
});
