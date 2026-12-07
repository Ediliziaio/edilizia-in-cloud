import json
import unittest
from scripts.authorization.payments_migration_diagnostics import catalog_query, catalog_diagnostics, guard_diagnostics, NAMES


class PaymentsDiagnostics(unittest.TestCase):
    def row(self):
        return dict(name='registra_pagamento_costo', public_entry=True, definer=True,
                    body_hash='9845a637f1057986d97b4b6d9b274a9d', authenticated_execute=True)

    def test_only_exact_bounded_catalog_metadata(self):
        row = self.row()
        self.assertEqual(catalog_diagnostics(json.dumps([row])), {'payments_native_catalog': [row]})
        for key, value in [('name', 'private_secret'), ('body_hash', 'SQL SECRET'), ('definer', 1),
                           ('public_entry', 'yes'), ('authenticated_execute', None), ('sql', 'DO NOT PRINT')]:
            bad = dict(row); bad[key] = value
            self.assertEqual(catalog_diagnostics(json.dumps([bad])), {})
        for text in ['x'*16385, 'not json', '{}', '[]', json.dumps([row]*41)]:
            self.assertEqual(catalog_diagnostics(text), {})

    def test_probe_returns_no_sql_acl_payload_or_user_data(self):
        query = catalog_query()
        self.assertIn("SET statement_timeout='5s'", query)
        self.assertIn('LIMIT 40', query)
        self.assertIn('pg_catalog.md5(p.prosrc)', query)
        for name in NAMES:
            self.assertIn("('" + name + "',", query)
        for forbidden in ["'body',", 'p.prosrc AS', 'proacl::text', 'public.profiles', 'staff_permissions']:
            self.assertNotIn(forbidden, query)

    def test_guard_classification_never_relays_context_or_source(self):
        h = 'c'*32
        self.assertEqual(guard_diagnostics('ERROR: 55000: Payment native drift: public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid) ('+h+')'),
                         dict(reason='payments_native_dependency_drift', guard_stage='command_source', routine='registra_pagamento_costo', body_hash=h))
        self.assertEqual(guard_diagnostics('ERROR: 55000: Payment native drift: private.commercial_fatture_rpc_42(uuid) ('+h+')')['routine'], 'implementation')
        self.assertEqual(guard_diagnostics('ERROR: Payment native entry missing'), dict(reason='payments_native_dependency_drift', guard_stage='entry_missing'))
        self.assertEqual(guard_diagnostics('ERROR:  55000: Payment source command drift:bank_conferma_ripartizione(uuid,uuid,jsonb,text) ('+h+')'),
                         dict(reason='payments_native_dependency_drift', guard_stage='command_source', routine='bank_conferma_ripartizione', body_hash=h))
        self.assertEqual(guard_diagnostics('ERROR: Payment source command drift:public.bank_conferma_ripartizione(uuid,uuid,jsonb,text) ('+h+')')['routine'], 'bank_conferma_ripartizione')
        self.assertEqual(guard_diagnostics('ERROR: Supplier payment reversal drift')['guard_stage'], 'supplier_reversal_source')
        self.assertEqual(guard_diagnostics('ERROR:  55000: Supplier payment reversal drift ('+h+')'),
                         dict(reason='payments_native_dependency_drift', guard_stage='supplier_reversal_source',
                              routine='annulla_saldo_fattura_ricevuta', body_hash=h))
        self.assertEqual(guard_diagnostics('ERROR: Supplier payment reversal drift (SECRET)'), {})
        for line in ['CONTEXT: ERROR: Payment native entry missing', 'ERROR: Payment native entry missing SECRET',
                     'ERROR: private SQL SECRET', 'ERROR: Payment native drift: x; drop table y (notahash)']:
            self.assertEqual(guard_diagnostics(line), {})


if __name__ == '__main__':
    unittest.main()
