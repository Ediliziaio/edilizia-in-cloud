-- cost_categories: anche chi gestisce gli acquisti, come company_costs (09/12/2026).
--
-- `20290315100000_costi_anche_a_chi_gestisce_acquisti.sql` ha allineato `company_costs` perché
-- l'app considera «può vedere i costi» can_view_costs OPPURE can_manage_purchasing
-- (usePermissions: canViewCosts). `cost_categories` è rimasta indietro con il solo
-- can_view_costs: chi ha solo «Gestione acquisti» vede il pulsante «+ Nuovo conto di costo…»
-- in ContoDiCosto.tsx, ContoPerRiga.tsx e UsciteSenzaFattura.tsx (tutti e tre promettono già
-- «serve il permesso Costi o Gestione acquisti» nel messaggio d'errore), ma l'insert sulla
-- tabella torna 42501: la promessa del messaggio non era mantenuta dall'RLS.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

drop policy if exists "Permesso costi: categorie legge" on public.cost_categories;
create policy "Permesso costi: categorie legge" on public.cost_categories
  for select to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing'))));

drop policy if exists "Permesso costi: categorie inserisce" on public.cost_categories;
create policy "Permesso costi: categorie inserisce" on public.cost_categories
  for insert to authenticated
  with check (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing')))
    and not public.utente_sola_lettura(company_id)
  );

drop policy if exists "Permesso costi: categorie modifica" on public.cost_categories;
create policy "Permesso costi: categorie modifica" on public.cost_categories
  for update to authenticated
  using (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing')))
    and not public.utente_sola_lettura(company_id)
  )
  with check (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing')))
    and not public.utente_sola_lettura(company_id)
  );

drop policy if exists "Permesso costi: categorie elimina" on public.cost_categories;
create policy "Permesso costi: categorie elimina" on public.cost_categories
  for delete to authenticated
  using (
    company_id in (select unnest(public.aziende_con_permesso('can_view_costs') || public.aziende_con_permesso('can_manage_purchasing')))
    and not public.utente_sola_lettura(company_id)
  );
