import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AudioNote } from "@/components/attivita/AudioNote";
import { toast } from "sonner";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ isImpersonating: false }) }));

const stop = vi.fn();
const mic = vi.fn();
class Recorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public stream: unknown) {}
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voce"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}
beforeEach(() => {
  stop.mockReset();
  mic.mockReset().mockResolvedValue({ getTracks: () => [{ stop }] });
  vi.stubGlobal("MediaRecorder", Recorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: mic } });
  URL.createObjectURL = vi.fn(() => "blob:nota");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const registra = async () => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Registra nota vocale/ })); });
};
const segnata = () => document.querySelector("[data-nota-vocale]");

it("mostra il tempo mentre registra e segnala la nota non ancora allegata", async () => {
  render(<AudioNote busy={false} upload={vi.fn()} />);
  expect(segnata()).toBeNull();
  await registra();
  expect(screen.getByRole("timer")).toHaveTextContent("0:00");
  expect(segnata()).not.toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Scarta" })); });
  expect(segnata()).toBeNull();
  expect(stop).toHaveBeenCalled();
});

it("cambiando sezione ferma il microfono ma conserva la nota", async () => {
  const view = render(<AudioNote busy={false} upload={vi.fn()} visible />);
  await registra();
  await act(async () => { view.rerender(<AudioNote busy={false} upload={vi.fn()} visible={false} />); });
  expect(stop).toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Allega nota", hidden: true })).toBeInTheDocument();
});

it("se il microfono è bloccato spiega cosa fare", async () => {
  mic.mockRejectedValue(new DOMException("no", "NotAllowedError"));
  render(<AudioNote busy={false} upload={vi.fn()} />);
  await registra();
  expect(toast.error).toHaveBeenCalledWith("Microfono bloccato: consentilo nelle impostazioni del browser e riprova.");
});
