import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
let db: PGlite;
beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
 create table public.tickets(id uuid primary key,company_id uuid not null,order_id uuid,customer_id uuid,subject text,status text,scadenza_id uuid,documento_fiscale_id uuid,a_pagamento boolean,pagato boolean,data_pagamento date,importo_finale numeric,importo_preventivato numeric);
 create table public.scadenze(id uuid primary key default gen_random_uuid(),company_id uuid not null,ticket_id uuid,order_id uuid,contact_id uuid,tipo text,direction text,description text,amount numeric,due_date date,status text,notes text);
 create table public.documenti_fiscali(id uuid primary key default gen_random_uuid(),company_id uuid not null,deleted_at timestamptz);
 grant select,insert on public.documenti_fiscali to authenticated;
 alter table public.documenti_fiscali enable row level security;
 create policy doc_tenant on public.documenti_fiscali to authenticated using (company_id = nullif(current_setting('test.company',true),'')::uuid) with check (company_id = nullif(current_setting('test.company',true),'')::uuid);
 create function public.documento_crea(p_company_id uuid,p_dati jsonb) returns jsonb language plpgsql security invoker as $$ declare v_id uuid; begin insert into public.documenti_fiscali(company_id) values(p_company_id) returning id into v_id; return jsonb_build_object('id',v_id,'riutilizzata',coalesce((p_dati->>'test_riuso')::boolean,false)); end $$;
 grant select,update on public.tickets to authenticated; grant select,insert on public.scadenze to authenticated;
 alter table public.tickets enable row level security; alter table public.scadenze enable row level security;
 create policy tickets_tenant on public.tickets to authenticated using (company_id = nullif(current_setting('test.company',true),'')::uuid) with check (company_id = nullif(current_setting('test.company',true),'')::uuid);
 create policy scadenze_tenant on public.scadenze to authenticated using (company_id = nullif(current_setting('test.company',true),'')::uuid) with check (company_id = nullif(current_setting('test.company',true),'')::uuid);`);
 await db.exec(readFileSync('supabase/migrations/20290724103200_assistenza_scadenza_atomica.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290724103200_assistenza_scadenza_atomica.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290724103500_assistenza_incasso_atomico.sql','utf8'));
},60000);
beforeEach(async () => {
 await db.exec(`reset role; truncate public.scadenze,public.tickets,public.documenti_fiscali; insert into public.tickets(id,company_id,subject,status,a_pagamento,importo_finale) values ('${id(1)}','${id(10)}','Assistenza demo','in_lavorazione',true,100),('${id(2)}','${id(10)}','Manutenzione demo','risolto',true,100),('${id(3)}','${id(11)}','Altra azienda','aperto',true,100); select set_config('test.company','${id(10)}',false),set_config('test.user','${id(20)}',false); set role authenticated;`);
});
afterAll(async () => { await db?.close(); });
const crea = (ticket: string, amount = 100) => db.query<{ id: string }>('select public.assistenza_crea_scadenza($1,$2) as id',[ticket, amount]);
it('assistenza e manutenzione creano ciascuna una sola scadenza e il retry non duplica', async () => {
 for (const ticket of [id(1),id(2)]) { const first = (await crea(ticket)).rows[0].id; expect((await crea(ticket)).rows[0].id).toBe(first); }
 expect((await db.query('select count(*)::int as n from public.scadenze')).rows).toEqual([{ n: 2 }]);
 expect((await db.query('select status from public.tickets where id=$1',[id(2)])).rows).toEqual([{status:'risolto'}]);
});
it('blocca importo cambiato e fattura collegata senza creare altri movimenti', async () => {
 await crea(id(1)); await expect(crea(id(1),120)).rejects.toThrow('Salva prima');
 await db.exec(`reset role; insert into public.documenti_fiscali(id,company_id) values ('${id(30)}','${id(10)}'); update public.tickets set documento_fiscale_id='${id(30)}' where id='${id(2)}'; set role authenticated;`);
 await expect(crea(id(2))).rejects.toThrow('fattura');
 expect((await db.query('select count(*)::int as n from public.scadenze')).rows).toEqual([{n:1}]);
});
it('recupera una scadenza precedente e rifiuta più scadenze ambigue', async () => {
 await db.exec(`reset role; insert into public.scadenze(company_id,ticket_id,amount,notes) values('${id(10)}','${id(1)}',100,'Generata dalla scheda assistenza'),('${id(10)}','${id(2)}',100,'Generata dalla scheda assistenza'),('${id(10)}','${id(2)}',100,'Generata dalla scheda assistenza'); set role authenticated;`);
 const s=(await crea(id(1))).rows[0].id; expect((await db.query('select scadenza_id from public.tickets where id=$1',[id(1)])).rows).toEqual([{scadenza_id:s}]);
 await expect(crea(id(2))).rejects.toThrow('più scadenze');
});
it('non accede a un intervento di un’altra azienda né a importi non validi', async () => {
 await expect(crea(id(3))).rejects.toThrow('non disponibile'); await expect(crea(id(1),0)).rejects.toThrow('importo');
 expect((await db.query('select count(*)::int as n from public.scadenze')).rows).toEqual([{n:0}]);
});
it('crea e collega una sola fattura per assistenza e manutenzione anche dopo un retry', async () => {
 for (const ticket of [id(1),id(2)]) {
   const prima = (await db.query<{ result: { id: string } }>("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\",\"righe\":[{}]}'::jsonb) as result", [ticket])).rows[0].result;
   const dopo = (await db.query<{ result: { id: string; riutilizzata: boolean } }>("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\",\"righe\":[{}]}'::jsonb) as result", [ticket])).rows[0].result;
   expect(dopo).toEqual({ id: prima.id, riutilizzata: true });
 }
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{ n: 2 }]);
});
it('non crea fattura se esiste una scadenza manuale o se il ticket appartiene ad altra azienda', async () => {
 await crea(id(1));
 await expect(db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\"}'::jsonb)",[id(1)])).rejects.toThrow('scadenza manuale');
 await expect(db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\"}'::jsonb)",[id(3)])).rejects.toThrow('non disponibile');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{ n: 0 }]);
});
it('segna manualmente una volta e impedisce fattura o scadenza successive', async () => {
 for (const ticket of [id(1), id(2)]) {
   await db.query('select public.assistenza_segna_incassato($1,$2)', [ticket,100]);
   await db.query('select public.assistenza_segna_incassato($1,$2)', [ticket,100]);
   await expect(crea(ticket)).rejects.toThrow('non ancora incassati');
   await expect(db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\"}'::jsonb)",[ticket])).rejects.toThrow('già segnato');
 }
 expect((await db.query('select count(*)::int as n from public.scadenze')).rows).toEqual([{n:0}]);
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('rifiuta incasso manuale per ticket non accessibile, importo cambiato o fattura/scadenza', async () => {
 await expect(db.query('select public.assistenza_segna_incassato($1,$2)',[id(3),100])).rejects.toThrow('non disponibile');
 await expect(db.query('select public.assistenza_segna_incassato($1,$2)',[id(1),101])).rejects.toThrow('Salva prima');
 await crea(id(1));
 await expect(db.query('select public.assistenza_segna_incassato($1,$2)',[id(1),100])).rejects.toThrow('fattura o sulla scadenza');
});
it('non accetta una fattura senza righe che potrebbe riutilizzare una bozza non correlata', async () => {
 await expect(db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\"}'::jsonb)",[id(1)])).rejects.toThrow('almeno una prestazione');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('non collega una bozza riutilizzata dal servizio documentale', async () => {
 await expect(db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\",\"righe\":[{}],\"test_riuso\":true}'::jsonb)",[id(1)])).rejects.toThrow('esiste già');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('impedisce il collegamento diretto a una fattura di un’altra azienda', async () => {
 await db.exec(`reset role; insert into public.documenti_fiscali(id,company_id) values ('${id(30)}','${id(11)}'),('${id(31)}','${id(10)}'); set role authenticated;`);
 await expect(db.query('update public.tickets set documento_fiscale_id=$1 where id=$2',[id(30),id(1)])).rejects.toThrow('non è disponibile per questa azienda');
 await db.query('update public.tickets set documento_fiscale_id=$1 where id=$2',[id(31),id(1)]);
 expect((await db.query('select documento_fiscale_id from public.tickets where id=$1',[id(1)])).rows).toEqual([{documento_fiscale_id:id(31)}]);
});
it('non lascia alterare il corrispettivo dopo la creazione della scadenza', async () => {
 await crea(id(1));
 await expect(db.query('update public.tickets set importo_finale=200 where id=$1',[id(1)])).rejects.toThrow('riconcilia prima');
 expect((await db.query('select amount from public.scadenze where ticket_id=$1',[id(1)])).rows).toEqual([{amount:'100.00'}]);
});
it('protegge il corrispettivo fatturato o incassato lasciando modificare gli altri dati', async () => {
 await db.query("select public.assistenza_crea_fattura($1,'{\"tipo\":\"fattura\",\"righe\":[{}]}'::jsonb)",[id(1)]);
 await db.query('select public.assistenza_segna_incassato($1,$2)',[id(2),100]);
 for (const ticket of [id(1),id(2)]) {
  await expect(db.query('update public.tickets set a_pagamento=false where id=$1',[ticket])).rejects.toThrow('riconcilia prima');
  await db.query("update public.tickets set subject='Aggiornato' where id=$1",[ticket]);
 }
});
