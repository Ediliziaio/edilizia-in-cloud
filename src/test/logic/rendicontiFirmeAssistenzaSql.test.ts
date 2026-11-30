import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
let db: PGlite;
beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 await db.exec(`create role authenticated; create role anon; create schema auth; create schema storage;
 create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 create function public.get_my_company_id() returns uuid language sql as $$ select nullif(current_setting('test.company',true),'')::uuid $$;
 create function public.has_permission(uuid,text) returns boolean language sql as $$ select current_setting('test.permission',true)='yes' $$;
 create function public.utente_bloccato() returns boolean language sql as $$ select false $$;
 create function public.utente_sola_lettura(uuid) returns boolean language sql as $$ select current_setting('test.readonly',true)='yes' $$;
 create table public.companies(id uuid primary key);
 create table public.tickets(id uuid primary key,company_id uuid,order_id uuid);
 create table public.rapportini_intervento(id uuid primary key,company_id uuid,ticket_id uuid);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
 grant usage on schema auth,storage to authenticated;
 grant select on public.tickets,public.rapportini_intervento to authenticated;
 grant select,insert on storage.objects to authenticated;
 alter table storage.objects enable row level security;
 insert into public.companies values('${id(10)}'),('${id(11)}');
 insert into public.tickets values('${id(1)}','${id(10)}',null),('${id(2)}','${id(11)}',null);
 insert into public.rapportini_intervento values('${id(3)}','${id(10)}','${id(1)}'),('${id(4)}','${id(11)}','${id(2)}');
 insert into storage.objects(bucket_id,name) values('firme-tecnici','${id(1)}-${id(3)}.png'),('firme-tecnici','${id(2)}-${id(4)}.png');`);
 for (const file of ['20290724103000_rendiconti_assistenza_e_permessi_rapportini.sql','20290724103100_limita_accesso_firme_assistenza.sql']) {
  const sql = readFileSync(`supabase/migrations/${file}`,'utf8'); await db.exec(sql); await db.exec(sql);
 }
},60000);
beforeEach(async () => { await db.exec(`reset role; truncate public.rendiconti_assistenza; select set_config('test.user','${id(20)}',false),set_config('test.company','${id(10)}',false),set_config('test.permission','yes',false),set_config('test.readonly','no',false); set role authenticated;`); });
afterAll(async () => { await db?.close(); });
it('salva e rilegge una bozza della propria azienda, negando un ticket esterno', async () => {
 await db.query('insert into public.rendiconti_assistenza(company_id,ticket_id,righe) values ($1,$2,$3)',[id(10),id(1),'[]']);
 expect((await db.query('select ticket_id from public.rendiconti_assistenza')).rows).toEqual([{ticket_id:id(1)}]);
 await expect(db.query('insert into public.rendiconti_assistenza(company_id,ticket_id,righe) values ($1,$2,$3)',[id(10),id(2),'[]'])).rejects.toThrow();
});
it('rende visibili solo le firme dei rapportini della propria azienda', async () => {
 expect((await db.query('select name from storage.objects')).rows).toEqual([{name:`${id(1)}-${id(3)}.png`}]);
 await expect(db.query('insert into storage.objects(bucket_id,name) values ($1,$2)',['firme-tecnici',`${id(2)}-${id(4)}-nuova.png`])).rejects.toThrow();
});
it('nega rendiconti e firme senza i permessi', async () => {
 await db.exec("select set_config('test.permission','no',false)");
 expect((await db.query('select name from storage.objects')).rows).toEqual([]);
 await expect(db.query('insert into public.rendiconti_assistenza(company_id,ticket_id) values ($1,$2)',[id(10),id(1)])).rejects.toThrow();
});
it('in sola lettura permette la consultazione ma blocca le modifiche', async () => {
 await db.query('insert into public.rendiconti_assistenza(company_id,ticket_id) values ($1,$2)',[id(10),id(1)]);
 await db.exec("select set_config('test.readonly','yes',false)");
 expect((await db.query('select ticket_id from public.rendiconti_assistenza')).rows).toEqual([{ticket_id:id(1)}]);
 expect((await db.query("update public.rendiconti_assistenza set note='cambiata' returning id")).rows).toEqual([]);
 await expect(db.query('insert into storage.objects(bucket_id,name) values ($1,$2)',['firme-tecnici',`${id(1)}-${id(3)}-nuova.png`])).rejects.toThrow();
});
