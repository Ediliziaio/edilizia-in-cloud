import { describe, it, expect, vi } from "vitest";
import { permissionFailure, retryPermissionRead, sharePermissionWatch } from "@/lib/authorization/sharedPermissionWatch";
import { azioneNegata, consultazioneNegata } from "@/lib/authorization/consultazioniAccess";

describe("Accessi durante i cambi pagina", () => {
  it("100 componenti condividono il canale fino all'ultimo smontaggio", () => {
    const cache = {}, stop = vi.fn(), start = vi.fn(() => stop);
    const subscriptions = Array.from({length: 100}, () => sharePermissionWatch(cache, "U", "A", start));
    expect(start).toHaveBeenCalledTimes(1);
    subscriptions.slice(1).forEach(release => { release(); release(); });
    expect(stop).not.toHaveBeenCalled();
    subscriptions[0]();
    expect(stop).toHaveBeenCalledTimes(1);
    sharePermissionWatch(cache,"U","A",start)();
    expect(start).toHaveBeenCalledTimes(2);
  });
  it("separa aziende, identità e sessioni", () => {
    const c = {}, start = vi.fn(() => vi.fn());
    const stop = [sharePermissionWatch(c,"U","A",start), sharePermissionWatch(c,"U","B",start),
      sharePermissionWatch(c,"V","A",start), sharePermissionWatch({},"U","A",start)];
    expect(start).toHaveBeenCalledTimes(4);
    stop.forEach(f=>f());
  });
  it("non mantiene canali falliti", () => {
    const cache = {};
    expect(()=>sharePermissionWatch(cache,"U","A",()=>{throw Error("offline")})).toThrow();
    const stop = vi.fn();
    sharePermissionWatch(cache,"U","A",()=>stop)();
    expect(stop).toHaveBeenCalledOnce();
  });
  it("distingue l'assenza di regole dalla configurazione illeggibile", () => {
    const base = {isAdmin:false,isLoading:false};
    expect(consultazioneNegata(base,"can_view_costs.1")).toBe(false);
    expect(azioneNegata({...base,actionPolicyInvalid:true},"can_view_costs.1",false)).toBe(true);
    expect(consultazioneNegata({...base,actionPolicyInvalid:true},"can_view_costs.1")).toBe(true);
  });
  it("una sola ripetizione per guasto temporaneo, nessuna per diniego", () => {
    for (const e of [{message:"Failed to fetch"}, {code:"57014"}, {status:503}]) {
      expect(retryPermissionRead(0,e)).toBe(true);
      expect(retryPermissionRead(1,e)).toBe(false);
    }
    for (const code of ["42501","42703","PGRST204","PGRST301","PGRST116"]) {
      expect(permissionFailure({code})).not.toBe("unknown");
      expect(retryPermissionRead(0,{code})).toBe(false);
    }
  });
});
