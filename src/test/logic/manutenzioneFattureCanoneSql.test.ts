import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
let db: PGlite;
beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 create function public.get_my_company_id() returns uuid language sql as $$ select nullif(current_setting('test.company',true),'')::uuid $$;
 create function public.has_permission(uuid,text) returns boolean language sql as $$ select current_setting('test.permission',true)='yes' $$;
 create function public.puo_gestire_documento_fiscale(uuid,text) returns boolean language sql as $$ select current_setting('test.gestione',true)='yes' $$;
 create function public.utente_sola_lettura(uuid) returns boolean language sql as $$ select current_setting('test.readonly',true)='yes' $$;
 create function public.utente_bloccato() returns boolean language sql as $$ select false $$;
 create table public.companies(id uuid primary key);
 create table public.contratti_manutenzione(id uuid primary key,company_id uuid,data_inizio date);
 create table public.documenti_fiscali(id uuid primary key default gen_random_uuid(),company_id uuid,deleted_at timestamptz);
 grant usage on schema auth to authenticated; grant execute on all functions in schema auth, public to authenticated;
 grant select,update on public.contratti_manutenzione to authenticated; grant select,insert on public.documenti_fiscali to authenticated;
 alter table public.contratti_manutenzione enable row level security; alter table public.documenti_fiscali enable row level security;
 create policy contract_tenant on public.contratti_manutenzione to authenticated using (company_id=public.get_my_company_id()) with check(company_id=public.get_my_company_id());
 create policy doc_tenant on public.documenti_fiscali to authenticated using (company_id=public.get_my_company_id()) with check(company_id=public.get_my_company_id());
 create function public.documento_crea(p_company_id uuid,p_dati jsonb) returns jsonb language plpgsql security invoker as $$ declare v_id uuid; begin insert into public.documenti_fiscali(company_id) values(p_company_id) returning id into v_id; return jsonb_build_object('id',v_id,'riutilizzata',coalesce((p_dati->>'test_riuso')::boolean,false)); end $$;
 insert into public.companies values('${id(10)}'),('${id(11)}'); insert into public.contratti_manutenzione values('${id(1)}','${id(10)}','2026-01-01'),('${id(2)}','${id(11)}','2026-01-01');`);
 await db.exec(readFileSync('supabase/migrations/20290724103400_manutenzione_fatture_canone.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290724103400_manutenzione_fatture_canone.sql','utf8'));
},60000);
beforeEach(async () => { await db.exec(`reset role; truncate public.manutenzione_fatture_canone,public.documenti_fiscali; select set_config('test.company','${id(10)}',false),set_config('test.user','${id(20)}',false),set_config('test.permission','yes',false),set_config('test.gestione','yes',false),set_config('test.readonly','no',false); set role authenticated;`); });
afterAll(async () => { await db?.close(); });
const crea = (contratto=id(1),dal='2026-01-01',al='2026-06-30') => db.query<{ doc: { id: string; riutilizzata?: boolean } }>("select public.manutenzione_crea_fattura_canone($1,$2,$3,'{\"tipo\":\"fattura\",\"righe\":[{}]}'::jsonb) as doc",[contratto,dal,al]);
it('crea una fattura per periodo e la riusa dopo un retry', async () => {
 const prima=(await crea()).rows[0].doc; const seconda=(await crea()).rows[0].doc;
 expect(seconda).toEqual({id:prima.id,riutilizzata:true});
 await crea(id(1),'2026-07-01','2026-12-31');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:2}]);
 expect((await db.query('select count(*)::int as n from public.manutenzione_fatture_canone')).rows).toEqual([{n:2}]);
});
it('blocca periodi sovrapposti e precedenti al contratto', async () => {
 await crea();
 await expect(crea(id(1),'2026-06-01','2026-08-01')).rejects.toThrow('sovrappone');
 await expect(crea(id(1),'2025-12-01','2025-12-31')).rejects.toThrow('inizio');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:1}]);
});
it('nega aziende diverse e sola lettura senza creare documenti', async () => {
 await expect(crea(id(2))).rejects.toThrow('non disponibile');
 await db.exec("select set_config('test.readonly','yes',false)");
 await expect(crea()).rejects.toThrow('non disponibile');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('non ricrea un documento collegato ma eliminato', async () => {
 const prima=(await crea()).rows[0].doc;
 await db.exec('reset role'); await db.query('update public.documenti_fiscali set deleted_at=now() where id=$1',[prima.id]); await db.exec('set role authenticated');
 await expect(crea()).rejects.toThrow('non è disponibile');
});
it('nega la creazione senza permesso fatturazione', async () => {
 await db.exec("select set_config('test.permission','no',false)");
 await expect(crea()).rejects.toThrow('non disponibile');
 await db.exec('reset role');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('nega la creazione a chi può solo vedere le fatture', async () => {
 await db.exec("select set_config('test.gestione','no',false)");
 await expect(crea()).rejects.toThrow('non disponibile');
 await db.exec('reset role');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
it('non collega una bozza riutilizzata per un altro contratto', async () => {
 await expect(db.query("select public.manutenzione_crea_fattura_canone($1,$2,$3,'{\"tipo\":\"fattura\",\"righe\":[{}],\"test_riuso\":true}'::jsonb)",[id(1),'2026-01-01','2026-06-30'])).rejects.toThrow('bozza non collegata');
 expect((await db.query('select count(*)::int as n from public.documenti_fiscali')).rows).toEqual([{n:0}]);
});
