import { readFileSync } from "node:fs";
import { PGlite } from "../../work/registro-demo/node_modules/@electric-sql/pglite/dist/index.js";
import { paginationFixtureSql } from "../../scripts/operations-os360/pagination-fixture.mjs";
import { COMPANY, ACTOR, uuid } from "../operations-os360-local/fixture.mjs";

const migration = (name) =>
  readFileSync("supabase/migrations/" + name + ".sql", "utf8");
export async function database() {
  const db = new PGlite();
  const base = migration("20280928110000_registro_azioni_utenti_tutta_app");
  const extra = migration("20281106110000_registro_azioni_commessa").split(
    "DO $$",
  )[0];
  await db.exec(`begin;
    ${paginationFixtureSql(0)}
    create type app_role as enum('super_admin');
    create function has_role(uuid,app_role) returns boolean language sql as $$select false$$;
    create function has_permission(uuid,text) returns boolean language sql as $$select false$$;
    create function get_user_company_id(uuid) returns uuid language sql as $$select public.get_effective_company_id()$$;
    create table quotes(id uuid primary key default gen_random_uuid(), company_id uuid, title text,status text);
    create table campo_rapportini(like quotes including defaults);
    create table purchase_orders(like quotes including defaults);
    create table invoices(like quotes including defaults);
    create table tickets(like quotes including defaults);
    create table hr_cedolini(like quotes including defaults);
    alter table tasks alter column id set default gen_random_uuid();
    ${base}
    alter table user_action_log add column volte int not null default 1;
    ${extra}
    grant select on user_action_log to authenticated;
    grant insert,update on tasks to authenticated;
    create policy tasks_create on tasks for insert to authenticated with check(company_id=get_effective_company_id() and created_by=auth.uid());
    create policy tasks_update on tasks for update to authenticated using(company_id=get_effective_company_id() and assigned_to=auth.uid());
    create table os360_local_activity(company_id uuid,actor_id uuid,task_id uuid,payload jsonb);
    grant insert on os360_local_activity to authenticated;
    ${migration("20290824100000_attivita_elenco_pagina")}

    update profiles set first_name='Collaudo',last_name='Locale' where id='${ACTOR}';
    insert into profiles values ('${uuid(1)}','${COMPANY}','Giulia','Riva'), ('${uuid(2)}','${COMPANY}','Luca','Serra'), ('${uuid(3)}','${COMPANY}','Paolo','Conti');
    create table companies(id uuid primary key);
    insert into companies values ('${COMPANY}');
    ${migration("20291213150000_progetti_interni")}
    alter table profiles add column is_blocked boolean default false, add column deleted_at timestamptz, add column email text;
    create table user_roles(user_id uuid,role text);
    insert into user_roles select id,case when id='${ACTOR}' then 'company_admin' else 'company_staff' end from profiles;
    create table notifications(id uuid default gen_random_uuid(),created_at timestamptz default now(),is_read boolean default false,is_dismissed boolean default false,company_id uuid,user_id uuid,type text,title text,body text,action_url text);
    ${migration("20291213120000_attivita_registro_giorno").split("select cron.schedule")[0]}
    set local timezone='Europe/Rome';
    select set_config('test.user','${uuid(1)}',true);
    insert into quotes(company_id,title,status) values ('${COMPANY}','Facciata condominio Le Betulle · PRE-104','bozza');
    update quotes set status='inviato';
    insert into tasks(company_id,title,status,priority,category,assigned_to,created_by) values ('${COMPANY}','Confermare le misure con il cliente','da_fare','alta','generale','${ACTOR}','${uuid(1)}');
    select set_config('test.user','${uuid(2)}',true);
    insert into campo_rapportini(company_id,title) values ('${COMPANY}','Via Roma 18 · posa dei serramenti');
    insert into purchase_orders(company_id,title) values ('${COMPANY}','ODA-72 · Profili in alluminio');
    insert into tickets(company_id,title) values ('${COMPANY}','Sostituzione guarnizione · interno 3');
    select set_config('test.user','${uuid(3)}',true);
    insert into invoices(company_id,title) values ('${COMPANY}','Acconto lavori · F-218');
    insert into tasks(company_id,title,status,priority,category,assigned_to,created_by) values ('${COMPANY}','Verificare il DDT di consegna','da_fare','normale','generale','${ACTOR}','${uuid(3)}');
    select set_config('test.user','${uuid(1)}',true);
    insert into quotes(company_id,title) values ('${COMPANY}','Copertura via Manzoni · PRE-103');
    insert into tickets(company_id,title) values ('${COMPANY}','Sopralluogo presso Villa Sole');
    update user_action_log set created_at=case when id<=8 then now()-least(interval '20 minutes',(localtime-time '00:00')/9)*(9-id) else current_date-1+time '09:00'+(id-9)*interval '1 hour' end;
    commit;`);
  await db.exec(`
    create table task_comments(id uuid default gen_random_uuid(),task_id uuid,user_id uuid,content text);
    create table task_attachments(id uuid,task_id uuid);
    create table task_checklist_items(id uuid,task_id uuid);
    create table ddt_ricezione(like quotes including defaults);
    alter table quotes add column quote_number text generated always as (title) stored,add column created_at timestamptz default now();
    alter table tickets add column subject text generated always as (title) stored,add column created_at timestamptz default now();
    alter table purchase_orders add column oda_number text generated always as (title) stored,add column created_at timestamptz default now();
    alter table invoices add column invoice_number text generated always as (title) stored,add column created_at timestamptz default now();
    alter table ddt_ricezione add column numero_ddt text generated always as (title) stored,add column created_at timestamptz default now();
    alter table campo_rapportini add column descrizione_lavori text generated always as (title) stored,add column order_id uuid,add column created_at timestamptz default now();
    grant select on quotes,tickets,purchase_orders,invoices,ddt_ricezione,campo_rapportini to authenticated;
    ${migration("20291213180000_attivita_coordinamento")}
 create table task_dependencies(task_id uuid,depends_on_id uuid);
 grant select on task_dependencies to authenticated;
 alter table task_comments add primary key(id);
 create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 ${migration("20291213200000_attivita_pianificazione")}
  `);
  return db;
}

export async function readDay(db, args, admin = true) {
  return db.transaction(async (tx) => {
    await tx.exec(
      `set local role authenticated;set local test.company='${COMPANY}';set local test.admin='${admin ? "yes" : "no"}';select set_config('test.user','${ACTOR}',true)`,
    );
    return (
      await tx.query(
        "select public.attivita_registro_giorno($1,$2,$3,$4,$5,$6) as result",
        args,
      )
    ).rows[0].result;
  });
}
