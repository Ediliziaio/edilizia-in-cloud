-- Personale & HR: le regole di riga seguono il permesso, non il ruolo
--
-- Il modulo Personale era a due velocità: l'interfaccia lo apriva a chi ha
-- «Personale & HR», il database lo riservava agli amministratori
-- (`e_amministratore_di`). Risultato: lo staff con il permesso vedeva la
-- pagina, la tendina delle persone restava vuota (vedeva solo la propria
-- scheda) e ogni salvataggio finiva in 42501 → «non hai i permessi per questa
-- operazione». Segnalato il 30/11/2026 da un'utente di un'azienda cliente.
--
-- Qui le tabelle del modulo passano al permesso: `can_view_persone` per
-- leggere, `can_edit_persone` (nato con 20290708100000) per scrivere.
-- `aziende_con_permesso` dice già di sì ad amministratori e super admin, e il
-- trigger spegne `can_edit_persone` a chi è in sola lettura: le due liste
-- bastano, e si calcolano una volta per query, non una per riga.
--
-- Restano agli amministratori, di proposito: hr_cedolini e hr_paghe_*
-- (caricamenti, documenti, movimenti, riconciliazioni), perché sono dati
-- retributivi; e la chiusura del mese HR (hr_chiusure_mensili,
-- hr_chiusure_storico), che blocca le presenze e apre le paghe.
--
-- Le regole «self» esistenti (il dipendente che vede o inserisce le proprie
-- righe) non vengono toccate.

do $$
declare
  t text;
  -- Tabelle del modulo con `company_id` sulla riga.
  tabelle text[] := array[
    'hr_profili', 'hr_mansioni', 'hr_assenze', 'hr_assenze_eventi',
    'hr_timbrature', 'hr_task', 'hr_richieste', 'hr_kpi',
    'hr_rimborsi_km', 'hr_buoni_pasto', 'hr_impostazioni_benefit',
    'hr_benefit_storico',
    'hr_documenti', 'hr_giornate',
    'hr_candidati', 'hr_candidati_colloqui', 'hr_candidatura_forms', 'hr_selezione_fasi'
  ];
begin
  foreach t in array tabelle loop
    execute format('drop policy if exists %I on public.%I', t || '_persone_lettura', t);
    execute format('drop policy if exists %I on public.%I', t || '_persone_gestione', t);
    execute format($sql$
      create policy %I on public.%I for select to authenticated
      using (company_id in (select unnest(public.aziende_con_permesso('can_view_persone')))
             and not (select public.utente_e_cliente_esterno()))
    $sql$, t || '_persone_lettura', t);
    execute format($sql$
      create policy %I on public.%I for all to authenticated
      using (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
             and not (select public.utente_e_cliente_esterno()))
      with check (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
             and not (select public.utente_e_cliente_esterno()))
    $sql$, t || '_persone_gestione', t);
  end loop;
end $$;

-- Le vecchie regole, ora comprese nelle nuove: «solo amministratore» per il
-- grosso del modulo, e quelle che davano la scrittura alla sola visibilità.
drop policy if exists hr_profili_admin               on public.hr_profili;
drop policy if exists hr_mansioni_admin              on public.hr_mansioni;
drop policy if exists hr_assenze_admin               on public.hr_assenze;
drop policy if exists hr_assenze_admin               on public.hr_assenze_eventi;
drop policy if exists hr_timbrature_admin            on public.hr_timbrature;
drop policy if exists hr_task_admin                  on public.hr_task;
drop policy if exists hr_richieste_admin             on public.hr_richieste;
drop policy if exists hr_kpi_admin                   on public.hr_kpi;
drop policy if exists hrk_admin_all                  on public.hr_rimborsi_km;
drop policy if exists hbp_admin_all                  on public.hr_buoni_pasto;
drop policy if exists hib_write                      on public.hr_impostazioni_benefit;
drop policy if exists hr_benefit_storico_leggi       on public.hr_benefit_storico;
drop policy if exists hr_documenti_admin             on public.hr_documenti;
drop policy if exists hr_giornate_hr                 on public.hr_giornate;
drop policy if exists hr_candidati_admin             on public.hr_candidati;
drop policy if exists hr_candidati_colloqui_admin    on public.hr_candidati_colloqui;
drop policy if exists hr_candidatura_forms_admin     on public.hr_candidatura_forms;
drop policy if exists hr_selezione_fasi_admin        on public.hr_selezione_fasi;

