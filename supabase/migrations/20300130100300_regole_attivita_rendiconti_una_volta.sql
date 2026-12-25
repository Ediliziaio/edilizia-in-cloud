-- Attività, rendiconti e prima nota: le regole di accesso si ricalcolavano da capo a ogni riga.
--
-- Misurato il 24/12/2026 in produzione: v_rendiconti_giornalieri 1,6 s per 208 rendiconti,
-- attivita_elenco_pagina 1,0 s e attivita_posta 0,7 s su 1.420 attività. Per ogni riga la tabella veniva
-- trasformata in jsonb due volte e si richiedeva se l'utente è membro dell'azienda e se l'azienda ha regole
-- commerciali, se ha il permesso, se vede tutte le commesse: la risposta dipende solo da (utente, azienda),
-- quindi si chiede una volta per lettura.
--
-- Nessun permesso cambia: la corsia rapida vale solo dove le funzioni di prima rispondono sì per certo;
-- ogni altra riga passa dalle stesse funzioni di prima, con gli stessi argomenti. La riga non si rilegge
-- mai, quindi INSERT … RETURNING continua a passare.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100300_regole_attivita_rendiconti_una_volta.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
do $conserva$
begin
  if to_regprocedure('private.commercial_aziende_senza_regole()') is not null then return; end if;
  perform set_config('search_path','',true);
  insert into private.definizioni_sostituite(versione,oggetto,definizione)
    select '20300130100300',p.polname||' su '||p.polrelid::regclass::text,
           format('alter policy %I on %s using (%s)',p.polname,p.polrelid::regclass,pg_get_expr(p.polqual,p.polrelid))
           ||case when p.polwithcheck is null then '' else format(' with check (%s)',pg_get_expr(p.polwithcheck,p.polrelid)) end
      from pg_policy p
     where (p.polname='commercial_ancestor_select' and p.polrelid in ('public.tasks'::regclass,'public.rendiconti_giornalieri'::regclass,'public.appalto_rendiconto_righe'::regclass,'public.prima_nota_entries'::regclass))
        or (p.polname='rg_lettura' and p.polrelid='public.rendiconti_giornalieri'::regclass)
        or (p.polname='arr_lettura' and p.polrelid='public.appalto_rendiconto_righe'::regclass)
        or (p.polname='prima_nota_entries_lettura_authenticated' and p.polrelid='public.prima_nota_entries'::regclass)
        or (p.polname in ('commercial_child_scope','tasks_lettura_authenticated','Staff can view team tasks if permitted','Staff can manage tasks if permitted') and p.polrelid='public.tasks'::regclass)
    on conflict do nothing;
end $conserva$;

-- Aziende di cui l'utente è membro e che non hanno regole commerciali: qui commercial_row_access e
-- commercial_ancestor_access rispondono sì alla prima domanda, qualunque sia la riga.
create or replace function private.commercial_aziende_senza_regole()
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then return '{}'; end if;
  return coalesce((select array_agg(a.id) from (
    select p.company_id id from public.profiles p where p.id=v_uid and p.company_id is not null
    union
    select m.company_id from public.multi_company_access m where m.user_id=v_uid and m.status='active') a
    where private.commercial_member(v_uid,a.id) and not private.commercial_governo_attivo(a.id)),'{}');
end $function$;

-- Le aziende dell'utente: per queste la risposta sul permesso, sì o no, è in aziende_con_diritto e non si richiede
-- riga per riga. Chi il permesso non ce l'ha aspettava un «no» per ogni attività (quasi 1 secondo su 3.300).
create or replace function private.aziende_dell_utente()
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
begin
  return coalesce((select array_agg(a.id) from (
    select p.company_id id from public.profiles p where p.id=auth.uid() and p.company_id is not null
    union
    select m.company_id from public.multi_company_access m where m.user_id=auth.uid() and m.status='active') a),'{}');
end $function$;

-- Aziende dell'utente in cui has_permission_for_company dice sì per quel permesso.
create or replace function private.aziende_con_diritto(p_permesso text)
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then return '{}'; end if;
  return coalesce((select array_agg(a.id) from (
    select p.company_id id from public.profiles p where p.id=v_uid and p.company_id is not null
    union
    select m.company_id from public.multi_company_access m where m.user_id=v_uid and m.status='active') a
    where public.has_permission_for_company(v_uid,p_permesso,a.id)),'{}');
end $function$;

-- Aziende in cui l'utente vede ogni commessa: ha il permesso e can_see_order dice sì anche senza sapere quale.
-- Chi ha limiti (solo cantiere, solo il proprio magazzino) non entra qui e passa da puo_vedere_commessa.
create or replace function private.aziende_con_tutte_le_commesse()
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if public.utente_bloccato() or public.utente_e_cliente_esterno()
     or public.can_see_order(null::uuid,null::uuid,null::uuid) is not true then return '{}'; end if;
  return private.aziende_con_diritto('can_view_orders')||private.aziende_con_diritto('can_edit_orders');
end $function$;

