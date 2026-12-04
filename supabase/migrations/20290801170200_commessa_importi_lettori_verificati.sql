-- L'elenco dei lettori scoperti va tenuto pulito, o non segnala più niente.
--
-- `private.commessa_importi_lettori_scoperti` (20290801170000) trova le
-- funzioni non definer che leggono le colonne protette di `orders` cercando il
-- nome della colonna nel testo della funzione. È una ricerca testuale, quindi
-- prende anche chi nomina `orders` e, per un'ALTRA tabella, una colonna che si
-- chiama come una protetta: `vat_rate` sulle squadre esterne o sulle righe
-- d'acquisto, `payment_terms` sull'ordine al fornitore. Sono 4 casi, controllati
-- uno per uno il 02/12/2026: nessuno legge una colonna protetta DA `orders`.
--
-- Senza l'elenco delle esclusioni la vista nasce con 4 righe false e la guardia
-- su `commercial_resource_policies` non si potrebbe più soddisfare: il segnale
-- diventerebbe rumore e nessuno lo guarderebbe più. Le esclusioni stanno in
-- tabella col MOTIVO scritto, come `funzioni_pubbliche_di_proposito` per le
-- funzioni aperte ad anon e `admin_backup_esclusioni()` per il backup.
--
-- Chi aggiunge una funzione a questo elenco deve avere verificato che le
-- colonne protette che nomina NON vengano da `orders`. La verifica si fa così:
--   select (select string_agg(distinct m[1], ', ') from regexp_matches(
--             pg_get_functiondef(p.oid),
--             '\m(?:o|orders|v_parent|v_existing)\.(total_amount|vat_rate|…)\M','g') m)
--     from pg_proc p where p.oid = '<funzione>'::regprocedure;
-- Se restituisce qualcosa, la funzione NON va esclusa: va sistemata.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists private.commessa_importi_lettori_verificati(
  funzione text primary key,
  motivo text not null,
  verificato_il date not null default current_date
);
revoke all on private.commessa_importi_lettori_verificati from public, anon, authenticated;
comment on table private.commessa_importi_lettori_verificati is
  'Funzioni che nominano una colonna protetta di orders ma la leggono da un''ALTRA tabella: controllate a mano, escluse da private.commessa_importi_lettori_scoperti. Migrazione 20290801170200.';

insert into private.commessa_importi_lettori_verificati(funzione, motivo) values
  ('public.commessa_assegna_subappaltatore', 'Da orders legge solo company_id. `vat_rate` è quella di external_teams, copiata su order_external_teams.'),
  ('public.crea_oda_materiali_atomica', 'Da orders legge solo un exists(select 1). `vat_rate` è quella delle righe dell''ODA e degli articoli.'),
  ('public.rdo_aggiudica', 'Da orders non legge colonne (join per arrivare alla commessa). `vat_rate` e `payment_terms` sono dell''ordine al fornitore e delle righe RDO.'),
  ('public.scheda_commessa', 'Da orders legge solo colonne libere. `vat_rate` è quella delle squadre esterne nel riepilogo.')
on conflict (funzione) do update set motivo = excluded.motivo, verificato_il = current_date;

-- La vista esclude le funzioni verificate: confronto sul nome senza argomenti,
-- così non si rompe quando una funzione cambia firma.
create or replace view private.commessa_importi_lettori_scoperti as
select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as funzione
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where not p.prosecdef and p.prokind = 'f' and n.nspname in ('public', 'private')
   and has_function_privilege('authenticated', p.oid, 'EXECUTE')
   and p.prosrc ~* '\morders\M'
   and p.prosrc !~ 'ordine_riga_reale|ordine_valori_protetti|orders_visibili'
   and not exists (select 1 from private.commessa_importi_lettori_verificati v
                    where v.funzione = n.nspname || '.' || p.proname)
   and exists (select 1 from private.office_projection_fields f
                where f.table_name = 'orders'
                  and p.prosrc ~* ('\m' || f.column_name || '\M'));
revoke all on private.commessa_importi_lettori_scoperti from public, anon, authenticated;
comment on view private.commessa_importi_lettori_scoperti is
  'Funzioni non definer, eseguibili da authenticated, che leggono ancora le colonne protette di orders dalla tabella grezza. Restano i 35 cloni private.commercial_rls_rpc_* di 20290801124900, che girano col ruolo di chi chiama: il ramo e'' irraggiungibile finche'' nessuna azienda configura l''accesso commerciale, e un trigger su commercial_resource_policies e marketing_calendars rifiuta di configurarlo. Le esclusioni controllate stanno in private.commessa_importi_lettori_verificati. Migrazione 20290801170200.';