-- Sedi e festività: la lettura è di tutta l'azienda e resta com'è, cambia solo
-- chi può scrivere.
drop policy if exists hr_sedi_scrittura              on public.hr_sedi;
drop policy if exists hr_sedi_persone_gestione       on public.hr_sedi;
create policy hr_sedi_persone_gestione on public.hr_sedi
  for all to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
         and not (select public.utente_e_cliente_esterno()))
  with check (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
         and not (select public.utente_e_cliente_esterno()));

drop policy if exists hr_festivita_scrittura         on public.hr_festivita;
drop policy if exists hr_festivita_persone_gestione  on public.hr_festivita;
create policy hr_festivita_persone_gestione on public.hr_festivita
  for all to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
         and not (select public.utente_e_cliente_esterno()))
  with check (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone')))
         and not (select public.utente_e_cliente_esterno()));

-- ── Le due figlie senza `company_id` ──────────────────────────────────────

-- Valori dei KPI: l'azienda la dice il KPI padre.
drop policy if exists hr_kpi_valori_admin            on public.hr_kpi_valori;
drop policy if exists hr_kpi_valori_persone_lettura  on public.hr_kpi_valori;
drop policy if exists hr_kpi_valori_persone_gestione on public.hr_kpi_valori;

create policy hr_kpi_valori_persone_lettura on public.hr_kpi_valori
  for select to authenticated
  using (exists (select 1 from public.hr_kpi k
                  where k.id = hr_kpi_valori.kpi_id
                    and public.puo_vedere_persone(k.company_id)));

create policy hr_kpi_valori_persone_gestione on public.hr_kpi_valori
  for all to authenticated
  using (exists (select 1 from public.hr_kpi k
                  where k.id = hr_kpi_valori.kpi_id
                    and public.puo_modificare_persone(k.company_id)))
  with check (exists (select 1 from public.hr_kpi k
                       where k.id = hr_kpi_valori.kpi_id
                         and public.puo_modificare_persone(k.company_id)));

-- Passi di inserimento: l'azienda la dice la scheda del dipendente.
-- La lettura (`hr_steps_lettura`) già seguiva «Personale & HR»: resta.
drop policy if exists hr_steps_admin                      on public.hr_onboarding_steps;
drop policy if exists hr_onboarding_steps_persone_gestione on public.hr_onboarding_steps;

create policy hr_onboarding_steps_persone_gestione on public.hr_onboarding_steps
  for all to authenticated
  using (exists (select 1 from public.employees e
                  where e.id = hr_onboarding_steps.employee_id
                    and public.puo_modificare_persone(e.company_id)))
  with check (exists (select 1 from public.employees e
                       where e.id = hr_onboarding_steps.employee_id
                         and public.puo_modificare_persone(e.company_id)));

-- ── Lo storage dei documenti del personale ────────────────────────────────
-- Prima cartella = azienda, come prima: leggere con «Personale & HR»,
-- caricare ed eliminare con «Modifica».
drop policy if exists hr_doc_storage_admin     on storage.objects;
drop policy if exists hr_doc_storage_lettura   on storage.objects;
drop policy if exists hr_doc_storage_gestione  on storage.objects;

create policy hr_doc_storage_lettura on storage.objects
  for select to authenticated
  using (bucket_id = 'hr-documenti'
         and (storage.foldername(name))[1] = ((select public.get_my_company_id()))::text
         and (select public.puo_vedere_persone((select public.get_my_company_id()))));

create policy hr_doc_storage_gestione on storage.objects
  for all to authenticated
  using (bucket_id = 'hr-documenti'
         and (storage.foldername(name))[1] = ((select public.get_my_company_id()))::text
         and (select public.puo_modificare_persone((select public.get_my_company_id()))))
  with check (bucket_id = 'hr-documenti'
         and (storage.foldername(name))[1] = ((select public.get_my_company_id()))::text
         and (select public.puo_modificare_persone((select public.get_my_company_id()))));
