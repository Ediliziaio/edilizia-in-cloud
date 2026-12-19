import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ rpc: vi.fn(), from:vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock }));
import { leggiAllegatiDrive,storicoPerCommessa } from "@/lib/leggiAllegatiDrive";
const righe = Array.from({ length: 80 }, (_, i) => ({ id: `id-${i}`, created_at: "2026-12-11T12:00:00.123456+00:00" }));
const risposta = (data: typeof righe | null, error: { message: string } | null = null) => ({ abortSignal: () => Promise.resolve({ data, error }) });
beforeEach(() => vi.resetAllMocks());
it("prosegue dalla data e dall’id dell’ultima riga senza offset né perdita di precisione", async () => {
  mock.rpc.mockReturnValueOnce(risposta(righe)).mockReturnValueOnce(risposta([{ ...righe[0], id: "ultima" }]));
  const result = await leggiAllegatiDrive("azienda", true, new AbortController().signal);
  expect(result.data).toHaveLength(81);
  expect(mock.rpc).toHaveBeenNthCalledWith(2, "drive_allegati_commesse_pagina", {
    p_company_id: "azienda", p_limit: 80, p_prima_data: righe[79].created_at, p_dopo_id: "id-79",
  });
  expect(result.altre).toBe(false);
});
it("la vista iniziale legge soltanto la prima pagina", async () => {
  mock.rpc.mockReturnValue(risposta(righe));
  const result = await leggiAllegatiDrive("azienda", false, new AbortController().signal);
  expect(result.data).toHaveLength(80); expect(result.altre).toBe(true); expect(mock.rpc).toHaveBeenCalledTimes(1);
});
it("conserva le pagine riuscite quando la successiva fallisce", async () => {
  mock.rpc.mockReturnValueOnce(risposta(righe)).mockReturnValueOnce(risposta(null, { message: "timeout" }));
  const result = await leggiAllegatiDrive("azienda", true, new AbortController().signal);
  expect(result.data).toHaveLength(80); expect(result.error?.message).toBe("timeout");
});
it("si ferma se il server ripete la stessa pagina", async () => {
  mock.rpc.mockReturnValue(risposta(righe));
  const result = await leggiAllegatiDrive("azienda", true, new AbortController().signal);
  expect(result.data).toHaveLength(80); expect(result.error?.message).toContain("non è avanzata"); expect(mock.rpc).toHaveBeenCalledTimes(2);
});
it("non avvia altre pagine dopo l’annullamento", async () => {
  const controller = new AbortController();
  mock.rpc.mockImplementation(() => ({ abortSignal: () => { controller.abort(); return Promise.resolve({ data: righe, error: null }); } }));
  await expect(leggiAllegatiDrive("azienda", true, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(mock.rpc).toHaveBeenCalledTimes(1);
});

it("riparte dal cursore dell’anteprima e legge 500 allegati alla volta", async()=>{
  const storico = Array.from({length:3000},(_,i)=>({...righe[0],id:"file-"+i}));
  let indice=0;
  mock.rpc.mockImplementation((_:string,p:{p_limit:number;p_dopo_id:string})=>{
    const inizio=indice;
    expect(p.p_dopo_id).toBe(inizio===0?"id-79":"file-"+(inizio-1));
    expect(p.p_limit).toBe(500);
    indice+=p.p_limit;
    return risposta(storico.slice(inizio,indice));
  });
  const result=await leggiAllegatiDrive("azienda",true,new AbortController().signal,righe[79]);
  expect(result.data).toEqual(storico);
  expect(mock.rpc).toHaveBeenCalledTimes(7);
});

it("dopo un timeout riduce la pagina e continua dall’ultimo allegato acquisito",async()=>{
  const blocco=Array.from({length:500},(_,i)=>({...righe[0],id:"file-"+i}));
  mock.rpc.mockReturnValueOnce(risposta(blocco))
    .mockReturnValueOnce(risposta(null,{message:"L'operazione ha impiegato troppo tempo. Riprova."}))
    .mockReturnValueOnce(risposta(null,{message:"timeout"}))
    .mockReturnValueOnce(risposta(righe))
    .mockReturnValueOnce(risposta([]));
  const result=await leggiAllegatiDrive("azienda",true,new AbortController().signal,{...righe[0],id:"inizio"});
  expect(result.error).toBeNull();
  expect(result.data).toHaveLength(580);
  expect(mock.rpc.mock.calls.map(([,p])=>[p.p_dopo_id,p.p_limit])).toEqual([
    ["inizio",500],["file-499",500],["file-499",160],["file-499",80],["id-79",80],
  ]);
});

it("legge 50.000 allegati per gruppi di commesse con al massimo quattro richieste attive",async()=>{
  mock.rpc.mockReturnValue({abortSignal:async()=>({data:null as null,error:{message:"RPC assente",code:"PGRST202"}})});
  let massimo=0,attive=0;
  const ordini=Array.from({length:250},(_,i)=>({id:String(i),order_code:"C"+i}));
  mock.from.mockImplementation((table:string)=>{
    let ids:string[]=[],ultimo=-1,limite=0;
    const q={
      select:()=>q, eq:()=>q, is:()=>q,order:()=>q,lte:()=>q,
      limit:(n:number)=>{limite=n;return q;},
      or:(s:string)=>{ultimo=Number(s.split("id.gt.").at(-1)?.slice(0,-1));return q;},
      in:(_:string,id:string[])=>{ids=id;return q;},
      abortSignal:async()=>{
        if(table==="orders_visibili") return {data:ordini,error:null as null};
        massimo=Math.max(massimo,++attive);
        await Promise.resolve();
        attive--;
        const data=ids.flatMap(o=>Array.from({length:200},(_,i)=>({order_id:o,id:String(Number(o)*200+i)}))).filter(r=>Number(r.id)>ultimo).slice(0,limite);
        return {data,error:null as null};
      }
    };
    return q;
  });
  const pubblicati:string[]=[];
  const result=await storicoPerCommessa("demo",new AbortController().signal,righe[79],righe=>pubblicati.push(...righe.map(r=>r.id)));
  expect(new Set(pubblicati).size).toBe(50000);
  expect(pubblicati.length).toBe(50000);
  expect(massimo).toBe(4);
  expect(mock.rpc.mock.calls.every(([nome])=>nome==="drive_storico_gruppo")).toBe(true);
  expect(new Set(result.data.map(r=>r.id)).size).toBe(50000);
  expect(result.data.at(-1)?.order_code).toBe("C249");
});

it("usa il cursore composto della RPC e restituisce anche l'ultima pagina",async()=>{
  const q={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,limit:()=>q,
    abortSignal:async()=>({data:[{id:"ordine",order_code:"C1"}],error:null as null})};
  mock.from.mockReturnValue(q);
  const rows=Array.from({length:501},(_,i)=>({...righe[0],id:String(i),order_id:"ordine"}));
  mock.rpc.mockReturnValueOnce(risposta(rows.slice(0,500))).mockReturnValueOnce(risposta(rows.slice(500)));
  const result=await storicoPerCommessa("demo",new AbortController().signal,righe[79]);
  expect(result.data).toEqual(rows);
  expect(mock.rpc).toHaveBeenLastCalledWith("drive_storico_gruppo",expect.objectContaining({p_after_order:"ordine",p_after_id:"499"}));
});
