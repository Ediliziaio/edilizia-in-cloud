import { readFileSync } from "node:fs";
import { authorizationLedgerCanonicalNativeFixture } from "./authorizationLedgerCanonicalNative";

/** Pinned PN native bodies with independently controlled source visibility.
 * Canonical group-chain adds the actual financial/ancestor dependencies. */
export function authorizationLedgerGroupsFixture() {
  return authorizationLedgerCanonicalNativeFixture() + `
ALTER TABLE public.orders ADD COLUMN source_private boolean DEFAULT false;
CREATE FUNCTION public.puo_incassare_fatture(_company_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(auth.uid(),'can_manage_payments',_company_id) OR public.has_permission_for_company(auth.uid(),'can_view_billing',_company_id)$$;
CREATE FUNCTION public.puo_riconciliare_banca(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(auth.uid(),'can_view_tesoreria',c) AND public.has_permission_for_company(auth.uid(),'can_reconcile_bank_transactions',c)$$;
CREATE FUNCTION public.puo_vedere_costi(u uuid,c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(u,'can_view_costs',c)$$;
CREATE OR REPLACE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT 'view')
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT c=public.get_my_company_id() AND NOT coalesce((r->>'source_denied')::boolean,false)
  AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=nullif(r->>'order_id','')::uuid AND(o.company_id<>c OR o.source_private))$$;
` + readFileSync("supabase/migrations/20290810173000_action_permissions_ledger_group_source_guard.sql", "utf8");
}
