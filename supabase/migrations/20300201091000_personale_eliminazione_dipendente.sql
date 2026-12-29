-- La FK esegue ON DELETE SET NULL. Interveniamo solo dopo lo scollegamento
-- dovuto all'eliminazione, mai se si sposta un dipendente ancora esistente.
create or replace function private.hr_disattiva_dopo_eliminazione_dipendente()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.employees where id = old.employee_id) then
    update public.hr_profili
       set attivo = false, updated_at = clock_timestamp()
     where id = new.id and company_id = old.company_id
       and employee_id is null and attivo;
  end if;
  return null;
end;
$$;
revoke all on function private.hr_disattiva_dopo_eliminazione_dipendente() from public, anon, authenticated;

drop trigger if exists hr_disattiva_dopo_eliminazione_dipendente on public.hr_profili;
create trigger hr_disattiva_dopo_eliminazione_dipendente
after update of employee_id on public.hr_profili
for each row when (old.employee_id is not null and new.employee_id is null and new.attivo)
execute function private.hr_disattiva_dopo_eliminazione_dipendente();
