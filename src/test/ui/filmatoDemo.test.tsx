import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FilmatoDemo } from "@/components/planimetrie/VideoCasaAI";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke } },
}));
const pianta = "b8b0e9d7-8c52-4895-ba6d-c6e94ee5e88d";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  invoke.mockReset();
});
it("non mostra il filmato di un altro progetto o di un'altra versione", () => {
  render(
    <>
      <FilmatoDemo pianta="altra" versione={16} />
      <FilmatoDemo pianta={pianta} versione={17} />
    </>,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});
it("richiede solo la copia privata dopo il clic, senza generazione", async () => {
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:demo",
    revokeObjectURL: vi.fn(),
  });
  invoke.mockResolvedValue({ data: new Blob(["mp4"]) });
  render(<FilmatoDemo pianta={pianta} versione={16} />);
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Apri video demo"));
  expect(await screen.findByLabelText("Soggiorno in rovere")).toHaveAttribute(
    "src",
    "blob:demo",
  );
  expect(invoke).toHaveBeenCalledExactlyOnceWith("planimetria-video", {
    body: { pianta, versione: 16, azione: "demo" },
  });
});
it("se il download fallisce permette di riprovare", async () => {
  invoke.mockResolvedValue({ error: true });
  render(<FilmatoDemo pianta={pianta} versione={16} />);
  fireEvent.click(screen.getByText("Apri video demo"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("Apri video demo")).toBeEnabled();
});
