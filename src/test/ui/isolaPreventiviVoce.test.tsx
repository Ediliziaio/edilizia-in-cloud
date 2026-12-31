import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityEvent: vi.fn(), captureVelocityError: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { company_id: "a" }, effectiveCompany: { id: "a" } }) }));
import AIQuotePanel from "@/components/quotes/AIQuotePanel";
import { VoiceComputoDialog } from "@/components/computo/VoiceComputoDialog";

const spento = vi.fn();
class Registratore {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown) {}
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voce"]) });
    this.onstop?.();
  }
}
beforeAll(async () => { await import("@/components/ui/pill-island"); }, 60000);
beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockResolvedValue({ data: { testo: "Rifare il bagno" }, error: null });
  vi.stubGlobal("MediaRecorder", Registratore);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: spento }] }) },
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const premi = (nome: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name: nome })); });

it("preventivo: un tocco registra, scartare non consuma, fermare trascrive", async () => {
  render(<AIQuotePanel companyId="a" onRigheGenerate={vi.fn()} />);
  await premi(/Genera con AI/);
  const voce = () => act(async () => { fireEvent.mouseDown(screen.getByRole("tab", { name: /Voce/ }), { button: 0 }); });
  await voce();
  await premi("Inizia registrazione");
  await premi("Scarta");
  expect(spento).toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
  await premi("Inizia registrazione");
  await premi("Ferma registrazione");
  expect(invoke).toHaveBeenCalledOnce();
  expect(screen.getByDisplayValue("Rifare il bagno")).toBeTruthy();
});

it("computo: fermare aggiunge il testo, chiudere la finestra butta la registrazione", async () => {
  render(<VoiceComputoDialog open onOpenChange={vi.fn()} onConfirmVoci={vi.fn()} />);
  await premi("Detta a voce");
  await premi("Ferma registrazione");
  expect(screen.getByDisplayValue("Rifare il bagno")).toBeTruthy();
  invoke.mockClear();
  spento.mockClear();
  await premi("Detta a voce");
  await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }); });
  expect(spento).toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
