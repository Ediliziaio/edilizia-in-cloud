-- Contatti: la regola sulle azioni CRM si calcola una volta, non una per contatto
-- ─────────────────────────────────────────────────────────────────────────────
-- authorization_crm_contacts_select trasformava ogni contatto in jsonb e chiamava una funzione plpgsql, anche per chi
-- non ha nessuna regola sui contatti: in quel caso authorization_crm_read_context() restituisce '{}' e
-- authorization_crm_overlay(…,'contacts',1,…) è sempre vera. Misurato in produzione il 01/01/2027 su 26.634 contatti:
-- da 1.110 ms a 17 ms, stesso conteggio. Quel giorno nessuna delle 271 persone aveva regole sui contatti.
--
-- Chi ha una regola passa dal controllo di prima, riga per riga: la seconda metà dell'OR è la regola di oggi, identica.
-- ALTER e non DROP + CREATE: non c'è un istante in cui la regola manca.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter policy authorization_crm_contacts_select on public.marketing_contacts using (
  (select public.authorization_crm_read_context()) = '{}'::jsonb
  or public.authorization_crm_overlay((select public.authorization_crm_read_context()), company_id, 'contacts', 1, to_jsonb(marketing_contacts.*))
);

do $controllo$
begin
  if not exists (select 1 from pg_policy p where p.polrelid = 'public.marketing_contacts'::regclass
      and p.polname = 'authorization_crm_contacts_select' and not p.polpermissive and p.polcmd = 'r'
      and pg_get_expr(p.polqual, p.polrelid) like '%''{}''::jsonb%OR authorization_crm_overlay(%') then
    raise exception 'Regola dei contatti non aggiornata come previsto';
  end if;
end $controllo$;
