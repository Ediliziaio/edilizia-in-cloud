-- Paghe: chi legge gli stipendi in scadenza, chi collega un account a una persona, chi amministra più aziende.
--
-- 1. Le scadenze nate dai cedolini seguono i permessi della contabilità, oppure quello che già apre il costo
--    delle persone (Costi insieme a Personale). Assistenza e Fornitori aprono le altre scadenze, come prima.
-- 2. L'account di accesso di una persona lo collega un amministratore. Chi gestisce il personale continua a
--    correggere tutto il resto, codice fiscale compreso; nella propria scheda nome, cognome e codice fiscale
--    già scritto li cambia un amministratore, perché sono i dati con cui si riconosce la busta paga.
-- 3. I cedolini si leggono in ogni azienda che si amministra, come i documenti delle paghe.
--
-- Le regole di accesso bloccano le tabelle di autenticazione fino al commit: transazione breve, fuori orario.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

lock table public.scadenze, public.hr_cedolini, public.hr_profili in access exclusive mode;

-- ── 1. Scadenze degli stipendi ───────────────────────────────────────────────────────────────────────────────

drop policy if exists scadenze_lettura on public.scadenze;
create policy scadenze_lettura on public.scadenze for select to authenticated
using (
  public.user_can_read_accountant_company(company_id)
  or (
    company_id = (select public.get_my_company_id())
    and not (select public.utente_e_cliente_esterno())
    and company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
      'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_view_prima_nota', 'can_view_forecast',
      'can_view_cruscotto', 'can_view_controllo_gestione', 'can_manage_payments', 'can_view_costs',
      'can_view_financial_reports', 'can_view_tickets', 'can_manage_suppliers', 'can_edit_settings_suppliers'])))
    and (
      auto_source is distinct from 'stipendio_cedolino'
      or company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
        'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_view_prima_nota', 'can_view_forecast',
        'can_view_cruscotto', 'can_view_controllo_gestione', 'can_manage_payments', 'can_view_financial_reports'])))
      or (
        company_id in (select unnest(public.aziende_con_permesso('can_view_costs')))
        and company_id in (select unnest(public.aziende_con_uno_dei_permessi(array['can_view_employees', 'can_view_persone'])))
      )
    )
  )
);

drop policy if exists scadenze_modifica on public.scadenze;
create policy scadenze_modifica on public.scadenze for update to authenticated
using (
  company_id = (select public.get_my_company_id())
  and not (select public.utente_e_cliente_esterno())
  and company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
    'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments', 'can_edit_tickets',
    'can_edit_settings_suppliers'])))
  and (
    auto_source is distinct from 'stipendio_cedolino'
    or company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
      'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments'])))
  )
)
with check (
  company_id = (select public.get_my_company_id())
  and not (select public.utente_e_cliente_esterno())
  and company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
    'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments', 'can_edit_tickets',
    'can_edit_settings_suppliers'])))
  and (
    auto_source is distinct from 'stipendio_cedolino'
    or company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
      'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments'])))
  )
);

drop policy if exists scadenze_inserimento on public.scadenze;
create policy scadenze_inserimento on public.scadenze for insert to authenticated
with check (
  company_id = (select public.get_my_company_id())
  and not (select public.utente_e_cliente_esterno())
  and company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
    'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments', 'can_edit_tickets',
    'can_edit_settings_suppliers'])))
  and (
    auto_source is distinct from 'stipendio_cedolino'
    or company_id in (select unnest(public.aziende_con_uno_dei_permessi(array[
      'can_view_billing', 'can_view_scadenzario', 'can_view_tesoreria', 'can_manage_payments'])))
  )
);

-- I saldi dello Scadenzario si fermano per tutti se il testo di una regola di lettura non è quello atteso
-- (private.scadenze_saldi_policy_contract). La riga di scadenze_lettura prende il testo appena creato, le altre
-- restano come sono; poi il controllo si esegue, e se non passa si annulla tutta la migrazione.
do $contratto$
declare
  v_percorso text := current_setting('search_path');
  v_def text := pg_get_functiondef('private.scadenze_saldi_policy_contract()'::regprocedure);
  v_inizio constant text := $r$('scadenze','scadenze_lettura','r',true,'{authenticated}'::text[],$r$;
  v_fine constant text := $r$),
