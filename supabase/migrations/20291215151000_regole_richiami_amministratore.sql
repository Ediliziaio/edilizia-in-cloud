set local lock_timeout='3s';
alter policy gestione on public.crm_regole_richiami
 using (company_id=public.get_user_company_id(auth.uid()) and public.e_amministratore_di(company_id))
 with check (company_id=public.get_user_company_id(auth.uid()) and public.e_amministratore_di(company_id));
