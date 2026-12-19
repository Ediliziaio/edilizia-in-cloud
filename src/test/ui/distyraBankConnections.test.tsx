import { beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/components/tesoreria/BankAccountSelection",()=>({default:():null=>null}));
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import BankConnectionsCard from "@/components/integrations/BankConnectionsCard";
const state=vi.hoisted(()=>({manage:true,rows:[] as Record<string,unknown>[],invoke:vi.fn(),eq:vi.fn(),toast:{error:vi.fn(),success:vi.fn(),loading:vi.fn(),info:vi.fn(),warning:vi.fn()}}));
vi.mock("sonner",()=>({toast:state.toast}));
// La scheda legge anche il piano dell’azienda prima di caricare le connessioni.
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda", subscription_plan_id: null as string | null } }) }));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"azienda"}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewTesoreria:true,canViewBankBalances:true,canEditSettingsIntegrations:state.manage,isLoading:false})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{functions:{invoke:(...args:unknown[])=>state.invoke(...args)},from:(table:string)=>{
  const q:any={select:()=>q,eq:(...args:unknown[])=>{state.eq(...args);return q;},neq:()=>q,order:()=>q,
    then:(resolve:(v:unknown)=>unknown)=>Promise.resolve({data:table==="bank_connections"?state.rows:[],error:null}).then(resolve)};return q;
}}}));
beforeEach(()=>{cleanup();vi.clearAllMocks();state.manage=true;state.rows=[];state.invoke.mockResolvedValue({error:null,data:{url:"https://invalid.test"}});});
function mount(): void {render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}})}><MemoryRouter><BankConnectionsCard /></MemoryRouter></QueryClientProvider>);}
it("il caricamento non interroga nessun servizio bancario e seleziona solo Distyra",async()=>{
  mount();await screen.findByText(/Collega il conto corrente/);expect(state.eq).toHaveBeenCalledWith("provider_slug","distyra");expect(state.invoke).not.toHaveBeenCalled();
});
it("l'unico pulsante Collega conto avvia Distyra con l'azienda selezionata",async()=>{
  mount();fireEvent.click(screen.getByRole("button",{name:"Collega conto"}));
  expect(state.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Continua"}));
  await waitFor(()=>expect(state.toast.error).toHaveBeenCalledWith("Il servizio non ha restituito un indirizzo di collegamento valido."));
  expect(state.invoke).toHaveBeenCalledTimes(1);expect(state.invoke).toHaveBeenCalledWith("bank-distyra",{body:expect.objectContaining({action:"start-link",company_id:"azienda"})});
});
it("un errore di rete viene mostrato senza aprire un altro connettore",async()=>{
  state.invoke.mockResolvedValue({error:new Error("Failed to send a request"),data:null});mount();fireEvent.click(screen.getByRole("button",{name:"Collega conto"}));
  expect(state.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Continua"}));
  await waitFor(()=>expect(state.toast.error).toHaveBeenCalled());expect(state.invoke.mock.calls.every(([name])=>name==="bank-distyra")).toBe(true);
});
it("chi consulta non avvia nuovi consensi",()=>{state.manage=false;mount();expect(screen.getByRole("button",{name:"Collega conto"})).toBeDisabled();});
it("una vecchia connessione in cache non riattiva pulsanti o servizi dismessi",async()=>{
  state.rows=[{id:"old",provider_slug:"saltedge",institution_name:"Banca dismessa",status:"expired"}];mount();await screen.findByText(/Collega il conto corrente/);
  expect(screen.queryByText("Banca dismessa")).not.toBeInTheDocument();expect(state.invoke).not.toHaveBeenCalled();
});
it("il tentativo usa un comando separato dalla disconnessione",async()=>{
  state.rows=[{id:"tentativo",provider_slug:"distyra",status:"pending",institution_name:"Banco BPM"}];
  state.invoke.mockResolvedValue({data:{ok:true}});
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Rimuovi tentativo"}));
  expect(state.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Rimuovi"}));
  await waitFor(()=>expect(state.invoke).toHaveBeenCalledWith("bank-distyra",{body:expect.objectContaining({action:"discard-attempt",connection_id:"tentativo"})}));
});
it("non presenta la vecchia scadenza del link di tre giorni come scadenza del consenso",async()=>{
  state.rows=[{id:"b",provider_slug:"distyra",status:"linked",institution_name:"UniCredit",created_at:"2026-12-02T09:12:53.088Z",expires_at:"2026-12-05T09:12:53Z"}];
  mount();
  await screen.findByText("UniCredit");
  expect(screen.queryByText(/Scaduto il|consenso scade/)).not.toBeInTheDocument();
});

it("rinnova solo la banca selezionata dopo conferma",async()=>{
  state.rows=[{id:"b",provider_slug:"distyra",status:"linked",institution_name:"UniCredit",expires_at:"2020-12-05T09:12:53Z"}];
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Rinnova consenso"}));
  expect(screen.getByText(/Su Distyra scegli/)).toBeInTheDocument();
  expect(state.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Continua"}));
  await waitFor(()=>expect(state.invoke).toHaveBeenCalledWith("bank-distyra",{body:expect.objectContaining({action:"renew",connection_id:"b"})}));
});
it("nasconde il rinnovo a chi può solo leggere",async()=>{
  state.manage=false;
  state.rows=[{id:"b",provider_slug:"distyra",status:"expired",institution_name:"UniCredit"}];
  mount(); await screen.findByText("UniCredit");
  expect(screen.queryByRole("button",{name:"Rinnova consenso"})).toBeNull();
});

it("la PWA offre una scheda esterna dopo l’informativa",async()=>{
 const old=window.matchMedia;
 try {
  window.matchMedia=((query:string)=>({matches:query.includes("standalone"),addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn()})) as unknown as typeof window.matchMedia;
  state.invoke.mockResolvedValue({data:{url:"https://connect.distyra.com/test",connection_id:"demo"}});
  mount();
  fireEvent.click(screen.getByRole("button",{name:"Collega conto"}));
  expect(screen.getByRole("link",{name:/Informativa privacy/})).toHaveAttribute("href","https://www.distyra.eu/privacy-policy");
  expect(state.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Continua"}));
  const link=await screen.findByText("Apri nel browser");
  expect(link).toHaveAttribute("target","_blank");
  expect(link).toHaveAttribute("rel","noopener noreferrer");
  expect(link).toHaveAttribute("href","https://connect.distyra.com/test");
  expect(state.invoke).toHaveBeenCalledTimes(1);
 } finally {window.matchMedia=old;}
});

it("solo un rinnovo diretto può aprire il dominio aggiuntivo del provider",async()=>{
 const {validDistyraUrl}=await import("@/lib/banking/distyra");
 expect(validDistyraUrl("https://authorize.enablebanking.com/consent")).toBe(false);
 expect(validDistyraUrl("https://authorize.enablebanking.com/consent",true)).toBe(true);
 expect(validDistyraUrl("https://enablebanking.com.invalid.test/consent",true)).toBe(false);
 expect(validDistyraUrl("http://connect.distyra.com/",true)).toBe(false);
});
it("Bonarrigo · BPM in attesa e sette tentativi generici, riprova solo dopo consenso",async()=>{
  state.rows=Array.from({length:8},(_,i)=>({id:String(i),provider_slug:"distyra",status:"pending",institution_name:i?"Banca da scegliere":"Banco BPM",created_at:"2026-12-14T10:38:05Z"}));
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Riprova collegamento"}));
  expect(await screen.findByText("Banco BPM · YouApp")).toBeVisible();
  expect(state.invoke).not.toHaveBeenCalled();
});
it("un nuovo tentativo non si duplica nel primo minuto",async()=>{
  state.rows=[{id:"bpm",institution_name:"Banco BPM",provider_slug:"distyra",status:"pending",created_at:new Date().toISOString()}];
  mount();
  expect(await screen.findByRole("button",{name:"Tentativo appena avviato"})).toBeDisabled();
  expect(screen.queryByRole("button",{name:"Riprova collegamento"})).toBeNull();
  expect(state.invoke).not.toHaveBeenCalled();
});

it("spiega la conferma bancaria senza presupporre Banco BPM",()=>{
  mount();
  fireEvent.click(screen.getByRole("button",{name:"Collega conto"}));
  expect(screen.getByText("Conferma con la tua banca")).toBeVisible();
  expect(screen.getByText(/Pagina chiusa/)).toBeVisible();
  expect(screen.queryByText(/YouApp/)).toBeNull();
  expect(state.invoke).not.toHaveBeenCalled();
});
