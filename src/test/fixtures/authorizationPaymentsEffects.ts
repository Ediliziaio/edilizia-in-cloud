import {readFileSync} from "node:fs";
import {authorizationPaymentsFixture} from "./authorizationPayments";
import policies from "./authorization-payments-policies.json";
import callbacks from "./authorization-ledger-group-callbacks-native.json";
export function authorizationPaymentsEffectsFixture(){
 return authorizationPaymentsFixture()+`
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS total numeric DEFAULT 100,ADD COLUMN IF NOT EXISTS paid_amount numeric DEFAULT 0,ADD COLUMN IF NOT EXISTS external_provider text,ADD COLUMN IF NOT EXISTS payment_date date,ADD COLUMN IF NOT EXISTS status text DEFAULT 'issued',ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ADD COLUMN IF NOT EXISTS created_by uuid DEFAULT auth.uid();
ALTER TABLE public.movimenti_cassa_native ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ADD COLUMN company_id uuid,ADD COLUMN importo numeric,ADD COLUMN tipo text,ADD COLUMN metodo text,ADD COLUMN data_movimento date;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS linked_invoice_id uuid,ADD COLUMN IF NOT EXISTS linked_installment_id uuid,ADD COLUMN IF NOT EXISTS linked_scadenza_id uuid,ADD COLUMN IF NOT EXISTS linked_cost_id uuid;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.invoice_payments,public.movimenti_cassa_native TO authenticated;
`+policies.filter(p=>p.tablename==="invoice_payments").map(p=>`CREATE POLICY "${p.policyname}" ON public.invoice_payments AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual})`:""}${p.with_check?` WITH CHECK(${p.with_check})`:""};`).join("\n")
 +callbacks.functions.filter(f=>f.signature==="fn_update_invoice_on_payment()").map(f=>f.definition+";").join("\n")+`
CREATE TRIGGER invoice_balance AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION public.fn_update_invoice_on_payment();
`+readFileSync("supabase/migrations/20290814213000_action_permissions_payments_effect_guards.sql","utf8");
}
