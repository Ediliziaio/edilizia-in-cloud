-- Ritorno di 20300214080000_contatti_regola_una_volta: la regola com'era in 20300131021000.
set local lock_timeout = '3s';
alter policy authorization_crm_contacts_select on public.marketing_contacts using (
  public.authorization_crm_overlay((select public.authorization_crm_read_context()), company_id, 'contacts', 1, to_jsonb(marketing_contacts.*))
);
