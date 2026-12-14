import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { useCampiProfilo } from "@/hooks/useCampiProfilo";
import { ConvertToCustomerDialog } from "@/components/marketing/ConvertToCustomerDialog";
import { DbMinimo } from "../helpers/edgeFinto";

const ctx = vi.hoisted(() => ({ db: null as unknown as DbMinimo, crm:false, azienda:"a", lettura:false, invoke:vi.fn(), letture:vi.fn() }));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"utente"},effectiveCompany:{id:ctx.azienda}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewCustomers:true,canEditCustomers:true,canViewMarketingContacts:ctx.crm,solaLettura:ctx.lettura})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  from:(table:string)=>{ctx.letture(table);return ctx.db.from(table);},
  functions:{invoke:ctx.invoke},
}}));
vi.mock("@/components/shared/CampoIndirizzo",()=>({CampoIndirizzo:():null=>null}));
let client: QueryClient;
function wrapper({children}:PropsWithChildren) {
  return <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}
const zona={id:"z",name:"Zona",field_type:"text",company_id:"a",object_type:"customer",deleted_at:null as string | null};
const sorgente={...zona,id:"crm",object_type:"contact",anagrafica:{mostraCRM:true}};
beforeEach(()=>{
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  ctx.azienda="a"; ctx.crm=false; ctx.lettura=false;
  ctx.letture.mockReset();ctx.invoke.mockReset().mockResolvedValue({data:{customer_id:"p",contact_updated:true},error:null});
  ctx.db=new DbMinimo();
  ctx.db.tabelle.marketing_custom_fields=[zona,sorgente,{...zona,id:"priv",anagrafica:{soloAdmin:true}},
    {...zona,id:"appalto",anagrafica:{ambito:"committente"}},{...zona,id:"b",company_id:"b",field_type:"number"}];
  ctx.db.tabelle.entity_custom_field_values=[{company_id:"a",entity_type:"customer",entity_id:"p",field_id:"z",value:"Nord"}];
  ctx.db.tabelle.marketing_contact_field_values=[{contact_id:"contatto",field_id:"crm",value:"Provenienza","marketing_contacts.company_id":"a"}];
});
afterEach(()=>{cleanup();client.clear();});
it("il profilo senza CRM cambia azienda e non riusa il valore precedente",async()=>{
  const {result,rerender}=renderHook(()=>useCampiProfilo("p",false,undefined,""),{wrapper});
  await waitFor(()=>expect(result.current.sezioni[0].campi).toMatchObject([{value:"Nord"}]));
  expect(ctx.letture).not.toHaveBeenCalledWith("marketing_contact_field_values");
  ctx.azienda="b";rerender();
  expect(result.current.sezioni[0].campi).toHaveLength(0);
  await waitFor(()=>expect(result.current.sezioni[0].campi).toMatchObject([{field_type:"number",value:""}]));
});
it("il committente vede il gruppo appalti e perde subito il CRM alla revoca",async()=>{
  ctx.crm=true;
  const {result,rerender}=renderHook(()=>useCampiProfilo("p",true,"contatto","Nord"),{wrapper});
  await waitFor(()=>expect(result.current.sezioni[1].campi).toMatchObject([{value:"Provenienza",visibile:false}]));
  expect(result.current.sezioni[0].campi).toMatchObject([{id:"appalto",visibile:false},{id:"z",visibile:true}]);
  ctx.crm=false;ctx.lettura=true;rerender();
  expect(result.current.sezioni[1].campi).toEqual([]);
  expect(()=>result.current.salva("z","Sud")).toThrow(/consentita/);
});
const contatto={id:"contatto",first_name:"Mario",last_name:"Rossi",email:"m@example.test",phone:"",address:"",city:"",province:"",postal_code:"",fiscal_code:"",vat_number:"",company_name:""};
it("anteprima per ID e modifica esplicita della copia senza scrivere il contatto",async()=>{
  render(<ConvertToCustomerDialog open onOpenChange={vi.fn()} onSuccess={vi.fn()} companyId="a" contact={contatto}
    campi={[{...sorgente, anagrafica:{destinazione:"z"}}]} valori={{crm:"Nord"}}/>,{wrapper});
  fireEvent.change(await screen.findByDisplayValue("Nord"),{target:{value:"Sud"}});
  fireEvent.click(screen.getByRole("button",{name:"Crea cliente"}));
  await waitFor(()=>expect(ctx.invoke).toHaveBeenCalledOnce());
  expect(ctx.invoke.mock.calls[0][1].body.campi_profilo).toEqual({z:"Sud"});
  expect(ctx.db.scritture).toEqual([]);
});
it("non copia su un altro campo omonimo dopo l’archiviazione",async()=>{
  ctx.db.tabelle.marketing_custom_fields[0].deleted_at="2026-01-01";
  render(<ConvertToCustomerDialog open onOpenChange={vi.fn()} onSuccess={vi.fn()} companyId="a" contact={contatto}
    campi={[{...sorgente, anagrafica:{destinazione:"z"}}]} valori={{crm:"Nord"}}/>,{wrapper});
  await screen.findByText("Campi del nuovo cliente");
  expect(screen.getByRole("alert")).toHaveTextContent("Controlla la destinazione");
  expect(screen.getByRole("button",{name:"Crea cliente"})).toBeDisabled();
});
