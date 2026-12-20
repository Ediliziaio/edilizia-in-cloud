import {describe,it,expect} from 'vitest';
import {protectedOrderSelect,protectedOrderUrl} from '@/lib/orders/protectedOrderRequests';
describe('Richieste commessa con proiezione server',()=>{
 it('le letture vanno alle viste, le scritture restano sulle tabelle',()=>{
 const u=new URL(protectedOrderUrl('https://example.test/rest/v1/orders?id=eq.abc&select=id,total_amount'));
 expect(u.pathname).toBe('/rest/v1/orders_visibili');expect(u.searchParams.get('id')).toBe('eq.abc');expect(u.searchParams.get('select')).toBe('id,total_amount');
 for(const m of ['GET','HEAD','get']) expect(new URL(protectedOrderUrl('https://example.test/rest/v1/campo_rapportini?id=eq.1',m)).pathname).toBe('/rest/v1/campo_rapportini_visibili');
 // Le viste non sono aggiornabili (niente INSTEAD OF): una scrittura rediretta lì fallisce per tutti.
 for(const m of ['POST','PATCH','DELETE']) expect(new URL(protectedOrderUrl('https://example.test/rest/v1/campo_rapportini?id=eq.1',m)).pathname).toBe('/rest/v1/campo_rapportini');
 });
 it('preserva gli alias annidati e gli hint dei join',()=>expect(protectedOrderSelect('id,orders!inner(id,righe:order_installments!order_id(amount)),order_employees(hours_worked)')).toBe('id,orders:orders_visibili!inner(id,righe:order_installments_visibili!order_id(amount)),order_employees:order_employees_visibili(hours_worked)'));
 it('non riscrive RPC o relazioni estranee',()=>{
 const u='https://example.test/rest/v1/rpc/orders';expect(protectedOrderUrl(u)).toBe(u);expect(protectedOrderSelect('external_teams(name)')).toBe('external_teams(name)');
 });
});

it('protegge anche le retribuzioni dell’anagrafica, inclusi i collegamenti annidati',()=>{
 expect(protectedOrderUrl('https://example.test/rest/v1/employees?select=id,gross_salary')).toContain('/employees_visibili?');
 expect(protectedOrderSelect('employee:employees!employee_id(id,gross_salary)')).toBe('employee:employees_visibili!employee_id(id,gross_salary)');
});

it('riscrive anche con lo spazio dopo la virgola (select dell’area operaio)',()=>{
 expect(protectedOrderSelect('is_capocantiere, id, order_id, order:orders!inner(id, status)'))
  .toBe('is_capocantiere, id, order_id, order:orders_visibili!inner(id, status)');
 expect(protectedOrderSelect('id, oda_number, orders(order_code, description)'))
  .toBe('id, oda_number, orders:orders_visibili(order_code, description)');
});

it("mantiene i referenti del magazzino tramite la vista anche nei select multilinea", () => {
  const select = "id, employee:employees!warehouse_referenti_employee_id_fkey (\n id, first_name, last_name)";
  const projected = protectedOrderSelect(select);
  expect(projected).toBe("id, employee:employees_visibili!warehouse_referenti_employee_id_fkey(\n id, first_name, last_name)");
  expect(protectedOrderSelect(projected)).toBe(projected);
});
