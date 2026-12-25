import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import { PrimaNotaConsulente } from "@/components/personale/PrimaNotaConsulente";

const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: () => {
  const q = { select: () => q, eq: () => q, single: async () => ({ data: { fiscal_code: "TEST" } }) };
  return q;
} } }));
const pdf = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/paghe/pdfBustePaga",()=>({righePerPagina:pdf}));
afterEach(cleanup);

it("rimuove il confronto precedente se il secondo PDF appartiene ad altra azienda",async()=>{
  const righe=["PRIMANOTA","DITTA | 1 | CF TEST | ***GENERALE*** | DATA","Sede | PAGINA | 1","MESE","Settembre 2026",
    "Netto in busta | 900,00","Saldo debito/credito Uniemens | 310,00",
    "TOTALE irpef dovuta del period | 0,00","Totale Ratei del mese | 50,00","Totale Inail del mese | 42,00"];
  pdf.mockResolvedValueOnce([righe]).mockResolvedValueOnce([righe.map(r=>r.replace("CF TEST","CF ALTRO"))]);
  render(<PrimaNotaConsulente companyId="a" anno={2026} mese={9} netti={80000}
    righe={[{id:"1",sezione:"inps",causale:"DM10",codice:"1",ente:null,anno:2026,mese:9,debito:310,credito:0}]} />);
  const carica=()=>fireEvent.change(screen.getByLabelText(/Confronta la prima nota/),{target:{files:[{size:10,arrayBuffer:async()=>new ArrayBuffer(10)}]}});
  carica();
  expect(await screen.findByText(/Importi F24 coerenti/)).toBeTruthy();
  expect(screen.getByText(/Verifica collaboratori/)).toBeTruthy();
  carica();
  expect(await screen.findByRole("alert")).toHaveTextContent(/Azienda o mese/);
  expect(screen.queryByText(/Importi F24 coerenti/)).toBeNull();
});

it("invia solo il prospetto, registra dopo conferma e aggiorna le viste collegate",async()=>{
 const client=new QueryClient();
 const invalidate=vi.spyOn(client,"invalidateQueries");
 vi.stubGlobal("crypto",{subtle:{digest:async()=>new ArrayBuffer(32)}});
 try{
   pdf.mockResolvedValueOnce([["PRIMANOTA","DITTA | 1 | CF TEST | ***GENERALE*** | DATA","Sede | PAGINA | 1","MESE","Settembre 2026",
    "Retribuzioni | 1.000,00","Contributi c/dipendente | 100,00","Trattenute previdenziali | 100,00",
    "Netto in busta | 900,00","Saldo debito/credito Uniemens | 310,00",
    "TOTALE irpef dovuta del period | 0,00","Rateo TFR del Mese | 50,00","Totale Ratei del mese | 50,00","Totale Inail del mese | 42,00"]]);
   rpc.mockResolvedValueOnce({data:[{conto:"13.30",voce:"Netti",centesimi:-90000},{conto:"30.10",voce:"Stipendi",centesimi:90000}]})
     .mockResolvedValueOnce({error:{message:"Periodo chiuso"}}).mockResolvedValueOnce({data:{id:"registrazione"}});
   render(<QueryClientProvider client={client}><PrimaNotaConsulente companyId="a" versamentoId="b" anno={2026} mese={9} netti={90000}
    righe={[{id:"1",sezione:"inps",causale:"DM10",codice:"1",ente:null,anno:2026,mese:9,debito:310,credito:0}]} /></QueryClientProvider>);
   fireEvent.change(screen.getByLabelText(/Confronta la prima nota/),{target:{files:[{size:10,arrayBuffer:async()=>new ArrayBuffer(10)}]}});
   fireEvent.click(await screen.findByText("Anteprima scrittura contabile"));
   const invia=await screen.findByText("Conferma e contabilizza");
   expect(rpc.mock.calls[0][1].p_conferma).toBe(false);
   fireEvent.click(invia);
   expect(await screen.findByRole("alert")).toHaveTextContent("Periodo chiuso");
   expect(invalidate).not.toHaveBeenCalled();
   fireEvent.click(invia);
   expect(await screen.findByRole("status")).toHaveTextContent("Registrazione confermata");
   expect(rpc.mock.calls[2][1].p_conferma).toBe(true);
   expect(invalidate).toHaveBeenCalledOnce();
 }finally{vi.unstubAllGlobals();client.clear();}
});

it("mese stornato: dice il passo da fare e apre la contabilità in un'altra scheda, senza perdere il prospetto",async()=>{
 const client=new QueryClient();
 vi.stubGlobal("crypto",{subtle:{digest:async()=>new ArrayBuffer(32)}});
 try{
   rpc.mockReset();
   pdf.mockResolvedValueOnce([["PRIMANOTA","DITTA | 1 | CF TEST | ***GENERALE*** | DATA","Sede | PAGINA | 1","MESE","Settembre 2026",
    "Retribuzioni | 1.000,00","Contributi c/dipendente | 100,00","Trattenute previdenziali | 100,00",
    "Netto in busta | 900,00","Saldo debito/credito Uniemens | 310,00",
    "TOTALE irpef dovuta del period | 0,00","Rateo TFR del Mese | 50,00","Totale Ratei del mese | 50,00","Totale Inail del mese | 42,00"]]);
   rpc.mockResolvedValueOnce({error:{code:"P0001",message:"La scrittura delle paghe di 09/2026 è stata stornata o eliminata",details:"mese_escluso"}})
     .mockResolvedValueOnce({data:[{conto:"13.30",voce:"Netti",centesimi:-90000},{conto:"30.10",voce:"Stipendi",centesimi:90000}]});
   render(<QueryClientProvider client={client}><PrimaNotaConsulente companyId="a" versamentoId="b" anno={2026} mese={9} netti={90000}
    righe={[{id:"1",sezione:"inps",causale:"DM10",codice:"1",ente:null,anno:2026,mese:9,debito:310,credito:0}]} /></QueryClientProvider>);
   fireEvent.change(screen.getByLabelText(/Confronta la prima nota/),{target:{files:[{size:10,arrayBuffer:async()=>new ArrayBuffer(10)}]}});
   fireEvent.click(await screen.findByText("Anteprima scrittura contabile"));
   const avviso=await screen.findByRole("alert");
   expect(avviso).toHaveTextContent("La scrittura delle paghe di settembre 2026 è stata stornata o eliminata");
   expect(avviso).toHaveTextContent("premi «Riprendi» accanto ai cedolini di quel mese, poi torna qui e conferma");
   const vai=screen.getByRole("link",{name:"Apri la contabilità"});
   expect(vai).toHaveAttribute("href","/azienda/contabilita-generale?vista=scritture&anno=2026");
   expect(vai).toHaveAttribute("target","_blank");
   // Ripreso il mese, si riparte da qui: stesso prospetto, stesso pulsante, e l'avviso sparisce.
   fireEvent.click(screen.getByText("Anteprima scrittura contabile"));
   expect(await screen.findByText("Conferma e contabilizza")).toBeTruthy();
   expect(screen.queryByRole("alert")).toBeNull();
 }finally{vi.unstubAllGlobals();client.clear();}
});
