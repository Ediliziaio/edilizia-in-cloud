import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { CreaAutomazioneAIDialog } from "@/components/automazioni/CreaAutomazioneAIDialog";
import { CentroAutomazioni } from "@/components/automazioni/CentroAutomazioni";
import { AutomazioniTemplateGallery } from "@/components/automazioni/AutomazioniTemplateGallery";

const m=vi.hoisted(()=>({invoke:vi.fn(),rpc:vi.fn(),insert:vi.fn(),canRead:true}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"utente"},effectiveCompany:{id:"azienda"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewMarketingAutomations:true})}));
vi.mock("@/lib/authorization/commercialiAccess",()=>({automazioniAuthorization:()=>({esecuzioni:m.canRead,crea:true,attiva:true})}));
vi.mock("@/hooks/useCompanyStaffUsers",()=>({useCompanyStaffUsers:()=>({data:[{id:"utente",first_name:"Mario"}]})}));
vi.mock("@/hooks/useCompanyWhatsappLocale",()=>({useCompanyWhatsappLocale:()=>({})}));
vi.mock("@/hooks/useMarketingRoutePrefix",()=>({useMarketingRoutePrefix:()=>"/azienda/marketing"}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  functions:{invoke:m.invoke},rpc:m.rpc,from:()=>({insert:m.insert})
}}));
afterEach(()=>{cleanup();vi.clearAllMocks();m.canRead=true;});
function show(element: React.ReactElement) {
  m.insert.mockReturnValue({select:()=>({single:async()=>({data:{id:"flow"}})})});
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>{element}</QueryClientProvider></MemoryRouter>);
}
it("genera e corregge senza scrivere prima della conferma",async()=>{
  const piano={success:true,name:"Prima prova",nodes:[
    {id:"t",nodeType:"trigger",label:"Contatto",configJson:{trigger_type:"contatto_creato"}},
    {id:"a",nodeType:"action",label:"Compito",configJson:{action_type:"crea_task",titolo:"Richiama"}}
  ],connections:[{fromId:"t",toId:"a"}]};
  m.invoke.mockResolvedValueOnce({data:piano}).mockResolvedValueOnce({data:{...piano,name:"Seconda prova"}});
  show(<CreaAutomazioneAIDialog open onOpenChange={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"Quando arriva un contatto crea un compito"}});
  fireEvent.click(screen.getByText("Genera proposta"));
  await screen.findByText("Prima prova");
  fireEvent.change(screen.getByLabelText("Modifica la proposta"),{target:{value:"Cambia nome"}});
  fireEvent.click(screen.getByText("Aggiorna proposta"));
  await screen.findByText("Seconda prova");
  expect(m.insert).not.toHaveBeenCalled();
  expect(m.invoke.mock.calls[1][1].body.precedente).toEqual(piano);
  fireEvent.click(screen.getByText("Salva bozza"));
  await waitFor(()=>expect(m.insert).toHaveBeenCalledTimes(3));
  expect(m.insert.mock.calls[0][0]).toMatchObject({name:"Seconda prova",status:"draft"});
  expect(m.invoke).toHaveBeenCalledTimes(2);
});
it("richiede il responsabile prima di creare il modello di cantiere",async()=>{
  show(<AutomazioniTemplateGallery cerca="Rapportino respinto" />);
  fireEvent.click(screen.getByText("Usa e completa"));
  expect(m.insert).not.toHaveBeenCalled();
  fireEvent.change(document.querySelector("select")!,{target:{value:"utente"}});
  fireEvent.click(screen.getByText("Crea bozza"));
  await waitFor(()=>expect(m.insert).toHaveBeenCalledTimes(3));
  expect(m.insert.mock.calls[1][0][1].config_json.assegnato_a).toBe("utente");
});
it("legge la diagnosi su richiesta e collega al registro",async()=>{
  m.rpc.mockResolvedValue({data:[{flow_id:"f",name:"Controlla SAL",overdue:2}]});
  show(<CentroAutomazioni companyId="azienda" />);
  expect(m.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Diagnosi automazioni/));
  await screen.findByText(/Passi in coda/);
  expect(m.rpc).toHaveBeenCalledWith("automation_diagnostics",{p_company:"azienda"});
  expect(screen.getByText("Registro").getAttribute("href")).toBe("/azienda/marketing/automazioni/f?tab=registro");
});
it("nasconde la diagnosi quando mancano i permessi",()=>{
  m.canRead=false;
  show(<CentroAutomazioni companyId="azienda" />);
  expect(screen.queryByText(/Diagnosi automazioni/)).toBeNull();
  expect(m.rpc).not.toHaveBeenCalled();
});
