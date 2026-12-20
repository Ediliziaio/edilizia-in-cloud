-- Nessun aggiornamento retroattivo. Una sola preferenza copre anche settori futuri.
create or replace function public.inizializza_preferenze_preventivi()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.company_modulo_preferenze(company_id, modulo_slug, visibile)
  values (new.id, 'default:aree', false)
  on conflict (company_id, modulo_slug) do nothing;
  return new;
end;
$$;
revoke all on function public.inizializza_preferenze_preventivi() from public, anon, authenticated;
create trigger inizializza_preferenze_preventivi after insert on public.companies
for each row execute function public.inizializza_preferenze_preventivi();
