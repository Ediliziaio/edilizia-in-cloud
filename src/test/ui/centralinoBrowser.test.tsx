import { afterEach, beforeAll, beforeEach, describe, it, expect, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  SoftphoneProvider,
  useSoftphoneOptional,
} from "@/components/telephony/SoftphoneProvider";

const mocks = vi.hoisted(() => ({
  listeners: new Map<string, (event?: unknown) => void>(),
  invoke: vi.fn(),
  insert: vi.fn(),
  dial: vi.fn(),
  answer: vi.fn(),
  stop: vi.fn(),
  disconnect: vi.fn(),
  lines: ["01", "02"].map((line_id) => ({
    line_id,
    browser: true,
    numero: "+390200000" + line_id,
    route: "test",
    agent_id: null as string | null,
    fish: false,
    eleven: false,
  })),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => "company",
}));
vi.mock("@/lib/centralinoLines", () => ({
  useVoiceLines: () => ({ data: mocks.lines }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: mocks.invoke },
    auth: { getUser: async () => ({ data: { user: { id: "office" } } }) },
    from: () => ({
      insert: mocks.insert,
      update: () => ({ eq: () => ({ eq: () => ({eq: async () => ({error:null as Error | null})}) }) }),
    }),
  },
}));
vi.mock("@telnyx/webrtc", () => ({
  TelnyxRTC: class {
    on(event: string, handler: () => void) {
      mocks.listeners.set(event, handler);
    }
    connect() {
      mocks.listeners.get("telnyx.ready")?.();
    }
    disconnect = mocks.disconnect;
    newCall = mocks.dial;
  },
}));
function Controls() {
  const api = useSoftphoneOptional()!;
  return (
    <>
      <button onClick={() => api.startCall("3331234567")}>dial</button>
      <button onClick={() => api.listen(mocks.lines[0])}>listen</button>
      <span>{api.listening ? "registered" : "offline"}</span>
    </>
  );
}
// L'isola si scarica al primo uso: qui la si carica prima, così una macchina
// lenta non fa scadere l'attesa.
beforeAll(async () => {
  await import("@/components/ui/pill-island");
}, 60000);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.listeners.clear();
  vi.stubGlobal(
    "navigator",
    Object.assign(Object.create(window.navigator), {
      mediaDevices: {
        getUserMedia: async () => ({ getTracks: (): MediaStreamTrack[] => [] }),
      },
    }),
  );
  mocks.invoke.mockImplementation(async (_name, { body }) => ({
    data: { login_token: "fake", caller_number: body.caller_number },
  }));
  mocks.insert.mockResolvedValue({});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SoftphoneProvider>
        <Controls />
      </SoftphoneProvider>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("Postazione browser", () => {
  it("uses only the selected line, including on duplicate ready events", async () => {
    fireEvent.click(screen.getByText("dial"));
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByText(mocks.lines[1].numero));
    await waitFor(() => expect(mocks.dial).toHaveBeenCalledOnce());
    act(() => mocks.listeners.get("telnyx.ready")?.());
    expect(mocks.dial).toHaveBeenCalledOnce();
    expect(mocks.dial).toHaveBeenCalledWith(
      expect.objectContaining({
        callerNumber: mocks.lines[1].numero,
        destinationNumber: "+393331234567",
      }),
    );
  });
  it("does not dial when the server returns another caller ID", async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: { login_token: "fake", caller_number: "other" },
    });
    fireEvent.click(screen.getByText("dial"));
    fireEvent.click(await screen.findByText(mocks.lines[0].numero));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalled());
    expect(mocks.dial).not.toHaveBeenCalled();
  });
  it("only answers on demand and records a missed incoming call once", async () => {
    fireEvent.click(screen.getByText("listen"));
    await screen.findByText("registered");
    const call = {
      id: "one",
      state: "ringing",
      options: { remoteCallerNumber: "+39020000000" },
      answer: mocks.answer,
      hangup: mocks.stop,
    };
    const notify = () =>
      mocks.listeners.get("telnyx.notification")?.({
        type: "callUpdate",
        call,
      });
    act(notify);
    expect(mocks.answer).not.toHaveBeenCalled();
    expect(screen.getByText("Chiamata in arrivo")).toBeTruthy();
    call.state = "hangup";
    act(notify);
    act(notify);
    expect(mocks.insert).toHaveBeenCalledOnce();
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({ direction: "inbound", status: "no_answer" }),
    );
    call.state = "ringing";
    act(notify);
    fireEvent.click(screen.getByText("Rispondi"));
    expect(mocks.answer).toHaveBeenCalledOnce();
    expect(mocks.dial).not.toHaveBeenCalled();
  });
  it("gestisce attesa, ripresa e tasti DTMF", async () => {
    mocks.insert.mockReturnValueOnce({
      select: () => ({ single: async () => ({ data: { id: "log" } }) }),
    });
    fireEvent.click(screen.getByText("listen"));
    await screen.findByText("registered");
    const call = {
      id: "one",
      state: "ringing",
      options: { remoteCallerNumber: "+39020000000" },
      answer: mocks.answer,
      hangup: mocks.stop,
      hold: vi.fn(),
      unhold: vi.fn(),
      dtmf: vi.fn(),
    };
    const notify = () =>
      mocks.listeners.get("telnyx.notification")?.({
        type: "callUpdate",
        call,
      });
    act(notify);
    fireEvent.click(screen.getByText("Rispondi"));
    call.state = "active";
    act(notify);
    fireEvent.click(await screen.findByText("In attesa"));
    fireEvent.click(await screen.findByText("Riprendi"));
    await screen.findByText("In attesa");
    expect(call.hold).toHaveBeenCalledOnce();
    expect(call.unhold).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByLabelText("Tastierino"));
    fireEvent.click(screen.getByText("#"));
    expect(call.dtmf).toHaveBeenCalledWith("#");
    call.state = "hangup";
    act(notify);
  });
  it("l'isola: rifiuta in arrivo, si riduce solo a chiamata aperta e si riespande", async () => {
    mocks.insert.mockReturnValue({
      select: () => ({ single: async () => ({ data: { id: "log" } }) }),
      then: (fatto: (r:{error:null}) => void) => fatto({error:null}),
    });
    fireEvent.click(screen.getByText("listen"));
    await screen.findByText("registered");
    const call = {
      id: "one",
      state: "ringing",
      options: { remoteCallerNumber: "+39020000000" },
      answer: mocks.answer,
      hangup: mocks.stop,
    };
    const notify = () =>
      act(() =>
        mocks.listeners.get("telnyx.notification")?.({
          type: "callUpdate",
          call,
        }),
      );
    notify();
    await waitFor(() =>
      expect(document.querySelector("[data-slot=pill-island]")).toBeTruthy(),
    );
    const isola = () => document.querySelector("[data-slot=pill-island]");
    expect(isola()?.getAttribute("data-phase")).toBe("incoming");
    expect(screen.queryByLabelText("Riduci")).toBeNull();
    fireEvent.click(screen.getByText("Rifiuta"));
    expect(mocks.stop).toHaveBeenCalledOnce();
    expect(mocks.answer).not.toHaveBeenCalled();
    call.state = "hangup";
    notify();
    // Finita la chiusura non resta niente in pagina.
    await waitFor(() => expect(isola()).toBeNull(), { timeout: 3000 });

    call.state = "ringing";
    notify();
    fireEvent.click(await screen.findByText("Rispondi"));
    expect(mocks.answer).toHaveBeenCalledOnce();
    call.state = "active";
    notify();
    fireEvent.click(await screen.findByLabelText("Riduci"));
    expect(isola()?.getAttribute("data-compact")).toBe("true");
    // Ridotta, il rosso è nascosto: non deve rispondere ai clic.
    expect(screen.getByText("Riaggancia").closest("button")?.disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByLabelText("Espandi"));
    fireEvent.click(screen.getByText("Riaggancia"));
    expect(mocks.stop).toHaveBeenCalledTimes(2);
    call.state = "hangup";
    notify();
  });
});
