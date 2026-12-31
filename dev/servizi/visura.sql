begin;
create table if not exists eic_servizi.visure_test (
 pratica uuid primary key references public.eic_servizi_richieste(id) on delete cascade,
 ambiente text not null check(ambiente in ('sandbox','facsimile')),
 esterno text, blocco uuid, scadenza timestamptz, errore text
);
revoke all on eic_servizi.visure_test from public,anon,authenticated;
create or replace function public.servizi_visura_test(utente uuid, pratica_id uuid, operazione text, payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare
 r public.eic_servizi_richieste; j visure_test; modo text; mitt text; ev bigint; pdf bytea; nomefile text; ticket uuid;
begin
 select * into strict r from public.eic_servizi_richieste where id=pratica_id and autore=utente
 and impresa_id=public.get_user_company_id(utente) and public.has_role(utente,'company_admin'::public.app_role)
 and (dettagli->>'servizio',dettagli->>'voce') in (('visure','Visura camerale ordinaria'),('visure','Ispezione ipotecaria'),('rischio','Verifica IBAN e intestatario')) for update;
 modo:=r.dettagli#>>'{risposte,Ambiente}';
 if modo is null or modo not in ('sandbox','facsimile') or (r.dettagli->>'voce'='Visura camerale ordinaria' and (r.dettagli#>>'{risposte,Partita IVA}') is distinct from '12485671007') then raise exception 'richiesta non valida';end if;
 mitt:=case when modo='sandbox' then 'Servizio di prova' else 'Facsimile locale' end;
 if r.stato='Consegnata' then return '{"stato":"fine"}';end if;
 if r.stato not in ('Ricevuta','In lavorazione') then return '{"stato":"ferma"}';end if;
 select * into j from visure_test where pratica=pratica_id;
 if operazione='prendi' then
   if j.pratica is not null then
     if j.scadenza>now() then return '{"stato":"attendi"}';end if;
     if j.errore is not null then return jsonb_build_object('stato','errore','errore',j.errore);end if;
     if j.esterno is null then return '{"stato":"errore","errore":"Invio non confermato. Verifica prima di ripetere la richiesta."}';end if;
   else
     if not exists(select 1 from schede s join public.companies c on c.id=r.impresa_id where s.id=r.dettagli->>'servizio' and s.dati->>'modalita'='API' and s.dati->>'fornitore'='Openapi' and disponibile(s.dati,c)) then raise exception 'servizio sospeso';end if;
     insert into visure_test(pratica,ambiente) values(pratica_id,modo);
     update public.eic_servizi_richieste set stato='In lavorazione',versione=versione+1 where id=pratica_id;
     insert into eventi(richiesta,autore,tipo,testo,mittente) values(pratica_id,utente,'Stato','Elaborazione della richiesta di prova',mitt);
   end if;
   ticket:=gen_random_uuid();
   update visure_test set blocco=ticket,scadenza=now()+interval '100 seconds' where pratica=pratica_id;
   return jsonb_build_object('ticket',ticket,'voce',r.dettagli->>'voce','ambiente',modo,'esterno',j.esterno);
 end if;
 if j.blocco is null or j.blocco is distinct from (payload->>'ticket')::uuid then raise exception 'operazione non valida';end if;
 if operazione='inviata' and j.esterno is null and payload->>'esterno' ~ '^[A-Za-z0-9_-]{1,100}$' then
   update visure_test set esterno=payload->>'esterno',blocco=null,scadenza=now()+interval '2 seconds' where pratica=pratica_id;
   insert into eventi(richiesta,autore,tipo,testo,mittente) values(pratica_id,utente,'Stato','Richiesta di prova registrata · '||(payload->>'esterno'),mitt);
 elsif operazione='pronta' and j.esterno is not null then
   pdf:=decode(payload->>'pdf','base64');
   if pdf is null or octet_length(pdf) not between 50 and 8388608 or substring(pdf from 1 for 5)<>convert_to('%PDF-','UTF8') then raise exception 'PDF non valido';end if;
   nomefile:=case when modo='sandbox' then 'Prova-' else 'FACSIMILE-locale-' end||case r.dettagli->>'voce' when 'Ispezione ipotecaria' then 'Ispezione-ipotecaria-' when 'Verifica IBAN e intestatario' then 'Verifica-IBAN-' else 'Visura-camerale-ordinaria-' end||left(pratica_id::text,8)||'.pdf';
   insert into eventi(richiesta,autore,tipo,testo,mittente) values(pratica_id,utente,'consegna','Documento di prova disponibile'||coalesce(' · '||left(payload->>'esito',80),''),mitt) returning id into ev;
   insert into documenti(evento,nome,contenuto) values(ev,nomefile,pdf);
   update public.eic_servizi_richieste set stato='Consegnata',versione=versione+1 where id=pratica_id;
   update visure_test set blocco=null,scadenza=null where pratica=pratica_id;
   return '{"stato":"fine"}';
 elsif operazione='attendi' and j.esterno is not null then
   update visure_test set blocco=null,scadenza=now()+interval '4 seconds' where pratica=pratica_id;
 elsif operazione='errore' then
   update visure_test set blocco=null,scadenza=null,errore=left(payload->>'errore',200) where pratica=pratica_id;
   update public.eic_servizi_richieste set stato='In attesa',versione=versione+1 where id=pratica_id;
   insert into eventi(richiesta,autore,tipo,testo,mittente) values(pratica_id,utente,'Stato',left(payload->>'errore',200),mitt);
   return '{"stato":"ferma"}';
 else raise exception 'azione sconosciuta'; end if;
 return '{"stato":"attendi"}';
end $$;
revoke all on function public.servizi_visura_test(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.servizi_visura_test(uuid,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
