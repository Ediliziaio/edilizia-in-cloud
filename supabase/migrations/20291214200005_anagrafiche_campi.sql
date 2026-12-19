-- Applicare in una transazione prima della funzione di conversione e del client.
set local lock_timeout = '3s';
alter table public.marketing_custom_fields add column if not exists anagrafica jsonb not null default '{}'
  check (jsonb_typeof(anagrafica)='object' and coalesce(anagrafica->>'ambito','entrambi') in ('entrambi','cliente','committente'));

CREATE OR REPLACE FUNCTION public.cf_target(p_type text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
 SELECT CASE p_type
 WHEN 'customer' THEN jsonb_build_array('profiles','can_view_customers','can_edit_customers','customer')
 WHEN 'appointment' THEN jsonb_build_array('appointments','can_view_calendar','can_view_calendar','appointment')
 WHEN 'task' THEN jsonb_build_array('tasks','can_view_marketing_activities','can_view_marketing_activities','task')
 WHEN 'employee' THEN jsonb_build_array('employees','can_view_settings_people','can_edit_settings_people','employee')
 WHEN 'warehouse' THEN jsonb_build_array('warehouse_stock','can_view_warehouse','can_edit_warehouse','warehouse')
 WHEN 'ordini_variazione' THEN jsonb_build_array('ordini_variazione','can_view_orders','can_edit_orders','ordini_variazione')
 WHEN 'giornale_lavori' THEN jsonb_build_array('giornale_lavori','can_view_giornale_lavori','can_edit_giornale_lavori','giornale_lavori')
 WHEN 'duvri_document' THEN jsonb_build_array('duvri_documents','can_view_sicurezza_cantiere','can_view_sicurezza_cantiere','duvri_document')
 WHEN 'order' THEN jsonb_build_array('orders','can_view_orders','can_edit_orders','order')
 WHEN 'quote' THEN jsonb_build_array('quotes','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_sr' THEN jsonb_build_array('sr_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_fv' THEN jsonb_build_array('fv_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_bgn' THEN jsonb_build_array('bgn_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_rst' THEN jsonb_build_array('rst_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_tet' THEN jsonb_build_array('tet_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_clm' THEN jsonb_build_array('clm_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_idr' THEN jsonb_build_array('idr_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_ele' THEN jsonb_build_array('ele_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_pav' THEN jsonb_build_array('pav_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_pis' THEN jsonb_build_array('pis_progetti','can_view_preventivi','can_edit_preventivi','quote')
 ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.cf_target(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cf_target(text) TO authenticated, service_role;

-- Le policy cf_* esistenti verificano permessi, sola lettura e RLS del record padre.
create policy cf_cliente_def on public.marketing_custom_fields for select to authenticated
using (object_type='customer' and public.has_permission_for_company(auth.uid(),'can_view_customers',company_id));

create policy cf_cliente_riservato on public.marketing_custom_fields as restrictive for all to authenticated
using (object_type <> 'customer' or (not (anagrafica @> '{"soloAdmin":true}') or public.e_amministratore_di(company_id)));

-- Esegue il controllo sul ruolo del cliente anche se lo staff non può elencare user_roles.
create function public.cf_profilo_valido(azienda uuid, profilo uuid, campo uuid) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
 select exists (
   select 1 from public.profiles p join public.marketing_custom_fields f on f.company_id=p.company_id
   where p.id=profilo and p.company_id=azienda and p.deleted_at is null and f.id=campo
     and f.deleted_at is null and f.object_type='customer'
     and public.has_permission_for_company(auth.uid(),'can_view_customers',azienda)
     and exists(select from public.user_roles u where u.user_id=p.id and u.role='customer')
     and (not (f.anagrafica @> '{"soloAdmin":true}') or public.e_amministratore_di(azienda))
     and coalesce(f.anagrafica->>'ambito','entrambi') in
       ('entrambi',case when p.customer_type='appaltatore' then 'committente' else 'cliente' end)
 )
$$;
revoke all on function public.cf_profilo_valido(uuid,uuid,uuid) from public,anon;
grant execute on function public.cf_profilo_valido(uuid,uuid,uuid) to authenticated;
create policy cf_profilo on public.entity_custom_field_values as restrictive for all to authenticated
using(entity_type <> 'customer' or public.cf_profilo_valido(company_id,entity_id,field_id));

create function public.cf_obbligo_anagrafica() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if tg_table_name='entity_custom_field_values' then
   if new.entity_type <> 'customer' then return new; end if;
 end if;
 if btrim(coalesce(new.value,'')) in ('','[]') and exists(
   select from public.marketing_custom_fields where id=new.field_id and is_required and deleted_at is null
 ) then raise exception 'Campo obbligatorio' using errcode='23514'; end if;
 return new;
end $$;
create trigger cf_obbligo before insert or update on public.marketing_contact_field_values for each row execute function public.cf_obbligo_anagrafica();
create trigger cf_obbligo before insert or update on public.entity_custom_field_values for each row execute function public.cf_obbligo_anagrafica();

-- Registro delle definizioni senza valori dei clienti.
create table public.cf_storico_anagrafiche (
 id bigint generated always as identity primary key, company_id uuid not null, field_id uuid not null,
 autore uuid, evento text not null, istante timestamptz not null default now(), definizione jsonb not null
);
alter table public.cf_storico_anagrafiche enable row level security;
revoke all on public.cf_storico_anagrafiche from public,anon,authenticated;
grant select on public.cf_storico_anagrafiche to authenticated;
create policy cf_storico_admin on public.cf_storico_anagrafiche for select to authenticated using(public.e_amministratore_di(company_id));
create function public.cf_registra_definizione() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.marketing_custom_fields;
begin
 if tg_op='DELETE' then r:=old; else r:=new; end if;
 if r.object_type in ('contact','customer') then
   insert into public.cf_storico_anagrafiche(company_id,field_id,autore,evento,definizione)
     values(r.company_id,r.id,auth.uid(),tg_op,to_jsonb(r));
 end if;
 return null;
end $$;
create trigger cf_storico after insert or update or delete on public.marketing_custom_fields
for each row execute function public.cf_registra_definizione();

create function public.crea_contatto_con_campi(azienda uuid,scheda jsonb,valori jsonb) returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.marketing_contacts; nuovo uuid; mancante text;
begin
 if auth.uid() is null or public.utente_sola_lettura(azienda) or
    public.has_permission_for_company(auth.uid(),'can_edit_marketing_contacts',azienda) is not true
 then raise exception 'Modifica non consentita' using errcode='42501'; end if;
 select name into mancante from public.marketing_custom_fields f
 where company_id=azienda and object_type='contact' and deleted_at is null and is_required
 and btrim(coalesce(valori->>f.id::text,'')) in ('','[]') limit 1;
 if found then raise exception 'Campo obbligatorio: %',mancante; end if;
 if exists(select from jsonb_object_keys(valori) k where not exists(
   select from public.marketing_custom_fields f where f.company_id=azienda and f.id=k::uuid
   and f.deleted_at is null and f.object_type='contact'))
 then raise exception 'Campo contatto non disponibile' using errcode='42501'; end if;
 c:=jsonb_populate_record(null::public.marketing_contacts,scheda);
 if nullif(trim(c.first_name),'') is null or (nullif(trim(c.email),'') is null and nullif(trim(c.phone),'') is null)
 then raise exception 'Servono un nome e un recapito'; end if;
 insert into public.marketing_contacts(company_id,first_name,last_name,email,phone,company_name,fiscal_code,vat_number,
   city,province,tags,notes,source,sede_id)
 values(azienda,c.first_name,c.last_name,c.email,c.phone,c.company_name,c.fiscal_code,c.vat_number,
   c.city,c.province,coalesce(c.tags,'{}'),c.notes,c.source,c.sede_id) returning id into nuovo;
 insert into public.marketing_contact_field_values(contact_id,field_id,value)
   select nuovo,key::uuid,value from jsonb_each_text(valori);
 return nuovo;
end $$;
revoke all on function public.crea_contatto_con_campi(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.crea_contatto_con_campi(uuid,jsonb,jsonb) to authenticated;

-- Solo l'edge dopo autorizzazione aziendale. Blocco del contatto fino al commit.
create function public.converti_contatto_atomico(scheda jsonb,valori jsonb) returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare p public.profiles; collegato uuid; mancante text;
begin
 p:=jsonb_populate_record(null::public.profiles,scheda);
 select customer_profile_id into strict collegato from public.marketing_contacts
 where id=p.marketing_contact_id and company_id=p.company_id and deleted_at is null for update;
 if collegato is not null or exists(select from public.profiles where company_id=p.company_id
   and deleted_at is null and (marketing_contact_id=p.marketing_contact_id or lower(email)=lower(p.email)))
 then raise exception 'Cliente già presente' using errcode='23505'; end if;
 if not exists(select from public.companies where id=p.company_id and coalesce(customer_portal_enabled,false)=not p.portal_disabled)
 then raise exception 'Configurazione portale cambiata'; end if;
 select f.name into mancante from public.marketing_custom_fields f
 where f.company_id=p.company_id and f.deleted_at is null and (f.is_required or f.anagrafica @> '{"conversione":true}')
 and ((f.object_type='contact' and not exists(select from public.marketing_contact_field_values v where v.contact_id=p.marketing_contact_id
       and v.field_id=f.id and btrim(coalesce(v.value,'')) not in ('','[]')))
   or (f.object_type='customer' and coalesce(f.anagrafica->>'ambito','entrambi')<>'committente'
       and btrim(coalesce(valori->>f.id::text,'')) in ('','[]'))) limit 1;
 if found then raise exception 'Campo obbligatorio: %',mancante; end if;
 if exists(select from jsonb_object_keys(valori) k where not exists(
   select from public.marketing_custom_fields f where f.company_id=p.company_id and f.id=k::uuid and f.deleted_at is null
   and f.object_type='customer' and coalesce(f.anagrafica->>'ambito','entrambi')<>'committente'))
 then raise exception 'Campo cliente non disponibile'; end if;
 insert into public.profiles(id,company_id,first_name,last_name,email,phone,address,fiscal_code,vat_number,site_address,notes,
   marketing_contact_id,is_business,business_name,city,postal_code,province,country,site_city,site_postal_code,site_province,portal_disabled,is_blocked)
 values(p.id,p.company_id,p.first_name,p.last_name,p.email,p.phone,p.address,p.fiscal_code,p.vat_number,p.site_address,p.notes,
   p.marketing_contact_id,p.is_business,p.business_name,p.city,p.postal_code,p.province,p.country,p.site_city,p.site_postal_code,p.site_province,p.portal_disabled,p.is_blocked);
 insert into public.user_roles(user_id,role) values(p.id,'customer');
 insert into public.entity_custom_field_values(company_id,entity_type,entity_id,field_id,value)
   select p.company_id,'customer',p.id,key::uuid,value from jsonb_each_text(valori);
 update public.marketing_contacts set contact_type='cliente',customer_profile_id=p.id
 where id=p.marketing_contact_id and company_id=p.company_id and (customer_profile_id is null or customer_profile_id=p.id);
 if not found or not exists(select from public.profiles where id=p.id and marketing_contact_id=p.marketing_contact_id and company_id=p.company_id)
   or not exists(select from public.marketing_contacts where id=p.marketing_contact_id and customer_profile_id=p.id and company_id=p.company_id)
 then raise exception 'Collegamento non confermato'; end if;
 return p.id;
end $$;
revoke all on function public.converti_contatto_atomico(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.converti_contatto_atomico(jsonb,jsonb) to service_role;

-- L'archivio nasconde i valori alla scheda. Un conteggio RLS pari a zero non basta
-- a consentire la cancellazione definitiva di una definizione ancora in uso.
create function public.cf_proteggi_definizione() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.object_type='customer' and exists(
   select from public.entity_custom_field_values where field_id=old.id
 ) then
   if tg_op='DELETE' then raise exception 'Il campo contiene ancora valori'; end if;
   if new.object_type is distinct from old.object_type or new.field_type is distinct from old.field_type
     or new.options is distinct from old.options then raise exception 'Campo valorizzato non modificabile nel tipo'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger cf_proteggi_definizione before delete or update of field_type,options,object_type on public.marketing_custom_fields
for each row execute function public.cf_proteggi_definizione();
