-- Fatture ricevute: chi le ha aperte, e l'assistenza non conta (23/12/2026).
--
-- «Letta» è un segno solo per tutta l'azienda e scattava alla prima apertura di chiunque, senza
-- dire di chi. Chi controlla le fatture trovava «Letta» su documenti che non aveva mai visto:
-- li aveva aperti un collega, oppure l'assistenza entrata nell'azienda.
--
-- Da qui: ogni apertura resta con nome e data, una per persona, in una tabella a parte (le
-- fatture non cambiano); il super admin può aprire quello che vuole senza segnare niente.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.fatture_ricevute_letture (
  fattura_id uuid not null references public.fatture_ricevute(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  aperta_il timestamptz not null default now(),
  primary key (fattura_id, user_id)
);
create index if not exists fatture_ricevute_letture_azienda_idx on public.fatture_ricevute_letture (company_id);
create index if not exists fatture_ricevute_letture_utente_idx on public.fatture_ricevute_letture (user_id);
comment on table public.fatture_ricevute_letture is
  'Prima apertura di una fattura ricevuta, per persona. La scrivono solo fattura_ricevuta_aperta e il trigger della lettura; «Segna come non letta» la azzera.';

alter table public.fatture_ricevute_letture enable row level security;
revoke all on public.fatture_ricevute_letture from public, anon, authenticated;
grant select on public.fatture_ricevute_letture to authenticated;
grant all on public.fatture_ricevute_letture to service_role;
drop policy if exists fatture_ricevute_letture_leggi on public.fatture_ricevute_letture;
create policy fatture_ricevute_letture_leggi on public.fatture_ricevute_letture for select to authenticated
  using (company_id = (select public.get_my_company_id())
    and (select public.puo_vedere_documenti_fornitore())
    and not (select public.utente_bloccato()));

-- Vale per ogni strada che cambia la lettura, compreso il pulsante «Segna come letta / non letta».
create or replace function private.ricevuta_registra_lettura()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  prima boolean := coalesce(old.da_leggere, old.stato = 'non_letta');
  adesso boolean := coalesce(new.da_leggere, new.stato = 'non_letta');
  chi uuid := auth.uid();
begin
  if adesso and new.da_leggere is distinct from old.da_leggere then
    delete from public.fatture_ricevute_letture where fattura_id = new.id;
  elsif prima and not adesso and chi is not null
    and not public.has_role(chi, 'super_admin'::public.app_role) then
    insert into public.fatture_ricevute_letture (fattura_id, user_id, company_id)
    values (new.id, chi, new.company_id) on conflict do nothing;
  end if;
  return null;
end;
$function$;
revoke all on function private.ricevuta_registra_lettura() from public, anon, authenticated;
drop trigger if exists ricevuta_registra_lettura on public.fatture_ricevute;
create trigger ricevuta_registra_lettura after update of da_leggere on public.fatture_ricevute
  for each row execute function private.ricevuta_registra_lettura();

-- Aprire una fattura. Definer perché chi legge soltanto non scrive sulla fattura: l'accesso è
-- controllato qui, con le stesse condizioni della regola di lettura.
create or replace function public.fattura_ricevuta_aperta(p_company uuid, p_fattura uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  chi uuid := auth.uid();
  f record;
begin
  if chi is null or public.utente_bloccato() is not false
    or p_company is null or p_company is distinct from public.get_my_company_id()
    or public.puo_vedere_documenti_fornitore() is not true then
    raise exception 'Fattura non disponibile o permessi insufficienti' using errcode = '42501';
  end if;
  select r.id, r.stato, r.da_leggere into f
    from public.fatture_ricevute r where r.id = p_fattura and r.company_id = p_company;
  if not found then
    raise exception 'Fattura non disponibile o permessi insufficienti' using errcode = '42501';
  end if;
  -- L'assistenza guarda, non legge al posto dell'azienda.
  if not public.has_role(chi, 'super_admin'::public.app_role) then
    insert into public.fatture_ricevute_letture (fattura_id, user_id, company_id)
    values (p_fattura, chi, p_company) on conflict do nothing;
    if coalesce(f.da_leggere, f.stato = 'non_letta') then
      begin
        update public.fatture_ricevute r
           set da_leggere = false,
               stato = case when r.stato = 'non_letta' then 'letta' else r.stato end
         where r.id = p_fattura and r.company_id = p_company
        returning r.id, r.stato, r.da_leggere into f;
      exception when insufficient_privilege then
        null; -- accesso in sola lettura: resta il nome di chi ha aperto, il segno no
      end;
    end if;
  end if;
  return jsonb_build_object('id', f.id, 'stato', f.stato,
    'da_leggere', coalesce(f.da_leggere, f.stato = 'non_letta'));
end;
$function$;
revoke all on function public.fattura_ricevuta_aperta(uuid, uuid) from public, anon;
grant execute on function public.fattura_ricevuta_aperta(uuid, uuid) to authenticated;

-- { "<fattura>": [{ "id", "nome", "il" }, …] }. Un oggetto solo: a righe si fermerebbe a mille.
create or replace function public.fatture_ricevute_lettori(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if auth.uid() is null or public.utente_bloccato() is not false
    or p_company is null or p_company is distinct from public.get_my_company_id()
    or public.puo_vedere_documenti_fornitore() is not true then
    raise exception 'Fatture non disponibili' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_object_agg(x.fattura_id, x.lettori), '{}'::jsonb)
      from (
        select l.fattura_id, jsonb_agg(jsonb_build_object('id', l.user_id,
                 'nome', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
                 'il', l.aperta_il) order by l.aperta_il) as lettori
          from public.fatture_ricevute_letture l
          left join public.profiles p on p.id = l.user_id
         where l.company_id = p_company
         group by l.fattura_id
      ) x
  );
end;
$function$;
revoke all on function public.fatture_ricevute_lettori(uuid) from public, anon;
grant execute on function public.fatture_ricevute_lettori(uuid) to authenticated;

-- La storia già scritta nel registro delle attività. Fuori le righe con `company_cost_id`: lì la
-- lettura può essere cambiata dalla contabilizzazione, e un nome sbagliato è peggio di nessuno.
insert into public.fatture_ricevute_letture (fattura_id, user_id, company_id, aperta_il)
select f.id, l.user_id, f.company_id, max(l.created_at)
  from public.user_action_log l
  join public.fatture_ricevute f on f.id::text = l.record_id and f.company_id = l.company_id
  join auth.users u on u.id = l.user_id
 where l.created_at >= '2026-11-13' and l.tabella = 'fatture_ricevute' and l.azione = 'update'
   and 'da_leggere' = any (l.campi_modificati)
   and not ('company_cost_id' = any (l.campi_modificati))
   and not coalesce(f.da_leggere, f.stato = 'non_letta')
   and not public.has_role(l.user_id, 'super_admin'::public.app_role)
 group by f.id, l.user_id, f.company_id
on conflict do nothing;
