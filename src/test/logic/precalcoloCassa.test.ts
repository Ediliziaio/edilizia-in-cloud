import { describe, expect, it, vi } from "vitest";
import { incrementalReads } from "../../../supabase/functions/precalcolo-cassa/incremental";
import { loadForecastDataset, type ReadClient } from "../../lib/finance/caricaPrevisionale";

const v = { accesso:"1",ordini:"a",articoli:"b",pagamenti:"c",acquisti:"d",fatture:"e",banca:"f" };
describe("Precalcolo per fonte", () => {
  it("non muta le righe conservate e distingue vuoto, assente e non valido", async () => {
    const load = vi.fn(async () => [{ id: "x" }]);
    const a = incrementalReads(v,v,{items:[]});
    expect(await a.read("items",load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    const rows = await a.read("installments",load);
    rows[0].id = "y";
    expect(a.sources.installments).toEqual([{id:"x"}]);
    await incrementalReads({...v,accesso:"2"},v,a.sources).read("items",load);
    expect(load).toHaveBeenCalledTimes(2);
    await expect(a.read("notes",async () => {throw Error("offline")})).rejects.toThrow("offline");
  });

  it("ricalcola solo i blocchi dipendenti e confronta il registro completo", async () => {
    const touched: string[] = [];
    let amount = 100;
    const client = {
      from: (table: string) => {
        const chain: object = new Proxy({}, { get: (_,key) => key === "range"
          ? async () => ({data: table === "bank_accounts_operativi" ? [{id:"b",current_balance:amount,currency:"EUR",balance_updated_at:"2026-12-15"}] : [],error:null as null})
          : () => chain });
        return chain;
      },
      rpc: (name:string, args: Record<string,string>) => {
        if (name === "previsionale_letture_uniche") {
          touched.push(args.p_fonte);
          return Promise.resolve({data:[],error:null});
        }
        if (name==="previsionale_liquidazioni_iva") return Promise.resolve({data:{movements:[],warnings:[]},error:null});
        if (name==="get_prima_nota_saldo") return Promise.resolve({data:{entry_count:0},error:null});
        return {order(){return this},range:async()=>({data:[] as unknown[],error:null as null})};
      },
    } as unknown as ReadClient;
    const run = (reads?:ReturnType<typeof incrementalReads>) => loadForecastDataset("demo","2026-12-15",client,365,true,reads?.read);
    const first = incrementalReads(v);
    const a = await run(first);
    expect(a.issues).toEqual([]);
    touched.length = 0;
    amount = 175;
    const b = await run(incrementalReads({...v,banca:"changed"},v,first.sources));
    expect(touched).toEqual(["incassiRate"]);
    expect(b.opening.cents).toBe(17500);
    expect(b.opening.cents).not.toBe(a.opening.cents);
    expect({...b,updatedAt:null}).toEqual({...await run(),updatedAt:null});
  });
});
