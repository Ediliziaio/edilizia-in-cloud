import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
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
      update: () => ({ eq: () => ({ eq: vi.fn() }) }),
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
});
