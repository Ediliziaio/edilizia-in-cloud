import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { calculateCompanyStructureSnapshot, isOperationalEmployee, personaleInterno, type StructureEmployee, type StructureOrder } from '@/lib/controlloGestione/strutturaCommessa';
const m = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, calls: [] as Array<{ table: string; method: string; args: unknown[] }>, cap: 1000, failOperationalPage: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: 'company-a' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
 // Il totale d'ufficio lo somma il database: qui è fisso, la classificazione si controlla su ruoliInterni.
 rpc: (nome: string) => Promise.resolve({ data: nome === 'struttura_personale_ufficio' && m.tables.employees.length ? [{ dal: null, al: null, importo: 4321 }] : [], error: null }),
 from: (table: string) => {
 let start = 0, end = 999, columns = '*', counted = false;
 const predicates: Array<(r: Record<string, unknown>) => boolean> = [];
 const get = (r: Record<string, unknown>, key: string) => key.startsWith('orders.') ? m.tables.orders.find(o => o.id === r.order_id)?.[key.slice(7)] : r[key];
 const builder: Record<string, unknown> = {};
 for (const method of ['select', 'eq', 'neq', 'is', 'or', 'order', 'range', 'in']) builder[method] = (...args: unknown[]) => {
   m.calls.push({ table, method, args });
   if (method === 'select') { columns = String(args[0]); counted = (args[1] as {count?: string} | undefined)?.count === 'exact'; }
   if (method === 'range') [start, end] = [Number(args[0]), Number(args[1])];
   if (method === 'in') predicates.push(r => (args[1] as unknown[]).includes(get(r, String(args[0]))));
   if (method === 'eq' || method === 'is') predicates.push(r => get(r, String(args[0])) === args[1]);
   if (method === 'neq') predicates.push(r => get(r, String(args[0])) !== args[1]);
   return builder;
 };
 builder.then = (resolve: (value: unknown) => unknown) => {
   if (table === 'order_employees' && start > 0 && m.failOperationalPage) return Promise.resolve(resolve({ data: null, error: { message: 'Pagina operativa fallita' } }));
   const all = (m.tables[table] ?? []).filter(r => predicates.every(p => p(r))).sort((a,b) => String(a.id ?? '').localeCompare(String(b.id ?? '')));
   const selected = columns.split(',').map((x: string) => x.trim());
   const data = all.slice(start, Math.min(end + 1, start + m.cap)).map(r => Object.fromEntries(Object.entries(r).filter(([k]) => selected.includes(k))));
   return Promise.resolve(resolve({ data, error: null, count: counted ? all.length : null }));
 };
 return builder;
} } }));
import { useCompanyStructure } from '@/hooks/controlloGestione/useCompanyStructure';
const order = (id: string, extra = {}) => ({ id, company_id: 'company-a', deleted_at: null as string | null, status: 'in_corso', percentuale_avanzamento: 25, ...extra });
const employee = (id: string, extra = {}) => ({ id, company_id: 'company-a', is_active: true, gross_salary: 1000, inps_rate: 0, ...extra });
function open() { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return renderHook(() => useCompanyStructure(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }); }
function expected(operationalEmployeeIds: string[]) {
 const employees = [...m.tables.employees].sort((a,b)=>String(a.id).localeCompare(String(b.id))) as unknown as StructureEmployee[];
 const snapshot = calculateCompanyStructureSnapshot({ fixedCosts: [], employees, orders: m.tables.orders.filter(o => o.company_id === 'company-a' && o.deleted_at === null) as unknown as StructureOrder[], operationalEmployeeIds, statiChiusi: new Set(), today: new Date().toLocaleDateString('en-CA'), personaleUfficioMensile: 4321 });
 const ruoliInterni = Object.fromEntries(employees.filter(personaleInterno).map(e => [e.id, isOperationalEmployee(e, operationalEmployeeIds.includes(e.id)) ? 'operativo' : 'ufficio']));
 return { ...snapshot, ruoliInterni };
}
beforeEach(() => { m.tables = { company_costs: [], employees: [], orders: [order('o1')], order_employees: [], costo_personale_parametri: [], order_statuses: [] }; m.calls=[];m.cap=1000;m.failOperationalPage=false; });
afterEach(cleanup);
describe('Struttura condizionale con stessa classificazione', () => {
 it('una commessa interna non prende una fetta di struttura', async () => {
  m.tables = { orders: [order('a', { order_type: 'cliente' }), order('interna', { order_type: 'interna' })], company_costs: [], employees: [], order_employees: [] };
  const { result } = open();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.activeOrders).toBe(1);
 });
 it('salta le assegnazioni per tutti i ruoli classificabili dall’anagrafica', async () => {
   m.tables.employees = [employee('office', {role_type:'impiegato'}), employee('field', {role_type:'operaio'}), employee('qualification', {qualifica:'Installatore'}), employee('sub', {role_type:'subappaltatore'})];
   const { result } = open(); await waitFor(() => expect(result.current.isSuccess).toBe(true));
   expect(result.current.data).toMatchObject(expected(['office', 'field', 'qualification', 'sub']));
   expect(m.calls.filter(c=>c.table==='order_employees')).toHaveLength(0);
 });
 it('legge solo il fallback legacy, mantenendo azienda e righe non cestinate', async () => {
   m.tables.employees = [employee('legacy'), employee('known', {role_type:'impiegato'}), employee('foreignOnly'), employee('deletedOnly')];
   m.tables.orders.push(order('foreign', {company_id:'company-b'}),order('deleted',{deleted_at:'2026-01-01'}));
   m.tables.order_employees = [{id:'a',employee_id:'legacy',order_id:'o1'},{id:'b',employee_id:'known',order_id:'o1'},{id:'c',employee_id:'foreignOnly',order_id:'foreign'},{id:'d',employee_id:'deletedOnly',order_id:'deleted'}];
   const { result } = open(); await waitFor(() => expect(result.current.isSuccess).toBe(true));
   expect(result.current.data).toMatchObject(expected(['legacy','known']));
   const ids=m.calls.filter(c=>c.table==='order_employees'&&c.method==='in'&&c.args[0]==='employee_id').flatMap(c=>c.args[1]);
   expect(ids).not.toContain('known');expect(ids).toContain('legacy');
   expect(m.calls.some(c=>c.table==='order_employees'&&c.method==='eq'&&c.args[0]==='orders.company_id'&&c.args[1]==='company-a')).toBe(true);
   expect(m.calls.some(c=>c.table==='order_employees'&&c.method==='is'&&c.args[0]==='orders.deleted_at'&&c.args[1]===null)).toBe(true);
 });
 it('include il legacy presente solo nelle ultime pagine anche con cap server ridotto', async () => {
   m.cap=2;m.tables.employees=[employee('legacy'),employee('late')];
   m.tables.order_employees=Array.from({length:7},(_,i)=>({id:`a${i}`,employee_id:i===6?'late':'legacy',order_id:'o1'}));
   const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
   expect(result.current.data).toMatchObject(expected(['legacy','late']));
   expect(m.calls.some(c=>c.table==='order_employees'&&c.method==='range'&&c.args[0]===6)).toBe(true);
 });
 it('una pagina fallita non produce una classificazione parziale del personale', async () => {
   m.cap=2;m.failOperationalPage=true;m.tables.employees=[employee('legacy')];
   m.tables.order_employees=Array.from({length:3},(_,i)=>({id:`a${i}`,employee_id:'legacy',order_id:'o1'}));
   const {result}=open();await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();
 });
 it('divide tutti gli ordini visibili in blocchi senza perdere l’ultima assegnazione', async () => {
   m.tables.orders=Array.from({length:56},(_,i)=>order(`o${String(i).padStart(3,'0')}`));m.tables.employees=[employee('legacy')];
   m.tables.order_employees=[{id:'a',employee_id:'legacy',order_id:'o055'}];
   const {result}=open();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
   expect(result.current.data).toMatchObject(expected(['legacy']));
   const chunks=m.calls.filter(c=>c.table==='order_employees'&&c.method==='in'&&c.args[0]==='order_id').map(c=>c.args[1] as string[]);
   expect(chunks.map(x=>x.length)).toEqual([25,25,6]);expect(chunks.flat()).toHaveLength(56);
 });
});

it("mantiene nel mese di competenza una spesa terminata e non importa altre aziende", async () => {
  m.tables.orders = [order("a", { work_start_date: "2024-01-01", work_end_date: "2024-02-29", percentuale_avanzamento: 100 })];
  const costo = { id: "1", company_id: "company-a", annullato_il: null as string | null, order_id: null as string | null, cost_type: "fixed", recurrence: "monthly", amount: 500, documento_data: "2024-01-01", recurrence_end_date: "2024-01-31" };
  m.tables.company_costs = [costo, { ...costo, id: "2", company_id: "company-b" }];
  const { result } = open();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.fixedCostsMonthly).toBe(0);
  expect(result.current.data?.storico.perOrdine.get("a")?.totale).toBe(500);
});
