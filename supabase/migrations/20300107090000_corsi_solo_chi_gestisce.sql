-- I corsi li scrive solo chi ha il permesso di gestirli; ognuno vede e aggiorna solo il proprio avanzamento.
-- NON ancora applicata (22/12/2026).
-- Prima il permesso era solo nella pagina: chiunque avesse un accesso all'azienda poteva riscrivere o eliminare i corsi,
-- vedere e cambiare le iscrizioni dei colleghi, caricare e togliere i file. I clienti esterni potevano leggere i file.
-- Nel registro, al 22/12/2026, i 128 salvataggi sono tutti di amministratori o di persone con il permesso: nessuno perde qualcosa che usa.
set local lock_timeout = '3s';

-- La stessa regola della pagina (canCreateCourses): «Crea corsi» oppure «Gestisce il Portale». È un elenco, non una domanda per
-- riga: nelle regole si calcola una volta sola per lettura, anche con migliaia di iscrizioni.
create or replace function private.corsi_gestibili() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select x.company_id
    from (select p.company_id from public.profiles p where p.id = auth.uid()
          union
          select m.company_id from public.multi_company_access m
           where m.user_id = auth.uid() and m.status = 'active' and (m.expires_at is null or m.expires_at > now())) x
   where x.company_id is not null
     and (public.has_permission_for_company(auth.uid(), 'can_manage_portal', x.company_id)
       or public.has_permission_for_company(auth.uid(), 'can_create_courses', x.company_id));
$$;
revoke all on function private.corsi_gestibili() from public, anon;
grant execute on function private.corsi_gestibili() to authenticated, service_role;

-- ── Corsi, moduli, contenuti: leggere resta com'era, scrivere no ────────────
do $b$
declare
  t text;
  regola constant text := '((select public.has_role((select auth.uid()), ''super_admin''::public.app_role)) or company_id in (select private.corsi_gestibili()))';
begin
  foreach t in array array['portal_courses', 'portal_course_modules', 'portal_course_assets'] loop
    execute format('drop policy if exists corsi_inserisce_chi_gestisce on public.%I', t);
    execute format('drop policy if exists corsi_modifica_chi_gestisce on public.%I', t);
    execute format('drop policy if exists corsi_elimina_chi_gestisce on public.%I', t);
    execute format('create policy corsi_inserisce_chi_gestisce on public.%I as restrictive for insert to authenticated with check (%s)', t, regola);
    execute format('create policy corsi_modifica_chi_gestisce on public.%I as restrictive for update to authenticated using (%s) with check (%s)', t, regola, regola);
    execute format('create policy corsi_elimina_chi_gestisce on public.%I as restrictive for delete to authenticated using (%s)', t, regola);
  end loop;

  -- ── Iscrizioni: la propria, o tutte se si gestisce. Eliminarle solo chi gestisce ──
  drop policy if exists iscrizioni_legge_le_sue on public.portal_course_enrollments;
  drop policy if exists iscrizioni_inserisce_la_sua on public.portal_course_enrollments;
  drop policy if exists iscrizioni_modifica_la_sua on public.portal_course_enrollments;
  drop policy if exists iscrizioni_elimina_chi_gestisce on public.portal_course_enrollments;
  execute format('create policy iscrizioni_legge_le_sue on public.portal_course_enrollments as restrictive for select to authenticated using (user_id = (select auth.uid()) or %s)', regola);
  execute format('create policy iscrizioni_inserisce_la_sua on public.portal_course_enrollments as restrictive for insert to authenticated with check (user_id = (select auth.uid()) or %s)', regola);
  execute format('create policy iscrizioni_modifica_la_sua on public.portal_course_enrollments as restrictive for update to authenticated using (user_id = (select auth.uid()) or %s) with check (user_id = (select auth.uid()) or %s)', regola, regola);
  execute format('create policy iscrizioni_elimina_chi_gestisce on public.portal_course_enrollments as restrictive for delete to authenticated using (%s)', regola);

  -- ── Registro delle attività: ognuno scrive a nome suo, nessuno lo riscrive ──
  drop policy if exists attivita_legge_le_sue on public.portal_course_activity;
  drop policy if exists attivita_scrive_a_nome_suo on public.portal_course_activity;
  drop policy if exists attivita_non_si_modifica on public.portal_course_activity;
  drop policy if exists attivita_non_si_elimina on public.portal_course_activity;
  execute format('create policy attivita_legge_le_sue on public.portal_course_activity as restrictive for select to authenticated using (actor_id = (select auth.uid()) or %s)', regola);
  create policy attivita_scrive_a_nome_suo on public.portal_course_activity as restrictive for insert to authenticated with check (actor_id = (select auth.uid()));
  create policy attivita_non_si_modifica on public.portal_course_activity as restrictive for update to authenticated using ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role)));
  create policy attivita_non_si_elimina on public.portal_course_activity as restrictive for delete to authenticated using ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role)));
