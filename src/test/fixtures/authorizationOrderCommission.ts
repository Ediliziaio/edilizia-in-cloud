import { readFileSync } from "node:fs";

/** Reconstruct the actual calculator/trigger from their checked-in genealogy.
 * Public dispatch/RLS dependencies remain the reduced order fixture's adapters;
 * the calculator, command body and trigger source are never stubbed. */
export function authorizationOrderCommissionNative() {
  const engine = readFileSync("supabase/migrations/20260523120000_order_commission_engine.sql", "utf8");
  let calculator = engine.match(/FUNCTION public\.calculate_order_salesperson_commission\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/)?.[1];
  const callback = engine.match(/FUNCTION public\.set_order_salesperson_commission_amount\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/)?.[1];
  const refresh = engine.match(/FUNCTION public\.refresh_order_salespeople_commissions\(p_order_id UUID\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/)?.[1];
  const refreshOrder = engine.match(/FUNCTION public\.refresh_order_salespeople_commissions_from_order\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/)?.[1];
  const unified = readFileSync("supabase/migrations/20281019290000_strumenti_regola_unica_rate.sql", "utf8");
  const patch = unified.slice(unified.indexOf("select pg_temp.tra('public.calculate_order_salesperson_commission("));
  const fragments = [...patch.matchAll(/\$(?:v|n)\$([\s\S]*?)\$(?:v|n)\$/g)].map(m => m[1]);
  const compatibility = readFileSync("supabase/migrations/20290807110000_commercial_financial_invoker_compatibility.sql", "utf8");
  const guard = compatibility.match(/new_begin text:=\$before_authorization\$([\s\S]*?)\$before_authorization\$;/)?.[1];
  if (!calculator || !callback || !guard || !refresh || !refreshOrder || fragments.length !== 3) throw Error("Native commission genealogy changed");
  const start = calculator.indexOf(fragments[0]), end = calculator.indexOf(fragments[1], start);
  if (start < 0 || end < 0) throw Error("Native commission patch anchors changed");
  calculator = calculator.slice(0, start) + fragments[2] + calculator.slice(end + fragments[1].length);
  return { calculator, callback: callback.replace("\nBEGIN\n", guard), refresh, refreshOrder };
}
