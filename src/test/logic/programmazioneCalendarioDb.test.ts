import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, it, expect } from "vitest";
const db = new PGlite();
const patch = readFileSync("supabase/migrations-pending/20291213133000_programmazione_calendario.sql","utf8");
const company = "a0000000-0000-4000-a000-000000000001";
const load = async (personal = false, legacy = false) => (await db.query<{r: {numeroPersone:number,interventi:{orderId:string}[]}[]}>(
  "select public." + (legacy ? "programmazione_riepilogo" : "programmazione_calendario") +
  "($1,'2026-12-01','2026-12-31'" + (legacy ? "" : ",$2") + ") r", legacy ? [company] : [company,personal])).rows[0].r;
beforeAll(async()=>{
  for (const path of [
    "src/test/fixtures/programmazioneIncarichi.sql",
    "supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql",
    "src/test/fixtures/programmazioneIncarichiSeed.sql",
    "supabase/migrations/20290613160000_programmazione_riepilogo.sql",
    "supabase/migrations-pending/20291213133000_programmazione_calendario.sql",
    "supabase/migrations-pending/20291213133000_programmazione_calendario.sql", // ripetibile dopo un rilascio interrotto
  ]) await db.exec(readFileSync(path,"utf8"));
  await db.exec(`
grant usage on schema auth to authenticated;
create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql stable as $$
  select coalesce(current_setting('test.restricted',true),'false')='true' $$;
create function private.commercial_rpc_assert_legacy(uuid,uuid[]) returns void language plpgsql stable as $$
  begin if private.commercial_rpc_restricted($1,$2) then raise insufficient_privilege; end if; end $$;
create or replace function public.has_permission_for_company(u uuid,p text,c uuid)returns boolean language sql stable as $$
 select u is not null and c=public.get_effective_company_id() and p is distinct from current_setting('test.deny',true)
$$;
alter table orders add column capomastro_user_id uuid;
create table surveys(id uuid,company_id uuid,order_id uuid,technician_id uuid,deleted_at timestamptz);
create table tickets(id uuid,company_id uuid,order_id uuid,assigned_to uuid);
create function public.check_staff_visibility(uuid,uuid) returns boolean language sql as $$select true$$;

alter table programmazione_giornate add column stato text default 'bozza',add column modificata_dopo boolean default false,add column completa boolean default true;
alter table programmazione_interventi add column company_id uuid default public.get_effective_company_id(),add column fonte_id uuid,add column tipo text default 'commessa',add column titolo text,add column indirizzo text,add column inizio time,add column fine time,add column momento text,add column capo_hr_profilo_id uuid,add column posizione int;
create table programmazione_persone(company_id uuid default public.get_effective_company_id(),intervento_id uuid,hr_profilo_id uuid,posizione int);
create table programmazione_esterni(company_id uuid default public.get_effective_company_id(),intervento_id uuid,external_team_id uuid);
create table programmazione_mezzi(company_id uuid default public.get_effective_company_id(),intervento_id uuid,mezzo_id uuid);
create table mezzi(company_id uuid,id uuid,nome text);
insert into programmazione_giornate(id,company_id,giorno) values(gen_random_uuid(),public.get_effective_company_id(),'2026-12-14');
update orders set assigned_to=case when id::text like '%8' then auth.uid() else gen_random_uuid() end;
insert into programmazione_interventi(id,order_id,giornata_id,titolo,inizio,fine) select gen_random_uuid(),o.id,g.id,o.order_code,'08:00','12:00' from orders o join programmazione_giornate g on g.company_id=o.company_id;

insert into programmazione_persone(intervento_id,hr_profilo_id,posizione)
select i.id,h.id,1 from programmazione_interventi i cross join hr_profili h where h.company_id=i.company_id;
update hr_profili set nome='Mario',cognome='Rossi';
grant usage on schema private to authenticated;
set role authenticated;
`);
},30000);
afterAll(()=>db.close());
it("separa personale, squadra e omonimi anche su più cantieri",async()=>{
  expect((await load(true))[0].interventi).toHaveLength(1);
  const [g] = await load();
  expect(g.interventi).toHaveLength(2);
  expect(g.numeroPersone).toBe(2);
});
it("applica i vincoli anche al vecchio calendario e dopo archiviazione",async()=>{
  await db.exec("begin;set local test.own='true'");
  try {
    expect((await load())[0].interventi).toHaveLength(1);
    expect((await load(false,true))[0].interventi).toHaveLength(1);
    await db.exec("reset role;update orders set deleted_at=now() where assigned_to=auth.uid();set role authenticated");
    expect(await load()).toEqual([]);
  } finally {await db.exec("rollback")}
});
it("nega azienda diversa, utente bloccato e intervalli fuori limite",async()=>{
  await expect(db.query("select public.programmazione_calendario(gen_random_uuid(),current_date,current_date,true)")).rejects.toMatchObject({code:"42501"});
  await expect(db.query("select public.programmazione_calendario($1,current_date,current_date+63,true)",[company])).rejects.toMatchObject({code:"22023"});
  await db.exec("set test.blocked='true'");
  try {await expect(load()).rejects.toMatchObject({code:"42501"})} finally {await db.exec("set test.blocked='false'")}
});

