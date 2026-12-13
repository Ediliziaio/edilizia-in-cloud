import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CallCompanion } from "@/components/telephony/CallCompanion";
const m = vi.hoisted(() => ({
  held: false,
  invoke: vi.fn(),
  stop: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/components/telephony/SoftphoneProvider", () => ({
  useSoftphoneOptional: () => ({
    held: m.held,
    status: "active",
    session: { id: "log" },
    audioStreams: () =>
      [1, 2].map(() => ({ getAudioTracks: () => [{ readyState: "live" }] })),
  }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => "company",
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canEditOrders: true }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string) => s,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: m.from, functions: { invoke: m.invoke } },
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  m.held = false;
});
function setup() {
  const client = new QueryClient();
  const view = () => (
    <QueryClientProvider client={client}>
      <CallCompanion />
    </QueryClientProvider>
  );
  const { rerender } = render(view());
  return () => rerender(view());
}
it("richiede consenso, interrompe in attesa e richiede un nuovo consenso", async () => {
  vi.stubGlobal(
    "AudioContext",
    class {
      createMediaStreamDestination() {
        return { stream: {} };
      }
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      resume = vi.fn();
      close = vi.fn();
    },
  );
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "recording";
      start = vi.fn();
      stop = m.stop;
    },
  );
  const refresh = setup();
  const button = () =>
    screen.getByText("Avvia trascrizione") as HTMLButtonElement;
  expect(button().disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button());
  await screen.findByText("Ferma trascrizione");
  m.held = true;
  refresh();
  await waitFor(() => expect(m.stop).toHaveBeenCalledOnce());
  m.held = false;
  refresh();
  expect(button().disabled).toBe(true);
  expect(m.invoke).not.toHaveBeenCalled();
});
it("invia solo su richiesta e lascia la proposta in bozza", async () => {
  m.invoke.mockResolvedValueOnce({
    data: { summary: "Sopralluogo", missing: "Indirizzo?", next: "Richiamare" },
  });
  setup();
  fireEvent.change(screen.getAllByRole("textbox")[0], {
    target: { value: "Rifare tetto" },
  });
  expect(m.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Chiedi a Silvio"));
  await screen.findByText("Indirizzo?");
  expect(m.invoke).toHaveBeenCalledWith("centralino-assistente", {
    body: { call: "log", company: "company", text: "Rifare tetto" },
  });
  expect(m.from).not.toHaveBeenCalled();
  expect(screen.queryByText("Salva nota CRM")).toBeNull();
});
