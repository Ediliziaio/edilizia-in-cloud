import { followUpDate } from "@/lib/admin/followUpDate";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { CompanyFollowUp } from "@/components/admin/company/CompanyFollowUp";
import { NewTaskDialog } from "@/components/admin/tasks/NewTaskDialog";
const state = vi.hoisted(() => ({ allowed: true, fail: "", writes: [] as Record<string, unknown>[], reads: [] as { table: string; company?: string }[], pending: null as null | (() => void), tasks: [] as Record<string, unknown>[] }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_manage_companies: state.allowed, can_manage_tickets: false } }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "admin" }, profile: { first_name: "Anna", last_name: "Test", email: "admin@example.test" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
 let company: string | undefined; let inserted: Record<string, unknown> | undefined;
 const query = { select: () => query, eq: (key:string,value:string) => { if(key==='company_id')company=value;return query; }, in: () => query, order: () => query, limit: () => query, abortSignal: () => query,
 insert: (payload: Record<string, unknown>) => {inserted=payload;return query;}, maybeSingle: () => query,
 then: (resolve: (value:unknown)=>unknown) => {
  if(inserted){state.writes.push(inserted);return new Promise(done=>{state.pending=()=>done({data:{id:'new-task'},error:null});}).then(resolve);}
  state.reads.push({table,company});
  const data = table==='cs_tasks'?state.tasks:table==='profiles'?[{id:'owner',first_name:'Giulia',last_name:'Rossi'}]:table==='customer_interactions'?[]:[];
  return Promise.resolve({data:state.fail===table?null:data,error:state.fail===table?{message:'Test failure'}:null}).then(resolve);
 }};return query;
} } }));
function wrap(ui: React.ReactNode) { const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);return client; }
afterEach(cleanup);
beforeEach(()=>{state.allowed=true;state.fail='';state.reads=[];state.writes=[];state.pending=null;state.tasks=[];});
describe('Azioni cliente collegate',()=>{
 it('legge solo il cliente richiesto e non inventa un contatto recente o un responsabile',async()=>{
  wrap(<CompanyFollowUp companyId="alfa" email="alfa@example.test" phone={null}/>);
  expect(await screen.findByText('Nessuna attività aperta per questo cliente.')).toBeVisible();
  expect(await screen.findByText('Nessuna interazione registrata')).toBeVisible();
  expect(state.reads.filter(r=>['cs_tasks','customer_interactions'].includes(r.table)).every(r=>r.company==='alfa')).toBe(true);
  expect(screen.getByRole('link',{name:'Tutte le attività del cliente'})).toHaveAttribute('href','/admin/attivita?tab=tutte&company=alfa');
  expect(state.writes).toEqual([]);
 });
 it('mostra assegnatario della singola attività e data senza creare copie',async()=>{
  state.tasks=[{id:'one',title:'Richiamare cliente',status:'pending',due_date:'2026-12-11',assigned_to:'owner'}];
  wrap(<CompanyFollowUp companyId="alfa" email="" phone={null}/>);
  expect(await screen.findByText('Responsabile attività: Giulia Rossi')).toBeVisible();
  expect(screen.getByText('Da fare')).toBeVisible();expect(screen.getByText(/11 dic 2026/)).toHaveTextContent(/scaduta da \d+ giorn/);expect(state.writes).toEqual([]);
 });
 it('non trasforma errori di lettura in nessuna attività',async()=>{
  state.fail='cs_tasks';wrap(<CompanyFollowUp companyId="alfa" email="" phone={null}/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Impossibile caricare');
  expect(screen.queryByText('Nessuna attività aperta per questo cliente.')).not.toBeInTheDocument();
 });
 it('non legge né propone comandi senza permesso',async()=>{
  state.allowed=false;wrap(<CompanyFollowUp companyId="alfa" email="" phone={null}/>);
  expect(screen.queryByRole('region')).not.toBeInTheDocument();expect(state.reads).toEqual([]);
 });
 it('gestisce date assenti o malformate',()=>{expect(followUpDate(null)).toBe('Senza data');expect(followUpDate('invalid')).toBe('Data non disponibile');});
 it('un richiamo usa cs_tasks una sola volta anche con doppio invio da tastiera',async()=>{
  const close=vi.fn();const client=wrap(<NewTaskDialog open onOpenChange={close} prefill={{companyId:'alfa',type:'follow_up'}}/>);
  const invalidation=vi.spyOn(client,'invalidateQueries');
  const title=screen.getByPlaceholderText("Cosa c'è da fare?");fireEvent.change(title,{target:{value:'Richiamare Alfa'}});
  fireEvent.keyDown(title,{key:'Enter',ctrlKey:true});fireEvent.keyDown(title,{key:'Enter',ctrlKey:true});
  await waitFor(()=>expect(state.writes).toHaveLength(1));
  expect(state.writes[0]).toMatchObject({company_id:'alfa',task_type:'follow_up',title:'Richiamare Alfa',assigned_to:'admin'});
  expect(screen.getByRole('button',{name:'Annulla'})).toBeDisabled();
  state.pending?.();await waitFor(()=>expect(close).toHaveBeenCalledWith(false));
  expect(invalidation).toHaveBeenCalledWith({queryKey:['cs-tasks']});
 });
});
