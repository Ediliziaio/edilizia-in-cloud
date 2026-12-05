/** Canonical15/17 SQL and exact captured SELECT policies; invented domain
 * predicates/actors. Full-history fixture proves the real authorization chain. */
import{readFileSync}from'node:fs';
const read=p=>readFileSync(p,'utf8');
export const C22='10000000-0000-4000-a000-000000000001',U22='20000000-0000-4000-a000-000000000001';
export async function prepareScadenzeReadQa(a,{restrictedImportedViews=false}={}){
await a.exec(read('src/test/fixtures/incassi-importati/views-schema.sql'));
const views=JSON.parse(read('src/test/fixtures/incassi-importati/views-live-metadata.json'));
for(const v of views)await a.exec(`create view public.${v.signature} with(security_invoker=true)as ${v.definition};grant all on public.${v.signature} to authenticated,service_role;`);
if(restrictedImportedViews)for(const v of views)await a.exec(`revoke insert,update,delete on public.${v.signature} from authenticated,service_role`);
await a.exec(read('supabase/migrations/20290811150000_importate_incassi_proiezione_canonica.sql'));
const cols=JSON.parse(read('src/test/fixtures/incassi-importati/scadenze-live-metadata.json')).schema.metadata.columns;
await a.exec('create table public.scadenze('+cols.map(c=>`"${c.name}" ${c.type}`).join(',')+');alter table public.scadenze enable row level security;grant select on public.scadenze to authenticated,service_role;');
await a.exec(JSON.parse(read('src/test/fixtures/incassi-importati/scadenze-live-metadata.json')).function.definition);
await a.exec('revoke all on function public.scadenzario_fonti(uuid)from public,anon;grant execute on function public.scadenzario_fonti(uuid)to authenticated,service_role;');
await a.exec(read('supabase/migrations/20290811170000_scadenze_incassi_canonici.sql'));
await a.exec(`create schema auth;create type public.app_role as enum('company_admin','company_staff','super_admin','accountant');
create table private.qa_scadenze_actor(id uuid primary key,company_id uuid,flags jsonb,blocked boolean default false,external_client boolean default false,readonly boolean default true);
create table private.qa_scadenze_hidden(id uuid primary key);
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function public.get_my_company_id()returns uuid language sql stable security definer as $$select company_id from private.qa_scadenze_actor where id=auth.uid()$$;
create function public.utente_bloccato()returns boolean language sql stable security definer as $$select coalesce((select blocked from private.qa_scadenze_actor where id=auth.uid()),true)$$;
create function public.utente_e_cliente_esterno()returns boolean language sql stable security definer as $$select coalesce((select external_client from private.qa_scadenze_actor where id=auth.uid()),true)$$;
create function public.has_role(uuid,public.app_role)returns boolean language sql stable as $$select false$$;
create function public.e_amministratore_di(uuid)returns boolean language sql stable as $$select false$$;
create function public.user_can_read_accountant_company(uuid)returns boolean language sql stable as $$select false$$;
create function public.has_permission(uuid,text)returns boolean language sql stable security definer as $$select coalesce((select(flags->>$2)::boolean from private.qa_scadenze_actor where id=$1),false)$$;
create function public.aziende_con_uno_dei_permessi(text[])returns uuid[]language sql stable security definer as $$select coalesce(array_agg(company_id),array[]::uuid[])from private.qa_scadenze_actor a where a.id=auth.uid()and exists(select 1 from unnest($1)p where(a.flags->>p)::boolean)$$;
create function public.commercial_ancestor_access(uuid,jsonb)returns boolean language sql stable security definer as $$select $1=public.get_my_company_id()and not exists(select 1 from private.qa_scadenze_hidden h where h.id=($2->>'id')::uuid)$$;
alter table public.invoices add column client_id uuid;
create table public.orders_visibili(id uuid,customer_id uuid);
grant select on public.orders_visibili to authenticated;grant usage on schema auth,private to authenticated;
insert into private.qa_scadenze_actor(id,company_id,flags)values('${U22}','${C22}','{"can_view_scadenzario":true,"can_view_billing":false}');
`);
// Replace only synthetic setup policies with the exact catalog SELECT contract.
await a.exec('drop policy own on public.invoices;');
const policies=JSON.parse(read('src/test/fixtures/incassi-importati/scadenza-policy-contract.json'));
for(const p of policies)await a.exec(`create policy "${p.polname}"on public.${p.table_name} as ${p.polpermissive?'permissive':'restrictive'} for ${p.polcmd==='*'?'all':'select'} to authenticated using(${p.qual});`);
// Official Supabase service role bypasses RLS; preserve that server contract.
await a.exec('alter role service_role bypassrls;grant usage on schema auth,private to service_role');
return cols;
}
