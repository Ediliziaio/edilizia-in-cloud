-- L'audit documentale deve rispettare la sola lettura anche via Data API.
-- Policy additive/restrittive: non concedono nuovi accessi e non cambiano SELECT,
-- tenant, ruoli d'ufficio o blocco utenti. Il worker usa service_role e resta
-- soggetto ai controlli applicativi, senza rientrare nel ruolo authenticated.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

drop policy if exists document_analysis_readonly_insert on public.document_analysis_results;
create policy document_analysis_readonly_insert on public.document_analysis_results
  as restrictive for insert to authenticated
  with check (not public.utente_sola_lettura(company_id));

drop policy if exists document_analysis_readonly_update on public.document_analysis_results;
create policy document_analysis_readonly_update on public.document_analysis_results
  as restrictive for update to authenticated
  using (not public.utente_sola_lettura(company_id))
  with check (not public.utente_sola_lettura(company_id));

drop policy if exists document_analysis_readonly_delete on public.document_analysis_results;
create policy document_analysis_readonly_delete on public.document_analysis_results
  as restrictive for delete to authenticated
  using (not public.utente_sola_lettura(company_id));
