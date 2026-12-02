-- `commercial_access_revisions.revision` e' l'«epoca» degli accessi commerciali: il
-- frontend (CommercialAccessBoundary, 02/12/2026) la guarda in tempo reale e a ogni
-- cambio NASCONDE tutta l'area /azienda e svuota la cache delle query. Oggi Innovasol ha
-- avuto 88 cambi, Innova Tecno Edil 22, C.R.E.A. 11: altrettante schermate bianche e
-- ricariche complete per tutti gli utenti di quell'azienda.
--
-- I trigger scattavano anche quando non cambiava niente:
--   * su `profiles` `AFTER UPDATE OF is_blocked, company_id` scatta se la colonna e'
--     NOMINATA nell'UPDATE, anche riscrivendo lo stesso valore (il salvataggio della
--     scheda manda tutti i campi);
--   * sulle altre cinque tabelle l'UPDATE non era filtrato affatto.
-- Qui l'epoca cambia solo quando la riga cambia davvero. Stessa semantica: un accesso
-- che cambia fa ancora scattare l'epoca.

do $$
declare t text;
begin
  perform set_config('lock_timeout','3s',true);
  foreach t in array array['staff_permissions','user_roles','teams','team_members','multi_company_access'] loop
    if to_regclass('public.'||t) is null then continue; end if;
    execute format('drop trigger if exists commercial_membership_epoch on public.%I', t);
    execute format('drop trigger if exists commercial_membership_epoch_modifica on public.%I', t);
    execute format('create trigger commercial_membership_epoch after insert or delete on public.%I for each row execute function private.commercial_epoch_changed()', t);
    execute format('create trigger commercial_membership_epoch_modifica after update on public.%I for each row when (old.* is distinct from new.*) execute function private.commercial_epoch_changed()', t);
  end loop;
end $$;

drop trigger if exists commercial_profile_epoch on public.profiles;
create trigger commercial_profile_epoch
  after update of is_blocked, company_id on public.profiles
  for each row
  when (old.is_blocked is distinct from new.is_blocked or old.company_id is distinct from new.company_id)
  execute function private.commercial_epoch_changed();
