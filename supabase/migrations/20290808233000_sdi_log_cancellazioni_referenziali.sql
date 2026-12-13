begin;
set local lock_timeout='3s';
do $migration$
declare prima record; dopo record; corpo text := $body$
begin
 if (case when TG_OP <> 'INSERT' then OLD.evento in ('invio_iniziato','invio_accettato','invio_incerto','invio_recuperato','invio_completato','invio_rifiutato') else false end)
 or (case when TG_OP <> 'DELETE' then NEW.evento in ('invio_iniziato','invio_accettato','invio_incerto','invio_recuperato','invio_completato','invio_rifiutato') else false end) then
  if not (current_setting('role',true)='service_role'
    or (coalesce(current_setting('role',true),'none') in ('none','postgres','supabase_admin')
        and current_user in ('postgres','supabase_admin'))) then
   -- Solo gli effetti delle FK, dopo l'eliminazione autorizzata del padre.
   -- La lettura owner vede il padre anche se la RLS lo nasconde al chiamante.
   if TG_OP='UPDATE' and pg_trigger_depth()>1 then
    if OLD.documento_id is not null and NEW.documento_id is null
       and (to_jsonb(NEW)-'documento_id')=(to_jsonb(OLD)-'documento_id')
       and not exists(select 1 from public.documenti_fiscali where id=OLD.documento_id) then
     return NEW;
    end if;
   elsif TG_OP='DELETE' and pg_trigger_depth()>1 then
    if OLD.company_id is not null and not exists(select 1 from public.companies where id=OLD.company_id) then
     return OLD;
    end if;
   end if;
   raise exception 'Il registro dei tentativi SDI è gestito esclusivamente dal servizio' using errcode='42501';
  end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if;
 return NEW;
end;
$body$;
begin
 select * into strict prima from pg_proc where oid='private.sdi_log_proteggi_tentativi()'::regprocedure;
 if md5(prima.prosrc) not in ('d6af78e52f4ca1118a58b5a7cd7670a5',md5(corpo)) then
  raise exception 'Guardia SDI diversa dalla versione verificata' using errcode='55000';
 end if;
 execute format('create or replace function private.sdi_log_proteggi_tentativi() returns trigger language plpgsql security definer set search_path=pg_catalog as %L',corpo);
 select * into strict dopo from pg_proc where oid=prima.oid;
 if dopo.prosrc<>corpo or not dopo.prosecdef
   or row(prima.proowner,prima.proacl,prima.proconfig,prima.proargtypes,prima.prorettype)
   is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.proargtypes,dopo.prorettype) then
  raise exception 'Contratto della guardia SDI alterato' using errcode='55000';
 end if;
end $migration$;
commit;
