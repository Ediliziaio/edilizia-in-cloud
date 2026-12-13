import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ProgrammazioneCalendarioContext, useRiepilogoProgrammazione } from "@/hooks/useProgrammazioneCalendario";
import { StatoProgrammazione, StrisciaProgrammazione } from "@/components/programmazione/ProgrammazioneNelCalendario";
import { ascoltaCalendario, commessaModificata } from "@/lib/programmazione/aggiornaCalendario";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), ordini: vi.fn(), user:"a", enabled:true, team:true }));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"A"},user:{id:mock.user}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewOrders:mock.enabled,canViewAllTeamCalendar:mock.team,canViewCalendar:true})}));
vi.mock("@/lib/calendar/personalOrderIds",()=>({personalOrderIds:async()=>["visibile","archiviata"]}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  from:()=>({select:()=>({eq:()=>({is:()=>({in:mock.ordini})})})}),
  rpc:(name:string,args:unknown)=>({setHeader:()=>({abortSignal:(signal:AbortSignal)=>mock.rpc(name,args,signal)})}),
}}));
let client: QueryClient;
beforeEach(()=>{
  client=new QueryClient();
  mock.user="a"; mock.enabled=true; mock.team=true; mock.rpc.mockReset();
});
afterEach(()=>{cleanup();client.clear()});
const giorno = {giorno:"2027-02-28",stato:"pubblicata",numeroPersone:2,interventi:[{persone:["Mario Rossi","Mario Rossi"]}]};
function Calendar({scope="team"}:{scope?:"team"|"personal"}){
  const q=useRiepilogoProgrammazione("A","2026-12-01","2027-02-28",true,scope);
  return <ProgrammazioneCalendarioContext.Provider value={q.data??null}>
    <StatoProgrammazione stato={q}/>
    <StrisciaProgrammazione giorno={new Date(2027,1,28,12)}/>
  </ProgrammazioneCalendarioContext.Provider>;
}
function UI({scope}:{scope?:"team"|"personal"}){
  return <QueryClientProvider client={client}><MemoryRouter><Calendar scope={scope}/></MemoryRouter></QueryClientProvider>;
}
it("copre l'ultimo giorno del trimestre senza saltare date o unire omonimi",async()=>{
  mock.rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[giorno]});
  render(<UI/>);
  expect(await screen.findByText(/2 persone/)).toBeVisible();
  expect(mock.rpc.mock.calls.map(c=>[c[1].p_dal,c[1].p_al,c[1].p_personale])).toEqual([
    ["2026-12-01","2027-01-31",false],["2027-02-01","2027-02-28",false],
  ]);
});
it("un errore nella seconda pagina non certifica giorni vuoti, Riprova rilegge tutto",async()=>{
  mock.rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({error:{code:"offline"}}).mockResolvedValue({data:[]});
  render(<UI/>);
  expect(screen.getByRole("status")).toBeVisible();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(/nessun intervento/i)).toBeNull();
  fireEvent.click(screen.getByText("Riprova"));
  expect(await screen.findByText(/nessun intervento/i)).toBeVisible();
  expect(mock.rpc).toHaveBeenCalledTimes(4);
});
it("rimuove i risultati al cambio di ambito, account e autorizzazione",async()=>{
  mock.rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[giorno]}).mockResolvedValue({error:{code:"42501"}});
  const ui=render(<UI/>);
  await screen.findByText(/2 persone/);
  mock.enabled=false;ui.rerender(<UI/>);
  expect(screen.queryByText(/2 persone/)).toBeNull();
  mock.enabled=true;mock.user="b";mock.team=false;ui.rerender(<UI/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Non hai accesso");
  expect(mock.rpc.mock.calls.at(-1)?.[1].p_personale).toBe(true);
  expect(screen.queryByText("Riprova")).toBeNull();
});
it("rilegge solo il periodo coinvolto da un salvataggio in un'altra scheda",async()=>{
  const stop=ascoltaCalendario(client);
  try {
    mock.rpc.mockResolvedValue({data:[]});
    render(<UI scope="personal"/>);
    await screen.findByText(/nessun intervento/i);
    const send=(a:string,g:string)=>window.dispatchEvent(new StorageEvent("storage",{key:"programmazione:aggiornata",newValue:JSON.stringify([a,g,1])}));
    send("B","2027-02-28");send("A","2027-03-01");
    expect(mock.rpc).toHaveBeenCalledTimes(2);
    mock.rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:[giorno]});
    send("A","2027-02-28");
    expect(await screen.findByText(/2 persone/)).toBeVisible();
    expect(mock.rpc).toHaveBeenCalledTimes(4);
  } finally {stop()}
});
it("una commessa nuova aggiorna il calendario e le proposte della sola azienda interessata", async()=>{
  const keys=[["calendar-orders","list","A"],["programmazione","commesse","A"],["programmazione","commesse","B"],["programmazione","giornata","A"]];
  keys.forEach(k=>client.setQueryData(k,1));
  commessaModificata(client,"A",true);
  await waitFor(()=>expect(keys.map(k=>client.getQueryState(k)?.isInvalidated)).toEqual([true,true,false,false]));
});

it("finché manca la nuova funzione limita il riepilogo storico alle commesse personali visibili",async()=>{
  mock.ordini.mockReturnValue({abortSignal:async()=>({data:[{id:"visibile"}]})});
  mock.rpc.mockResolvedValueOnce({error:{code:"PGRST202",message:"public.programmazione_calendario"}})
    .mockResolvedValueOnce({data:[]})
    .mockResolvedValueOnce({data:[{giorno:giorno.giorno,stato:"pubblicata",
      interventi:["visibile","di-altri","archiviata"].map(orderId=>({tipo:"commessa",orderId,persone:["Mario Rossi"]}))}]});
  render(<UI scope="personal"/>);
  expect(await screen.findByText("1 intervento")).toBeVisible();
  expect(mock.ordini).toHaveBeenCalledWith("id",["visibile","archiviata"]);
  expect(mock.rpc.mock.calls.map(c=>c[0])).toEqual(["programmazione_calendario","programmazione_riepilogo","programmazione_riepilogo"]);
});
