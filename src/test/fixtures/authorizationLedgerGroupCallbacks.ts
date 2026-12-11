import { authorizationLedgerGroupsFixture } from "./authorizationLedgerGroups";
import native from "./authorization-ledger-group-callbacks-native.json";
import bank from "./authorization-ledger-group-bank-native.json";
import costs from "./authorization-ledger-cost-source-native.json";
import differences from "./authorization-ledger-bank-difference-native.json";
import {readFileSync} from "node:fs";
import {ledgerBankHistoryFunction} from "./authorizationLedgerBankCanonical";
/** Pinned current invoice and bank callback bodies; source rights and empty
 * optional branches are synthetic dependencies. Canonical fixtures use all natives. */
export function authorizationLedgerGroupCallbacksFixture() {
  return authorizationLedgerGroupsFixture() + `
ALTER TABLE public.invoices ADD COLUMN invoice_number text,ADD COLUMN client_company_name text,ADD COLUMN order_id uuid,
 ADD COLUMN total numeric,ADD COLUMN paid_amount numeric DEFAULT 0,ADD COLUMN payment_date date,ADD COLUMN external_provider text,
 ADD COLUMN status text DEFAULT 'issued',ADD COLUMN issue_date date,ADD COLUMN deleted_at timestamptz,ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN document_type text DEFAULT 'invoice';
ALTER TABLE public.invoice_payments ADD COLUMN created_by uuid DEFAULT auth.uid();
CREATE TABLE public.documenti_fiscali(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.fatture_ricevute(id uuid PRIMARY KEY,company_id uuid,company_cost_id uuid,tipo_documento text,totale_documento numeric,stato text);
GRANT SELECT ON public.fatture_ricevute TO authenticated;
ALTER TABLE public.fatture_ricevute ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_received_cost_source ON public.fatture_ricevute FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND public.has_permission_for_company(auth.uid(),'can_view_costs',company_id));
ALTER TABLE public.company_costs ADD COLUMN vat_rate numeric;
ALTER TABLE public.scadenze ADD COLUMN paid_date date;
-- Mirror the native generated direction, rather than permitting invalid seeds.
ALTER TABLE public.scadenze DROP COLUMN direction;
ALTER TABLE public.scadenze ADD COLUMN tipo text NOT NULL DEFAULT 'costo_aziendale',
 ADD COLUMN direction text GENERATED ALWAYS AS(CASE WHEN tipo='incasso_cliente' THEN 'entrata' ELSE 'uscita' END) STORED,
 ADD COLUMN description text;
ALTER TABLE public.bank_reconciliations ADD COLUMN ripartita boolean,ADD COLUMN notes text,ADD COLUMN payment_source jsonb,ADD COLUMN rata_fornitore_id uuid;
CREATE FUNCTION public.aziende_con_uno_dei_permessi(keys text[]) RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE k text;BEGIN FOREACH k IN ARRAY keys LOOP IF public.has_permission_for_company(auth.uid(),k,public.get_my_company_id()) THEN RETURN ARRAY[public.get_my_company_id()];END IF;END LOOP;RETURN '{}'::uuid[];END$$;
CREATE TABLE private.bank_adjustment_payments(prima_nota_id uuid PRIMARY KEY,company_id uuid NOT NULL,cost_id uuid NOT NULL,transaction_id uuid NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),reversed_at timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('role','authenticated')$$;
CREATE FUNCTION public.costo_stornato_da_note(uuid) RETURNS numeric LANGUAGE sql STABLE AS $$SELECT 0::numeric$$;
CREATE FUNCTION public.anticipo_costo_ha_storico(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION public.anticipi_compensazioni_costo(uuid,uuid,date) RETURNS TABLE(data date) LANGUAGE sql STABLE AS $$SELECT NULL::date WHERE false$$;
ALTER FUNCTION public.spesa_pagamento_autorizza(uuid) RENAME TO synthetic_spesa_pagamento_autorizza;
ALTER FUNCTION public.spesa_pagamento_sincronizza(uuid) RENAME TO synthetic_spesa_pagamento_sincronizza;
` + [...native.functions, ...bank, ...differences].map(f => f.definition + ";").join("\n")
    + [...native.functions, ...bank, ...differences].map(f => {
      const signature = f.signature.includes(".") ? f.signature : "public." + f.signature;
      return `REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC,anon,authenticated,service_role;${f.acl?.includes("authenticated=X") ? `GRANT EXECUTE ON FUNCTION ${signature} TO authenticated;` : ""}`;
    }).join("\n") + costs.map(f => f.definition + ";").join("\n")
    +ledgerBankHistoryFunction("20290627101000_registra_pagamenti_permessi_staff","private.storna_pagamenti_costo_autorizzato")
    +ledgerBankHistoryFunction("20290627101000_registra_pagamenti_permessi_staff","public.storna_pagamenti_costo")+`
REVOKE ALL ON FUNCTION private.storna_pagamenti_costo_autorizzato(uuid,date),public.storna_pagamenti_costo(uuid,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.storna_pagamenti_costo_autorizzato(uuid,date),public.storna_pagamenti_costo(uuid,date) TO authenticated,service_role;
CREATE FUNCTION public.commercial_guard_rpc_1186195(uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN
 PERFORM private.commercial_rpc_assert_legacy(NULL,ARRAY[$1]);RETURN private.commercial_raw_rpc_1186195($1);END$$;
CREATE FUNCTION public.commercial_guard_rpc_1129318(uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN
 PERFORM private.commercial_rpc_assert_legacy(NULL,ARRAY[$1]);RETURN private.commercial_raw_rpc_1129318($1);END$$;
CREATE TRIGGER invoice_balance AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION public.fn_update_invoice_on_payment();
CREATE TRIGGER invoice_paid AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION public.trg_update_paid_amount();
CREATE TRIGGER invoice_bridge AFTER INSERT OR UPDATE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.prima_nota_ponte_pagamento();
CREATE TRIGGER invoice_bridge_delete BEFORE DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.prima_nota_ponte_pagamento();
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO ledger_group_native_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.ledger_group_native_discovery(rpc) WHERE rpc='public.prima_nota_annulla_gruppo(uuid,text)'::regprocedure
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.scollega_riga_ripartita(uuid)','private.commercial_raw_rpc_1129318(uuid)',false),('public.scollega_riga_ripartita(uuid)','private.commercial_rls_rpc_1129318(uuid)',true),
 ('public.bank_scollega_pagamento(uuid)','private.commercial_raw_rpc_1186195(uuid)',false),('public.bank_scollega_pagamento(uuid)','private.commercial_rls_rpc_1186195(uuid)',true))f(original,sig,restricted)
 WHERE rpc=f.original::regprocedure$$;
-- Come 20290823151000 (main): gli aiuti di private chiusi ad authenticated tornano eseguibili.
GRANT EXECUTE ON FUNCTION private.bank_operativa_access(uuid,boolean),private.bank_reverse_difference(uuid) TO authenticated;
`+readFileSync("supabase/migrations/20290912178000_action_permissions_ledger_bank_callbacks.sql","utf8");
}
