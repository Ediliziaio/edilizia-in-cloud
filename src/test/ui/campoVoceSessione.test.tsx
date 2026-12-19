import { Blob as NativeBlob } from "node:buffer";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRapportinoVocale } from "@/hooks/campo/useRapportinoVocale";
const state = vi.hoisted(() => ({ company: "A", user: "u1", upload: vi.fn(), invoke: vi.fn(), rpc: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.user }, profile: { company_id: "A" }, effectiveCompany: { id: state.company } }) }));
vi.mock("@/lib/campo/network-status", () => ({ isOnline: () => true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ upload: state.upload, getPublicUrl: () => ({ data: { publicUrl: "https://synthetic.invalid/audio" } }) }) }, rpc: (name:string,args:unknown)=>{const q=state.rpc(name,args);q.setHeader=()=>q;return q;}, functions: { invoke: async (name: string, args: any) => {const r=await state.invoke(name,args);if(r.data)r.data={...r.data,operation_id:args.body.operation_id,rapportino_id:"draft"};return r;} } } }));
beforeEach(() => { state.rpc.mockReset(); state.rpc.mockResolvedValue({data:{stato:"new"},error:null}); state.company = "A"; state.user = "u1"; state.upload.mockReset(); state.invoke.mockReset(); state.invoke.mockResolvedValue({ data: { trascrizione: "Posa", dati_estratti: { lavorazione: "Posa" }, safety_alert_status: "registered" }, error: null }); });
afterEach(cleanup);
const audio = () => new NativeBlob(["audio"], { type: "audio/webm" }) as unknown as Blob;
describe("Contesto dell'upload e della proposta vocale", () => {
  it("cambio azienda effettiva con profilo invariato durante upload non avvia il parser nel vecchio contesto", async () => {
    let complete!: (v: unknown) => void; state.upload.mockImplementation(() => new Promise(r => { complete = r; }));
    const hook = renderHook(() => useRapportinoVocale());
    let result!: Promise<unknown>; act(() => { result = hook.result.current.processAudio(audio(), 10, "audio/webm", "o1"); });
    await waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1));
    state.company = "B"; hook.rerender();
    await act(async () => { complete({ error: null }); await result; });
    expect(state.invoke).not.toHaveBeenCalled(); expect(hook.result.current.draft).toBeNull();
  });
  it("cambio azienda effettiva con profilo invariato durante il parsing non pubblica la risposta nel nuovo contesto", async () => {
    state.upload.mockResolvedValue({ error: null });
    let complete!: (v: unknown) => void; state.invoke.mockImplementation(() => new Promise(r => { complete = r; }));
    const hook = renderHook(() => useRapportinoVocale());
    let result!: Promise<unknown>; act(() => { result = hook.result.current.processAudio(audio(), 10, "audio/webm", "o1"); });
    await waitFor(() => expect(state.invoke).toHaveBeenCalledTimes(1));
    state.company = "B"; hook.rerender();
    await act(async () => { complete({ data: { trascrizione: "A", dati_estratti: { lavorazione: "A" } }, error: null }); await result; });
    expect(hook.result.current.draft).toBeNull();
  });
  it("nel contesto invariato conserva la proposta e lo stato reale dell'avviso", async () => {
    state.upload.mockResolvedValue({ error: null }); const hook = renderHook(() => useRapportinoVocale());
    await act(async () => { await hook.result.current.processAudio(audio(), 10, "audio/webm", "o1"); });
    expect(hook.result.current.draft?.trascrizione).toBe("Posa");
    expect(hook.result.current.draft?.safety_alert_status).toBe("registered");
  });
  it("dopo riapertura riconcilia la ricevuta completata senza upload né parser", async () => {
    const blob=audio(),op="d2000000-0000-4000-a000-000000000091",day="2026-12-04";
    const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,"0")).join("");
    state.rpc.mockResolvedValue({data:{stato:"completed",order_id:"o1",giorno:day,manifest:{audio_path:`u1/${day}/${op}.webm`,audio_sha256:hash,duration_sec:10},result:{operation_id:op,rapportino_id:"saved",trascrizione:"Già salvata",dati_estratti:{lavorazione:"Posa"}}},error:null});
    const hook=renderHook(()=>useRapportinoVocale({orderId:"o1",workDay:day}));
    await act(async()=>{await hook.result.current.processAudio(blob,10,"audio/webm","o1",day,op);});
    expect(hook.result.current.draft?.id).toBe("saved");expect(state.upload).not.toHaveBeenCalled();expect(state.invoke).not.toHaveBeenCalled();
  });
  it.each(["processing","uncertain","prepared"])("esito %s non avvia un secondo consumo",async(stato)=>{
    state.rpc.mockResolvedValue({data:{stato},error:null});const hook=renderHook(()=>useRapportinoVocale());
    await act(async()=>{await hook.result.current.processAudio(audio(),10,"audio/webm","o1");});
    expect(hook.result.current.error).toMatch(/esito da verificare/);expect(hook.result.current.draft).toBeNull();expect(state.upload).not.toHaveBeenCalled();expect(state.invoke).not.toHaveBeenCalled();
  });
  it("ricevuta di altro audio non cancella l'originale e non invoca provider",async()=>{
    state.rpc.mockResolvedValue({data:{stato:"completed",order_id:"other",result:{}},error:null});const hook=renderHook(()=>useRapportinoVocale());
    await act(async()=>{await hook.result.current.processAudio(audio(),10,"audio/webm","o1");});
    expect(hook.result.current.error).toMatch(/altra registrazione/);expect(hook.result.current.draft).toBeNull();expect(state.upload).not.toHaveBeenCalled();expect(state.invoke).not.toHaveBeenCalled();
  });

});