end $b$;

-- Chi segue un corso segna quanto ha fatto, ma non si sposta la scadenza e non risulta assegnato da qualcun altro.
create or replace function private.iscrizione_scadenza_di_chi_gestisce() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.has_role(auth.uid(), 'super_admin'::public.app_role)
     or new.company_id in (select private.corsi_gestibili()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.assigned_by := null;
    new.due_at := null;
  else
    new.assigned_by := old.assigned_by;
    new.due_at := old.due_at;
  end if;
  return new;
end $$;
revoke all on function private.iscrizione_scadenza_di_chi_gestisce() from public, anon, authenticated;
drop trigger if exists trg_iscrizione_scadenza on public.portal_course_enrollments;
create trigger trg_iscrizione_scadenza before insert or update on public.portal_course_enrollments
  for each row execute function private.iscrizione_scadenza_di_chi_gestisce();

-- ── I file dei corsi ────────────────────────────────────────────────────────
drop policy if exists portal_materials_company_insert on storage.objects;
create policy portal_materials_company_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato())
  and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (storage.foldername(name))[1] in (select c::text from private.corsi_gestibili() c)));

drop policy if exists portal_materials_company_update on storage.objects;
create policy portal_materials_company_update on storage.objects for update to authenticated using (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato())
  and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (storage.foldername(name))[1] in (select c::text from private.corsi_gestibili() c))
) with check (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato())
  and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (storage.foldername(name))[1] in (select c::text from private.corsi_gestibili() c)));

drop policy if exists portal_materials_company_delete on storage.objects;
create policy portal_materials_company_delete on storage.objects for delete to authenticated using (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato())
  and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (storage.foldername(name))[1] in (select c::text from private.corsi_gestibili() c)));

-- Leggerli: chi lavora in azienda. Fuori i clienti, chi è bloccato e chi ha un accesso scaduto.
drop policy if exists portal_materials_company_read on storage.objects;
create policy portal_materials_company_read on storage.objects for select to authenticated using (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato()) and not (select public.utente_e_cliente_esterno())
  and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or (storage.foldername(name))[1] in (
      select p.company_id::text from public.profiles p where p.id = (select auth.uid())
      union
      select m.company_id::text from public.multi_company_access m
       where m.user_id = (select auth.uid()) and m.status = 'active' and (m.expires_at is null or m.expires_at > now()))));

drop policy if exists portal_materials_grant_read on storage.objects;
create policy portal_materials_grant_read on storage.objects for select to authenticated using (
  bucket_id = 'portal-materials' and not (select public.utente_bloccato()) and not (select public.utente_e_cliente_esterno())
  and exists (
    select 1 from public.portal_course_grants g
     where g.source_company_id::text = (storage.foldername(objects.name))[1]
       and g.course_id = (storage.foldername(objects.name))[2]
       and g.status = 'granted'
       and g.target_company_id in (
         select p.company_id from public.profiles p where p.id = (select auth.uid())
         union
         select m.company_id from public.multi_company_access m
          where m.user_id = (select auth.uid()) and m.status = 'active' and (m.expires_at is null or m.expires_at > now()))));
