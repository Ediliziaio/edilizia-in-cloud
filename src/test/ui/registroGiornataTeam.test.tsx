import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import RegistroGiornata from "@/components/attivita/RegistroGiornata";

const state = vi.hoisted(() => ({ role: "company_staff", calls: vi.fn(), download: vi.fn(), denied:false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user:{ id:"me" }, role:state.role }) }));
vi.mock("@/hooks/useRegistroRoster", () => ({useRoster: () => [] as unknown[]}));
vi.mock("@/lib/csv", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/csv")>(), scaricaCsv: state.download,
}));
vi.mock("@/components/attivita/TaskById",()=>({TaskById:({id,close}:{id:string;close:()=>void})=><button onClick={close}>Chiudi {id}</button>}));
const id = "77777777-7777-4777-a777-777777777777";
vi.mock("@/integrations/supabase/client", () => ({supabase:{
  rpc: (name:string, args:Record<string,unknown>)=>({abortSignal:async()=>{
    state.calls(name,args);
    if(state.denied) throw new Error("access denied");
    const operations=[
      {tabella:"tasks",azione:"insert",numero:args.p_day==="2026-10-01" ? 15 : 25,esempio:null},
      {tabella:"task_comments",azione:"insert",numero:20,esempio:null},
      {tabella:"orders",azione:"update",numero:8,esempio:null},
    ].filter(o=>!args.p_area || (args.p_area==="cantieri" ? o.tabella==="orders" : o.tabella!=="orders"));
    const total=operations.reduce((n,o)=>n+o.numero,0);
    return {data:{totale:total,creazioni:operations.length>1?45:0,modifiche:operations.some(o=>o.tabella==="orders")?8:0,eliminazioni:0,
      persone:[{id,nome:"Anna Rossi"}],riepilogo:[{user_id:id,persona:"Anna Rossi",operazioni:operations}],eventi:[{id:"evt",user_id:id,persona:"Anna Rossi",tabella:"tasks",azione:"update",area:"attivita",etichetta:"Scheda prova",record_id:id,campi:[] as string[],created_at:"2026-10-12T10:00:00Z"}]}};
  }})
}}));
function mount(query="periodo=7",team=false){
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<MemoryRouter initialEntries={["/azienda/attivita?tab=registro&giorno=2026-10-14&"+query]}>
    <QueryClientProvider client={client}><RegistroGiornata companyId="company" canOpenOrders={false} canOpenTeam={team}/></QueryClientProvider>
  </MemoryRouter>);
}
beforeEach(()=>{state.calls.mockClear();state.download.mockClear();state.denied=false;state.role="company_staff";});
afterEach(cleanup);

it("calcola su tutto il periodo, filtra da grafico e scarica solo il riepilogo filtrato",async()=>{
  mount();
  const modules=await screen.findByRole("region",{name:"Moduli"});
  expect(within(modules).getByRole("button",{name:"Attività 45"})).toBeVisible();
  expect(state.calls).toHaveBeenCalledWith("attivita_registro_periodo",expect.objectContaining({p_day:"2026-10-08",p_end:"2026-10-14"}));
  fireEvent.click(screen.getByRole("button",{name:"Successive"}));
  await waitFor(()=>expect(state.calls).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({p_offset:40})));
  fireEvent.click(await screen.findByRole("button",{name:"Cantieri 8"}));
  await screen.findByText("Operazioni registrate · 8");
  expect(state.calls).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({p_area:"cantieri",p_offset:0}));
  fireEvent.click(screen.getByRole("button",{name:"Anna Rossi 8"}));
  fireEvent.click(await screen.findByRole("button",{name:"Esporta CSV"}));
  expect(state.calls).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({p_person:id,p_area:"cantieri"}));
  const [file,csv]=state.download.mock.calls[0];
  expect(file).toBe("registro-2026-10-08-2026-10-14.csv");
  expect(csv).toContain("Anna Rossi;Cantieri");
  expect(csv).not.toContain("Attività");
});

it("limita le date personalizzate e permette di impostare il primo giorno", async()=>{
  mount("periodo=custom&inizioRegistro=2020-01-01");
  await screen.findByRole("region",{name:"Moduli"});
  expect(state.calls).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({p_day:"2026-10-14"}));
  fireEvent.change(screen.getByLabelText("Dal"),{target:{value:"2026-09-10"}});
  await waitFor(()=>expect(state.calls).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({p_day:"2026-09-10"})));
});
it("blocca il report quando il server nega l'accesso", async()=>{
  state.denied=true;
  mount();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button",{name:"Esporta CSV"})).toBeNull();
});
it("non interroga il registro con un ruolo non ammesso",()=>{
  state.role="customer";
  mount();
  expect(state.calls).not.toHaveBeenCalled();
});

it("confronta solo su richiesta con il periodo precedente di pari durata", async()=>{
  mount();
  const button = await screen.findByRole("button",{name:/Confronta.*Periodo precedente/});
  expect(state.calls).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  await waitFor(()=>expect(state.calls).toHaveBeenLastCalledWith("attivita_registro_periodo",expect.objectContaining({
    p_company:"company",p_day:"2026-10-01",p_end:"2026-10-07",p_offset:0
  })));
  expect(await screen.findByText("01/10/2026 – 07/10/2026")).toBeVisible();
  expect(await screen.findByRole("button",{name:/Anna Rossi 53.*Periodo precedente 43.*Variazione \+10/})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Esporta CSV"}));
  expect(state.download.mock.calls.at(-1)?.[1]).toContain("2026-10-01");
  fireEvent.click(button);
  expect(screen.queryByText("01/10/2026 – 07/10/2026")).toBeNull();
});


it("apre l’attività senza perdere periodo e confronto",async()=>{
  mount("periodo=7",true);
  fireEvent.click(await screen.findByRole("button",{name:"30 giorni"}));
  await waitFor(()=>expect(state.calls).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({p_day:"2026-09-15"})));
  fireEvent.click(await screen.findByRole("button",{name:/Confronta.*Periodo precedente/}));
  fireEvent.click(screen.getByRole("button",{name:"Scheda prova"}));
  fireEvent.click(await screen.findByText("Chiudi "+id));
  expect(screen.getByRole("button",{name:"30 giorni"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("button",{name:/Confronta.*Periodo precedente/})).toHaveAttribute("aria-expanded","true");
});
