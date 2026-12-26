-- Costi e margini: stesse tre-attività «tutte e tre o niente» dei diritti economici delle commesse.
-- I diritti centrali (private.office_company_rights) hanno già le chiavi costs, margins, personal: le leggono le viste
-- e le funzioni delle commesse e dei rapportini. Qui il «no» su una attività le spegne; un utente senza regole
-- su queste attività riceve esattamente il risultato di prima. binding_ready resta falso.
--   costi (can_view_costs.1 aggregati + .2 dettaglio)        -> costs
--   costo del personale aggregato (can_view_costs.3)         -> personal (oltre a costs e al permesso HR di prima)
--   margini (can_view_margins.1 + .2 per commessa + .3)      -> margins
-- Il «no» vale solo qui: puo_vedere_costi (costi OR acquisti) e le tabelle dell'ufficio acquisti non cambiano.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.authorization_order_money_rights(_company uuid,_native jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;snapshot jsonb;domain boolean;legacy boolean;
 prices boolean;contract_values boolean;totals boolean;result jsonb;
 legacy_costs boolean;legacy_margins boolean;legacy_personal boolean;costs_ok boolean;margins_ok boolean;personal_ok boolean;
BEGIN
 IF actor IS NULL OR coalesce(auth.role(),'')='service_role' THEN RETURN _native;END IF;
 SELECT s.action_permissions INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company
 AND EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE r.key=ANY(ARRAY['can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3',
    'can_view_costs.1','can_view_costs.2','can_view_costs.3','can_view_margins.1','can_view_margins.2','can_view_margins.3'])
   AND r.value->>'decision' IS DISTINCT FROM 'inherit');
 IF policy IS NULL THEN RETURN _native;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 legacy:=coalesce((_native->>'amounts')::boolean,false);
 domain:=private.authorization_order_allowed(snapshot,_company,'can_view_orders.1')
  AND(legacy OR private.authorization_sedi_grant_eligible(_company,actor,'company'));
 prices:=public.authorization_allowed(snapshot,'can_view_order_amounts.1',_company,legacy,domain,true);
 contract_values:=public.authorization_allowed(snapshot,'can_view_order_amounts.2',_company,legacy,domain,true);
 totals:=public.authorization_allowed(snapshot,'can_view_order_amounts.3',_company,legacy,domain,true);
 result:=coalesce(_native,'{}')||jsonb_build_object('amounts',prices AND contract_values AND totals,
  'sale_prices',prices,'contract_amounts',contract_values,'authorized_totals',totals);
 -- Costi e margini: nessun ripiego «OR»; l'azione dice sì solo se il diritto di prima lo diceva (o se concede e l'idoneità c'è).
 legacy_costs:=coalesce((_native->>'costs')::boolean,false);
 legacy_margins:=coalesce((_native->>'margins')::boolean,false);
 legacy_personal:=coalesce((_native->>'personal')::boolean,false);
 costs_ok:=public.authorization_allowed(snapshot,'can_view_costs.1',_company,legacy_costs,domain OR legacy_costs,true)
  AND public.authorization_allowed(snapshot,'can_view_costs.2',_company,legacy_costs,domain OR legacy_costs,true);
 personal_ok:=legacy_personal AND costs_ok
  AND public.authorization_allowed(snapshot,'can_view_costs.3',_company,legacy_personal,domain OR legacy_personal,true);
 margins_ok:=public.authorization_allowed(snapshot,'can_view_margins.1',_company,legacy_margins,domain OR legacy_margins,true)
  AND public.authorization_allowed(snapshot,'can_view_margins.2',_company,legacy_margins,domain OR legacy_margins,true)
  AND public.authorization_allowed(snapshot,'can_view_margins.3',_company,legacy_margins,domain OR legacy_margins,true);
 RETURN result||jsonb_build_object('costs',costs_ok,'personal',personal_ok,'margins',margins_ok);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_money_rights(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- private.authorization_order_money_has_rules resta quella dei soli importi di vendita: estenderla cambierebbe
-- il percorso di lettura delle righe commessa (order_items) per chi ha regole su costi o margini.
COMMIT;
