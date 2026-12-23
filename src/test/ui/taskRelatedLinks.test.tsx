import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { RelatedTasks } from "@/components/attivita/TaskDocuments";
import { TaskCorrelationPicker } from "@/components/attivita/TaskCorrelationPicker";

const state = vi.hoisted(()=>({allowed:true, filled:true, eq:vi.fn(), or:vi.fn(), from:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"u"},effectiveCompany:{id:"c"}})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({
  canViewCosts:state.allowed,canViewWarehouse:state.allowed,canViewTickets:state.allowed
})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:state.from}}));
vi.mock("@/components/attivita/ProgettiInterni",()=>({useInternalProjects:vi.fn()}));
const id="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
beforeEach(()=>{
  state.allowed=true;
  state.filled=true;
  state.from.mockImplementation((table:string)=>({
    select(){return this;},
    eq(key:string,value:string){state.eq(key,value);return this;},
    or(filter:string){state.or(filter);return this;},
    order(){return this;},
    limit:async()=>({data:[{id:"task",title:"Verifica",status:"da_fare"}]}),
    single:async()=>({data:state.filled?{cost_id:id,stock_item_id:id,ticket_id:id}:{ticket_id:id}}),
    then(resolve:(data:unknown)=>void){resolve({data:[{id,label:table}]});},
  }));
});
afterEach(()=>{cleanup(); vi.clearAllMocks();});
function mount(child:React.ReactNode){
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  return render(<MemoryRouter><QueryClientProvider client={client}>{child}</QueryClientProvider></MemoryRouter>);
}

it.each([["costi","costo","cost_id"],["magazzino","articolo","stock_item_id"]])("ritorno da %s",async(path,param,field)=>{
  mount(<RelatedTasks company="c" path={"/azienda/"+path} search={"?"+param+"="+id}/>);
  expect(await screen.findByRole("link",{name:/Verifica/})).toHaveAttribute("href","/azienda/attivita?tab=posta&scheda=task");
  expect(state.eq).toHaveBeenCalledWith("company_id","c");
  expect(state.eq).toHaveBeenCalledWith(field,id);
});

it("trova sia i ticket diretti sia quelli di origine",async()=>{
  mount(<RelatedTasks company="c" path={"/azienda/assistenza/"+id}/>);
  await screen.findByText(/Verifica/);
  expect(state.or).toHaveBeenCalledWith("ticket_id.eq."+id+",and(source_kind.eq.tickets,source_id.eq."+id+")");
});

it("non cerca collegamenti senza permessi o con un filtro non valido",()=>{
  state.allowed=false;
  mount(<RelatedTasks company="c" path="/azienda/costi" search={"?costo="+id}/>);
  state.allowed=true;
  mount(<RelatedTasks company="c" path="/azienda/assistenza/nuovo"/>);
  expect(state.from).not.toHaveBeenCalled();
});

it("apre il record corretto e prepara la rimozione soltanto nel modulo",async()=>{
  const onChange=vi.fn();
  mount(<TaskCorrelationPicker company="c" taskId="task" patch={{}} onChange={onChange} disabled={false}/>);
  for(const [name,path] of [["company_costs","costi?costo="],["warehouse_stock","magazzino?articolo="],["tickets","assistenza/"]]){
    expect(await screen.findByRole("link",{name})).toHaveAttribute("href","/azienda/"+path+id);
  }
  fireEvent.click(screen.getByRole("button",{name:/Rimuovi correlazione.*Ticket/}));
  expect(onChange).toHaveBeenCalledWith({ticket_id:null});
});

it("mostra solo i collegamenti pieni e offre gli altri in «Collega a…»",async()=>{
  state.filled=false;
  mount(<TaskCorrelationPicker company="c" taskId="task" patch={{}} onChange={vi.fn()} disabled={false}>
    {(free,open)=>free.map(d=><button key={d.key} onClick={()=>open(d.key)}>{"+ "+d.label}</button>)}
  </TaskCorrelationPicker>);
  await screen.findByRole("link",{name:"tickets"});
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.queryByText("+ Ticket")).toBeNull();
  fireEvent.click(screen.getByText("+ Costo"));
  expect(screen.getByRole("searchbox",{name:"Costo"})).toBeInTheDocument();
  expect(screen.queryByText("+ Costo")).toBeNull();
});
