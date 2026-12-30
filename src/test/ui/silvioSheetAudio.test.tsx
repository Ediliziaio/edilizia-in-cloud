import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SilvioChatSheet } from "@/components/silvio/SilvioChatSheet";

const { invoke, stop, mic } = vi.hoisted(() => ({invoke: vi.fn(), stop: vi.fn(), mic: vi.fn()}));
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({effectiveCompany:{id:"demo"},user:{id:"actor"}})}));
vi.mock("@/lib/ai/use-ai-model-selector", () => ({useAIModelSelector: () => ({showSelector:false})}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({canViewOrders:false})}));
vi.mock("@/hooks/useFeatureFlags", () => ({useFeatureFlags: () => ({getFeatureAccessLevel: () => "disabled"})}));
vi.mock("@/hooks/useSubscriptionLimits", () => ({useSubscriptionLimits: () => ({isModuleEnabled: () => false})}));
vi.mock("@/hooks/useSilvioPageContext", () => ({useSilvioPageContext: (): null => null}));
vi.mock("@/hooks/useSilvioContextLabel", () => ({useSilvioContextLabel: (): null => null}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({data:"room"}),
    from: () => ({select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[] as unknown[]})}),
    channel: () => ({on(){return this},subscribe(){return this}}),
    removeChannel: vi.fn(), functions:{invoke}
  }
}));
const stream = {getTracks:()=>[{stop}]};
class Recorder {
  static isTypeSupported(){return true}
  stream = stream;
  state = "inactive";
  ondataavailable?: (e:{data:Blob})=>void;
  onstop?: ()=>void;
  start(){this.state="recording"}
  stop(){
    this.state="inactive";
    this.ondataavailable?.({data:new Blob(["voice"])});
    this.onstop?.();
  }
}
const original = Object.getOwnPropertyDescriptor(navigator,"mediaDevices");
beforeEach(async()=>{
  vi.stubGlobal("MediaRecorder",Recorder);
  Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:mic}});
  mic.mockResolvedValue(stream);
  invoke.mockResolvedValue({data:{text:"test voce"}});
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
    <SilvioChatSheet open onOpenChange={()=>{}}/>
  </QueryClientProvider></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole("button",{name:/Tap registra/}).hasAttribute("disabled")).toBe(false),{timeout:3000});
});
afterEach(()=>{
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  if(original) Object.defineProperty(navigator,"mediaDevices",original);
  else Reflect.deleteProperty(navigator,"mediaDevices");
});
async function hold(){
  const button = screen.getByRole("button",{name:/Tap registra/});
  vi.useFakeTimers();
  fireEvent.pointerDown(button);
  await act(async()=>{await vi.advanceTimersByTimeAsync(260)});
  fireEvent.pointerUp(button);
  fireEvent.click(button,{detail:1});
  await act(async()=>{await vi.advanceTimersByTimeAsync(1)});
  vi.useRealTimers();
}
it("pressione prolungata richiede conferma, trascrive una sola volta e non invia la bozza", async()=>{
  const create = vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:test");
  try {
    await hold();
    expect(mic).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button",{name:/Trascrivi/}));
    expect(await screen.findByDisplayValue("test voce")).toBeTruthy();
    expect(invoke).toHaveBeenCalledTimes(1);
  } finally { create.mockRestore(); }
});
it("rilascio prima del permesso chiude lo stream senza trascrivere",async()=>{
  let resolve!: (s:typeof stream)=>void;
  mic.mockReturnValueOnce(new Promise(r=>{resolve=r}));
  await hold();
  await act(async()=>resolve(stream));
  expect(stop).toHaveBeenCalledOnce();
  expect(invoke).not.toHaveBeenCalled();
});
it("il tocco breve mantiene l'anteprima senza trascrizione automatica",async()=>{
  const create = vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:test");
  try {
    fireEvent.click(screen.getByRole("button",{name:/Tap registra/}));
    fireEvent.click(await screen.findByRole("button",{name:/Ferma registrazione/}));
    expect(await screen.findByRole("button",{name:/Trascrivi/})).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
  } finally { create.mockRestore(); }
});
