import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConfrontoSalDitta } from "@/components/subappaltatori/ConfrontoSalDitta";
import { ProfiloOperaioEsterno } from "@/components/subappaltatori/ProfiloOperaioEsterno";
import { suggerisciDocumento } from "@/lib/sicurezza/suggerisciDocumento";
const rpc = vi.hoisted(()=>vi.fn());
const invoke=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc,functions:{invoke}}}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=> (s:string)=>s}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();rpc.mockReset();invoke.mockReset()});
function monta(el:React.ReactNode){
  render(<QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>);
}
it("richiede il download verificato prima dell'accettazione",async()=>{
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",titolo:"Verbale SAL #1",testo:"PDF"}]});
  monta(<ConfrontoSalDitta contratto="c" app/>);
  fireEvent.change(await screen.findByPlaceholderText(/Nome e cognome/),{target:{value:"Demo"}});
  expect(screen.getByRole("checkbox")).toBeDisabled();
  expect(screen.getByText("Continua alla firma con codice")).toBeDisabled();
  fireEvent.click(screen.getByText("Scarica e verifica PDF"));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("invia una contestazione solo sulla misura selezionata",async()=>{
  rpc.mockResolvedValue({data:[]});
  monta(<ConfrontoSalDitta contratto="c" misura="m" scrive/>);
  fireEvent.click(await screen.findByText("Contesta misura"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"Rivedere i metri"}});
  fireEvent.click(screen.getByText("Condividi in app"));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith("confronto_sal_scrivi",{p_contratto:"c",p_id:"m",p_azione:"misura",p_testo:"Rivedere i metri",p_sha:null}));
});
it("carica gli ingressi su richiesta e nasconde la modifica in lettura",async()=>{
  rpc.mockResolvedValue({data:{foto:null,ingressi:[{ora:"2026-12-15T12:00:00Z",codice:"C123"}]}});
  monta(<ProfiloOperaioEsterno id="o" nome="Test" attivo scrive={false}/>);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Foto e ingressi"));
  expect(await screen.findByText("C123")).toBeTruthy();
  expect(document.querySelector('input[type="file"]')).toBeNull();
});
it.each([
 ["DURC On Line","durc"],["Visura ordinaria società","visura_camerale"],
 ["Documento di valutazione dei rischi","dvr"],["Piano operativo di sicurezza","pos"],
 ["Attestazione SOA","attestazione_soa"],["Polizza responsabilità civile","polizza_rc"],
 ["ISO 9001","iso_certificazione"],["Carta di identità","documento_identita"],
 ["Cassa edile congruità","cassa_edile"],["Patente a crediti","patente_crediti"],
 ["Attestato di formazione lavoratori","formazione_operai"],["",null],
 ["Attestazione SOA e certificato ISO",null]
])("classifica con prudenza %s",(testo,tipo)=>expect(suggerisciDocumento(testo!)).toBe(tipo));

it("dopo il controllo del PDF apre solo il flusso OTP e non accetta se il servizio fallisce",async()=>{
  const sha="00".repeat(32);
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",titolo:"Verbale",path:"v.pdf",sha}]});
  vi.stubGlobal("crypto",{subtle:{digest:async()=>new ArrayBuffer(32)}});
  vi.stubGlobal("URL",class extends URL { static createObjectURL(){return "blob:test"} });
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  invoke.mockResolvedValueOnce({data:{arrayBuffer:async()=>new ArrayBuffer(1)}});
  invoke.mockResolvedValue({error:new Error()});
  monta(<ConfrontoSalDitta contratto="c" app/>);
  fireEvent.click(await screen.findByText("Scarica e verifica PDF"));
  await waitFor(()=>expect(screen.getByRole("checkbox")).toBeEnabled());
  expect(invoke).toHaveBeenNthCalledWith(1,"firma-verbale-ditta",{body:{azione:"pdf",contratto:"c",richiesta:"r",sha}});
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:" Demo Test "}});
  fireEvent.click(screen.getByText("Continua alla firma con codice"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Firma non disponibile");
  expect(invoke).toHaveBeenCalledWith("firma-verbale-ditta",{body:{contratto:"c",richiesta:"r",sha,nome:"Demo Test"}});
  expect(rpc).toHaveBeenCalledTimes(1);
});
it("distingue la firma con codice dalla vecchia accettazione",async()=>{
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",firma:"signed",risposta:"Test",data:"2026-12-15"}]});
  monta(<ConfrontoSalDitta contratto="c" app/>);
  expect(await screen.findByText(/Firmato con codice da/)).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it.each(["pending","otp_verified","signed","refused"])("separa la registrazione manuale dalla richiesta %s",async firma=>{
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",titolo:"Verbale",firma,risposta:firma==="signed"?"Firmatario":null,data:"2026-12-15"}]});
  monta(<ConfrontoSalDitta contratto="c" verbale="v" scrive><button>Registra manualmente</button></ConfrontoSalDitta>);
  expect(await screen.findByText("Verbale")).toBeTruthy();
  expect(screen.queryByText("Registra manualmente")).toBeNull();
});
it("dopo il ritiro rende disponibile la registrazione manuale",async()=>{
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",ritirato:"2026-12-15"}]});
  monta(<ConfrontoSalDitta contratto="c" verbale="v" scrive><button>Registra manualmente</button></ConfrontoSalDitta>);
  expect(await screen.findByText("Registra manualmente")).toBeEnabled();
});
it("il PDF restituito dal server deve corrispondere all’impronta prima di procedere",async()=>{
  rpc.mockResolvedValue({data:[{id:"r",verbale:"v",titolo:"Verbale",path:"v.pdf",sha:"ab".repeat(32)}]});
  vi.stubGlobal("crypto",{subtle:{digest:async()=>new ArrayBuffer(32)}});
  invoke.mockResolvedValue({data:{arrayBuffer:async()=>new ArrayBuffer(1)}});
  monta(<ConfrontoSalDitta contratto="c" app/>);
  fireEvent.click(await screen.findByText("Scarica e verifica PDF"));
  expect(await screen.findByRole("alert")).toHaveTextContent("PDF non verificabile");
  expect(screen.getByRole("checkbox")).toBeDisabled();
  expect(invoke).toHaveBeenCalledTimes(1);
});
