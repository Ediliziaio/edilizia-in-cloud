import unittest
import ast
import json
import re
import subprocess
from pathlib import Path
from types import SimpleNamespace

from scripts.migration_history_diagnostics import extension_diagnostics, final_contract_diagnostics, guard_diagnostics, received_policy_diagnostics, scadenze_finite_error_diagnostics, pn_insert_guard_diagnostics, pn_insert_catalog_query, pn_insert_catalog_diagnostics
from scripts.authorization.ledger_migration_diagnostics import SIGNATURES as LEDGER_SIGNATURES, catalog_diagnostics as ledger_command_diagnostics
from scripts.migration_history_diagnostics import synthetic_fixture_diagnostics


class SafeMigrationDiagnostics(unittest.TestCase):
    def test_marketing_guard_exposes_only_fixed_stage_and_known_api(self):
        for stage, message in [("signature", "result signature"), ("source", "results source")]:
            for name in ["get_email_stats_summary", "get_email_stats_by_campaign", "get_email_stats_by_date", "get_email_campaign_recipients"]:
                line=f"ERROR: 55000: Campaign {message} drift: {name}"
                self.assertEqual(guard_diagnostics(line), {
                    "reason":"marketing_results_dependency_drift", "guard_stage":stage,
                    "function":"public."+name, "sqlstate":"55000",
                })
                for bad in ["CONTEXT: "+line, "QUERY: "+line, line+" DO-NOT-PRINT", line.replace(name,"private_secret")]:
                    self.assertEqual(guard_diagnostics(bad), {})
        self.assertEqual(guard_diagnostics("ERROR: 55000: Campaign recipients membership source drift"), {
            "reason":"marketing_results_dependency_drift", "guard_stage":"membership",
            "function":"public.get_email_campaign_recipients", "sqlstate":"55000",
        })

    def test_synthetic_fixture_context_is_reduced_to_stage_state_and_routine_names(self):
        result=synthetic_fixture_diagnostics('ERROR:  42501: DO-NOT-PRINT\nCONTEXT: PL/pgSQL function private.authorization_ledger_reverse_group(uuid,text) line 3 at RAISE\nSQL statement "DO-NOT-PRINT"\nPL/pgSQL function inline_code_block line 9 at PERFORM', 'EIC_FIXTURE_STAGE_inherited\nDO-NOT-PRINT\nEIC_FIXTURE_STAGE_generic_read_and_source\n')
        self.assertEqual(result['fixture_stage'],'generic_read_and_source')
        self.assertEqual(result['sqlstate'],'42501')
        self.assertEqual(result['synthetic_routines'],['authorization_ledger_reverse_group','inline_code_block'])
        self.assertNotIn('DO-NOT-PRINT',json.dumps(result))
        self.assertEqual(synthetic_fixture_diagnostics('CONTEXT: DO-NOT-PRINT','EIC_FIXTURE_STAGE_name;DO-NOT-PRINT'),{})
    def test_split_command_metadata_is_finite_and_never_relays_extra_context(self):
        record = {'functions': [dict(signature=s,exists=True,body_md5='a'*32,definer=False,owner_kind='postgres',acl_count=2) for s in LEDGER_SIGNATURES], 'executor_exists':False,'update_policy_exists':True}
        self.assertEqual(ledger_command_diagnostics(json.dumps(record)), {'ledger_split_catalog':record})
        self.assertEqual(ledger_command_diagnostics(json.dumps({**record,'context':'hidden SQL or credentials'})), {})
        record['functions'][0]['body_md5']='untrusted SQL'
        self.assertEqual(ledger_command_diagnostics(json.dumps(record)), {})

    def saldi_acl_probe(self, row, metadata=None, failure=None):
        source = Path(__file__).resolve().parents[1] / "test-migration-history.py"
        node = next(n for n in ast.parse(source.read_text()).body if isinstance(n,ast.FunctionDef) and n.name=="saldi_acl_metadata")
        queries = []
        def sql(query):
            queries.append(query)
            if failure:
                raise failure
            return SimpleNamespace(stdout=json.dumps(row))
        namespace = {"json":json,"re":re,"subprocess":subprocess,"sql":sql}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(source),"exec"),namespace)
        info = metadata or {"reason":"saldi_dependency_drift","function":"public.fatture_ricevute_saldi(uuid,integer)","attribute":"acl"}
        return namespace["saldi_acl_metadata"](info), queries

    def scadenze_probe(self,row,metadata=None):
        source=Path(__file__).resolve().parents[1]/"test-migration-history.py"
        node=next(n for n in ast.parse(source.read_text()).body if isinstance(n,ast.FunctionDef)and n.name=="scadenze_projection_metadata")
        queries=[]
        def sql(query):
            queries.append(query)
            return SimpleNamespace(stdout=json.dumps(row))
        ns={"json":json,"re":re,"subprocess":subprocess,"sql":sql}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(source),"exec"),ns)
        return ns["scadenze_projection_metadata"](metadata or {"file":"20290811170000_scadenze_incassi_canonici.sql"}),queries

    def test_imported_cancel_and_lock_diagnostics_are_finite(self):
        for code,signature,reason in [
            ("CANCEL","private.commercial_raw_rpc_123(uuid)","imported_cancel_dependency_drift"),
            ("CANCEL","public.annulla_pagamento_importata(uuid)","imported_cancel_dependency_drift"),
            ("LOCK","public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)","imported_lock_dependency_drift"),
            ("LOCK","private.incasso_importato_blocca_fattura(uuid,uuid)","imported_lock_dependency_drift"),
        ]:
            line=f"ERROR: EIC_INCASSO_{code}_GUARD signature={signature} attribute=body normalized_md5="+"b"*32
            self.assertEqual(guard_diagnostics(line),{"reason":reason,"function":signature,"attribute":"body","normalized_md5":"b"*32})
            for bad in ["CONTEXT: "+line,"QUERY: "+line,line+" DO-NOT-PRINT",line.replace(signature,"private.secret(uuid)"),line.replace("attribute=body","attribute=password"),line.replace("b"*32,"secret-DO-NOT-PRINT")]:
                self.assertEqual(guard_diagnostics(bad),{})
        self.assertEqual(guard_diagnostics("ERROR: EIC_INCASSO_CANCEL_GUARD signature=private.commercial_raw_rpc_12345678901(uuid) attribute=body normalized_md5="+"a"*32),{})

    def finite_probe(self,row,policy_error=None):
        source=Path(__file__).resolve().parents[1]/"test-migration-history.py"
        node=next(n for n in ast.parse(source.read_text()).body if isinstance(n,ast.FunctionDef)and n.name=="scadenze_finite_metadata")
        queries=[]
        def sql(query):
            queries.append(query)
            if "ricevute_reader_policy_contract()"in query:
                if policy_error:raise subprocess.CalledProcessError(1,"sql",stderr=policy_error)
                return SimpleNamespace(stdout="")
            return SimpleNamespace(stdout=json.dumps(row))
        ns={"json":json,"re":re,"subprocess":subprocess,"sql":sql,"guard_diagnostics":guard_diagnostics}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(source),"exec"),ns)
        return ns["scadenze_finite_metadata"]({"file":"20290811220000_scadenze_saldi_operativi_finiti.sql"}),queries

    def test_all22_controlled_stages_and_sqlstate_are_safe(self):
        for family,stages in {"GUARD":["owner","view","acl","helper","scoped_source","scoped_references","scoped_body","detail"],"POLICY":["count","rls","missing","definition","source","flags","obsolete"]}.items():
            for stage in stages:
                line=f"ERROR: P0001: EIC_SCADENZE_FINITE_{family} {stage}"
                self.assertEqual(guard_diagnostics(line),{"reason":"scadenze_finite_guard","guard_family":family.lower(),"guard_stage":stage,"sqlstate":"P0001","database_error_class":"controlled_exception"})
                for bad in ["CONTEXT: "+line,"QUERY: "+line,line+" DO-NOT-PRINT",line.replace(stage,"password")]:
                    self.assertNotIn("reason",scadenze_finite_error_diagnostics(bad))
                    self.assertNotIn("DO-NOT-PRINT",json.dumps(scadenze_finite_error_diagnostics(bad)))
        self.assertEqual(scadenze_finite_error_diagnostics('ERROR: 42703: column "DO-NOT-PRINT" does not exist'),{"sqlstate":"42703","database_error_class":"undefined_column"})
        self.assertEqual(scadenze_finite_error_diagnostics('QUERY: ERROR: 42703: DO-NOT-PRINT'),{})

    def test22_catalog_probe_is_bounded_and_guard19_is_also_checked(self):
        row={"objects":[{"target":"scadenze_incassi_canonici","owner":"supabase_admin","superuser":True,"bypassrls":True,"body_md5":"a"*32,"invoker":True,"config":["security_invoker=true"],"acl_count":1,"acl":[{"grantee":"authenticated","grantor":"supabase_admin","privilege":"SELECT","grantable":False,"password":"DO-NOT-PRINT"}],"sql":"DO-NOT-PRINT"}],"policies":[{"relation":"invoices"if i<5 else "scadenze","policy_id":i,"expected_md5":"a"*32,"actual_md5":"b"*32,"command":"r","permissive":True,"roles":["authenticated"],"qual":"DO-NOT-PRINT"}for i in range(1,9)],"policy_count":8}
        row['obsolete_policy']={'relation':'invoices','policy':'company_invoices','qual_md5':'f'*32,'check_md5':'f'*32,'command':'*','permissive':True,'roles':['authenticated'],'qual':'DO-NOT-PRINT'}
        result,queries=self.finite_probe(row)
        self.assertEqual(result['scadenze_finite_catalog']['obsolete_policy']['policy'],'company_invoices')
        self.assertIn('set search_path=pg_catalog,public',queries[0])
        self.assertNotIn("DO-NOT-PRINT",json.dumps(result));self.assertEqual(result['received_policy_guard_before22'],'passed');self.assertEqual(len(queries),2)
        self.assertIn("limit 32",queries[0]);self.assertNotIn("pg_get_functiondef",queries[0]);self.assertIn("md5(p.prosrc)",queries[0]);self.assertNotIn("select * from public",queries[0])
        failure="ERROR: EIC_RECEIVED_READER_POLICY_DRIFT relation=company_costs policy=1 attribute=qual actual_md5="+"a"*32+" expected_md5="+"b"*32+"\nCONTEXT: password-DO-NOT-PRINT"
        result,_=self.finite_probe(row,policy_error=failure)
        self.assertEqual(result['received_policy_guard_before22']['reason'],'received_reader_policy_drift');self.assertNotIn("DO-NOT-PRINT",json.dumps(result))
        row['objects'][0]['acl']=row['objects'][0]['acl']*33
        result,_=self.finite_probe(row)
        self.assertTrue(result['scadenze_finite_catalog_unavailable']);self.assertEqual(result['received_policy_guard_before22'],'passed')

    def test_scadenze_guard_is_finite_and_never_leaks_source(self):
        for suffix,signature in [("","public.scadenzario_fonti(uuid)"),("_VIEW","public.scadenze_incassi_canonici")]:
            line=f"ERROR: EIC_SCADENZE_PROJECTION{suffix}_GUARD signature={signature} attribute=body body_md5="+"b"*32
            self.assertEqual(guard_diagnostics(line),{"reason":"scadenze_projection_drift","function":signature,"attribute":"body","body_md5":"b"*32})
            for bad in ["CONTEXT: "+line,"QUERY: "+line,line+" DO-NOT-PRINT",line.replace(signature,"public.other(uuid)"),line.replace("attribute=body","attribute=password")]:
                self.assertEqual(guard_diagnostics(bad),{})

    def test_scadenze_catalog_probe_bounded_exact_file_and_safe_fields(self):
        row={"owner":"supabase_admin","superuser":True,"bypassrls":True,"definer":False,"config":["search_path=public, pg_temp"],"body_md5":"a"*32,"acl":[{"grantee":"authenticated","grantor":"supabase_admin","privilege":"EXECUTE","grantable":False,"secret":"DO-NOT-PRINT"}],"columns":[{"name":"invoice_id","type":"uuid","value":"DO-NOT-PRINT"}],"source":"DO-NOT-PRINT"}
        result,queries=self.scadenze_probe(row)
        self.assertNotIn("DO-NOT-PRINT",json.dumps(result));self.assertIn("scadenze_projection_catalog",result)
        self.assertEqual(len(queries),1);self.assertIn("limit 32",queries[0]);self.assertIn("limit 64",queries[0]);self.assertIn("md5(p.prosrc)",queries[0]);self.assertNotIn("pg_get_functiondef",queries[0])
        for altered in [dict(row,body_md5="DO-NOT-PRINT"),dict(row,columns=[{"name":"secret;DO-NOT-PRINT","type":"uuid"}]),dict(row,columns=[{"name":"invoice_id","type":"DO-NOT-PRINT"}]),dict(row,acl=row['acl']*33)]:
            self.assertEqual(self.scadenze_probe(altered)[0],{})
        self.assertEqual(self.scadenze_probe(row,{"file":"other.sql"}),({},[]))

    def test_saldi_acl_probe_is_bounded_and_discards_extra_payloads(self):
        acl = {"grantee":"postgres","grantor":"supabase_admin","privilege":"EXECUTE","grantable":False,"source":"DO-NOT-PRINT"}
        row = {"owner":"supabase_admin","superuser":True,"bypassrls":True,"acl":[acl],"defaults":[dict(acl,schema="public")],"sql":"DO-NOT-PRINT"}
        result, queries = self.saldi_acl_probe(row)
        self.assertEqual(result["saldi_acl_catalog"]["owner"],"supabase_admin")
        self.assertEqual(result["saldi_acl_catalog"]["acl"],[{k:acl[k] for k in ("grantee","grantor","privilege","grantable")}])
        self.assertNotIn("DO-NOT-PRINT",json.dumps(result))
        self.assertEqual(len(queries),1)
        self.assertIn("limit 32",queries[0])
        self.assertIn("pg_catalog.pg_default_acl",queries[0])
        self.assertNotIn("prosrc",queries[0])
        self.assertNotIn("get_functiondef",queries[0])

    def test_saldi_acl_probe_runs_only_for_exact_allowlisted_catalog_failure(self):
        for metadata in [
            {"reason":"migration_error"},
            {"reason":"saldi_dependency_drift","function":"public.fatture_ricevute_saldi(uuid,integer)","attribute":"body"},
            {"reason":"saldi_dependency_drift","function":"private.secret(uuid)","attribute":"acl"},
        ]:
            self.assertEqual(self.saldi_acl_probe({},metadata),({},[]))

    def test_saldi_acl_probe_rejects_unexpected_roles_privileges_or_excess(self):
        base = {"owner":"supabase_admin","superuser":True,"bypassrls":True,"acl":[],"defaults":[]}
        grant = {"grantee":"postgres","grantor":"supabase_admin","privilege":"EXECUTE","grantable":False}
        for row in [dict(base,owner="DO-NOT-PRINT"),dict(base,acl=[dict(grant,privilege="SELECT")]),dict(base,acl=[grant]*33),dict(base,defaults=[dict(grant,schema="secret")])]:
            self.assertEqual(self.saldi_acl_probe(row)[0],{})
        error = subprocess.CalledProcessError(1,"sql",stderr="password-DO-NOT-PRINT")
        self.assertEqual(self.saldi_acl_probe(base,failure=error)[0],{})

    def test_final_contract_codes_never_include_source_or_context(self):
        self.assertEqual(final_contract_diagnostics(
            "psql:/tmp/contracts.sql:12: ERROR:  EIC_FINAL_ROUTINE_INVALID public.fish_assistance_ticket\n"
            "CONTEXT: password-DO-NOT-PRINT\nQUERY: select 'DO-NOT-PRINT';"
        ), {"reason": "final_schema_contract", "contract": "EIC_FINAL_ROUTINE_INVALID",
            "function": "public.fish_assistance_ticket"})
        self.assertEqual(final_contract_diagnostics("ERROR: EIC_FINAL_ANALYZER_UNAVAILABLE"), {
            "reason": "final_schema_contract", "contract": "EIC_FINAL_ANALYZER_UNAVAILABLE"})
        for text in [
            "CONTEXT: ERROR: EIC_FINAL_ROUTINE_INVALID public.fish_assistance_ticket",
            "QUERY: ERROR: EIC_FINAL_ROUTINE_INVALID public.fish_assistance_ticket",
            "ERROR: EIC_FINAL_ROUTINE_INVALID public.fish_assistance_ticket secret-DO-NOT-PRINT",
            "ERROR: EIC_FINAL_UNKNOWN public.fish_assistance_ticket",
            "ERROR: EIC_FINAL_ROUTINE_INVALID secret_schema.segreto",
            "ERROR: EIC_FINAL_ROUTINE_INVALID public." + "a" * 64,
        ]:
            self.assertEqual(final_contract_diagnostics(text), {})

    def test_oda_reader_diagnostics_have_two_exact_signatures_and_no_source(self):
        for signature in ("public.materiali_prezzo_da_ordine()","private.pagamento_fornitore_controllo(uuid)"):
            line="ERROR: EIC_ODA_READER_GUARD signature="+signature+" body_md5="+"b"*32
            self.assertEqual(guard_diagnostics(line),{"reason":"oda_reader_dependency_drift","function":signature,"body_md5":"b"*32})
            for bad in ("CONTEXT: "+line,"QUERY: "+line,line+" secret-DO-NOT-PRINT",line.replace(signature,"public.other(uuid)")):
                self.assertEqual(guard_diagnostics(bad),{})

    def test_received_policy_diagnostics_reveal_only_reviewed_catalog_ids_and_hashes(self):
        line="ERROR: P0001: EIC_RECEIVED_READER_POLICY_DRIFT relation=company_costs policy=2 attribute=qual actual_md5="+"a"*32+" expected_md5="+"b"*32
        expected={"reason":"received_reader_policy_drift","relation":"company_costs","policy_id":2,"attribute":"qual","actual_md5":"a"*32,"expected_md5":"b"*32}
        self.assertEqual(received_policy_diagnostics(line),expected)
        self.assertEqual(guard_diagnostics(line),expected)
        for bad in ("CONTEXT: "+line,"QUERY: "+line,line+" secret-DO-NOT-PRINT",line.replace("policy=2","policy=14"),line.replace("attribute=qual","attribute=count"),line.replace("company_costs","private_customers")):
            self.assertEqual(received_policy_diagnostics(bad),{})

    def test_pn_insert_guard_accepts_only_reviewed_stages_and_four_dependencies(self):
        signatures=("private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)","private.bank_record_imported(uuid,uuid,jsonb)","private.prima_nota_allinea_banca(uuid,boolean)","private.prima_nota_allinea_incasso(uuid,boolean)")
        for stage in ('dependency','dependency_owner','acl'):
            for signature in signatures:
                line='ERROR: P0001: EIC_PN_INSERT_GUARD '+stage+' '+signature
                expected={'reason':'pn_insert_guard_drift','guard':'EIC_PN_INSERT_GUARD','attribute':stage,'function':signature,'sqlstate':'P0001'}
                self.assertEqual(pn_insert_guard_diagnostics(line),expected)
                self.assertEqual(guard_diagnostics(line),expected)
        for stage in ('owner','origins','origins_acl','helper','trigger'):
            self.assertEqual(pn_insert_guard_diagnostics('ERROR: EIC_PN_INSERT_GUARD '+stage)['attribute'],stage)
        for bad in ('ERROR: EIC_PN_INSERT_GUARD dependency private.other(uuid)', 'ERROR: EIC_PN_INSERT_GUARD owner private.bank_record_imported(uuid,uuid,jsonb)', 'ERROR: EIC_PN_INSERT_GUARD dependency', 'CONTEXT: ERROR: EIC_PN_INSERT_GUARD owner', 'QUERY: ERROR: EIC_PN_INSERT_GUARD owner', 'ERROR: EIC_PN_INSERT_GUARD owner secret-DO-NOT-PRINT'):
            self.assertEqual(pn_insert_guard_diagnostics(bad),{})

    def test_pn_catalog_discards_sources_arbitrary_settings_roles_and_payloads(self):
        signatures=("private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)","private.bank_record_imported(uuid,uuid,jsonb)","private.prima_nota_allinea_banca(uuid,boolean)","private.prima_nota_allinea_incasso(uuid,boolean)")
        rows=[{'signature':signature,'exists':True,'body_md5':'a'*32,'definer':True,'owner_kind':'postgres','owner_privileged':True,'owner_client_assumable':False,'config_kind':'empty_path','acl_entry_count':1,'acl':[{'grantee':'postgres','grantor':'postgres','privilege':'EXECUTE','grantable':False,'source':'secret-DO-NOT-PRINT'}],'body':'secret-DO-NOT-PRINT'}for signature in signatures]
        safe=pn_insert_catalog_diagnostics(json.dumps(rows))
        self.assertEqual(len(safe['pn_insert_dependencies']),4)
        self.assertNotIn('DO-NOT-PRINT',json.dumps(safe))
        for field,value in [('signature','private.other(uuid)'),('body_md5','not-a-hash'),('owner_kind','secret-DO-NOT-PRINT'),('config_kind','api_key=secret-DO-NOT-PRINT'),('acl_entry_count',-1)]:
            changed=json.loads(json.dumps(rows));changed[0][field]=value
            self.assertEqual(pn_insert_catalog_diagnostics(json.dumps(changed)),{})
        duplicate=json.loads(json.dumps(rows));duplicate[0]=duplicate[1]
        self.assertEqual(pn_insert_catalog_diagnostics(json.dumps(duplicate)),{})
        self.assertEqual(pn_insert_catalog_diagnostics('secret-DO-NOT-PRINT'),{})
        query=pn_insert_catalog_query()
        for signature in signatures:self.assertIn(signature,query)
        self.assertIn('md5(p.prosrc)',query)
        self.assertNotIn('pg_get_functiondef',query)
        self.assertNotIn('amount',query)
        self.assertNotIn('payload',query)
        self.assertIn('limit 16',query)

    def test_pn_probe_is_only_called_for_its_guard_and_never_relays_errors(self):
        runner=Path(__file__).resolve().parents[1]/'test-migration-history.py'
        node=next(n for n in ast.parse(runner.read_text()).body if isinstance(n,ast.FunctionDef)and n.name=='pn_insert_failure_metadata')
        calls=[]
        def sql(query):calls.append(query);raise subprocess.CalledProcessError(1,'psql',stderr='secret-DO-NOT-PRINT')
        namespace={'subprocess':subprocess,'sql':sql,'pn_insert_catalog_query':pn_insert_catalog_query,'pn_insert_catalog_diagnostics':pn_insert_catalog_diagnostics}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(runner),'exec'),namespace)
        self.assertEqual(namespace['pn_insert_failure_metadata']({'reason':'other'}),{})
        self.assertEqual(calls,[])
        self.assertEqual(namespace['pn_insert_failure_metadata']({'reason':'pn_insert_guard_drift'}),{})
        self.assertEqual(len(calls),1)

    def test_saldi_diagnostics_are_catalog_metadata_only(self):
        line = "ERROR: EIC_SALDI_GUARD signature=private.commercial_raw_rpc_123(uuid,integer) attribute=acl normalized_md5=" + "a" * 32
        self.assertEqual(guard_diagnostics(line), {"reason":"saldi_dependency_drift",
            "function":"private.commercial_raw_rpc_123(uuid,integer)","attribute":"acl","normalized_md5":"a"*32})
        for bad in ["CONTEXT: "+line, "QUERY: "+line, line+" secret-DO-NOT-PRINT",
                    line.replace("attribute=acl","attribute=password"),
                    line.replace("uuid,integer","text"),
                    line.replace("private.","secret_schema.")]:
            self.assertEqual(guard_diagnostics(bad), {})

    def test_only_guard_identifier_pairs_are_reported(self):
        stderr = (
            "psql:/tmp/migration.sql:85: ERROR:  Funzioni che nominano cose inesistenti: "
            "public.mezzo_voci_suggerite → public.similarity; "
            "private.prova → private.mancante\n"
            "CONTEXT: SQL statement secret-api-key-DO-NOT-PRINT\n"
            "QUERY: select 'password-DO-NOT-PRINT', 'public.falsa → private.falsa';\n"
        )
        self.assertEqual(guard_diagnostics(stderr), {
            "reason": "missing_catalog_reference",
            "broken_references": [
                {"function": "public.mezzo_voci_suggerite", "reference": "public.similarity"},
                {"function": "private.prova", "reference": "private.mancante"},
            ],
        })

    def test_other_errors_and_embedded_sensitive_text_are_never_copied(self):
        for stderr in [
            "ERROR: password-DO-NOT-PRINT",
            "CONTEXT: ERROR: Funzioni che nominano cose inesistenti: public.x → private.y",
            "QUERY: ERROR: Funzioni che nominano cose inesistenti: public.x → private.y",
            "CONTEXT: Funzioni che nominano cose inesistenti: public.x → private.y",
            "ERROR: Funzioni che nominano cose inesistenti: public.x → private.y secret-DO-NOT-PRINT",
            "ERROR: Funzioni che nominano cose inesistenti: survey_private.x → public.y",
            "ERROR: Funzioni che nominano cose inesistenti: public.x → public." + "a" * 64,
            "ERROR: Funzioni che nominano cose inesistenti: public.x → public.è",
        ]:
            with self.subTest(stderr=stderr):
                self.assertEqual(guard_diagnostics(stderr), {})

    def test_extension_output_is_allowlisted_and_discards_extra_fields(self):
        for schema in ("public", "extensions"):
            value = '{"name":"pg_trgm","schema":"' + schema + '","password":"DO-NOT-PRINT"}'
            self.assertEqual(extension_diagnostics("header\n " + value + "\n(1 row)"), {
                "extension": {"name": "pg_trgm", "schema": schema},
            })
        for output in [
            '{"name":"other-extension","schema":"public"}',
            '{"name":"pg_trgm","schema":"public;password-DO-NOT-PRINT"}',
            '{"name":"pg_trgm","schema":"public\nDO-NOT-PRINT"}',
            '{"name":"pg_trgm","schema":"è"}',
            "password-DO-NOT-PRINT",
        ]:
            self.assertEqual(extension_diagnostics(output), {})


if __name__ == "__main__":
    unittest.main()
