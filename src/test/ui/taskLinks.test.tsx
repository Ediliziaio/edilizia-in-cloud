import "@testing-library/jest-dom/vitest";
import {useState} from "react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {MemoryRouter} from "react-router-dom";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import {TaskLinks} from "@/components/attivita/TaskLinks";
import type {Extra} from "@/components/attivita/TaskDocuments";
import {RelatedTasks} from "@/components/attivita/TaskDocuments";

const state=vi.hoisted(()=>({access:true,rpc:vi.fn(),contains:vi.fn()}));
const id="aaaa1111-2222-4333-8444-555555555555";
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"u"},effectiveCompany:{id:"c"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewSettingsSuppliers:state.access})}));
vi.mock("@/components/attivita/ProgettiInterni",()=>({useInternalProjects:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  rpc:state.rpc,from:()=>({
    select(){return this;},eq(){return this;},contains:state.contains.mockReturnThis(),
    order(){return this;},limit:async()=>({data:[{id:"t",title:"Verifica",status:"da_fare"}]})
  })
}}));
afterEach(()=>{cleanup();vi.clearAllMocks();state.access=true;});
function Form(){
  const [patch,change]=useState<Extra>({estimated_hours:4});
  return <><TaskLinks company="c" patch={patch} change={change}/><output>{JSON.stringify(patch)}</output></>;
}
function mount(child:React.ReactNode){
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{child}</QueryClientProvider></MemoryRouter>);
}
it("aggiunge e rimuove un riferimento senza copiare etichette o perdere le ore",async()=>{
  state.rpc.mockResolvedValue({data:[{id,label:"Porte",parent:null}]});
  mount(<Form/>);
  fireEvent.change(screen.getByLabelText("Tipo di collegamento"),{target:{value:"suppliers"}});
  fireEvent.click(await screen.findByRole("button",{name:"Porte"}));
  expect(await screen.findByRole("link")).toHaveAttribute("href","/azienda/impostazioni/fornitori?tab=operativo&fornitore="+id);
  expect(screen.getByRole("status")).toHaveTextContent(JSON.stringify({estimated_hours:4,linked_documents:[{kind:"suppliers",id}]}));
  expect(screen.queryByRole("button",{name:"Porte"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Rimuovi · Fornitore"}));
  expect(screen.getByRole("status")).toHaveTextContent('{"estimated_hours":4,"linked_documents":[]}');
});
it("ritrova le attività dalla scheda del fornitore",async()=>{
  mount(<RelatedTasks company="c" path="/azienda/impostazioni/fornitori" search={"?fornitore="+id}/>);
  expect(await screen.findByRole("link",{name:/Verifica/,hidden:true})).toHaveAttribute("href","/azienda/attivita?tab=posta&scheda=t");
  expect(state.contains).toHaveBeenCalledWith("linked_documents",JSON.stringify([{kind:"suppliers",id}]));
});
it("non esegue ricerche senza permesso",()=>{
  state.access=false;
  mount(<><Form/><RelatedTasks company="c" path="/azienda/impostazioni/fornitori" search={"?fornitore="+id}/></>);
  expect(screen.queryByLabelText("Tipo di collegamento")).toBeNull();
  expect(state.contains).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});
