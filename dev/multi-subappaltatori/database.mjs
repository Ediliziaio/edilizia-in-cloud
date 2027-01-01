import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export const id = n => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
export const company = id(1), otherCompany = id(2), order = id(10), voce = id(20), user = id(90);
/** La parte «affida_righe» della migrazione in attesa: le tabelle dei SAL qui sono ridotte, quelle si provano a parte. */
export async function conAffidaRighe(db) {
  const sql = await readFile(new URL('../../supabase/migrations-pending/20300214090000_affida_righe_e_origine_sal.sql', import.meta.url), 'utf8');
  await db.exec(sql.slice(0, sql.indexOf('-- ── SAL: da dove viene')) + 'commit;');
}
export async function database(dataDir) {
  const db = new PGlite(dataDir);
  if ((await db.query("select to_regclass('public.subappalto_affidamenti') as t")).rows[0].t) {
    // Aggiorna il codice della fixture conservando i dati della prova precedente.
    await db.exec(await readFile(new URL('./funzioni-precedenti.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    await db.query("select set_config('test.uid',$1,false)", [user]);
    return db;
  }
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table demo_permissions(user_id uuid, company_id uuid, permission text);
    create function public.has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql stable security definer as
      $$select exists(select 1 from public.demo_permissions where user_id=u and company_id=c and permission=p)$$;
    create function public.puo_vedere_costi(u uuid,c uuid) returns boolean language sql stable as $$select public.has_permission_for_company(u,'can_view_costs',c)$$;
    create function public.quantita_testo(q numeric) returns text language sql immutable as $$select q::text$$;
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table subappaltatori(id uuid primary key, company_id uuid, ragione_sociale text, is_active boolean default true);
    create table order_work_phase_voci(id uuid primary key, order_id uuid references orders, phase_id uuid, descrizione text, quantita numeric(14,3), unita text, importo numeric, costo_materiali numeric default 0);
    create table contratti_subappalto(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid references orders, subappaltatore_id uuid,
      stato text default 'bozza', firmato_il timestamptz, elenco_lavori jsonb default '[]', importo_contrattuale numeric default 0,
      numero_contratto text, descrizione_lavori text, oneri_sicurezza numeric default 0, modalita_pagamento text);
    create table subappaltatori_sicurezza(id uuid primary key, campo_subappaltatore_id uuid);
    create table subappalto_quadri_lavori(id uuid primary key default gen_random_uuid(), company_id uuid, contratto_id uuid, revisione int,
      voci jsonb, maturazione text, giorni_pagamento int, importo_lavori numeric, contratto_snapshot jsonb, motivo text, richiesta jsonb, created_by uuid);
    create table subappalto_misure(contratto_id uuid, voce_id uuid, stato text, quantita_riconosciuta numeric);
    create table sal_subappaltatori(contratto_id uuid, stato text, importo_lordo numeric, oneri_quota numeric);
    create table subappalto_varianti_contratto(company_id uuid, contratto_id uuid, importo_prima numeric, importo_dopo numeric, oneri_prima numeric, oneri_dopo numeric, motivo text, created_by uuid);
    create table subappalto_affidamenti(id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid references orders,
      voce_id uuid references order_work_phase_voci, subappaltatore_id uuid references subappaltatori, quantita numeric(14,3) not null check(quantita>0),
      prezzo_unitario numeric(12,4), origine_prezzo text, variante_id uuid, comprende text, stato text default 'bozza',
      contratto_id uuid references contratti_subappalto, aggiornato_il timestamptz default now());
    create function public.affidamento_prezzo_proposto(v uuid,s uuid) returns table(prezzo numeric,origine text,variante uuid)
      language sql as $$select 10::numeric,'listino_ditta'::text,null::uuid$$;
    create function public.subappalto_lavori_autorizza(c uuid) returns void language plpgsql as $$begin
      if not(public.has_permission_for_company(auth.uid(),'can_edit_orders',c) and public.puo_vedere_costi(auth.uid(),c)) then raise exception 'Non autorizzato' using errcode='42501';end if;end$$;
    insert into demo_permissions values('${user}','${company}','can_edit_orders'),('${user}','${company}','can_view_costs');
    insert into orders values('${order}','${company}',null),('${id(11)}','${otherCompany}',null);
    insert into subappaltatori(id,company_id,ragione_sociale) values
      ('${id(30)}','${company}','Rossi Ponteggi'),('${id(31)}','${company}','Noleggi Bianchi'),('${id(32)}','${company}','Verdi Montaggi'),('${id(33)}','${otherCompany}','Altra azienda');
    insert into order_work_phase_voci values('${voce}','${order}','${id(15)}','Ponteggi',300,'mq',18000,0),
      ('${id(21)}','${order}','${id(15)}','Recinzione',100,'m',2500,2),('${id(22)}','${id(11)}','${id(16)}','Ponteggi altra azienda',300,'mq',18000,0);
  `);
  await db.exec(await readFile(new URL('./funzioni-precedenti.sql', import.meta.url), 'utf8'));
  // Wrapper locali verso gli stessi corpi PostgreSQL: nessuna API remota.
  await db.exec(`
    create function public.affida_voci(p_order uuid,p_subappaltatore uuid,p_voci jsonb,p_comprende text default 'posa') returns jsonb
      language sql as $$select private.commercial_raw_rpc_1162835(p_order,p_subappaltatore,p_voci,p_comprende)$$;
    create function public.affidamento_modifica(p_id uuid,p_quantita numeric default null,p_prezzo numeric default null,p_comprende text default null,p_togli_prezzo boolean default false) returns void
      language sql as $$select private.commercial_raw_rpc_1162836(p_id,p_quantita,p_prezzo,p_comprende,p_togli_prezzo)$$;
    create trigger contratto_aggancia_affidamenti after insert or update of elenco_lavori on contratti_subappalto for each row execute function contratto_aggancia_affidamenti();
    grant usage on schema auth,private to authenticated;
    grant execute on all functions in schema auth,private,public to authenticated;
    grant select on all tables in schema public to authenticated;
    revoke all on all functions in schema private from public,anon;
    alter table subappalto_affidamenti enable row level security;
    create policy lettura on subappalto_affidamenti for select to authenticated using(public.puo_vedere_costi(auth.uid(),company_id));
  `);
  // La rimozione utilizza la funzione reale versionata.
  const base = await readFile(new URL('../../supabase/migrations/20290213210000_subappalto_affidamenti.sql', import.meta.url), 'utf8');
  await db.exec(base.slice(base.indexOf('create or replace function public.affidamento_togli'), base.indexOf('--', base.indexOf('grant execute on function public.affidamento_togli')) < 0 ? undefined : base.indexOf('--', base.indexOf('grant execute on function public.affidamento_togli'))));
  await db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await db.exec(`set test.uid='${user}'`);
  return db;
}
