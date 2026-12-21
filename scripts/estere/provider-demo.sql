-- Endpoint PostgREST del simulatore, senza chiamate HTTP in uscita.
begin;
create table if not exists public.estere_eventi_demo(
 protocollo uuid primary key, documento uuid not null references public.documenti_fiscali,
 payload text not null, esito text not null check(esito in ('RC','NS')), creato timestamptz not null default now());
alter table public.estere_eventi_demo enable row level security;
revoke all on public.estere_eventi_demo from public,anon,authenticated;
create or replace function public.estere_provider_demo(p_id uuid,p_doc uuid,p_protocollo uuid,p_xml text)
returns text language plpgsql security definer set search_path='' as $$
declare c constant uuid:='d3000000-0000-4000-a000-000000000001'; d public.documenti_fiscali; x record; e public.estere_eventi_demo; stato text:='NS';
begin
 if c is distinct from public.get_my_company_id() or not exists(select from public.estere_pilota where company_id=c and operatore=auth.uid())
 or not exists(select from public.companies where id=c and name='Demo Azienda 2 · Locale')
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 then raise exception 'Demo non abilitata'; end if;
 select * into strict d from public.documenti_fiscali where id=p_doc and company_id=c and fattura_ricevuta_id=p_id and deleted_at is null for update;
 if length(p_xml)>4096 or p_xml like '%<!%' or p_xml like '%<?%' then raise exception 'Formato non ammesso';end if;
 select * into e from public.estere_eventi_demo where protocollo=p_protocollo;
 if found then
 if e.documento<>p_doc or e.payload is distinct from p_xml then raise exception 'Protocollo discordante';end if;
 return e.esito;
 end if;
 begin
 select * into strict x from xmltable('/Rientro' passing xmlparse(document p_xml)
 columns documento uuid path 'Documento',ricevuta uuid path 'Originale',tipo text path 'Tipo',totale numeric path 'Totale',iva numeric path 'IVA');
 if x.documento=d.id and x.ricevuta=p_id and x.totale=d.totale_documento and x.iva=d.iva_totale and
 x.tipo=(case d.tipo when 'integrazione_servizi_estero' then 'TD17' when 'integrazione_beni_ue' then 'TD18' when 'integrazione_beni_extra_ue' then 'TD19' end)
 then stato:='RC';end if;
 exception when data_exception or no_data_found or too_many_rows then stato:='NS';
 end;
 insert into public.estere_eventi_demo values(p_protocollo,p_doc,p_xml,stato,now());
 if stato='RC' then perform public.estere_fascicolo_demo(p_id,null,p_doc); end if;
 return stato;
end $$;
revoke all on function public.estere_provider_demo(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.estere_provider_demo(uuid,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
