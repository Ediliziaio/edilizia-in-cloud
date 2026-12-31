import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import VideoCasaDialog from "@/components/planimetrie/VideoCasaDialog";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";

const filmato = vi.hoisted(() => vi.fn());
vi.mock("@/components/planimetrie/tred/filmatoCasa", () => ({ filmatoCasa: filmato }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  filmato.mockReset();
});
function apri() {
  const documento = bilocale as unknown as Planimetria;
  render(
    <VideoCasaDialog
      documento={documento}
      ambito="fatto"
      livello={documento.livelli[0].id}
      chiudi={() => undefined}
    />,
  );
}
it("un clic produce due uscite distinte anche senza sequenza manuale", async () => {
  filmato.mockResolvedValue({ blob: new Blob(["demo"]) });
  apri();
  fireEvent.click(screen.getByText("Genera tour cinematografico"));
  await waitFor(() => expect(screen.getByText("Scarica verticale")).toBeEnabled(), { timeout: 15000 });
  expect(screen.getByText("Scarica orizzontale")).toBeEnabled();
  expect(filmato.mock.calls.map((c) => c[2])).toEqual(["16:9", "9:16"]);
  expect(filmato.mock.calls[0][0].length).toBe(3);
  expect(filmato.mock.calls[0][0]).toBe(filmato.mock.calls[1][0]);
});
it("un errore nella seconda uscita lascia scaricabile la prima", async () => {
  filmato
    .mockResolvedValueOnce({ blob: new Blob(["demo"]) })
    .mockRejectedValueOnce(Error("Memoria esaurita"));
  apri();
  fireEvent.click(screen.getByText("Genera tour cinematografico"));
  await screen.findByText("Memoria esaurita");
  expect(screen.getByText("Scarica orizzontale")).toBeEnabled();
  expect(screen.queryByText("Scarica verticale")).toBeNull();
});
