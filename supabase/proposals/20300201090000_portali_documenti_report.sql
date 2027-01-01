-- Da provare su preview. Nessuna tabella esposta, allegati PDF limitati a 4 MiB.
-- Non aggiungere a migrations prima delle verifiche con le deleghe reali.
create table if not exists private.portale_richieste (
  id uuid primary key default gen_random_uuid(),
  studio uuid not null references public.accountant_firms(id) on delete cascade,
  azienda uuid not null references public.companies(id) on delete cascade,
  autore uuid not null, titolo text not null check(length(titolo) between 3 and 120),
  scadenza date not null, ripeti integer not null check(ripeti in (0,3,7,14)),
  prossimo date, stato text not null default 'aperta' check(stato in ('aperta','ricevuta','approvata','annullata')),
  revisione integer not null default 1, aggiornato timestamptz not null default now(), allegato bytea,
  check ((allegato is not null) = (stato in ('ricevuta','approvata')))
);
create index if not exists portale_richieste_elenco on private.portale_richieste(studio,azienda,scadenza);
create unique index if not exists portale_richieste_attive on private.portale_richieste(studio,azienda,lower(titolo),scadenza) where stato in ('aperta','ricevuta');
alter table private.portale_richieste enable row level security;
revoke all on private.portale_richieste from public,anon,authenticated;

create or replace function public.portale_fascicolo(p_studio uuid,p_azienda uuid,p_impresa boolean,p_azione text default 'elenco',
 p_id uuid default null,p_revisione integer default null,p_titolo text default null,p_scadenza date default null,
 p_ripeti integer default 0,p_pdf text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.portale_richieste; file_pdf bytea;
begin
 if auth.uid() is null or p_impresa is null or p_azione is null then raise insufficient_privilege; end if;
 if p_impresa then
   perform private.azienda_solo_amministratore(p_azienda);
   perform private.azienda_verifica_studio(p_azienda,p_studio);
   if p_azione not in ('elenco','carica','scarica') then raise insufficient_privilege; end if;
 else
   perform private.studio_ruolo(p_studio);
   perform private.studio_verifica_azienda(p_studio,p_azienda);
   if p_azione='carica' then raise insufficient_privilege; end if;
   if p_azione not in ('elenco','scarica') then perform private.studio_puo_scrivere(p_studio); end if;
 end if;
 if p_azione='elenco' then
   return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'titolo',titolo,'scadenza',scadenza,'stato',stato,
     'revisione',revisione,'prossimo',prossimo) order by scadenza,id),'[]') from private.portale_richieste
     where studio=p_studio and azienda=p_azienda and stato<>'annullata');
 elsif p_azione='crea' then
   if p_ripeti > 0 and not exists(select from pg_extension where extname='pg_cron') then raise exception 'Promemoria non disponibili' using errcode='P0001'; end if;
   if p_scadenza < (now() at time zone 'Europe/Rome')::date then raise invalid_parameter_value; end if;
   insert into private.portale_richieste(studio,azienda,autore,titolo,scadenza,ripeti,prossimo)
     values(p_studio,p_azienda,auth.uid(),trim(p_titolo),p_scadenza,p_ripeti,case when p_ripeti>0 then p_scadenza+1 end);
   perform public.studio_scrivi_messaggio(p_studio,p_azienda,'Documento richiesto entro il '||to_char(p_scadenza,'DD/MM/YYYY')||' · '||trim(p_titolo)||'. Carica il PDF nel fascicolo dello studio.');
   return 'true';
 end if;
 select * into strict r from private.portale_richieste where id=p_id and studio=p_studio and azienda=p_azienda and revisione=p_revisione for update;
 if p_azione='scarica' and r.allegato is not null then return to_jsonb(encode(r.allegato,'base64')); end if;
 if p_azione='carica' and r.stato='aperta' then
   if p_pdf is null or length(p_pdf)>5592408 then raise invalid_parameter_value; end if;
   file_pdf:=decode(p_pdf,'base64');
   if octet_length(file_pdf)>4194304 or substring(file_pdf from 1 for 5)<>decode('255044462d','hex') then raise invalid_parameter_value; end if;
   update private.portale_richieste set allegato=file_pdf,stato='ricevuta',prossimo=null where id=p_id;
   perform public.azienda_scrivi_allo_studio(p_azienda=>p_azienda,p_studio=>p_studio,p_testo=>'PDF caricato · '||r.titolo);
 elsif p_azione='approva' and r.stato='ricevuta' then
   update private.portale_richieste set stato='approvata' where id=p_id;
 elsif p_azione='annulla' and r.stato='aperta' then
   update private.portale_richieste set stato='annullata',prossimo=null where id=p_id;
 else raise invalid_parameter_value;
 end if;
 update private.portale_richieste set revisione=revisione+1,aggiornato=now() where id=p_id;
 return 'true';
end $$;

create or replace function private.portale_solleciti()
returns void language plpgsql security definer set search_path='' as $$
declare oggi date:=(now() at time zone 'Europe/Rome')::date;
begin
 with dovute as (
   update private.portale_richieste r set prossimo=oggi+r.ripeti
   where stato='aperta' and prossimo<=oggi and ripeti>0
     and exists(select from public.accountant_company_access a where a.firm_id=r.studio and a.company_id=r.azienda and a.status='active')
     and exists(select from public.accountant_firm_members m join public.accountant_firms f on f.id=m.firm_id
       where m.firm_id=r.studio and m.user_id=r.autore and m.status='active' and m.role in ('owner','admin','collaborator') and f.status not in ('suspended','archived'))
   returning studio,azienda,titolo,scadenza,autore
 )
 insert into public.studio_messaggi(firm_id,company_id,da_studio,autore,testo)
 select studio,azienda,true,autore,'Promemoria automatico · '||titolo||' richiesto per il '||to_char(scadenza,'DD/MM/YYYY') from dovute;