it("il server limita la squadra anche se richiesta dal client e nega il calendario senza permesso",async()=>{
  await db.exec("set test.deny='can_view_all_team_calendar'");
  try {
    expect((await load(false))[0].interventi).toHaveLength(1);
    expect((await load(false,true))[0].interventi).toHaveLength(1);
    await db.exec("set test.deny='can_view_calendar'");
    await expect(load()).rejects.toMatchObject({code:"42501"});
  } finally {await db.exec("reset test.deny")}
});

it("mantiene le commissioni di squadra, esclude fonti assenti e rispetta gli incarichi di campo",async()=>{
  await db.exec(`begin;reset role;
    insert into order_campo_assignments(company_id,user_id,order_id)
      select company_id,auth.uid(),id from orders where company_id=get_effective_company_id() and assigned_to<>auth.uid();
    insert into programmazione_interventi(id,giornata_id,tipo,titolo)
      select gen_random_uuid(),id,'commissione','Magazzino' from programmazione_giornate;
    insert into programmazione_interventi(id,giornata_id,tipo,titolo,fonte_id)
      select gen_random_uuid(),id,'sopralluogo','Non valido',gen_random_uuid() from programmazione_giornate;
    set role authenticated;`);
  try {
    expect((await load(true))[0].interventi).toHaveLength(2);
    expect((await load())[0].interventi).toHaveLength(3);
    await db.exec(`set local test.commercial_hidden='["a0000000-0000-4000-a000-000000000008"]'`);
    expect((await load(true))[0].interventi).toHaveLength(1);
  } finally {await db.exec("rollback")}
});

it("mantiene il dispatcher esistente e la lettura RLS anche sul vecchio URL",async()=>{
  await db.exec(`begin;reset role;
    create function private.commercial_raw_rpc_123(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language sql security definer as $$select null::jsonb$$;
    revoke all on function private.commercial_raw_rpc_123(uuid,date,date) from public,anon,authenticated;
    create function private.commercial_rls_rpc_123(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language sql security invoker as $$select null::jsonb$$;
    create function public.commercial_guard_rpc_123(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language sql security definer as $$select private.commercial_raw_rpc_123($1,$2,$3)$$;
    create or replace function public.programmazione_riepilogo(p_company_id uuid,p_dal date,p_al date)
      returns jsonb language plpgsql security invoker as $$
      begin
        if private.commercial_rpc_restricted($1,array[$1]) then return private.commercial_rls_rpc_123($1,$2,$3);end if;
        return public.commercial_guard_rpc_123($1,$2,$3);
      end$$;
    grant select on all tables in schema public to authenticated;
    alter table programmazione_interventi enable row level security;
    create policy solo_un_cantiere on programmazione_interventi for select to authenticated using (order_id::text like '%8');
  `);
  try {
    await db.exec(patch);
    await db.exec(patch);
    await db.exec("set role authenticated");
    expect((await load(false,true))[0].interventi).toHaveLength(2);
    await db.exec("set local test.restricted='true'");
    expect((await load(false,true))[0].interventi).toHaveLength(1);
    expect((await load())[0].interventi).toHaveLength(1);
    const dispatcher = await db.query<{ok:boolean}>("select position('commercial_guard_rpc_123' in prosrc)>0 ok from pg_proc where oid='public.programmazione_riepilogo(uuid,date,date)'::regprocedure");
    expect(dispatcher.rows[0].ok).toBe(true);
    await expect(db.query("select private.programmazione_calendario_ufficio($1,current_date,current_date,false)",[company])).rejects.toMatchObject({code:"42501"});
  } finally {await db.exec("rollback")}
});
