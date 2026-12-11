import {readFileSync} from "node:fs";
import {authorizationPaymentsEffectsFixture} from "./authorizationPaymentsEffects";
import native from "./authorization-payments-native.json";
import sources from "./authorization-payments-source-entry-native.json";
import fiscal from "./authorization-payments-fiscal-closure-native.json";
import credits from "./authorization-ledger-source-credit-native.json";
import callbacks from "./authorization-ledger-group-callbacks-native.json";
const migration=(name:string)=>readFileSync(`supabase/migrations/${name}.sql`,"utf8");
/** All command/receipt/callback bodies are native. Commercial identity and
 * empty optional advance/credit sources remain explicit fixture primitives. */
export function authorizationPaymentsCommandsFixture(){
 const ledger=migration('20290803092000_fattura_incassi_quote_ledger');
 const nativeFunction=(name:string)=>{const start=ledger.toLowerCase().search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','[.]')+'\\('));if(start<0)throw Error('Missing fiscal callback '+name);const rest=ledger.slice(start);const d=/\bas\s+(\$\w*\$)/i.exec(rest);if(!d)throw Error('Missing callback delimiter');return rest.slice(0,rest.indexOf(d[1],d.index+d[0].length)+d[1].length)+';';};
 const ledgerTables=ledger.slice(ledger.indexOf('create table private.fattura_ledger_eventi'),ledger.indexOf('create or replace function private.fattura_ledger_registra'));
 const sourceTables=['fattura_incasso_chiavi_annullate','fattura_incasso_scadenze','fattura_incasso_scadenze_storni','fattura_incasso_copertura','fattura_incasso_movimenti'].map(n=>ledger.match(new RegExp('create table private[.]'+n+'[(][\\s\\S]*?;'))?.[0]??(()=>{throw Error('Missing source table '+n);})()).join('\n');
 const stateSource=migration('20280924235959_fatture_sdi_esiti_e_scarti');const stateStart=stateSource.indexOf('CREATE OR REPLACE FUNCTION public.stato_documento_da_sdi(');const stateFunction=stateSource.slice(stateStart,stateSource.indexOf('$function$;',stateSource.indexOf('AS $function$',stateStart)+14)+12);
 // Bank split confirmation: production keeps the native body (md5 85a1, from
 // 20290316140000) in both factory implementations behind the dispatcher.
 const split=migration('20290316140000_bank_movimenti_workspace_ripartizioni');
 const splitStart=split.indexOf('CREATE OR REPLACE FUNCTION public.bank_conferma_ripartizione(');
 const splitBody=split.slice(splitStart,split.indexOf('$$;',splitStart)+3);
 const bankSplit=['raw','rls'].map(k=>splitBody.replace('public.bank_conferma_ripartizione(','private.commercial_'+k+'_rpc_1186203(')
  .replace('SECURITY DEFINER',k==='raw'?'SECURITY DEFINER':'SECURITY INVOKER')).join('\n')+'\n';
 const table=migration('20290811100000_incassi_importati_idempotenti');
 const receiptTable=table.slice(table.indexOf('create table private.incassi_importati_richieste'),table.indexOf('-- Solo archivio operativo'));
 const insert=migration('20290812000000_incassi_importati_prima_nota_provata');
 const capture=insert.slice(insert.indexOf('create or replace function private.incasso_prima_nota_cattura()'),insert.indexOf('$ddl$;',insert.indexOf('create or replace function private.incasso_prima_nota_cattura()')));
 const grabNative=(file:string,name:string)=>{const text=migration(file);const start=text.toLowerCase().indexOf('create or replace function '+name+'(');if(start<0)throw Error('Missing supplier helper '+name);const rest=text.slice(start);const d=/\bas\s+(\$\w*\$)/i.exec(rest);if(!d)throw Error('Missing supplier delimiter');return rest.slice(0,rest.indexOf(d[1],d.index+d[0].length)+d[1].length)+';\n';};
 const supplierNative=grabNative('20290430150100_annulla_saldo_fattura_ricevuta_singolo','private.blocca_saldo_rapido_ricevuta')+grabNative('20290717100000_pagata_senza_niente_dietro','private.ricevuta_pagamento_tracciato');
 return authorizationPaymentsEffectsFixture()+`
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS external_provider text,ADD COLUMN IF NOT EXISTS document_type text DEFAULT 'invoice',ADD COLUMN IF NOT EXISTS total numeric,ADD COLUMN IF NOT EXISTS credited_invoice_id uuid;
ALTER TABLE public.invoice_payments ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.movimenti_cassa_native ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),ADD COLUMN IF NOT EXISTS riferimento text,ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE public.company_costs ADD COLUMN IF NOT EXISTS vat_rate numeric,ADD COLUMN IF NOT EXISTS supplier_id uuid;
ALTER TABLE public.unita_movimenti ADD COLUMN IF NOT EXISTS stornato_at timestamptz;
ALTER TABLE public.scadenze ADD COLUMN IF NOT EXISTS paid_date date,ADD COLUMN IF NOT EXISTS notes text,ADD COLUMN IF NOT EXISTS rata_numero integer,ADD COLUMN IF NOT EXISTS is_auto_generated boolean,ADD COLUMN IF NOT EXISTS auto_source text,ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE private.fattura_commessa_quote ADD COLUMN IF NOT EXISTS importo numeric;
CREATE TABLE private.fattura_commessa_ripartizioni(company_id uuid,fattura_id uuid);
CREATE TABLE public.effetti_pagamento(id uuid,company_id uuid,stato text,prima_nota_entry_id uuid);
CREATE FUNCTION private.fattura_commessa_unica_certa(uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION private.fattura_quota_stato(uuid,uuid,uuid)RETURNS TABLE(stato text,importo numeric)LANGUAGE sql STABLE AS $$SELECT 'intera'::text,0::numeric$$;
ALTER TABLE public.bank_reconciliations ADD COLUMN IF NOT EXISTS matched_by uuid,ADD COLUMN IF NOT EXISTS match_type text;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS transaction_type text,ADD COLUMN IF NOT EXISTS reconciled_at timestamptz;
CREATE TABLE public.fatture_ricevute(id uuid PRIMARY KEY,company_id uuid,company_cost_id uuid,tipo_documento text,totale_documento numeric,stato text);
ALTER TABLE public.fatture_ricevute ADD COLUMN contratto_subappalto_id uuid,ADD COLUMN pagata_il date,ADD COLUMN pagamento_segnato_at timestamptz,ADD COLUMN pagamento_segnato_da uuid;
CREATE TABLE public.sal_subappaltatori(id uuid PRIMARY KEY,company_id uuid,contratto_id uuid);
ALTER TABLE private.saldi_rapidi_fatture_ricevute ADD COLUMN id uuid,ADD COLUMN IF NOT EXISTS company_id uuid,ADD COLUMN fattura_id uuid,ADD COLUMN costo_id uuid,ADD COLUMN importo_movimento numeric,ADD COLUMN data_saldo date,ADD COLUMN segnato_at timestamptz,ADD COLUMN segnato_da uuid,ADD COLUMN rate jsonb,ADD COLUMN scadenze_precedenti jsonb,ADD COLUMN annullato_da uuid;
CREATE TABLE public.contabilita_conti(id uuid PRIMARY KEY,company_id uuid,attivo boolean,movimentabile boolean,natura text);
CREATE TABLE public.bank_accounts(id uuid PRIMARY KEY,company_id uuid,is_active boolean);
CREATE VIEW public.bank_accounts_operativi WITH(security_invoker=true)AS SELECT id,company_id,is_active FROM public.bank_accounts;
CREATE TABLE private.fattura_incasso_comandi(company_id uuid,chiave uuid,utente_id uuid,documento_id uuid,payload jsonb,movimento_id uuid,event_id uuid,PRIMARY KEY(company_id,chiave));
CREATE TABLE private.fattura_banca_comandi(company_id uuid,chiave uuid,utente uuid,transazione uuid,payload jsonb,esito jsonb,riconciliazioni uuid[]);
CREATE TABLE private.fattura_parlante_comandi(company_id uuid,chiave uuid,utente uuid,transazione uuid,documento uuid,quote jsonb,movimento uuid,riconciliazione uuid);
CREATE TABLE private.bank_imported_allocations(reconciliation_id uuid PRIMARY KEY,company_id uuid,invoice_id uuid,amount numeric,reversed_at timestamptz);
CREATE TABLE private.incassi_prima_nota_origini(pagamento_id uuid,fase text,company_id uuid,invoice_id uuid,actor_id uuid,payload jsonb,prior_pn_ids uuid[],prior_pn_snapshot jsonb,snapshot_affidabile boolean,created_at timestamptz DEFAULT now(),PRIMARY KEY(pagamento_id,fase));
CREATE FUNCTION public.costo_stornato_da_note(uuid)RETURNS numeric LANGUAGE sql STABLE AS $$SELECT 0::numeric$$;
CREATE FUNCTION public.anticipo_costo_ha_storico(uuid,uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION public.anticipi_compensazioni_costo(uuid,uuid,date)RETURNS TABLE(data date)LANGUAGE sql STABLE AS $$SELECT NULL::date WHERE false$$;
CREATE FUNCTION public.commercial_document_access(c uuid,kind text,source uuid,a text)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$DECLARE r jsonb;BEGIN IF kind='invoices'THEN SELECT to_jsonb(i)INTO r FROM public.invoices i WHERE id=source AND company_id=c;ELSE RETURN false;END IF;RETURN r IS NOT NULL AND private.commercial_ancestor_allowed(auth.uid(),c,r,a);END$$;
ALTER FUNCTION public.spesa_pagamento_autorizza(uuid)RENAME TO payments_previous_authorize;
ALTER FUNCTION public.spesa_pagamento_sincronizza(uuid)RENAME TO payments_previous_sync;
`+stateFunction+ledgerTables+sourceTables+nativeFunction('private.fattura_ledger_storna')+nativeFunction('private.fattura_incasso_cattura_movimento')+`CREATE TRIGGER fattura_incasso_cattura AFTER UPDATE OF movimento_id ON public.prima_nota_entries FOR EACH ROW EXECUTE FUNCTION private.fattura_incasso_cattura_movimento();`+receiptTable+credits.filter(f=>f.signature.startsWith('private.')).map(f=>f.definition+';').join('\n')+fiscal.functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;`).join('\n')+native.functions.filter(f=>!['puo_incassare_fatture(uuid)','private.puo_gestire_pagamenti_costi(uuid,boolean)'].includes(f.signature)).sort((a,b)=>Number(b.signature.startsWith('private.'))-Number(a.signature.startsWith('private.'))).map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")
 +sources.functions.filter(f=>!['mark_scadenza_paid_con_richiesta','annulla_incasso_scadenza_esegui','registra_saldo_fattura_ricevuta'].some(n=>f.signature.startsWith(n+'('))).sort((a,b)=>Number(b.signature.startsWith('private.'))-Number(a.signature.startsWith('private.'))).map(f=>f.definition+';').join('\n')
 +capture+`;REVOKE ALL ON FUNCTION private.incasso_prima_nota_cattura()FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER zz_incasso_prima_nota_origine BEFORE INSERT ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.incasso_prima_nota_cattura();
CREATE TRIGGER zz_incasso_prima_nota_insert AFTER INSERT ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.incasso_prima_nota_cattura();
`+callbacks.functions.filter(f=>['private.prima_nota_ponte_pagamento()','private.prima_nota_allinea_incasso(uuid,boolean)'].includes(f.signature)).map(f=>f.definition+';').join('\n')+`
CREATE TRIGGER invoice_bridge AFTER INSERT OR UPDATE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.prima_nota_ponte_pagamento();
CREATE TRIGGER invoice_bridge_delete BEFORE DELETE ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.prima_nota_ponte_pagamento();
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure)RENAME TO payments_previous_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.payments_previous_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.annulla_saldo_fattura_ricevuta(uuid,uuid)','private.commercial_raw_rpc_1377845(uuid,uuid)',false),('public.annulla_saldo_fattura_ricevuta(uuid,uuid)','private.commercial_rls_rpc_1377845(uuid,uuid)',true),
 ('public.annulla_pagamento_importata(uuid)','private.commercial_raw_rpc_1044690(uuid)',false),('public.annulla_pagamento_importata(uuid)','private.commercial_rls_rpc_1044690(uuid)',true),
 ('public.registra_bonifico_parlante(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)','private.commercial_raw_rpc_1025702(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)',false),
 ('public.registra_bonifico_parlante(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)','private.commercial_rls_rpc_1025702(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)',true)
 ,('public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)','private.commercial_raw_rpc_1186203(uuid,uuid,jsonb,text)',false),('public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)','private.commercial_rls_rpc_1186203(uuid,uuid,jsonb,text)',true)
 )f(original,sig,restricted)WHERE rpc=f.original::regprocedure$$;
${bankSplit}-- Exact production guard (md5 cac902138bf2d1e16545358fb64f848b) for the supplier reversal dispatcher.
CREATE FUNCTION public.commercial_guard_rpc_1377845(p_id uuid, p_richiesta uuid DEFAULT NULL::uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$2]::uuid[]);RETURN private.commercial_raw_rpc_1377845($1,$2); END $function$;
-- Supplier reversal: the two native helpers come verbatim from their last migrations
-- (blocca md5 1538296eeb43921fa77ba8bd8da0af03, tracciato md5 966ba384b71d6ee6b63475a71dfc984d);
-- identity flags and empty optional payment sources stay explicit primitives.
DO $supplier_identity$BEGIN
 IF to_regprocedure('public.utente_bloccato()')IS NULL THEN CREATE FUNCTION public.utente_bloccato()RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';END IF;
 IF to_regprocedure('public.utente_e_cliente_esterno()')IS NULL THEN CREATE FUNCTION public.utente_e_cliente_esterno()RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';END IF;
 IF to_regprocedure('public.utente_sola_lettura(uuid)')IS NULL THEN CREATE FUNCTION public.utente_sola_lettura(uuid)RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';END IF;
 IF to_regprocedure('public.puo_vedere_documenti_fornitore()')IS NULL THEN CREATE FUNCTION public.puo_vedere_documenti_fornitore()RETURNS boolean LANGUAGE sql STABLE AS $f$SELECT public.has_permission(auth.uid(),'can_view_costs')$f$;END IF;
 IF to_regprocedure('public.e_super_admin_dentro(uuid)')IS NULL THEN CREATE FUNCTION public.e_super_admin_dentro(uuid)RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';END IF;
 IF to_regprocedure('public.user_can_write_accountant_company(uuid)')IS NULL THEN CREATE FUNCTION public.user_can_write_accountant_company(uuid)RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';END IF;
 IF to_regclass('public.rate_fornitori')IS NULL THEN CREATE TABLE public.rate_fornitori(id uuid PRIMARY KEY,company_id uuid,company_cost_id uuid,stato text,pagata_il date,updated_at timestamptz DEFAULT now());END IF;
 IF to_regprocedure('private.anticipi_compensazioni_al(uuid,date)')IS NULL THEN CREATE FUNCTION private.anticipi_compensazioni_al(uuid,date)RETURNS TABLE(costo_id uuid)LANGUAGE sql STABLE AS 'SELECT NULL::uuid WHERE false';END IF;
 IF to_regprocedure('private.fornitore_quote_banca(uuid,uuid,uuid)')IS NULL THEN CREATE FUNCTION private.fornitore_quote_banca(uuid,uuid,uuid)RETURNS numeric LANGUAGE sql STABLE AS 'SELECT 0::numeric';END IF;
END$supplier_identity$;
`+supplierNative+`
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fatture_ricevute,public.sal_subappaltatori,public.contabilita_conti TO authenticated;
GRANT SELECT ON public.bank_accounts_operativi TO authenticated;
ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_payment_bank_source ON public.bank_transactions TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission_for_company(auth.uid(),'can_view_tesoreria',company_id))WITH CHECK(company_id=public.get_my_company_id()AND public.has_permission_for_company(auth.uid(),'can_view_tesoreria',company_id));
`+migration('20290913211000_action_permissions_payments_native_commands')+migration('20290913211200_action_permissions_payments_fiscal_callbacks')+migration('20290913211500_action_permissions_payments_finite_commands')+migration('20290913212000_action_permissions_payments_origin_callback')+migration('20290913212500_action_permissions_payments_source_commands');
}
