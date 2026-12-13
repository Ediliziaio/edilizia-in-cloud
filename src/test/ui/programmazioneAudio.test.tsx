import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AudioNota from "@/components/programmazione/AudioNota";
const invoca = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: invoca } },
}));
vi.mock("@/components/campo/CampoAudioRecorder", () => ({
  default: ({
    onConfirm,
  }: {
    onConfirm: (file: Blob, sec: number) => Promise<void>;
  }) => (
    <button
      onClick={() =>
        void onConfirm(new Blob(["prova"], { type: "audio/webm" }), 6).catch(
          () => {},
        )
      }
    >
      Invia
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  invoca.mockReset();
});
it("trascrive solo dopo invio, conserva l’editor sugli errori e richiede conferma del testo corretto", async () => {
  const aggiungi = vi.fn(() => true),
    chiudi = vi.fn();
  invoca
    .mockResolvedValueOnce({ error: true })
    .mockResolvedValueOnce({ data: { testo: "Rosi" } });
  render(<AudioNota company="c" aggiungi={aggiungi} chiudi={chiudi} />);
  expect(invoca).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Invia"));
  await screen.findByRole("button", { name: "Annulla" });
  await vi.waitFor(() =>
    expect(
      (screen.getByLabelText("Lingua della registrazione") as HTMLSelectElement)
        .disabled,
    ).toBe(false),
  );
  expect(aggiungi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Invia"));
  const area = await screen.findByDisplayValue("Rosi");
  expect(aggiungi).not.toHaveBeenCalled();
  expect(invoca.mock.calls[1][1].body.get("company")).toBe("c");
  fireEvent.change(area, { target: { value: "Rossi" } });
  fireEvent.click(screen.getByText("Inserisci nella nota"));
  expect(aggiungi).toHaveBeenCalledWith("Rossi");
  expect(chiudi).toHaveBeenCalledOnce();
});
