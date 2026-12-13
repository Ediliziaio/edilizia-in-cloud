begin;

-- Uno stesso originale può contenere più fatture. Storage applica questa
-- condizione in aggiunta alle policy esistenti sulla lettura dell'oggetto.
do $preflight$
begin
 if not exists (
  select 1 from pg_catalog.pg_class c where c.oid='storage.objects'::regclass
    and pg_catalog.pg_has_role(current_user,c.relowner,'USAGE')
 ) and not exists (
  -- Supabase delega la gestione delle policy senza cedere la proprietà delle
  -- tabelle Storage. Una GUC personalizzata impostata dalla sessione non è
  -- una delega: accettiamo soltanto il parametro registrato dal server,
  -- modificabile tramite configurazione, per questo ruolo e questa tabella.
  select 1 from pg_catalog.pg_settings s
  where s.name='supautils.policy_grants' and s.context='sighup'
    and pg_catalog.jsonb_typeof(s.setting::jsonb -> current_user)='array'
    and (s.setting::jsonb -> current_user) ? 'storage.objects'
 ) then
  raise exception 'La migrazione richiede i privilegi del proprietario di storage.objects o la delega Supautils per le sue policy' using errcode='42501';
 end if;
 if exists (
  select 1 from unnest(array['public.invoices'::regclass,'public.invoice_lines'::regclass,
        'public.documenti_fiscali'::regclass,'public.fatture_ricevute'::regclass]) as t(relazione)
  where pg_catalog.row_security_active(t.relazione)
     or not pg_catalog.has_table_privilege(current_user,t.relazione,'SELECT')
 ) then
  raise exception 'Il proprietario del comparatore deve poter leggere tutte le fonti fiscali' using errcode='42501';
 end if;
end
$preflight$;

create schema fattura_xml_storage_interno;
revoke all on schema fattura_xml_storage_interno from public, anon, authenticated, service_role;
do $privilegi$
begin
 if exists (
  select 1 from unnest(array['anon','authenticated','service_role']) as r(nome)
  where pg_catalog.has_schema_privilege(r.nome,'fattura_xml_storage_interno','USAGE')
     or pg_catalog.has_schema_privilege(r.nome,'fattura_xml_storage_interno','CREATE')
 ) then
  raise exception 'Il namespace del comparatore deve essere inaccessibile ai ruoli applicativi' using errcode='42501';
 end if;
end
$privilegi$;

-- Il chiamante passa soltanto il percorso al filtro della policy. I conteggi
-- arrivano dalla sua funzione INVOKER, risolta al momento della creazione:
-- il ruolo applicativo non ha USAGE sullo schema di questo comparatore.
create function fattura_xml_storage_interno.originale_completo(
 p_nome text, p_fatture_visibili bigint, p_righe_visibili bigint
) returns boolean language plpgsql stable security definer set search_path='' as $$
declare
 azienda uuid;
begin
 if auth.uid() is null or p_nome is null or p_fatture_visibili < 1
    or p_nome !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/emesse-importate/.+$'
    or p_nome ~ '(^|/)[.]{1,2}(/|$)|//|/$|[?#%]' or position(chr(92) in p_nome)>0 then
  return false;
 end if;
 azienda := split_part(p_nome,'/',1)::uuid;
 if public.utente_bloccato() or public.user_can_access_company(azienda) is not true
    or (public.utente_super_admin() or azienda=any(public.aziende_area(array[
       'can_view_controllo_gestione','can_view_cruscotto','can_view_billing','can_view_costs',
       'can_view_financial_reports','can_view_prima_nota','can_view_tesoreria','can_view_scadenzario',
       'can_manage_payments','can_view_forecast']))) is not true then
  return false;
 end if;
 -- Se in futuro il proprietario perdesse la visibilità integrale, due insiemi
 -- entrambi parziali potrebbero avere la stessa cardinalità.
 if pg_catalog.row_security_active('public.invoices'::regclass)
    or pg_catalog.row_security_active('public.invoice_lines'::regclass)
    or pg_catalog.row_security_active('public.documenti_fiscali'::regclass)
    or pg_catalog.row_security_active('public.fatture_ricevute'::regclass) then
  return false;
 end if;
 return (
  with corpi as materialized (
   select i.id,i.company_id from public.invoices i
   where i.external_xml_url in (p_nome,'fatture-xml/'||p_nome)
  )
  select (select count(*) from corpi)=p_fatture_visibili
     and (select count(*) from public.invoice_lines l join corpi i on i.id=l.invoice_id)=p_righe_visibili
     and not exists (select 1 from corpi where company_id is distinct from azienda)
     and not exists (select 1 from public.documenti_fiscali d where d.sdi_file_xml_url in (p_nome,'fatture-xml/'||p_nome))
     and not exists (select 1 from public.fatture_ricevute f where f.xml_url in (p_nome,'fatture-xml/'||p_nome))
 );
end$$;
revoke all on function fattura_xml_storage_interno.originale_completo(text,bigint,bigint) from public, anon, authenticated, service_role;
grant execute on function fattura_xml_storage_interno.originale_completo(text,bigint,bigint) to authenticated;

create function private.originale_xml_emessa_visibile(p_nome text)
returns boolean language sql stable security invoker set search_path=''
begin atomic
 with corpi as materialized (
  select i.id from public.invoices i where i.external_xml_url in (p_nome,'fatture-xml/'||p_nome)
 )
 select fattura_xml_storage_interno.originale_completo(
  p_nome, (select count(*) from corpi),
  (select count(*) from public.invoice_lines l join corpi i on i.id=l.invoice_id)
 );
end;
revoke all on function private.originale_xml_emessa_visibile(text) from public, anon, authenticated, service_role;
grant execute on function private.originale_xml_emessa_visibile(text) to authenticated;

create policy originale_xml_emessa_visibile on storage.objects
 as restrictive for select to authenticated
 using (case when bucket_id='fatture-xml'
              and name ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/emesse-importate/'
             then private.originale_xml_emessa_visibile(name) else true end);

commit;