('scadenze','scadenze_super_admin',$r$;
  v_da integer := position(v_inizio in v_def);
  v_a integer := position(v_fine in v_def);
  v_regola text;
begin
  if v_da = 0 or v_a <= v_da then
    raise exception 'Il controllo delle regole dello Scadenzario è cambiato: va riallineato a mano.';
  end if;
  -- Il controllo gira con questo percorso, e il testo della regola dipende dal percorso.
  perform set_config('search_path', 'pg_catalog, public', true);
  select pg_get_expr(polqual, polrelid) into strict v_regola from pg_policy
   where polrelid = 'public.scadenze'::regclass and polname = 'scadenze_lettura';
  execute substr(v_def, 1, v_da - 1) || v_inizio || quote_literal(v_regola) || substr(v_def, v_a);
  perform private.scadenze_saldi_policy_contract();
  perform set_config('search_path', v_percorso, true);
end $contratto$;

-- I saldi chiesti per identificativo (scadenze_saldi_per_id) non passano dalle regole della tabella: stessa condizione.
create or replace function private.scadenza_saldo_native_read(r public.scadenze)
returns boolean
language sql stable security definer set search_path to 'pg_catalog', 'public'
as $function$
 select coalesce(public.utente_bloccato()is false
 and public.commercial_ancestor_access(r.company_id,to_jsonb(r))
 and(public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company(r.company_id)
 or(r.company_id=public.get_my_company_id()and not public.utente_e_cliente_esterno()
 and r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_costs','can_view_financial_reports','can_view_tickets','can_manage_suppliers','can_edit_settings_suppliers']))
 and(r.auto_source is distinct from 'stipendio_cedolino'
 or r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_financial_reports']))
 or(r.company_id=any(public.aziende_con_permesso('can_view_costs'))
 and r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_employees','can_view_persone'])))))),false)
$function$;

-- ── 3. Cedolini di ogni azienda che si amministra ────────────────────────────────────────────────────────────
-- Il super admin ha già la sua regola (cedolini_super_admin_all).

drop policy if exists cedolini_admin_all on public.hr_cedolini;
create policy cedolini_admin_all on public.hr_cedolini for all to authenticated
using ((select public.e_amministratore_di(hr_cedolini.company_id)))
with check ((select public.e_amministratore_di(hr_cedolini.company_id)));

-- ── 2. Identità della scheda ─────────────────────────────────────────────────────────────────────────────────

create or replace function private.hr_profilo_identita_verifica(p_prima public.hr_profili, p_dopo public.hr_profili)
returns void
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_nuova boolean := p_prima.id is null;
  v_cf_prima text := upper(nullif(trim(p_prima.codice_fiscale), ''));
  v_cf text := upper(nullif(trim(p_dopo.codice_fiscale), ''));
begin
  if v_uid is null or public.has_role(v_uid, 'super_admin'::public.app_role)
     or public.e_amministratore_di(p_dopo.company_id) then
    return;
  end if;

  if not v_nuova and p_dopo.company_id is distinct from p_prima.company_id then
    raise exception 'La scheda appartiene a un''altra azienda.' using errcode = '42501';
  end if;

  -- L'account: su una scheda nuova vale solo quello che il dipendente ha già.
  if (v_nuova and p_dopo.user_id is not null and not exists (
        select 1 from public.employees e
         where e.id = p_dopo.employee_id and e.company_id = p_dopo.company_id and e.user_id = p_dopo.user_id))
     or (not v_nuova and p_dopo.user_id is distinct from p_prima.user_id) then
    raise exception 'L''account di accesso di una persona lo collega un amministratore.' using errcode = 'P0001';
  end if;

  if (v_nuova and p_dopo.employee_id is not null)
     or (not v_nuova and p_dopo.employee_id is distinct from p_prima.employee_id) then
    if p_prima.employee_id is not null
       or not exists (select 1 from public.employees e where e.id = p_dopo.employee_id and e.company_id = p_dopo.company_id)
       or exists (select 1 from public.hr_profili h where h.employee_id = p_dopo.employee_id and h.id <> p_dopo.id) then
      raise exception 'Questa persona è già collegata a un''altra scheda: la sistema un amministratore.' using errcode = 'P0001';
    end if;
  end if;

  -- La propria scheda.
  if v_uid in (p_dopo.user_id, p_prima.user_id)
     or exists (select 1 from public.employees e where e.id = p_dopo.employee_id and e.user_id = v_uid) then
    if (not v_nuova and (p_dopo.nome is distinct from p_prima.nome or p_dopo.cognome is distinct from p_prima.cognome))
       or (v_cf_prima is not null and v_cf is distinct from v_cf_prima)
       or (v_cf_prima is null and v_cf is not null
           and left(v_cf, 6) is distinct from private.cf_prefisso_persona(p_dopo.cognome, p_dopo.nome)) then
      raise exception 'Nome, cognome e codice fiscale della tua scheda li cambia un amministratore.' using errcode = 'P0001';
    end if;
  end if;
end $function$;

revoke all on function private.hr_profilo_identita_verifica(public.hr_profili, public.hr_profili) from public, anon;
grant execute on function private.hr_profilo_identita_verifica(public.hr_profili, public.hr_profili) to authenticated;

-- Senza SECURITY DEFINER di proposito: si controllano le scritture fatte direttamente da un utente. Le funzioni del
-- database (caricamento delle buste, creazione di un operaio, accessi) hanno i loro controlli e passano da qui
-- col ruolo del proprietario.
create or replace function private.hr_profili_identita_guard()
returns trigger
language plpgsql set search_path to ''
as $function$
begin
  if current_user = 'authenticated' then
    perform private.hr_profilo_identita_verifica(case when tg_op = 'UPDATE' then old end, new);
  end if;
  return new;
end $function$;

revoke all on function private.hr_profili_identita_guard() from public, anon, authenticated;

-- Per ultimo fra i BEFORE: vede anche il dipendente collegato da trg_dipendente_da_scheda.
drop trigger if exists zz_hr_profili_identita on public.hr_profili;
create trigger zz_hr_profili_identita
  before insert or update of company_id, user_id, employee_id, nome, cognome, codice_fiscale on public.hr_profili
  for each row execute function private.hr_profili_identita_guard();

-- Il collegamento automatico per email resta. Fa eccezione quando chi scrive non amministra l'azienda e l'account
-- trovato è il suo, oppure la scheda ha già delle buste: in quei casi l'email si salva e il collegamento lo fa
-- un amministratore.
create or replace function public.fn_employees_autolink_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_pid uuid; v_uid uuid := auth.uid();
begin
  if new.user_id is not null or new.email is null or trim(new.email) = '' then
    return new;
  end if;
  select min(p.id::text)::uuid into v_pid
    from profiles p
   where lower(p.email) = lower(new.email)
     and p.company_id = new.company_id
    having count(distinct p.id) = 1;
  if v_pid is null then return new; end if;
  if exists (select 1 from employees e where e.company_id = new.company_id and e.user_id = v_pid and e.id is distinct from new.id) then
    return new;
  end if;
  if v_uid is not null
     and not public.has_role(v_uid, 'super_admin'::public.app_role)
     and not public.e_amministratore_di(new.company_id)
     and (v_pid = v_uid
          or exists (select 1 from hr_cedolini c where c.employee_id = new.id)
          or exists (select 1 from hr_paghe_documenti d where d.employee_id = new.id)) then
    return new;
  end if;
  new.user_id := v_pid;
  return new;
end $function$;

revoke all on function public.fn_employees_autolink_user() from public, anon, authenticated;
