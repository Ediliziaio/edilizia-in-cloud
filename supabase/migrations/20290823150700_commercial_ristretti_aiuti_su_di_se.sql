-- 20290821170000_commercial_ristretti_aiuti_su_di_se.sql
--
-- Seguito di 20290821160000 (07/12/2026). Un utente non amministratore di un'azienda con le
-- regole commerciali configurate (oggi solo BeMade) prende il ramo «invoker» delle funzioni
-- protette (private.commercial_rls_rpc_*): la stessa funzione, ma con i diritti dell'utente.
-- Quei rami chiamano aiuti chiusi ad authenticated e falliscono con 42501: l'app di campo
-- («dove lavori oggi», chi lavora, interventi, squadra) e, per i commerciali di BeMade, la
-- coda e i numeri del call center e l'elenco clienti.
--
-- Si aprono ad authenticated SOLO gli aiuti che rispondono sulla persona che chiama o che si
-- controllano da sé:
--   campo_mie_squadre, campo_mie_squadre_capo, campo_mie_squadre_esterne — le squadre
--     dell'utente (miei_hr_profili / auth.uid());
--   _solo_ufficio — solleva un errore per chi è solo di campo, non legge niente;
--   puo_vedere_clienti, clienti_solo_assegnati — il permesso e i clienti assegnati
--     all'utente stesso;
--   callcenter_operatori_ammessi — fa già assert_company_access e controlla il permesso.
-- campo_contatto_utente e campo_contatto_profilo davano nome e telefono di lavoro di
-- QUALSIASI persona: prima di aprirli, chiamati da un utente rispondono solo per colleghi di
-- un'azienda di cui l'utente fa parte (il server resta com'era). Restano chiusi gli aiuti che
-- scrivono per altri (campo_notifica) o leggono dati di terzi senza controllo.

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
$g$;
