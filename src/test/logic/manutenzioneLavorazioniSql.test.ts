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
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$ select current_setting('test.readonly',true)='yes' $$;
    create function public.utente_bloccato() returns boolean language sql as $$ select false $$;
    create table public.companies(id uuid primary key);
    create table public.profiles(id uuid primary key);
    create table public.external_teams(id uuid primary key, company_id uuid);
    create table public.staff_permissions(user_id uuid,company_id uuid);
    create table public.impianti_cliente(id uuid primary key,company_id uuid);
    grant usage on schema auth to authenticated; grant execute on all functions in schema auth,public to authenticated;
    grant select on public.impianti_cliente,public.staff_permissions,public.external_teams to authenticated;
    insert into public.companies values('${id(10)}'),('${id(11)}');
    insert into public.profiles values('${id(20)}'),('${id(21)}');
    insert into public.staff_permissions values('${id(20)}','${id(10)}'),('${id(21)}','${id(11)}');
    insert into public.impianti_cliente values('${id(1)}','${id(10)}'),('${id(2)}','${id(11)}'),('${id(3)}','${id(10)}');`);
  await db.exec(readFileSync('supabase/migrations/20290724103300_manutenzione_lavorazioni.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20290724103300_manutenzione_lavorazioni.sql', 'utf8'));
}, 60000);
beforeEach(async () => {
  await db.exec(`reset role; truncate public.manutenzione_lavorazioni; select set_config('test.user','${id(20)}',false),set_config('test.company','${id(10)}',false),set_config('test.permission','yes',false),set_config('test.readonly','no',false); set role authenticated;`);
});
afterAll(async () => { await db?.close(); });
it('registra fasi e sottofasi assegnate senza perdere i dati alla riapertura', async () => {
  await db.query('insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,nome,assigned_to) values ($1,$2,$3,$4,$5)',[id(30),id(10),id(1),'Controllo',id(20)]);
  await db.query('insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,parent_id,nome) values ($1,$2,$3,$4,$5)',[id(31),id(10),id(1),id(30),'Verifica']);
  await db.query("update public.manutenzione_lavorazioni set stato='completata', versione=versione+1 where id=$1 and versione=1",[id(31)]);
  expect((await db.query('select nome,stato,versione from public.manutenzione_lavorazioni order by nome')).rows).toEqual([{nome:'Controllo',stato:'da_fare',versione:1},{nome:'Verifica',stato:'completata',versione:2}]);
});
it('impedisce impianti e assegnatari di aziende diverse', async () => {
  await expect(db.query('insert into public.manutenzione_lavorazioni(company_id,impianto_id,nome) values ($1,$2,$3)',[id(10),id(2),'Errata'])).rejects.toThrow();
  await expect(db.query('insert into public.manutenzione_lavorazioni(company_id,impianto_id,nome,assigned_to) values ($1,$2,$3,$4)',[id(10),id(1),'Errata',id(21)])).rejects.toThrow();
  expect((await db.query('select count(*)::int as n from public.manutenzione_lavorazioni')).rows).toEqual([{n:0}]);
});
it('consente la lettura ma blocca la scrittura in sola lettura', async () => {
  await db.query('insert into public.manutenzione_lavorazioni(company_id,impianto_id,nome) values ($1,$2,$3)',[id(10),id(1),'Controllo']);
  await db.exec("select set_config('test.readonly','yes',false)");
  expect((await db.query('select count(*)::int as n from public.manutenzione_lavorazioni')).rows).toEqual([{n:1}]);
  await expect(db.query('insert into public.manutenzione_lavorazioni(company_id,impianto_id,nome) values ($1,$2,$3)',[id(10),id(1),'Altro'])).rejects.toThrow();
});
it('nasconde le fasi di altre aziende e non permette modifiche indirette', async () => {
  await db.exec(`reset role; insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,nome) values('${id(32)}','${id(11)}','${id(2)}','Fase riservata'); set role authenticated;`);
  expect((await db.query('select id from public.manutenzione_lavorazioni where id=$1',[id(32)])).rows).toEqual([]);
  expect((await db.query("update public.manutenzione_lavorazioni set nome='alterata' where id=$1 returning id",[id(32)])).rows).toEqual([]);
});
it('impedisce sottofasi annidate oltre il livello consentito', async () => {
  await db.query('insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,nome) values($1,$2,$3,$4)',[id(30),id(10),id(1),'Fase']);
  await db.query('insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,parent_id,nome) values($1,$2,$3,$4,$5)',[id(31),id(10),id(1),id(30),'Sottofase']);
  await expect(db.query('insert into public.manutenzione_lavorazioni(company_id,impianto_id,parent_id,nome) values($1,$2,$3,$4)',[id(10),id(1),id(31),'Livello errato'])).rejects.toThrow('fase principale');
});
it('non sposta una fase su un altro impianto della stessa azienda', async () => {
  await db.query('insert into public.manutenzione_lavorazioni(id,company_id,impianto_id,nome) values($1,$2,$3,$4)',[id(30),id(10),id(1),'Fase']);
  await expect(db.query('update public.manutenzione_lavorazioni set impianto_id=$1 where id=$2',[id(3),id(30)])).rejects.toThrow('non può essere spostata');
});
