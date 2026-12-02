-- La regola restrittiva office_financial_select su public.orders chiedeva
-- importi AND costi AND margini per vedere la RIGA: chi non ha i margini non vedeva
-- NESSUNA commessa. Censimento del 02/12/2026: 100 utenti in piu' aziende (Impresa
-- Vulcano, Ke Bei, Best Infissi, Ener Italia, renova solution, Demo…) con l'elenco
-- commesse vuoto; 45 di loro lo hanno riavuto con questa migrazione, in 15 aziende.
-- Su renova, a Gaia Perri (importi si', costi si', margini no) e' successo il 30/11
-- alle 10:16, quando le e' stato tolto «can_view_margins».
--
-- Su orders non c'e' nessuna colonna di costo o di margine (solo financing_cost, che e'
-- il costo del finanziamento, parte degli importi): chiedere quei due diritti per leggere
-- la riga non protegge niente e nasconde la commessa. Le altre quattro tabelle con la
-- stessa regola chiedono gia' il solo diritto che corrisponde a cio' che contengono
-- (order_installments -> amounts, employees/order_employees/campo_rapportini -> personal).
-- Qui si allinea orders: solo 'amounts'.
--
-- Transazione breve: ALTER POLICY come postgres blocca in esclusiva le tabelle di
-- supautils.policy_grants (auth.users, auth.sessions, realtime, storage) fino al COMMIT.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter policy office_financial_select on public.orders
  using (COALESCE(((private.office_company_rights(company_id) ->> 'amounts'::text))::boolean, false));
