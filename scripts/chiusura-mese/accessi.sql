-- Deleghe per leggere conteggi. Nessun allegato, importo individuale o testo libero.
begin;
create table if not exists private.incarichi_mese(
 azienda uuid not null, periodo date not null, utente uuid not null, titolare uuid not null,
 profilo text not null check(profilo in ('amministrazione','consulente','dipendente','capocantiere')),
 ordine uuid, scadenza timestamptz not null, creato timestamptz not null default now(), revoca timestamptz,
 primary key(azienda,periodo,utente,creato)
);
revoke all on private.incarichi_mese from public,anon,authenticated,service_role;
create unique index if not exists incarico_attivo on private.incarichi_mese(azienda,periodo,utente) where revoca is null;
create or replace function public.eic_delega_mese(p_company uuid,p_mese date,p_utente uuid,p_profilo text,p_ordine uuid default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() is not false or not exists(
 select from public.companies where id=p_company and titolare_user_id=auth.uid())
 or p_utente=auth.uid() or p_mese is null or extract(day from p_mese)<>1 then
 raise exception 'Delega non consentita' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_utente::text,6134));
 update private.incarichi_mese set revoca=clock_timestamp() where azienda=p_company and periodo=p_mese and utente=p_utente and revoca is null;
 if p_profilo is null then return;end if;
 if public.contabilita_puo_scrivere(p_company) is not true or not exists(
 select from public.profiles where company_id=p_company and id=p_utente and is_blocked=false)
 or (p_profilo='capocantiere')<>(p_ordine is not null)
 or (p_ordine is not null and not exists(select from public.orders where id=p_ordine and company_id=p_company))
 or (p_profilo='dipendente' and not exists(select from public.employees where company_id=p_company and portal_user_id=p_utente and is_active))
 then raise exception 'Ambito non consentito' using errcode='42501';end if;
 insert into private.incarichi_mese(azienda,periodo,utente,titolare,profilo,ordine,scadenza,creato)
 values(p_company,p_mese,p_utente,auth.uid(),p_profilo,p_ordine,now()+interval '7 days',clock_timestamp());
end $$;
create or replace function public.eic_sintesi_mese(p_company uuid,p_mese date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.incarichi_mese; f jsonb; n int;
begin
 select i.* into a from private.incarichi_mese i
 join public.companies c on c.id=i.azienda and c.titolare_user_id=i.titolare
 join public.profiles p on p.id=i.utente and p.company_id=i.azienda and p.is_blocked=false
 where i.azienda=p_company and i.periodo=p_mese and i.utente=auth.uid() and i.revoca is null and i.scadenza>clock_timestamp();
 if not found or public.utente_bloccato() is not false then raise exception 'Accesso non disponibile' using errcode='42501';end if;
 select dati into f from private.prove_mese where azienda=p_company and periodo=p_mese order by versione desc limit 1;
 if a.profilo='dipendente' then
 select count(*) into n from public.hr_cedolini h join public.employees e on e.id=h.employee_id and e.company_id=h.company_id
 where e.portal_user_id=auth.uid() and e.is_active and h.company_id=p_company and h.anno=extract(year from p_mese) and h.mese=extract(month from p_mese) and h.stato in ('emesso','pagato');
 elsif a.profilo='capocantiere' then
 select count(*) into n from public.campo_rapportini where company_id=p_company and order_id=a.ordine and stato='approvato' and data_lavoro>=p_mese and data_lavoro<p_mese+interval '1 month';
 elsif a.profilo='consulente' then n:=jsonb_array_length(f->'denunce');
 elsif a.profilo='amministrazione' then n:=jsonb_array_length(f->'tributi');
 end if;
 return jsonb_build_object('profilo',a.profilo,'numero',n);
end $$;
revoke all on function public.eic_delega_mese(uuid,date,uuid,text,uuid),public.eic_sintesi_mese(uuid,date) from public,anon,service_role;
grant execute on function public.eic_delega_mese(uuid,date,uuid,text,uuid),public.eic_sintesi_mese(uuid,date) to authenticated;
commit;
