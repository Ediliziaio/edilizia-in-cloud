import {readFileSync} from "node:fs";
import {authorizationBillingArtifactsFixture} from "./authorizationBillingArtifacts";
import native from "./authorization-payments-native.json";
const migration=(name:string)=>readFileSync(`supabase/migrations/${name}.sql`,"utf8");
/** Real permission runtime, all save/delegation providers and source policies.
 * Commercial graph and accounting-view primitives remain declared synthetic;
 * full-history payments-chain must certify their production closure. */
export function authorizationPaymentsFixture(){
 const cost=native.functions.find(f=>f.signature==="private.puo_gestire_pagamenti_costi(uuid,boolean)");
 const receive=native.functions.find(f=>f.signature==="puo_incassare_fatture(uuid)");
 if(!cost||!receive)throw Error("Pinned native payment gates missing");
 return authorizationBillingArtifactsFixture()+`
CREATE OR REPLACE FUNCTION auth.jwt()RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
CREATE OR REPLACE FUNCTION public.puo_vedere_costi(u uuid,c uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(u,'can_view_costs',c)$$;
CREATE OR REPLACE FUNCTION public.contabilita_puo_leggere(c uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(auth.uid(),'can_view_prima_nota',c)$$;
ALTER FUNCTION private.puo_gestire_pagamenti_costi(uuid,boolean)RENAME TO payments_fixture_previous_cost_gate;
`+cost.definition+";\n"+receive.definition+";\n"
 +migration("20290814210000_action_permissions_payments_context")
 +migration("20290814210500_action_permissions_payments_sources")
 +migration("20290814210600_action_permissions_payments_grants");
}
