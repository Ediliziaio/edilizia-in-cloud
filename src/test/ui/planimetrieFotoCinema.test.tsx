import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import VideoCasaDialog from "@/components/planimetrie/VideoCasaDialog";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";

const filmato = vi.hoisted(() => vi.fn());
vi.mock("@/components/planimetrie/tred/filmatoCasa", () => ({ filmatoCasa: filmato }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ useRenderDellaPianta: () => ({ data: [] as never[] }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  invoke.mockReset();
});
it("mantiene il render tra le modalità e invia solo dopo consenso", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({ width: 1672, height: 941, close: () => {} }));
  invoke
    .mockResolvedValueOnce({ data: { crediti: 0, prova: true } })
    .mockResolvedValue({ data: { stato: "attesa" } });
  const documento = bilocale as unknown as Planimetria;
  render(
    <VideoCasaDialog
      documento={documento}
      ambito="fatto"
      livello={documento.livelli[0].id}
      pianoFoto={{ pianta: "demo", versione: 7, ambito: "fatto" }}
      chiudi={() => undefined}
    />,
  );
  const button = (name: string) => screen.getByRole("button", { name });
  expect(button("Anteprima 3D")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button("Render fotografico AI"));
  expect(button("Anima questo render")).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Immagine del soggiorno/), {
    target: { files: [new File(["foto"], "foto.png", { type: "image/png" })] },
  });
  await screen.findByAltText("Render fotografico da animare");
  fireEvent.click(button("Anima questo render"));
  expect(button("Cinema AI Premium")).toHaveAttribute("aria-pressed", "true");
  const consenso = await screen.findByLabelText("Conferma costo e invio a Seedance 2.6");
  expect(button("Genera con Seedance 2.6")).toBeDisabled();
  fireEvent.click(consenso);
  fireEvent.click(button("Genera con Seedance 2.6"));
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  const body = invoke.mock.calls[1][1].body;
  expect(body).toMatchObject({
    azione: "crea",
    modello: "seedance-2.6-foto",
    conferma: true,
    foto: "data:image/png;base64,Zm90bw==",
    crediti: 0,
  });
  expect(body).not.toHaveProperty("viste");
}, 30000);
