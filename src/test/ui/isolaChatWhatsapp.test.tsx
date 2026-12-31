import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CampoScrittura } from "@/components/chat/interna/CampoScrittura";
import { VoiceDraft } from "@/components/whatsapp-locale/VoiceDraft";

const trascrivi = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: trascrivi } } }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));

const spento = vi.fn();
class Registratore {
  state = "inactive";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown) {}
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["v".repeat(2000)]) });
    this.onstop?.();
  }
}
beforeAll(async () => { await import("@/components/ui/pill-island"); }, 60000);
beforeEach(() => {
  vi.clearAllMocks();
  trascrivi.mockResolvedValue({ data: { text: "Arrivo alle nove" }, error: null });
  vi.stubGlobal("MediaRecorder", Registratore);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: spento }] }) },
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const premi = (nome: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name: nome })); });
const chat = (testo: string, onBozza = vi.fn()) => (
  <CampoScrittura bozza={{ testo, file: [], rispostaA: null }} onBozza={onBozza} risposta={null} onInvia={vi.fn()}
    occupato={false} onScrive={vi.fn()} areaCampo={false} />
);

it("chat: si può fermare anche se intanto si è scritto qualcosa", async () => {
  const onBozza = vi.fn();
  const vista = render(chat("", onBozza));
  await premi("Registra messaggio vocale");
  vista.rerender(chat("intanto scrivo", onBozza));
  await premi("Ferma registrazione");
  expect(trascrivi).toHaveBeenCalledOnce();
  expect(onBozza).toHaveBeenCalledOnce();
  expect(spento).toHaveBeenCalled();
});

it("chat: scartare spegne il microfono e non consuma una trascrizione", async () => {
  render(chat(""));
  await premi("Registra messaggio vocale");
  await premi("Scarta");
  expect(spento).toHaveBeenCalled();
  expect(trascrivi).not.toHaveBeenCalled();
  // La registrazione dopo parte pulita e viene trascritta.
  await premi("Registra messaggio vocale");
  await premi("Ferma registrazione");
  expect(trascrivi).toHaveBeenCalledOnce();
});

it("WhatsApp: scartare non allega nulla e sblocca il campo", async () => {
  const attach = vi.fn(), lock = vi.fn();
  render(<VoiceDraft disabled={false} attach={attach} lock={lock} />);
  await premi(/Registra audio/);
  expect(screen.getByRole("timer").textContent).toBe("0:00 / 2:00");
  await premi("Scarta");
  expect(spento).toHaveBeenCalled();
  expect(attach).not.toHaveBeenCalled();
  expect(lock).toHaveBeenLastCalledWith(false);
  expect(screen.getByRole("button", { name: /Registra audio/ })).toBeTruthy();
});
