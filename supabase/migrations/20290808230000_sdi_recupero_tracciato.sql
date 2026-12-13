begin;
set local lock_timeout='3s';
-- Nessun aggiornamento delle righe esistenti: solo i nuovi tentativi avranno una verifica programmata.
alter table public.sdi_log add column if not exists sdi_verifica_dopo timestamptz;
create index if not exists sdi_log_tentativi_da_verificare on public.sdi_log(sdi_verifica_dopo, documento_id)
 where evento in ('invio_iniziato','invio_accettato','invio_incerto');

create or replace function private.sdi_log_proteggi_tentativi()
returns trigger language plpgsql set search_path=pg_catalog as $guard$
begin
 if (case when TG_OP <> 'INSERT' then OLD.evento in ('invio_iniziato','invio_accettato','invio_incerto','invio_recuperato','invio_completato','invio_rifiutato') else false end)
 or (case when TG_OP <> 'DELETE' then NEW.evento in ('invio_iniziato','invio_accettato','invio_incerto','invio_recuperato','invio_completato','invio_rifiutato') else false end) then
  if not (current_setting('role',true)='service_role'
    or (coalesce(current_setting('role',true),'none') in ('none','postgres','supabase_admin')
        and current_user in ('postgres','supabase_admin'))) then
   raise exception 'Il registro dei tentativi SDI è gestito esclusivamente dal servizio' using errcode='42501';
  end if;
 end if;
 if TG_OP='DELETE' then return OLD; end if;
 return NEW;
end $guard$;
revoke all on function private.sdi_log_proteggi_tentativi() from public, anon, authenticated;
drop trigger if exists sdi_log_tentativi_protetti on public.sdi_log;
create trigger sdi_log_tentativi_protetti before insert or update or delete on public.sdi_log
 for each row execute function private.sdi_log_proteggi_tentativi();
commit;
