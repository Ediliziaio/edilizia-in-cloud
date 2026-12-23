-- PROPOSTA, NON APPLICATA (22/12/2026). Resta fuori da supabase/migrations/ perché lì andrebbe in produzione al
-- primo push. Va approvata, poi applicata con apply_migration e riallineata come dice CLAUDE.md.
--
-- Il difetto: le regole dei modelli PDF confrontano l'azienda del PROFILO, mentre la pagina lavora sull'azienda
-- APERTA. Chi lavora su più aziende, nella seconda non legge i modelli (vede lo standard e i PDF escono standard) e
-- non li salva (42501). Provato in transazione annullata sulle due aziende Demo: propria legge/salva 1/1, seconda
-- 0/0. Oggi nessuna seconda azienda ha modelli salvati, quindi nessuno ha perso niente.
--
-- La correzione: get_effective_company_id(), come il resto dell'app. La scrittura continua a chiedere
-- can_edit_settings_orders su QUELLA azienda.
--
-- Prima di applicarla: provare lettura e insert ... returning sulla seconda azienda in transazione annullata, una
-- transazione per persona (aziende_con_permesso ricorda la risposta dentro la stessa transazione). DROP/CREATE POLICY
-- prende un blocco sulla tabella: fuori orario e col lock_timeout.
set local lock_timeout = '3s';

drop policy if exists document_templates_read on public.company_document_templates;
create policy document_templates_read on public.company_document_templates for select to authenticated using (
  (company_id=(select public.get_effective_company_id()) or (select public.has_role(auth.uid(),'super_admin'::public.app_role)))
  and not (select public.utente_e_cliente_esterno()) and not (select public.utente_bloccato())
);
drop policy if exists document_templates_insert on public.company_document_templates;
create policy document_templates_insert on public.company_document_templates for insert to authenticated with check (
  (company_id=(select public.get_effective_company_id()) or (select public.has_role(auth.uid(),'super_admin'::public.app_role)))
  and company_id in (select unnest(public.aziende_con_permesso('can_edit_settings_orders')))
  and not (select public.utente_e_cliente_esterno()) and not (select public.utente_bloccato())
);
drop policy if exists document_templates_update on public.company_document_templates;
create policy document_templates_update on public.company_document_templates for update to authenticated using (
  (company_id=(select public.get_effective_company_id()) or (select public.has_role(auth.uid(),'super_admin'::public.app_role)))
  and company_id in (select unnest(public.aziende_con_permesso('can_edit_settings_orders')))
  and not (select public.utente_e_cliente_esterno()) and not (select public.utente_bloccato())
) with check (
  (company_id=(select public.get_effective_company_id()) or (select public.has_role(auth.uid(),'super_admin'::public.app_role)))
  and company_id in (select unnest(public.aziende_con_permesso('can_edit_settings_orders')))
  and not (select public.utente_e_cliente_esterno()) and not (select public.utente_bloccato())
);
