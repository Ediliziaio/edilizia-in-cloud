import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useImpegniEsterni } from "@/hooks/useImpegniEsterni";

const richieste = vi.hoisted(()=>[] as string[][]);
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  from(tabella:string){
    const filtri=[tabella];
    richieste.push(filtri);
    let da=0;
    const q={
      select:()=>q, order:()=>q, eq:(k:string,v:string)=>{filtri.push(k+"="+v);return q;},
      lt:(k:string,v:string)=>{filtri.push(k+"<"+v);return q;},gt:(k:string,v:string)=>{filtri.push(k+">"+v);return q;},
      range:(start:number)=>{da=start;return q;},
      abortSignal:async()=>({data:Array.from({length:Math.min(500,1501-da)},(_,i)=>({id:String(i+da),summary:filtri.includes("user_id=u")?"io":"team"})),error:null as null})
    };
    return q;
  }
}}));
afterEach(()=>{cleanup();richieste.length=0;});
it.each(["apple","outlook","google"] as const)("%s separa profili, include gli eventi a cavallo e disattiva la cache",async provider=>{
  const client=new QueryClient();
  const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const {result,rerender}=renderHook(({team,on})=>useImpegniEsterni(provider,{
    azienda:"a",utente:"u",visibilita:team?"squadra":"personale",dal:"2026-03-29",al:"2026-03-29"
  },on),{wrapper,initialProps:{team:true,on:true}});
  await waitFor(()=>expect(result.current.data.length).toBe(1501));
  expect(result.current.data[0].summary).toBe("team");
  rerender({team:false,on:true});
  expect(result.current.data).toHaveLength(0);
  await waitFor(()=>expect(result.current.data.length).toBe(1501));
  expect(result.current.data[0].summary).toBe("io");
  expect(richieste).toHaveLength(8);
  for(const f of richieste) expect(f).toEqual(expect.arrayContaining(["company_id=a","start_at<2026-03-29T22:00:00.000Z","end_at>2026-03-28T23:00:00.000Z"]));
  rerender({team:true,on:true});
  expect(result.current.data[0].summary).toBe("team");
  rerender({team:true,on:false});
  expect(result.current.data).toHaveLength(0);
  client.clear();
});
