import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useListinoCommittente } from "@/hooks/useListinoCommittente";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("../../../shared/silvio-commessa/date", () => ({ oggiInItalia: () => "2026-03-01" }));
afterEach(() => { cleanup(); db.from.mockReset(); });

function apri(scenario: "valido" | "scaduto" | "errore") {
  const periodo = { attivo: true, valido_dal: "2026-03-01", valido_al: "2026-03-01" };
  const pagine: [string,number][] = [];
  const filtri: [string,string,unknown][] = [];
  db.from.mockImplementation((table:string) => {
    const query = {
      eq(key:string, value:unknown) { filtri.push([table,key,value]); return query; },
      order() { return query; },
      select() { return query; },
      maybeSingle: async () => ({data:{customer_type:"appaltatore"}}),
      range: async (start:number,end:number) => {
        pagine.push([table,start]);
        const ordinati = table === "appalto_contratti"
          ? [{ ...periodo, id:"futuro", valido_dal:"2026-04-01", valido_al:null as null },
             { ...periodo, id:"corrente", nome:"Cantiere", attivo:scenario!=="scaduto" },
             { ...periodo, id:"passato", valido_dal:"2026-02-01", valido_al:"2026-02-28" }]
          : [...Array.from({ length:250 }, (_,i) => ({...periodo,id:String(i),valido_al:"2026-02-28",valido_dal:"2026-01-01"})),
            {...periodo,id:"posa",prezzo_unitario:42}];
        if (start && scenario==="errore") return {data:null as null,error:{message:"Lettura interrotta"}};
        return {data:ordinati.slice(start,end+1)};
      },
    };
    return query;
  });
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const {result} = renderHook(()=>useListinoCommittente("cliente","azienda"),{
    wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return {result,pagine,filtri};
}

it("include gli estremi, scarta i contratti futuri e carica la tariffa valida oltre le prime 250", async () => {
  const {result,pagine,filtri}=apri("valido");
  await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toMatchObject({contratto:{id:"corrente"},tariffe:[{id:"posa",prezzo_unitario:42}]});
  expect(pagine).toContainEqual(["appalto_tariffe",250]);
  for (const table of ["profiles","appalto_contratti","appalto_tariffe"])
    expect(filtri).toContainEqual([table,"company_id","azienda"]);
  expect(filtri).toContainEqual(["appalto_tariffe","contratto_id","corrente"]);
});
it("se manca un contratto valido segnala il problema senza leggere tariffe",async()=>{
  const {result,pagine}=apri("scaduto");
  await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(result.current.data).toMatchObject({contratto:null,tariffe:[],avviso:expect.stringMatching(/in vigore/)});
  expect(pagine).toEqual([["appalto_contratti",0]]);
});
it("non mostra un elenco parziale dopo un errore in seconda pagina",async()=>{
  const {result}=apri("errore");
  await waitFor(()=>expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  expect(result.current.error?.message).toBe("Lettura interrotta");
});