create or replace function private.commessa_in_azienda(p_commessa uuid, p_azienda uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $function$
begin
  return exists(select 1 from public.orders o where o.id=p_commessa and o.company_id=p_azienda);
end $function$;

revoke all on function private.aziende_con_tutte_le_commesse() from public,anon;
revoke all on function private.commessa_in_azienda(uuid,uuid) from public,anon;
grant execute on function private.aziende_con_tutte_le_commesse() to authenticated,service_role;
grant execute on function private.commessa_in_azienda(uuid,uuid) to authenticated,service_role;
revoke all on function private.commercial_aziende_senza_regole() from public,anon;
revoke all on function private.aziende_con_diritto(text) from public,anon;
revoke all on function private.aziende_dell_utente() from public,anon;
grant execute on function private.commercial_aziende_senza_regole() to authenticated,service_role;
grant execute on function private.aziende_con_diritto(text) to authenticated,service_role;
grant execute on function private.aziende_dell_utente() to authenticated,service_role;

do $regole$
declare t text; r record; v_testo text; v_nuovo text;
begin
  -- Con lo schema scritto per intero, il testo delle regole è lo stesso in ogni sessione.
  perform set_config('search_path','',true);
  foreach t in array array['tasks','rendiconti_giornalieri','appalto_rendiconto_righe','prima_nota_entries'] loop
    execute format('lock table public.%I in access exclusive mode',t);
    execute format('alter policy commercial_ancestor_select on public.%1$I using (company_id = any((select private.commercial_aziende_senza_regole())::uuid[]) or public.commercial_ancestor_access(company_id,to_jsonb(%1$I.*)))',t);
  end loop;
  alter policy commercial_child_scope on public.tasks
    using (company_id = any((select private.commercial_aziende_senza_regole())::uuid[]) or public.commercial_row_access(company_id,to_jsonb(tasks.*)))
    with check (public.commercial_row_access(company_id,to_jsonb(tasks.*)));
  alter policy rg_lettura on public.rendiconti_giornalieri
    using ((not (select public.utente_e_cliente_esterno())) and (not (select public.utente_bloccato()))
      and ((company_id = any((select private.aziende_con_tutte_le_commesse())::uuid[]) and private.commessa_in_azienda(order_id,company_id))
           or public.puo_vedere_commessa(order_id))
      and case when company_id = any((select private.aziende_dell_utente())::uuid[])
               then company_id = any((select private.aziende_con_diritto('can_view_order_amounts'))::uuid[])
               else public.has_permission_for_company((select auth.uid()),'can_view_order_amounts',company_id) end);
  alter policy arr_lettura on public.appalto_rendiconto_righe
    using ((not (select public.utente_e_cliente_esterno())) and ((company_id = any((select private.aziende_con_tutte_le_commesse())::uuid[]) and private.commessa_in_azienda(order_id,company_id))
           or public.puo_vedere_commessa(order_id))
      and case when company_id = any((select private.aziende_dell_utente())::uuid[])
               then company_id = any((select private.aziende_con_diritto('can_view_order_amounts'))::uuid[])
               else public.has_permission_for_company((select auth.uid()),'can_view_order_amounts',company_id) end);
  -- Prima nota: la stessa regola, con davanti le domande che valgono per tutta la lettura. L'accesso dello studio
  -- esterno, che si chiede riga per riga, serve solo a chi non è dell'azienda.
  alter policy prima_nota_entries_lettura_authenticated on public.prima_nota_entries
    using (((company_id = (select public.get_my_company_id()))
        and ((select public.has_role((select auth.uid()),'super_admin'::public.app_role))
          or (select public.e_amministratore_di(public.get_my_company_id()))
          or (select public.has_permission((select auth.uid()),'can_view_prima_nota'))))
      or public.user_can_read_accountant_company(company_id));
  -- Attività: «vede quelle di tutti?» e «ha il permesso in quell'azienda?» si chiedono una volta.
  -- Con assegnatario nullo check_*_visibility dice sì solo a chi le vede tutte: per gli altri resta la domanda di prima.
  for r in select p.polname,pg_get_expr(p.polqual,p.polrelid) testo from pg_policy p
            where p.polrelid='public.tasks'::regclass
              and p.polname in ('tasks_lettura_authenticated','Staff can view team tasks if permitted','Staff can manage tasks if permitted') loop
    if strpos(r.testo,'NULL::uuid')>0 then continue; end if;
    v_testo:=r.testo;
    foreach t in array array['staff','office'] loop
      v_nuovo:=replace(v_testo,format('public.check_%s_visibility(( SELECT auth.uid() AS uid), assigned_to)',t),
        format('((( SELECT public.check_%1$s_visibility(( SELECT auth.uid() AS uid), NULL::uuid)) IS TRUE) OR public.check_%1$s_visibility(( SELECT auth.uid() AS uid), assigned_to))',t));
      if v_nuovo=v_testo then raise exception 'Regola % delle attività: controllo % non riconosciuto',r.polname,t; end if;
      v_testo:=v_nuovo;
    end loop;
    v_testo:=replace(v_testo,'public.has_permission_for_company(( SELECT auth.uid() AS uid), ''can_view_team_tasks''::text, company_id)',
      '(CASE WHEN company_id = ANY (( SELECT private.aziende_dell_utente())::uuid[]) THEN company_id = ANY (( SELECT private.aziende_con_diritto(''can_view_team_tasks''::text))::uuid[]) ELSE public.has_permission_for_company(( SELECT auth.uid() AS uid), ''can_view_team_tasks''::text, company_id) END)');
    if r.polname like 'Staff can view%' and strpos(v_testo,'aziende_con_diritto')=0 then raise exception 'Regola % delle attività: permesso non riconosciuto',r.polname; end if;
    execute format('alter policy %I on public.tasks using (%s)',r.polname,v_testo);
  end loop;
end $regole$;
