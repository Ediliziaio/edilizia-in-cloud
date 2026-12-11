import { readFileSync } from "node:fs";
import { authorizationLedgerCanonicalNativeFixture } from "./authorizationLedgerCanonicalNative";
export function authorizationLedgerLinksFixture() {
  const history = readFileSync("supabase/migrations/20290421182000_prima_nota_conti_specifici.sql", "utf8");
  const manualEdit = history.slice(history.lastIndexOf("CREATE OR REPLACE FUNCTION public.prima_nota_modifica("));
  return authorizationLedgerCanonicalNativeFixture() + `
ALTER TABLE public.invoice_payments ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN created_by uuid;
ALTER TABLE public.orders ADD COLUMN deleted_at timestamptz,ADD COLUMN source_private boolean DEFAULT false,ADD COLUMN source_edit_denied boolean DEFAULT false;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.orders TO authenticated;
CREATE POLICY native_link_order_source ON public.orders FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT source_private);
CREATE OR REPLACE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT 'view')
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT
 NOT coalesce((r->>'source_denied')::boolean,false) AND NOT EXISTS(SELECT 1 FROM public.orders o
  WHERE o.id=nullif(r->>'order_id','')::uuid AND(o.company_id<>c OR o.source_private OR(a='edit' AND o.source_edit_denied)))$$;
` + manualEdit + readFileSync("supabase/migrations/20290912175000_action_permissions_ledger_links.sql", "utf8")
    + readFileSync("supabase/migrations/20290912175500_action_permissions_ledger_delete_lock.sql", "utf8");
}
