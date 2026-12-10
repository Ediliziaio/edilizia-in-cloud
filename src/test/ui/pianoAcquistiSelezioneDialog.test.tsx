import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PianoAcquistiCommessa } from "@/components/orders/materiali/PianoAcquistiCommessa";

vi.mock("@/hooks/usePianoAcquistiComputo", () => ({ usePianoAcquistiComputo: () => ({
  data: { esistenti: [{ id: "senza-chiave", chiave_materiale: null as string | null }, { id: "m1", chiave_materiale: "chiave", name: "Cemento" }], fasi: [] as never[] }, isPending: false, isError: false,
}) }));
vi.mock("@/lib/distinta/materialiEsistentiPerPiano", () => ({ materialiEsistentiPerPiano: (): never[] => [] }));
vi.mock("@/lib/distinta/pianoAcquisti", () => ({ pianoAcquisti: (): never[] => [] }));
vi.mock("@/components/orders/materiali/PianoAcquistiComputo", () => ({ PianoAcquistiComputo: (p: { onData: (k: string) => void; onCompleta: (k: string) => void }) => <>
  <button onClick={() => p.onData("chiave")}>Data materiale</button><button onClick={() => p.onCompleta("chiave")}>Verifica materiale</button>
</> }));
vi.mock("@/components/orders/materiali/DataPianoAcquisti", () => ({ DataPianoAcquisti: (p: { id: string; onChiudi: () => void }) => <div role="dialog" aria-label="Data"><span>{p.id}</span><button onClick={p.onChiudi}>Annulla data</button></div> }));
vi.mock("@/components/orders/materiali/VerificaDatiMateriale", () => ({ VerificaDatiMaterialeDialog: (p: { onAperto: (v: boolean) => void }) => <div role="dialog" aria-label="Verifica"><button onClick={() => p.onAperto(false)}>Chiudi verifica</button></div> }));
afterEach(cleanup);
it("non apre popup per righe con chiave nulla e mantiene la chiusura dopo un aggiornamento", () => {
  const props = { companyId: "c", orderId: "o", nomeFase: () => "Fase", integrato: true, puoDatare: true, puoVerificare: true };
  const view = render(<PianoAcquistiCommessa {...props} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Data materiale"));
  expect(screen.getByRole("dialog", { name: "Data" })).toHaveTextContent("m1");
  fireEvent.click(screen.getByText("Annulla data"));
  view.rerender(<PianoAcquistiCommessa {...props} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Verifica materiale"));
  expect(screen.getByRole("dialog", { name: "Verifica" })).toBeInTheDocument();
  fireEvent.click(screen.getByText("Chiudi verifica"));
  view.rerender(<PianoAcquistiCommessa {...props} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
