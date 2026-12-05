import json
import unittest
from scripts.authorization.billing_migration_diagnostics import catalog_query, catalog_diagnostics, guard_diagnostics


class BillingDiagnostics(unittest.TestCase):
    def row(self):
        return dict(name='documento_fattura_mai_uscita', public_entry=True,
                    definer=True, body_hash='e7d5793224f32c4f1ca6a923f89a531a',
                    authenticated_execute=True)

    def test_only_exact_bounded_catalog_metadata(self):
        row = self.row()
        self.assertEqual(catalog_diagnostics(json.dumps([row])), {'billing_native_catalog': [row]})
        for key, value in [('name', 'private_secret'), ('body_hash', 'SQL SECRET'),
                           ('definer', 1), ('public_entry', 'yes'), ('authenticated_execute', None),
                           ('sql', 'DO NOT PRINT')]:
            bad = dict(row); bad[key] = value
            self.assertEqual(catalog_diagnostics(json.dumps([bad])), {})
        for text in ['x'*16385, 'not json', '{}', '[]', json.dumps([row]*25)]:
            self.assertEqual(catalog_diagnostics(text), {})

    def test_probe_returns_no_sql_acl_payload_or_user_data(self):
        query = catalog_query()
        self.assertIn("SET statement_timeout='5s'", query)
        self.assertIn('LIMIT 25', query)
        self.assertIn('pg_catalog.md5(p.prosrc)', query)
        self.assertIn('WHERE c.depth<2', query)
        self.assertNotIn('private.fattura_rpc_implementazioni(', query)
        for forbidden in ["'body',", 'p.prosrc AS', 'proacl::text', 'public.profiles', 'staff_permissions']:
            self.assertNotIn(forbidden, query)

    def test_guard_classification_never_relays_context_or_source(self):
        result = guard_diagnostics('ERROR: 55000: Fiscal evidence predicate drift: ' + 'a'*32)
        self.assertEqual(result, dict(reason='billing_native_dependency_drift', guard_stage='evidence_predicate', body_hash='a'*32))
        self.assertEqual(guard_diagnostics('ERROR: Fiscal content guard drift'), dict(reason='billing_native_dependency_drift', guard_stage='content'))
        self.assertEqual(guard_diagnostics('ERROR: Fiscal removal/restore native drift: private.commercial_rpc_123(uuid) ('+'b'*32+')')['body_hash'], 'b'*32)
        for line in ['CONTEXT: ERROR: Fiscal content guard drift', 'QUERY: ERROR: Fiscal content guard drift',
                     'ERROR: Fiscal content guard drift SECRET', 'ERROR: private SQL SECRET',
                     'ERROR: Fiscal evidence predicate drift: not a hash']:
            self.assertEqual(guard_diagnostics(line), {})

    def test_native_discovery_errors_identify_only_the_known_stage(self):
        for prefix, stage in [('RPC non registrata e non diretta', 'unregistered'),
                              ('Registro RPC incompatibile', 'registry'),
                              ('Confine RPC inatteso', 'boundary'),
                              ('Firma o privilegi RPC incompatibili', 'signature')]:
            line = 'ERROR: 55000: '+prefix+': public.documento_fattura_mai_uscita(public.documenti_fiscali)'
            self.assertEqual(guard_diagnostics(line), dict(reason='billing_native_dependency_drift', guard_stage='discovery_'+stage))
            self.assertEqual(guard_diagnostics('CONTEXT: '+line), {})


if __name__ == '__main__':
    unittest.main()
