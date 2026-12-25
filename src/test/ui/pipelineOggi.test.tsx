import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { gruppiPipeline } from "@/lib/reporting/reportRows";
import { PipelineOggi } from "@/components/reporting/PipelineOggi";

vi.mock("@/lib/campo/lingua/LinguaCampo",async(vero)=>({...await vero<object>(),useT:()=> (s:string)=>s}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({})}));
afterEach(cleanup);

const row: import("@/lib/reporting/reportRows").RigaPipeline & {name:string;contact_id:string}={id:"1",name:"Rifacimento tetto",contact_id:"contatto",assigned_to:"agente",value:1234,
  created_at:"2026-12-10",next_action:null,next_action_date:null,expected_close_date:null,last_activity_at:null};
const dati=gruppiPipeline([row,{...row,id:"2",name:"Infissi",assigned_to:null}],"2026-12-15","2026-12-01",new Set(["agente"]));
const stato={silvio:false,chiamate:undefined as {operatore?:string}|undefined,azienda:undefined as string | undefined,dati,enabled:true,contatti:true,team:true,error:false,retry:vi.fn()};
it("apre le sole righe del gruppo selezionato e il link autorizzato",()=>{
  render(<MemoryRouter><PipelineOggi stato={stato}/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:/Senza azione/}));
  expect(screen.getByRole("link").getAttribute("href")).toBe("/azienda/marketing/contatti/contatto");
  expect(screen.queryByText("Infissi")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Senza venditore/}));
  expect(screen.getByText("Infissi")).toBeTruthy();
  expect(screen.queryByText("Rifacimento tetto")).toBeNull();
});
it("senza permesso contatti omette il link e senza permesso opportunità nasconde la sezione",()=>{
  const {rerender,container}=render(<PipelineOggi stato={{...stato,contatti:false}}/>);
  fireEvent.click(screen.getByRole("button",{name:/Senza azione/}));
  expect(screen.queryByRole("link")).toBeNull();
  rerender(<PipelineOggi stato={{...stato,enabled:false}}/>);
  expect(container.textContent).toBe("");
});
it("in errore permette di riprovare senza mostrare dati obsoleti",()=>{
  render(<PipelineOggi stato={{...stato,error:true}}/>);
  fireEvent.click(screen.getByRole("button",{name:"Riprova"}));
  expect(stato.retry).toHaveBeenCalledOnce();
  expect(screen.queryByText("Infissi")).toBeNull();
});

it("filtra le trattative e non mostra importi riservati",()=>{
  const protette=gruppiPipeline([{...row,value_visible:false}],"2026-12-15","2026-12-01");
  const {container}=render(<MemoryRouter><PipelineOggi stato={{...stato,dati:protette}}/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:/Aperte/}));
  expect(container.textContent).not.toContain("1.234");
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"finestre"}});
  expect(screen.queryByText("Rifacimento tetto")).toBeNull();
});
