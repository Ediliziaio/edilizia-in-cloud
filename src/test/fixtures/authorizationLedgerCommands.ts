import { readFileSync } from "node:fs";
import { authorizationDatabaseFixture, AUTH_COMPANY_A as A, AUTH_STAFF as U } from "./authorizationDatabase";
import { authorizationLocationsFixture } from "./authorizationLocations";
import read from "./authorization-ledger-read-native.json";
import manual from "./authorization-ledger-manual-native.json";
import commands from "./authorization-ledger-commands-native.json";
import deletion from "./authorization-ledger-delete-native.json";

/** Pinned business bodies and PN policies. Supporting source dependencies are
 * deliberately synthetic; canonical ledger-chain separately runs the natives. */
export function authorizationLedgerCommandsFixture() {
  const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");
  const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  const schema = readFileSync("src/test/fixtures/prima-nota-manuale-atomica-schema.sql", "utf8");
  const tables = schema.slice(schema.indexOf("CREATE TABLE public.bank_transactions"), schema.indexOf("GRANT USAGE ON SCHEMA public"));
  const entryTables = tables.replace(/CREATE TABLE public.company_costs[^;]+;/, "");
  const helpers = readFileSync("src/test/fixtures/finance-deletion-helpers.sql", "utf8");
  const modifiable = helpers.match(/CREATE OR REPLACE FUNCTION public.prima_nota_modificabile[\s\S]+?\$function\$\s*;/)![0];
  const nativeOrder = commands.functions.filter(f => f.signature.startsWith("private.")).concat(
    commands.functions.filter(f => !f.signature.startsWith("private.")),
  );
  return [
    authorizationDatabaseFixture(), authorizationLocationsFixture,
    ...["20290911010000_action_permissions_compatibility", "20290911020000_action_permissions_runtime", "20290911030000_action_permissions_delegation", "20290911040000_action_permissions_resource_bindings"].map(migration),
    `CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
CREATE FUNCTION public.has_role(u uuid,r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r::text)$$;
CREATE FUNCTION public.has_permission(u uuid,k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_permission_for_company(u,k,public.get_my_company_id())$$;
CREATE FUNCTION public.user_can_read_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION public.user_can_write_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND company_id=c) OR EXISTS(SELECT 1 FROM public.multi_company_access WHERE user_id=auth.uid() AND company_id=c AND status='active')$$;
CREATE FUNCTION public.utente_sola_lettura(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT sola_lettura FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=c),false)$$;
CREATE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE AS $$SELECT NOT coalesce((r->>'source_denied')::boolean,false)$$;
${entryTables}
ALTER TABLE public.company_costs ADD COLUMN name text,ADD COLUMN amount numeric,ADD COLUMN is_paid boolean,ADD COLUMN annullato_il timestamptz,ADD COLUMN paid_date date,ADD COLUMN order_id uuid;
ALTER TABLE public.scadenze ADD COLUMN cost_id uuid;
ALTER TABLE public.prima_nota_entries ADD COLUMN source_denied boolean DEFAULT false;
ALTER TABLE public.prima_nota_gruppi ADD COLUMN descrizione text,ADD COLUMN payment_method text,ADD COLUMN reference_number text,
 ADD COLUMN note_credito uuid[] DEFAULT '{}',ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN annullato_il timestamptz,ADD COLUMN annullato_da uuid,ADD COLUMN annullato_motivo text;
CREATE TABLE public.prima_nota_cancellazioni(entry_id uuid PRIMARY KEY,company_id uuid,deleted_by uuid,payment_request_id uuid,snapshot jsonb,esito jsonb);
CREATE TABLE public.invoice_payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,invoice_id uuid,amount numeric,payment_date date,payment_method text,reference text,notes text);
CREATE TABLE public.ritenute_bonifici(id uuid,company_id uuid,movimento_id uuid,stato text,revisione bigint);
CREATE TABLE private.saldi_rapidi_fatture_ricevute(movimento_id uuid,annullato_at timestamptz);
CREATE TABLE private.prima_nota_divisa_comandi(company_id uuid,chiave uuid,utente uuid,transazione uuid,payload jsonb,esito jsonb,PRIMARY KEY(company_id,chiave));
ALTER TABLE private.prima_nota_divisa_comandi ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_split_receipt ON private.prima_nota_divisa_comandi TO authenticated USING(utente=auth.uid()) WITH CHECK(utente=auth.uid());
GRANT SELECT,INSERT ON private.prima_nota_divisa_comandi TO authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER TABLE public.prima_nota_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prima_nota_gruppi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prima_nota_cancellazioni ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_group_read ON public.prima_nota_gruppi FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',company_id));
CREATE POLICY native_group_insert ON public.prima_nota_gruppi FOR INSERT TO authenticated WITH CHECK(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',company_id));
CREATE POLICY native_source_audit ON public.prima_nota_cancellazioni TO authenticated USING(public.e_amministratore_di(company_id)) WITH CHECK(public.e_amministratore_di(company_id));
UPDATE public.staff_permissions SET can_view_prima_nota=true,can_manage_payments=true WHERE user_id='${U}' AND company_id='${A}';
CREATE FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
CREATE FUNCTION private.commercial_rpc_assert_legacy(uuid,uuid[]) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Actor missing' USING ERRCODE='42501';END IF;END$$;
CREATE FUNCTION public.spesa_pagamento_autorizza(c uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN IF NOT public.has_permission_for_company(auth.uid(),'can_manage_payments',c) THEN RAISE EXCEPTION 'Source payment denied' USING ERRCODE='42501';END IF;END$$;
CREATE FUNCTION private.puo_gestire_pagamenti_costi(c uuid,boolean) RETURNS boolean LANGUAGE sql AS $$SELECT public.has_permission_for_company(auth.uid(),'can_manage_payments',c)$$;
CREATE FUNCTION public.anticipi_compensati_costo(uuid,uuid,date) RETURNS numeric LANGUAGE sql AS $$SELECT 0::numeric$$;
CREATE FUNCTION public.spesa_pagamento_sincronizza(uuid) RETURNS void LANGUAGE plpgsql AS $$BEGIN RETURN;END$$;
CREATE FUNCTION public.prima_nota_cancellabile(public.prima_nota_entries) RETURNS text LANGUAGE sql AS $$SELECT NULL::text$$;
`,
    ...read.policies.map(p => `CREATE POLICY ${quote(p.name)} ON public.prima_nota_entries AS ${p.permissive} FOR ${p.command} TO authenticated${p.qual ? " USING(" + p.qual + ")" : ""}${p.check ? " WITH CHECK(" + p.check + ")" : ""};`),
    read.summary + ";", modifiable, ...deletion.map(f => f.definition + ";"),
    migration("20290912140000_action_permissions_ledger_policies"),
    ...manual.functions.map(f => f.definition + ";"),
    migration("20290912141000_action_permissions_ledger_manual_commands"),
    ...nativeOrder.map(f => f.definition + ";"),
    `CREATE FUNCTION private.fattura_rpc_implementazioni(regprocedure) RETURNS TABLE(funzione regprocedure,ristretta boolean) LANGUAGE sql AS $$
 SELECT 'private.commercial_raw_rpc_1405593(uuid,text)'::regprocedure,false UNION ALL SELECT 'private.commercial_rls_rpc_1405593(uuid,text)'::regprocedure,true$$;`,
    // Restore exact captured ACLs: CREATE FUNCTION defaults are not contracts.
    ...commands.functions.map(f => `REVOKE ALL ON FUNCTION ${f.signature.includes(".") ? f.signature : "public." + f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.acl?.includes("authenticated=X") ? `GRANT EXECUTE ON FUNCTION ${f.signature.includes(".") ? f.signature : "public." + f.signature} TO authenticated;` : ""}`),
    migration("20290912170000_action_permissions_ledger_split_commands"),
    migration("20290912171000_action_permissions_ledger_reversal_commands"),
  ].join("\n");
}
