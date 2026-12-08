set local lock_timeout = '3s';
create or replace function public.campo_contatto_utente(p_user_id uuid, p_company_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select case when p_user_id is null then null
              -- Da un utente: solo colleghi della stessa azienda (07/12/2026).
              when coalesce(auth.role(), '') = 'authenticated'
                   and not (public.account_della_azienda(auth.uid(), p_company_id)
                            and public.account_della_azienda(p_user_id, p_company_id)) then null
              else jsonb_build_object(
           'nome', coalesce(nullif(trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')), ''),
                            nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''),
                            'Senza nome'),
           'telefono', coalesce(nullif(trim(h.telefono), ''), nullif(trim(p.phone), '')))
         end
    from (select 1) x
    left join public.profiles p on p.id = p_user_id
    left join lateral (select h2.nome, h2.cognome, h2.telefono
                         from public.hr_profili h2
                        where h2.user_id = p_user_id and h2.company_id = p_company_id
                        order by h2.attivo desc nulls last
                        limit 1) h on true
$function$;

create or replace function public.campo_contatto_profilo(p_hr_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
           'nome', coalesce(nullif(trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')), ''), 'Senza nome'),
           'telefono', coalesce(nullif(trim(h.telefono), ''), nullif(trim(p.phone), '')))
    from public.hr_profili h
    left join public.profiles p on p.id = h.user_id
   where h.id = p_hr_id
     -- Da un utente: solo profili di un'azienda di cui fa parte (07/12/2026).
     and (coalesce(auth.role(), '') <> 'authenticated'
          or public.account_della_azienda(auth.uid(), h.company_id))
$function$;

do $g$
declare f text;
begin
  foreach f in array array[
    'public.campo_mie_squadre()',
    'public.campo_mie_squadre_capo()',
    'public.campo_mie_squadre_esterne()',
    'public._solo_ufficio()',
    'public.puo_vedere_clienti(uuid)',
    'public.clienti_solo_assegnati(uuid)',
    'public.callcenter_operatori_ammessi(uuid, uuid)',
    'public.campo_contatto_utente(uuid, uuid)',
    'public.campo_contatto_profilo(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end
$g$;;
