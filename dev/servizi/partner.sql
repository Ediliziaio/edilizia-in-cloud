-- Solo laboratorio locale, dopo fasi.sql e la creazione dei due utenti di prova.
begin;
set local search_path=eic_servizi,public;
create table if not exists accessi_partner(
 utente uuid primary key references auth.users(id) on delete cascade,
 partner_id text not null references partner(id)
);
alter table accessi_partner enable row level security;
revoke all on accessi_partner from public,anon,authenticated;
insert into accessi_partner(utente,partner_id)
select u.id,t.partner_id from auth.users u join
(values ('partner-0@local.invalid','p0'),('partner-1@local.invalid','p1')) t(email,partner_id)
on u.email=t.email on conflict do nothing;
create index if not exists pratiche_condivise on public.eic_servizi_richieste((gestione->>'partnerId'),creata desc)
 where gestione->>'condivisa'='true';

create or replace function eic_servizi.condivisione() returns trigger
language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare nome text;
begin
 if new.gestione->>'condivisa'='true' then
   select dati->>'nome' into strict nome from partner p where p.id=new.gestione->>'partnerId'
    and exists(select from accessi_partner a where a.partner_id=p.id and a.attivo);
   if old.gestione->>'condivisa' is distinct from 'true' or old.gestione->>'partnerId' is distinct from new.gestione->>'partnerId' then
     insert into eventi(richiesta,autore,tipo,testo,mittente) values(new.id,auth.uid(),'Assegnazione','Pratica affidata a '||nome,'Super Admin');
   end if;
 elsif old.gestione->>'condivisa'='true' then
   insert into eventi(richiesta,autore,tipo,testo,mittente) values(new.id,auth.uid(),'Assegnazione','Gestione ripresa internamente','Super Admin');
 end if;
 return new;
end $$;
drop trigger if exists condivisione_partner on public.eic_servizi_richieste;
create trigger condivisione_partner after update of gestione on public.eic_servizi_richieste
 for each row execute function eic_servizi.condivisione();

create or replace function public.servizi_partner(azione jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare
 u uuid:=auth.uid(); pid text; nome text; t text:=azione->>'tipo'; r public.eic_servizi_richieste;
 nota text:=trim(coalesce(azione->>'testo','')); nuovo text; ev bigint; f jsonb:=azione->'file';
begin
 select p.id,p.dati->>'nome' into strict pid,nome from accessi_partner a join partner p on p.id=a.partner_id where a.utente=u and a.attivo;
 if t is not null then
   select * into strict r from public.eic_servizi_richieste q where q.id=(azione->>'id')::uuid
    and q.gestione->>'partnerId'=pid and q.gestione->>'condivisa'='true' for update;
   if t='scarica' then
     return (select jsonb_build_object('nome',d.nome,'base64',encode(d.contenuto,'base64'))
       from documenti d join eventi e on e.id=d.evento where d.id=(azione->>'documento')::uuid
       and e.richiesta=r.id and not e.interno and e.tipo in ('Documento','messaggio','consegna'));
   end if;
   if r.versione is distinct from (azione->>'versione')::int then raise exception 'Pratica modificata'; end if;
   if r.stato not in ('Ricevuta','In valutazione','Accettata','In lavorazione','In attesa') then raise exception 'Pratica non lavorabile'; end if;
   case t
     when 'prendi' then
       if r.stato='In lavorazione' then raise exception 'Già presa in carico'; end if;
       nuovo:='In lavorazione';
     when 'integra' then
       if nota='' or r.stato<>'In lavorazione' then raise exception 'Indica i dati da integrare';end if;
       nuovo:='In attesa';
     when 'consegna' then
       if r.stato<>'In lavorazione' or coalesce(f->>'base64','')='' then raise exception 'Documento necessario';end if;
       nuovo:='Consegnata';
     when 'messaggio' then
       if nota='' then raise exception 'Messaggio vuoto';end if;
     else raise exception 'Operazione non consentita';
   end case;
   if nuovo in ('In attesa','In lavorazione') and exists(select from schede s where s.id=r.dettagli->>'servizio'
      and jsonb_array_length(s.dati->'flusso')>0 and not ((s.dati->'flusso') ? nuovo)) then raise exception 'Passaggio non configurato';end if;
   insert into operazioni(id,autore,tipo) values((azione->>'op')::uuid,u,t);
   update public.eic_servizi_richieste set stato=coalesce(nuovo,r.stato),versione=r.versione+1 where id=r.id;
   insert into eventi(richiesta,autore,tipo,testo,mittente)
   values(r.id,u,case when t='integra' then 'messaggio' else t end,
     concat_ws(' · ',case when t='integra' then 'Integrazione richiesta' else nuovo end,nullif(left(nota,4000),'')),nome)
   returning id into ev;
   if t in ('messaggio','consegna','integra') then perform allega(ev,f);end if;
 end if;
 return jsonb_build_object('nome',nome,'servizi',coalesce((select jsonb_agg(dati->>'titolo' order by posizione) from schede where partner_id=pid),'[]'),'pratiche',coalesce((
 select jsonb_agg(jsonb_build_object(
   'id',q.id,'data',q.creata,'versione',q.versione,'stato',q.stato,'nome',q.dettagli->>'nome',
   'titolo',q.dettagli->>'titolo','voce',q.dettagli->>'voce','cantiere',q.dettagli->>'cantiere',
   'risposte',q.dettagli->'risposte','scadenza',q.gestione->>'scadenza','flusso',h.dati->'flusso',
   'eventi',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'data',e.data,'mittente',e.mittente,'testo',e.testo,
     'documento',d.id,'file',d.nome) order by e.id desc) from eventi e left join documenti d on d.evento=e.id
     where e.richiesta=q.id and not e.interno and e.tipo in ('Documento','messaggio','prendi','consegna')),'[]')
 ) order by q.creata desc) from public.eic_servizi_richieste q left join schede h on h.id=q.dettagli->>'servizio'
 where q.gestione->>'partnerId'=pid and q.gestione->>'condivisa'='true'),'[]'));
end $$;
revoke all on function public.servizi_partner(jsonb) from public,anon;
grant execute on function public.servizi_partner(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
