import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TabDocumenti } from "@/pages/azienda/personale/tabs/TabDocumenti";
import { TabProfili } from "@/pages/azienda/personale/tabs/TabProfili";
import { HrPager } from "@/components/hr/HrPager";
const state=vi.hoisted(()=>({error:false,readOnly:false,profiles:[] as Record<string,unknown>[],persone:[] as unknown[],retry:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"u"},effectiveCompany:{id:"demo"}})}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"demo"}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({isAdmin:true,canViewPersone:true,solaLettura:state.readOnly,isLoading:false})}));
vi.mock("@/hooks/useOrganigramma",()=>({useAllHrProfili:()=>({data:state.profiles,isLoading:false,isError:state.error,refetch:state.retry})}));
vi.mock("@/hooks/useHrDocumenti",()=>({
  useHrScadenzeAzienda:()=>({isLoading:false,isError:state.error,refetch:state.retry,data:[{id:"doc",hr_profilo_id:"past",persona:"Persona Storica",categoria:"altro",titolo:"Documento prova",data_scadenza:"2026-01-01",senzaData:false,stato:"scaduto"},{id:"d2",hr_profilo_id:"past",persona:"Persona Storica",categoria:"altro",titolo:"Attestato senza data",data_scadenza:null,senzaData:true,stato:"senza_scadenza"},{id:"d3",hr_profilo_id:"past",persona:"Persona Storica",categoria:"altro",titolo:"Non scade",data_scadenza:null,senzaData:false,stato:"senza_scadenza"}]}),
  useHrScadenzeCounts:()=>({data:new Map(),isError:false}),useHrTipiDocumento:()=>({data:undefined as unknown}),
}));
vi.mock("@/components/hr/HrDocumentiSection",()=>({HrDocumentiSection:({profiloId}:{profiloId:string})=><div>Archivio persona {profiloId}</div>}));
vi.mock("@/components/hr/PushConsentBanner",()=>({PushConsentBanner:():null=>null}));
vi.mock("@/components/hr/HrProfiloSheet",()=>({HrProfiloSheet:():null=>null}));
// A fluent mock for the profile selector, without any network or writes.
vi.mock("@/integrations/supabase/client",()=>({supabase:{from(){const chain:Record<string,unknown>={};["select","eq","gte","order","range","abortSignal"].forEach(k=>chain[k]=()=>chain);chain.then=(resolve:(v:unknown)=>void)=>resolve({data:state.persone,error:null});return chain;}}}));
function mount(element:React.ReactNode){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>{element}</MemoryRouter></QueryClientProvider>);}
beforeEach(()=>{state.error=false;state.readOnly=false;state.profiles=[];state.persone=[];});afterEach(cleanup);
describe("qualità schede HR",()=>{
  it("opens the person's archive from a global deadline without a second tab click",async()=>{
    mount(<TabDocumenti/>);fireEvent.click(screen.getByRole("button",{name:"Persona Storica"}));
    await waitFor(()=>expect(screen.getByText("Archivio persona past")).toBeTruthy(),{timeout:30_000});
    expect(screen.getByRole("button",{name:"Per persona"}).getAttribute("aria-pressed")).toBe("true");
  });
  it("isola gli scaduti, li cerca e torna a tutti quelli da gestire",()=>{
    mount(<TabDocumenti/>);
    fireEvent.click(screen.getByRole("button",{name:/In scadenza/}));
    expect(screen.queryByText("Documento prova")).toBeNull();
    expect(screen.getByText("Nessun documento trovato.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/In scadenza/}));
    expect(screen.getByText("Documento prova")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"inesistente"}});
    expect(screen.queryByText("Documento prova")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"storica"}});
    expect(screen.getByText("Documento prova")).toBeTruthy();
  });
  it("mostra i documenti senza data e quanti ne ha ciascuno",async()=>{
    state.persone=[{id:"past",nome:"Persona",cognome:"Storica",mansione:null,reparto:null,attivo:true}];
    mount(<TabDocumenti/>);
    fireEvent.click(screen.getByRole("button",{name:/Senza data di scadenza/}));
    expect(screen.getByText("Attestato senza data")).toBeTruthy();
    expect(screen.queryByText("Documento prova")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Per persona"}));
    const riga=await screen.findByRole("button",{name:/Persona Storica/});
    expect(riga.textContent).toContain("Scaduti: 1");
    expect(riga.textContent).toContain("Senza data: 1");
    expect(riga.textContent).toContain("3 documenti");
    fireEvent.click(riga);
    expect(screen.getByText("Archivio persona past")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Tutte le persone"}));
    expect(screen.queryByText("Archivio persona past")).toBeNull();
  });
  it("never shows a compliant empty-state when deadlines fail",()=>{
    state.error=true;mount(<TabDocumenti/>);
    expect(screen.getByRole("alert").textContent).toContain("non disponibili");
    expect(screen.queryByText("Nessuna scadenza da gestire")).toBeNull();
    expect(screen.queryByText("Documenti con scadenza")).toBeNull();
  });
  it("shows active profiles first, pages them, and blocks new profiles for read-only users",()=>{
    state.readOnly=true;state.profiles=Array.from({length:53},(_,i)=>({id:String(i),nome:`Persona ${i}`,cognome:"Test",attivo:i!==52,tipo_contratto:"indeterminato"}));
    mount(<TabProfili/>);
    expect(screen.queryByText("Persona 52 Test")).toBeNull();
    expect(screen.getByRole("button",{name: "Nuova persona"}).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button",{name:"Successivi"}));
    expect(screen.getByRole("button",{name:"Apri profilo di Persona 51 Test"})).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Apri profilo di Persona 0 Test"})).toBeNull();
  });
  it("a reduced dataset never traps the pager on a nonexistent page",()=>{
    const change=vi.fn();mount(<HrPager total={21} page={7} onPage={change}/>);
    expect(screen.getByText("Pagina 2 di 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Precedenti"}));expect(change).toHaveBeenCalledWith(0);
  });
});
