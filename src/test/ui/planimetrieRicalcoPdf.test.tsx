import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CaricaSfondoRicalco } from "@/components/planimetrie/editor/CaricaSfondoRicalco";
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { paginaPdf } from "@/components/planimetrie/editor/generazione";
import type { Planimetria } from "../../../shared/planimetrie/modello";

vi.mock("@/components/planimetrie/editor/generazione", async importa => ({
  ...await importa<typeof import("@/components/planimetrie/editor/generazione")>(),
  paginaPdf: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

const risultato = (numero: number) => {
  const canvas = document.createElement("canvas");
  canvas.toBlob = callback => callback(new Blob([String(numero)], { type: "image/png" }));
  return { canvas, pagine: 2 };
};
function scegli(file = new File(["pdf"], "tavola.pdf", { type: "application/pdf" })) {
  fireEvent.change(screen.getByLabelText("Scegli PDF o immagine da ricalcare"), { target: { files: [file] } });
}
beforeEach(() => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:anteprima";
    static revokeObjectURL = () => {};
  });
  vi.mocked(paginaPdf).mockReset().mockImplementation(async (_, n) => risultato(n));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("scarta una pagina annullata anche se il lettore finisce più tardi", async () => {
  let completa!: (r: ReturnType<typeof risultato>) => void;
  vi.mocked(paginaPdf).mockImplementationOnce(() => new Promise(ok => { completa = ok; }));
  const carica = vi.fn();
  render(<CaricaSfondoRicalco onCarica={carica}/>);
  scegli();
  await waitFor(() => expect(completa).toBeTypeOf("function"));
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await act(async () => { completa(risultato(1)); });
  expect(screen.queryByRole("img")).toBeNull();
  expect(carica).not.toHaveBeenCalled();
});

it("segnala un PDF illeggibile e consente di caricarne un altro", async () => {
  vi.mocked(paginaPdf).mockRejectedValueOnce(new Error("Invalid PDF"));
  const carica = vi.fn();
  render(<CaricaSfondoRicalco onCarica={carica}/>);
  scegli();
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile leggere il PDF");
  expect(carica).not.toHaveBeenCalled();
  scegli(new File(["pdf"], "riparato.PDF", { type: "" }));
  expect(await screen.findByRole("img", {name:"Anteprima pagina 1"})).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("conserva il caricamento diretto delle immagini", async () => {
  const carica = vi.fn();
  render(<CaricaSfondoRicalco onCarica={carica}/>);
  const immagine = new File(["png"], "piano.png", {type:"image/png"});
  scegli(immagine);
  await waitFor(() => expect(carica).toHaveBeenCalledWith(immagine, expect.any(AbortSignal)));
  expect(paginaPdf).not.toHaveBeenCalled();
});

it("salva solo il foglio confermato, ne conserva le proporzioni e lo riapre dall’archivio", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("Image", class {
    naturalHeight = 600;
    naturalWidth = 800;
    onload?: () => void;
    set src(_: string) { queueMicrotask(() => this.onload?.()); }
  });
  const archivio = {
    carica: vi.fn(async (file: File) => "azienda/ricalco/" + file.name),
    url: vi.fn(async (percorso: string) => "/archivio/" + percorso),
  };
  const cambiato = vi.fn<(doc: Planimetria) => void>();
  const monta = (doc: Planimetria) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <EditorPlanimetria piantaIniziale={doc} ricalco={archivio} onChange={cambiato}/>
  </QueryClientProvider></MemoryRouter>);
  const vista = monta(aPlanimetria(piantaVuota()));
  fireEvent.click(screen.getByRole("button", { name: /^Ricalca$/ }));
  scegli();
  await screen.findByRole("img", { name: "Anteprima pagina 1" });
  fireEvent.click(screen.getByRole("button", { name: "Pagina successiva" }));
  await screen.findByRole("img", { name: "Anteprima pagina 2" });
  expect(archivio.carica).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Ricalca questa pagina" }));
  const percorso = "azienda/ricalco/tavola-p2.png";
  await waitFor(() => expect(cambiato.mock.lastCall?.[0].livelli[0].ricalco).toMatchObject({
    percorso, proporzione: 0.75, calibrata: false,
  }));
  expect(archivio.carica.mock.calls[0][0]).toMatchObject({ type: "image/png", name: "tavola-p2.png" });
  const salvato = JSON.parse(JSON.stringify(cambiato.mock.lastCall![0]));
  vista.unmount();
  archivio.url.mockClear();
  monta(salvato);
  await waitFor(() => expect(archivio.url).toHaveBeenCalledWith(percorso));
  expect(archivio.carica).toHaveBeenCalledTimes(1);
});
