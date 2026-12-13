import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
const m=vi.hoisted(()=>({docs:[] as Record<string,unknown>[],error:null as null|{message:string},read:vi.fn(),create:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>{
  const q={select:()=>q,eq:()=>q,in:()=>q,limit:()=>q,abortSignal:()=>{m.read();return Promise.resolve({data:m.docs,error:m.error});}};return q;
}}}));
vi.mock("@/hooks/useDocumentiFiscali",()=>({mapRow:(r:unknown)=>r,useCreateDocumento:()=>({mutateAsync:m.create,isPending:false})}));
import { FatturaDaDdtDialog } from "@/components/fatturazione/FatturaDaDdtDialog";
const row={id:"r",descrizione:"Tubo QA",numero_linea:1,quantita:2.5,unita_misura:"m",prezzo_unitario:10,aliquota_iva:"22",imponibile:0,imposta:0,totale_riga:0};
const source=(id:string)=>({id,company_id:"c",tipo:"ddt",stato:"emessa",numero:`DDT-${id}`,data_emissione:"2026-12-01",anagrafica_id:"cliente",cliente_snapshot:{ragione_sociale:"CLIENTE SINTETICO",partita_iva:"00000000000"},ddt_causale_trasporto:"vendita",righe:[row]});
const created=vi.fn(),close=vi.fn();
function show(){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}})}><FatturaDaDdtDialog companyId="c" ids={["1","2"]} onClose={close} onCreated={created}/></QueryClientProvider>);}
beforeEach(()=>{m.docs=[source("1"),source("2")];m.error=null;m.create.mockReset().mockResolvedValue({id:"invoice",stato:"bozza"});m.read.mockClear();created.mockClear();close.mockClear();});
afterEach(cleanup);
describe("Riepilogo DDT prima di scrivere",()=>{
  it("aprire legge soltanto; un doppio clic crea una sola bozza con gli ID selezionati",async()=>{
    let resolve:(v:unknown)=>void=()=>{};m.create.mockImplementation(()=>new Promise(r=>{resolve=r;}));show();
    const button=await screen.findByRole("button",{name:"Genera bozza fattura"});await waitFor(()=>expect(button).toBeEnabled());
    expect(m.create).not.toHaveBeenCalled();expect(screen.getByText("61,00 €")).toBeInTheDocument();
    fireEvent.click(button);fireEvent.click(button);expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create).toHaveBeenCalledWith({tipo:"fattura_riepilogativa",daDdtIds:["1","2"],opzioniDdt:{tipo:"fattura_riepilogativa",cliente_ddt_id:"1",pagamento:"da_definire"}});
    resolve({id:"invoice",stato:"bozza"});await waitFor(()=>expect(created).toHaveBeenCalledWith({id:"invoice",stato:"bozza"}));
  });
  it("spiega clienti diversi e permette di escludere un DDT prima di confermare",async()=>{
    m.docs[1]={...source("2"),anagrafica_id:"altro",cliente_snapshot:{ragione_sociale:"ALTRO CLIENTE",partita_iva:"11111111111"}};show();
    expect(await screen.findByText(/documenti appartengono a clienti/)).toBeInTheDocument();expect(screen.getByRole("button",{name:"Genera bozza fattura"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Escludi DDT-2"}));fireEvent.click(screen.getByRole("button",{name:"Genera bozza fattura"}));
    await waitFor(()=>expect(m.create).toHaveBeenCalledWith(expect.objectContaining({daDdtIds:["1"]})));
  });
  it("un errore di rete non crea una fattura vuota; la lettura si può riprovare",async()=>{
    m.error={message:"Network error"};show();await screen.findByText("Impossibile leggere i DDT selezionati.");
    expect(screen.getByRole("button",{name:"Genera bozza fattura"})).toBeDisabled();expect(m.create).not.toHaveBeenCalled();
    m.error=null;fireEvent.click(screen.getByRole("button",{name:"Riprova"}));await waitFor(()=>expect(screen.getByRole("button",{name:"Genera bozza fattura"})).toBeEnabled());
  });
  it("segnala il totale parziale e il prezzo si completa nella bozza",async()=>{
    m.docs[0]={...source("1"),righe:[{...row,prezzo_unitario:0,prezzo_da_definire:true}]};show();
    expect(await screen.findByText("Totale parziale")).toBeInTheDocument();expect(screen.getByText(/1 prezzi da definire/)).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Genera bozza fattura"})).toBeEnabled();
  });
});
