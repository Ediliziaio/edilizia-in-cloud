import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import ConsumiAziendePage from "@/pages/admin/ConsumiAziendePage";
afterEach(() => { cleanup(); rpc.mockReset(); });
const base = { fonte:"AI", errori:0,durata_media_ms:null as number | null,costo_eur:null as number | null,tokens:null as number | null };
function open(data: unknown, error: unknown = null) {
  rpc.mockReturnValue({ abortSignal: () => Promise.resolve({data,error}) });
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0}}})}><ConsumiAziendePage /></QueryClientProvider>);
}
it("ordina le aziende e separa categorie e misure non disponibili", async () => {
  open({dal:"2026-12-10T00:00:00Z",al:"2026-12-11T00:00:00Z",righe:[
    {...base,company_id:"a",azienda:"Alfa",operazioni:3,errori:2},
    {...base,company_id:"b",azienda:"Beta",operazioni:20},
    {...base,company_id:"c",azienda:"Gamma",fonte:"API integrazioni",operazioni:99},
  ]});
  const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Beta","Alfa"]);
  expect(within(table).queryByText("Gamma")).not.toBeInTheDocument();
  expect(within(table).getAllByText("—").length).toBeGreaterThan(0);
  Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Ordina per")); fireEvent.click(screen.getByRole("option",{name:"Più errori"}));
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Alfa","Beta"]);
  Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Categoria")); fireEvent.click(screen.getByRole("option",{name:"API integrazioni"}));
  expect(within(table).getAllByRole("rowheader").map(x=>x.textContent)).toEqual(["Gamma"]);
  expect(screen.getByText(/La copertura è parziale/)).toBeInTheDocument();
});
it("un errore non viene presentato come assenza di consumi", async () => {
  open(null,{message:"unavailable"});
  expect(await screen.findByRole("alert", {}, {timeout:4000})).toHaveTextContent("Impossibile aggiornare");
  expect(screen.queryByText(/Nessuna attività registrata/)).not.toBeInTheDocument();
});

it("separa la quota dai backup e segnala soglie e copie mancanti", async () => {
  open({dal:"2026-12-10",al:"2026-12-11",righe:[]});
  await screen.findByText(/Nessuna attività/);
  rpc.mockReturnValue({abortSignal:()=>Promise.resolve({data:{
    rilevato:new Date().toISOString(),serie:[{giorno:"2026-12-10",db:100,file:1090}],
    aziende:[{id:"a",azienda:"Demo",quota:100,spazio:90,backup:1000,simili:0,moduli:[{nome:"Foto",byte:90,numero:1,simili:0}]}],
    tabelle:[],mancanti:[{azienda:"Senza copia"}],lente:null,senza_peso:0,json_grandi:0,
  }})});
  fireEvent.click(screen.getByText("Spazio e backup"));
  expect(await screen.findByText("90% · Allerta")).toBeInTheDocument();
  expect(screen.getByText("Senza copia")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Modulo"),{target:{value:"Foto"}});
  expect(screen.getByText(/Foto · 1 file/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Cerca azienda"),{target:{value:"altro"}});
  expect(screen.getByText(/Nessuna azienda/)).toBeInTheDocument();
});

it("non inventa crescita o previsioni con giorni mancanti", async () => {
  const {andamento}=await import("@/components/admin/andamentoSpazio");
  const serie=Array.from({length:8},(_,i)=>({giorno:"2026-12-0"+(i+1),file:100+i,db:100-i}));
  expect(andamento(serie.slice(0,1),"db")).toEqual([null,null,null,null]);
  expect(andamento(serie,"file")).toEqual([1,null,290,472]);
  expect(andamento(serie,"db")).toEqual([-1,null,0,0]);
});
