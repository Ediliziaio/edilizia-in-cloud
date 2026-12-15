import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/components/tesoreria/BankAccountSelection",()=>({default:():null=>null}));
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useDistyraReturn } from "@/hooks/useDistyraReturn";
import { invokeDistyra } from "@/lib/banking/distyra";
import BankConnectionsCard from "@/components/integrations/BankConnectionsCard";

const state = vi.hoisted(() => ({ company: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", canManage:true, count:0, invoke: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn(), loading: vi.fn(() => "toast") } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({effectiveCompany:{id:state.company,subscription_plan_id:null}}) }));
vi.mock("sonner", () => ({ toast: state.toast }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null as null, profile: null as null }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => state.company }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewTesoreria: true, canViewBankBalances: true, canEditSettingsIntegrations: state.canManage, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: (...args: unknown[]) => state.invoke(...args) },
  from: (table: string) => {
    const q: any = { select: () => q, eq: () => q, neq: () => q, in: () => q, order: () => q,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ error: null, data: table === "bank_connections" ? [{id:"conn",provider_slug:"distyra",status:"error",institution_name:"Banca esempio",accounts_count:state.count}] : [] }).then(resolve) };
    return q;
  },
} }));
beforeEach(() => { cleanup(); vi.clearAllMocks(); state.canManage=true; state.count=0; vi.spyOn(document,"visibilityState","get").mockReturnValue("visible"); });
function Root(): null { useDistyraReturn(state.company); return null; }
function mount(element = <Root />) {
  const client = new QueryClient({ defaultOptions: {queries:{retry:false,gcTime:0}} });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/azienda/tesoreria?bank_provider=distyra&dy=rif"]}>{element}</MemoryRouter></QueryClientProvider>);
}
function results(accounts: number, failSync = false) {
  state.invoke.mockImplementation(async (_name, {body}) => ({error:null,data:body.action==="finalize" ? {conti:accounts,connection_id:"conn"} : failSync ? {error:"Limite giornaliero. Non serve ricollegare."} : {movimenti:9}}));
}
describe("Distyra: ritorno dalla banca e recupero manuale", () => {
  it("conferma tre conti soltanto dopo la registrazione e usa il contesto visibile per i movimenti", async () => {
    results(3); mount(); await waitFor(()=>expect(state.toast.success).toHaveBeenCalledWith("Conto collegato: 3 conti, 9 movimenti",{id:"toast"}));
    expect(state.invoke).toHaveBeenCalledWith("bank-distyra",{body:expect.objectContaining({action:"sync",company_id:state.company,on_screen:true})});
  });
  it("zero conti non significa successo e non avvia letture inutili", async () => {
    results(0); mount(); await waitFor(()=>expect(state.toast.error).toHaveBeenCalled());
    expect(state.invoke).toHaveBeenCalledTimes(1); expect(state.toast.success).not.toHaveBeenCalled();
  });
  it("un limite sui movimenti conserva il successo del collegamento senza inventare zero movimenti", async () => {
    results(3,true); mount(); await waitFor(()=>expect(state.toast.info).toHaveBeenCalledWith(expect.stringContaining("Conto collegato (3). Limite giornaliero"),{id:"toast"}));
    expect(state.toast.success).not.toHaveBeenCalled(); expect(state.toast.error).not.toHaveBeenCalled();
  });
  it("la ripresa manuale aggiorna i conti anche se i movimenti devono attendere", async () => {
    results(3,true); mount(<BankConnectionsCard />);
    fireEvent.click(await screen.findByRole("button",{name:"Aggiorna movimenti"}));
    await waitFor(()=>expect(state.toast.info).toHaveBeenCalledWith(expect.stringContaining("Conti collegati (3). Limite giornaliero"),{id:"toast"}));
    expect(state.toast.success).not.toHaveBeenCalled();
  });
  it("una scheda nascosta non dichiara un utente in attesa alla banca", async () => {
    vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden"); results(3);
    await invokeDistyra(state.company,{action:"sync",on_screen:true},{onScreen:true});
    expect(state.invoke).toHaveBeenCalledWith("bank-distyra",{body:expect.objectContaining({on_screen:false})});
  });
  it("chi può leggere Tesoreria aggiorna i conti esistenti senza modificare i consensi", async () => {
    state.canManage=false; state.count=3; results(3); mount(<BankConnectionsCard />);
    fireEvent.click(await screen.findByRole("button",{name:"Aggiorna movimenti"}));
    await waitFor(()=>expect(state.toast.success).toHaveBeenCalledWith("Sincronizzati 9 movimenti",{id:"toast"}));
    expect(state.invoke.mock.calls.some(([,o])=>o.body.action==="finalize")).toBe(false);
  });
});