end $$;
revoke all on function private.portale_solleciti() from public,anon,authenticated;
-- Attivazione solo in presenza di pg_cron. L'orario è UTC.
do $$ begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('portale-solleciti','30 7 * * *','select private.portale_solleciti()');
 end if;
end $$;

-- La pubblicazione è interna all'app. Ogni modifica al report revoca l'approvazione.
create table if not exists private.portale_consegne (
 report uuid primary key references public.agenzia_report(id) on delete cascade,
 approvata_da uuid not null, visibile_dal date not null, approvata_il timestamptz not null default now()
);
alter table private.portale_consegne enable row level security;
revoke all on private.portale_consegne from public,anon,authenticated;
create or replace function private.portale_revoca() returns trigger language plpgsql security definer set search_path='' as $$
begin delete from private.portale_consegne where report=old.id; return new; end $$;
revoke all on function private.portale_revoca() from public,anon,authenticated;
drop trigger if exists revoca_consegna on public.agenzia_report;
create trigger revoca_consegna after update on public.agenzia_report for each row execute function private.portale_revoca();

create or replace function public.portale_consegna(p_id uuid,p_azione text default 'stato',p_data date default null,
 p_versione timestamptz default null,p_commento text default null)
returns date language plpgsql security definer set search_path='' as $$
declare r public.agenzia_report;
begin
 perform private.agenzia_report_mio(p_id);
 if p_azione='stato' then return (select visibile_dal from private.portale_consegne where report=p_id); end if;
 select * into strict r from public.agenzia_report where id=p_id and agenzia_id=private.agenzia_titolare() for update;
 if p_azione='revoca' then delete from private.portale_consegne where report=p_id; return null; end if;
 if p_azione is distinct from 'approva' or r.salvato_il is distinct from p_versione or r.commento is distinct from p_commento
   or p_data < (now() at time zone 'Europe/Rome')::date then raise invalid_parameter_value; end if;
 if not exists(select from public.agenzia_deleghe where company_id=r.company_id and agenzia_id=r.agenzia_id and revocata_il is null)
 then raise insufficient_privilege; end if;
 insert into private.portale_consegne(report,approvata_da,visibile_dal) values(p_id,auth.uid(),p_data)
 on conflict (report) do update set approvata_da=auth.uid(),visibile_dal=p_data,approvata_il=now();
 return p_data;
end $$;

create or replace function public.portale_report_ricevuti(p_azienda uuid)
returns table(id uuid,agenzia text,dal date,al date,commento text,lead integer,vendite integer)
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.azienda_solo_amministratore(p_azienda);
 return query select r.id,a.nome,r.dal,r.al,r.commento,(r.dati#>>'{cliente,lead}')::integer,(r.dati#>>'{cliente,vendite}')::integer
 from private.portale_consegne c join public.agenzia_report r on r.id=c.report
 join public.agenzie a on a.id=r.agenzia_id
 join public.agenzia_deleghe d on d.agenzia_id=a.id and d.company_id=r.company_id and d.revocata_il is null and d.concessa_il<=c.approvata_il
 where r.company_id=p_azienda and c.visibile_dal<=(now() at time zone 'Europe/Rome')::date order by c.visibile_dal desc,r.dal desc;
end $$;
do $$ declare f regprocedure;
begin
 foreach f in array array['public.portale_fascicolo(uuid,uuid,boolean,text,uuid,integer,text,date,integer,text)'::regprocedure,
 'public.portale_consegna(uuid,text,date,timestamptz,text)'::regprocedure,'public.portale_report_ricevuti(uuid)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;

-- Riepilogo dinamico dell'ultimo mese concluso. Nessun dato di bozza dello studio.
create or replace function public.portale_mese(p_azienda uuid,p_studio uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare fine date:=date_trunc('month',now() at time zone 'Europe/Rome')::date;
 inizio date:=(fine-interval '1 month')::date; ricavi numeric; acquisti numeric; n bigint; m bigint;
begin
 perform private.azienda_solo_amministratore(p_azienda);
 perform private.azienda_verifica_studio(p_azienda,p_studio);
 -- Come studio_cliente_andamento, inclusi gli storni e le esclusioni.
 select count(*),sum(case when f.tipo='nota_credito' then -1 else 1 end*abs(coalesce(f.imponibile_totale,0)))
 into n,ricavi from private.cg_fatture_vendite_iva_fonti f
 where f.company_id=p_azienda and f.deleted_at is null and f.data_emissione>=inizio and f.data_emissione<fine
   and f.tipo in ('fattura','fattura_pa','fattura_riepilogativa','nota_credito','nota_debito')
   and coalesce(f.stato,'') not in ('bozza','draft','annullata','annullato','rifiutata','in_invio','errore');
 select count(*),sum(case when f.tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(coalesce(f.imponibile_totale,0)) else coalesce(f.imponibile_totale,0) end)
 into m,acquisti from public.fatture_ricevute f
 where f.company_id=p_azienda and f.data_fattura>=inizio and f.data_fattura<fine and coalesce(f.stato,'')<>'rifiutata'
   and coalesce(f.tipo_documento,'') not in ('TD16','TD17','TD18','TD19','self_invoice');
 return jsonb_build_object('dal',inizio,'al',fine-1,'emesse',n,'ricevute',m,'ricavi',ricavi,'acquisti',acquisti);
end $$;
revoke all on function public.portale_mese(uuid,uuid) from public,anon;
grant execute on function public.portale_mese(uuid,uuid) to authenticated;
