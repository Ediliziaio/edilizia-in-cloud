-- Le ricette dei materiali si leggono anche dall'area admin (09/12/2026)
--
-- `materiali_utente_in_azienda` pretende l'appartenenza vera: profiles.company_id = l'azienda.
-- Il super admin che entra in un'azienda da «Stai visualizzando» NON ce l'ha — quella è una lente
-- del browser, non un'appartenenza sul server — e leggeva zero righe da sette tabelle. Non dava
-- errore: dava elenchi vuoti. Sulla schermata «Genera dal computo» questo si vedeva così: tutte le
-- voci contate come «da scomporre», i materiali contati in meno, e il pulsante «Proponi con l'AI»
-- che invitava a una chiamata a pagamento il cui esito non sarebbe mai comparso. Il 09/12/2026 su
-- DEMO2-0025 sono state prodotte e salvate 40 ricette con 61 componenti senza che lo schermo
-- cambiasse di una riga.
--
-- Si apre la LETTURA, non la scrittura: `e_super_admin_dentro` vale solo per l'azienda in cui il
-- super admin è dentro adesso (get_effective_company_id), non per tutte insieme, ed è già la regola
-- di sedici tabelle. Le regole di insert, update e delete restano come sono: dall'area admin si
-- guarda, non si scrive.

create or replace function public.materiali_puo_leggere_azienda(_company uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.materiali_utente_in_azienda(_company)
      or public.e_super_admin_dentro(_company);
$$;

revoke all on function public.materiali_puo_leggere_azienda(uuid) from public, anon;
grant execute on function public.materiali_puo_leggere_azienda(uuid) to authenticated, service_role;

comment on function public.materiali_puo_leggere_azienda(uuid) is
  'Chi legge le ricette e i conteggi dei materiali: chi è dell''azienda, più il super admin dentro quell''azienda. Solo lettura: scrivere resta a materiali_utente_in_azienda.';

-- Le sette regole di SELECT. La forma `(select …)` è voluta: la regola si valuta una volta per
-- query, non una volta per riga.
drop policy if exists scomposizioni_voce_select on public.scomposizioni_voce;
create policy scomposizioni_voce_select on public.scomposizioni_voce for select
  using ((select public.materiali_puo_leggere_azienda(scomposizioni_voce.company_id)));

drop policy if exists scomposizioni_voce_componenti_select on public.scomposizioni_voce_componenti;
create policy scomposizioni_voce_componenti_select on public.scomposizioni_voce_componenti for select
  using ((select public.materiali_puo_leggere_azienda(scomposizioni_voce_componenti.company_id)));

drop policy if exists planimetrie_conteggi_select on public.planimetrie_conteggi;
create policy planimetrie_conteggi_select on public.planimetrie_conteggi for select
  using ((select public.materiali_puo_leggere_azienda(planimetrie_conteggi.company_id)));

drop policy if exists materiali_generazioni_select on public.materiali_generazioni;
create policy materiali_generazioni_select on public.materiali_generazioni for select
  using ((select public.materiali_puo_leggere_azienda(materiali_generazioni.company_id)));

drop policy if exists materiali_fasi_validazione_select on public.materiali_fasi_validazione;
create policy materiali_fasi_validazione_select on public.materiali_fasi_validazione for select
  using ((select public.materiali_puo_leggere_azienda(materiali_fasi_validazione.company_id)));

drop policy if exists dwg_mappa_blocchi_select on public.dwg_mappa_blocchi;
create policy dwg_mappa_blocchi_select on public.dwg_mappa_blocchi for select
  using ((select public.materiali_puo_leggere_azienda(dwg_mappa_blocchi.company_id)));

-- Qui il controllo sulla commessa resta: il super admin legge le variazioni dell'azienda in cui è
-- dentro, ma solo delle commesse che può vedere.
drop policy if exists materiali_variazioni_leggi on public.materiali_variazioni;
create policy materiali_variazioni_leggi on public.materiali_variazioni for select
  using ((select public.materiali_puo_leggere_azienda(materiali_variazioni.company_id))
         and (select public.puo_vedere_commessa(materiali_variazioni.order_id)));
