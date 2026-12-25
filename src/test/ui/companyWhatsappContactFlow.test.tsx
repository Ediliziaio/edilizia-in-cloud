import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
const api=vi.hoisted(()=>({
  status:{enabled:true,history_allowed:true,suspended:false,sessions:[{id:"sender",state:"connected",phone:"390000000001"}]},
  company:"demo-company",allowed:true,local:vi.fn(),meta:vi.fn(),sent:vi.fn(),
}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:api.company},user:{id:"actor"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({isLoading:false,solaLettura:!api.allowed,canEditOrders:api.allowed,canEditCustomers:api.allowed})}));
vi.mock("@/hooks/useCompanyWhatsappLocale",()=>({useCompanyWhatsappLocale:()=>({data:api.status}),companyWaInvoke:api.local}));
vi.mock("@/components/templates/MessageTemplatePicker",()=>({MessageTemplatePicker:():null=>null}));
vi.mock("@/components/email/EmailTemplatePicker",()=>({EmailTemplatePicker:():null=>null}));
vi.mock("@/components/email/OrderDocumentAttacher",()=>({OrderDocumentAttacher:():null=>null}));
vi.mock("@/components/whatsapp/WhatsAppComposer",()=>({WhatsAppComposer:()=> <div>Editor Business API</div>}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:api.meta},from:()=>{
  const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,then:(resolve:(v:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(resolve)};return q;
}}}));
import {QuickContactSendDialog} from "@/components/contacts/QuickContactSendDialog";
import {CompanyWhatsappContactAction} from "@/components/whatsapp-locale/CompanyWhatsappContactAction";
function mount(native=true) {
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><MemoryRouter><QuickContactSendDialog open onOpenChange={vi.fn()} name="Cliente di prova" phone="+390000000002" defaultChannel="whatsapp"
    companyWhatsappContext={native?{type:"customer",id:"saved-customer"}:undefined} contactId="different-marketing-id" onSent={api.sent}/></MemoryRouter></QueryClientProvider>);
  return client;
}
beforeEach(()=>{
  api.allowed=true;api.company="demo-company";api.status.enabled=true;api.status.history_allowed=true;
  api.local.mockReset();api.meta.mockReset();api.sent.mockReset();
  api.local.mockImplementation(async action=>action==="context_messages"?{messages:[],next_cursor:null}:{ok:true});
});
afterEach(cleanup);
describe("Contatta with company WhatsApp QR Code",()=>{
  it("offers Local inside the shared dialog without sending on open or channel selection",async()=>{
    mount();
    expect(screen.getByText("Editor Business API")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab",{name:"WhatsApp QR Code"}),{button:0,ctrlKey:false});
    expect(await screen.findByLabelText("Messaggio")).toBeInTheDocument();
    expect(screen.getByRole("combobox",{name:"Numero mittente"})).toHaveTextContent("+390000000001");
    expect(api.local.mock.calls.filter(([action])=>action.startsWith("send_"))).toHaveLength(0);
    expect(api.meta).not.toHaveBeenCalled();
  });
  it("uses the native customer ID, refreshes the company chat cache and retains the composer after a confirmed send",async()=>{
    const client=mount();client.setQueryData(["company-openwa-threads","demo-company"],{pages:[]});
    fireEvent.mouseDown(screen.getByRole("tab",{name:"WhatsApp QR Code"}),{button:0,ctrlKey:false});
    fireEvent.change(await screen.findByLabelText("Messaggio"),{target:{value:"Conferma sopralluogo"}});
    fireEvent.click(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"}));
    await waitFor(()=>expect(api.sent).toHaveBeenCalledOnce());
    expect(api.local).toHaveBeenCalledWith("send_context","demo-company",expect.objectContaining({context:{type:"customer",id:"saved-customer"},session_id:"sender",text:"Conferma sopralluogo"}));
    const payload=api.local.mock.calls.find(([a])=>a==="send_context")![2];expect(payload).not.toHaveProperty("to");
    expect(client.getQueryState(["company-openwa-threads","demo-company"])?.isInvalidated).toBe(true);
    expect(screen.getByLabelText("Messaggio")).toHaveValue("");
  });
  it("does not infer a native customer from an unrelated marketing contact ID",()=>{
    mount(false);expect(screen.queryByRole("tab",{name:"WhatsApp QR Code"})).toBeNull();
  });
  it("hides Local when unavailable or read-only while keeping the existing channel accessible",()=>{
    api.status.enabled=false;api.status.history_allowed=false;mount();expect(screen.queryByRole("tab",{name:"WhatsApp QR Code"})).toBeNull();expect(screen.getByRole("tab",{name:"WhatsApp"})).toBeInTheDocument();
    cleanup();api.allowed=false;api.status.enabled=true;mount();expect(screen.queryByRole("tab",{name:"WhatsApp QR Code"})).toBeNull();
  });
  it("never exposes a native record contact action under another active company",()=>{
    api.company="other-company";
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CompanyWhatsappContactAction companyId="demo-company" context={{type:"customer",id:"saved-customer"}}/></MemoryRouter></QueryClientProvider>);
    expect(screen.queryByRole("button",{name:"Contatta"})).toBeNull();
  });
});

it("refreshes the original company after the contact dialog closes during a confirmed send",async()=>{
  let finish!:(value:unknown)=>void;
  api.local.mockImplementation(async action=>action==="send_context"?new Promise(resolve=>{finish=resolve;}):{messages:[],next_cursor:null});
  const client=mount();client.setQueryData(["company-openwa-threads","demo-company"],{pages:[]});client.setQueryData(["company-openwa-threads","other-company"],{pages:[]});
  fireEvent.mouseDown(screen.getByRole("tab",{name:"WhatsApp QR Code"}),{button:0,ctrlKey:false});
  fireEvent.change(await screen.findByLabelText("Messaggio"),{target:{value:"Conferma da completare"}});
  fireEvent.click(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"}));
  await waitFor(()=>expect(finish).toBeTypeOf("function"));
  cleanup();finish({ok:true});
  await waitFor(()=>expect(client.getQueryState(["company-openwa-threads","demo-company"])?.isInvalidated).toBe(true));
  expect(client.getQueryState(["company-openwa-threads","other-company"])?.isInvalidated).toBe(false);
});
