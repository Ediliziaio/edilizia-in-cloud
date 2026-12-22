import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAggiornamentiGenerale } from "@/hooks/useAggiornamentiGenerale";

const canali = vi.hoisted(() => ({ stati: [] as Array<(s:string)=>void>, eventi: [] as Array<() => void>, chiudi: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({supabase:{
  channel: () => ({
    on(_:string, opzioni:{table:string}, evento:()=>void) {
      if(opzioni.table==="company_costs") canali.eventi.push(evento);
      return this;
    },
    subscribe(cb:(s:string)=>void) { canali.stati.push(cb); },
  }),
  removeChannel: canali.chiudi,
}}));
afterEach(()=>{cleanup();vi.useRealTimers()});
it("aggiorna due cache indipendenti, raggruppa gli eventi e isola le altre operazioni",()=>{
  vi.useFakeTimers();
  const id="00000000-0000-4000-8000-000000000001";
  const cache=[new QueryClient(),new QueryClient()];
  for (const client of cache) {
    client.setQueryData(["generale-piano-versioni",id],[{id:"v"}]);
    client.setQueryData(["generale-piano-voci","v"],[]);
    client.setQueryData(["generale-piano-pagato",id],[]);
    client.setQueryData(["generale-piano-pagato","altra"],[]);
    vi.spyOn(client,"invalidateQueries");
    renderHook(()=>useAggiornamentiGenerale(id,[]),{wrapper:({children})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});
  }
  expect(canali.eventi).toHaveLength(2);
  act(()=>{for(const invia of canali.eventi){invia();invia()}vi.advanceTimersByTime(351)});
  for(const client of cache) {
    expect(client.invalidateQueries).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(["generale-piano-voci","v"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["generale-piano-pagato",id])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["generale-piano-pagato","altra"])?.isInvalidated).toBe(false);
  }
  act(()=>{
    for(const stato of canali.stati){stato("CHANNEL_ERROR");stato("TIMED_OUT")}
    vi.advanceTimersByTime(5000);
  });
  for(const client of cache) expect(client.invalidateQueries).toHaveBeenCalledTimes(2);
  act(()=>{
    for(const stato of canali.stati) stato("SUBSCRIBED");
    vi.advanceTimersByTime(6000);
  });
  for(const client of cache) expect(client.invalidateQueries).toHaveBeenCalledTimes(3);
  cleanup();
  expect(canali.chiudi).toHaveBeenCalledTimes(2);
});