it("recupera nella stessa scheda il tentativo dell'azienda anche se manca dy",async()=>{
  const {ricordaTentativo}=await import("@/lib/banking/distyra");
  ricordaTentativo(state.company,"tentativo");
  results(3);
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/tesoreria"]}><Root /></MemoryRouter></QueryClientProvider>);
  await waitFor(()=>expect(state.toast.success).toHaveBeenCalled());
  expect(state.invoke.mock.calls[0][1].body).toMatchObject({action:"finalize",return_source:"session",connection_id:"tentativo"});
  expect(sessionStorage.getItem("distyra:"+state.company)).toBeNull();
});
it("riprova il consenso in attesa e sincronizza una sola volta",async()=>{
  results(3);
  state.invoke.mockResolvedValueOnce({error:{context:Response.json({code:"consenso_in_attesa",error:"Attesa"},{status:409})}});
  mount();
  await waitFor(()=>expect(state.toast.success).toHaveBeenCalled(),{timeout:4000});
  expect(state.invoke.mock.calls[1][1].body).toMatchObject({attempt:2,return_source:"redirect"});
  expect(state.invoke.mock.calls.map(([,o])=>o.body.action)).toEqual(["finalize","finalize","sync"]);
});

it("dopo il rinnovo apre Conti e banche eliminando i parametri del provider",async()=>{
  state.invoke.mockResolvedValueOnce({data:{renewed:true,conti:1,connection_id:"conn"}})
    .mockResolvedValueOnce({data:{movimenti:1}});
  function Page(){
    useDistyraReturn(state.company);
    return <output>{useLocation().search}</output>;
  }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/tesoreria?bank_provider=distyra&dy=rif&renew=1"]}><Page /></MemoryRouter></QueryClientProvider>);
  await screen.findByText("?tab=conti");
  expect(state.invoke.mock.calls[0][1].body).toMatchObject({action:"finalize",renewal:true,state:"rif"});
  expect(state.toast.success).toHaveBeenCalledWith("Consenso rinnovato e movimenti aggiornati.",{id:"toast"});
});

it("rientro app senza redirect, focus e visibilitychange non duplicano la verifica",async()=>{
 const {ricordaTentativo}=await import("@/lib/banking/distyra");
 results(1);
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/tesoreria"]}><Root /></MemoryRouter></QueryClientProvider>);
 ricordaTentativo(state.company,"tentativo-app");
 fireEvent(document,new Event("visibilitychange"));
 fireEvent(window,new Event("focus"));
 await waitFor(()=>expect(state.toast.success).toHaveBeenCalledTimes(1));
 expect(state.invoke.mock.calls.map(([,o])=>o.body.action)).toEqual(["finalize","sync"]);
 expect(state.invoke.mock.calls[0][1].body).toMatchObject({connection_id:"tentativo-app",return_source:"session"});
});

it("se il servizio segnala un errore non conferma o importa il conto",async()=>{
 results(3);
 render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/azienda/tesoreria?bank_provider=distyra&dy=rif&status=error"]}><Root /></MemoryRouter></QueryClientProvider>);
 await waitFor(()=>expect(state.toast.error).toHaveBeenCalled());
 expect(state.invoke).not.toHaveBeenCalled();
 expect(state.toast.success).not.toHaveBeenCalled();
});
