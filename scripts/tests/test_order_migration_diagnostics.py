import json
import unittest
from scripts.authorization.migration_diagnostics import SIGNATURES,order_rpc_catalog_query,order_rpc_catalog_diagnostics,order_read_catalog_query,order_read_catalog_diagnostics
from scripts.authorization.migration_diagnostics import order_economic_catalog_query,order_economic_catalog_diagnostics

class OrderMetadataDiagnostics(unittest.TestCase):
    def test_economic_probe_exposes_only_fixed_hashes_and_bounded_predicate_metadata(self):
        value=dict(public_md5='a'*32,raw_md5='b'*32,rls_md5='c'*32,projection_md5='d'*32,projection_base=True,projection_anchor=1)
        self.assertEqual(order_economic_catalog_diagnostics(json.dumps(value)),{'orders_economic_catalog':value})
        for altered in [dict(value,raw_md5='DO-NOT-PRINT'),dict(value,source='DO-NOT-PRINT'),dict(value,projection_anchor=11),dict(value,projection_anchor=True),dict(value,projection_base='source'),list(value)]:
            self.assertEqual(order_economic_catalog_diagnostics(json.dumps(altered)),{})
        self.assertEqual(order_economic_catalog_diagnostics('CONTEXT: DO-NOT-PRINT'),{})
        self.assertIn('BEGIN READ ONLY',order_economic_catalog_query())
        self.assertNotIn('pg_get_functiondef',order_economic_catalog_query())
        self.assertNotIn('SELECT * FROM public',order_economic_catalog_query())
    def test_read_probe_only_returns_four_reviewed_hashes(self):
        value=dict(visibility_md5='a'*32,view_md5='b'*32,raw_md5='c'*32,rls_md5=None)
        self.assertEqual(order_read_catalog_diagnostics(json.dumps(value)),{'orders_read_catalog':value})
        for altered in [dict(value,raw_md5='DO-NOT-PRINT'),dict(value,source='DO-NOT-PRINT'),list(value)]:
            self.assertEqual(order_read_catalog_diagnostics(json.dumps(altered)),{})
        self.assertNotIn('pg_get_functiondef',order_read_catalog_query())
        self.assertNotIn('SELECT * FROM public',order_read_catalog_query())
    def rows(self):
        return [dict(signature=s,dispatcher_definer=False,raw_definer=True,body_md5='a'*32,raw_md5='b'*32,dispatch_mask='1111') for s in SIGNATURES]
    def test_only_the_five_fixed_dispatchers_are_returned(self):
        rows=self.rows()
        self.assertEqual(order_rpc_catalog_diagnostics(json.dumps(rows)),{'orders_dispatch_catalog':rows})
        query=order_rpc_catalog_query()
        self.assertIn('BEGIN READ ONLY',query)
        self.assertNotIn('pg_get_functiondef',query)
        for s in SIGNATURES:self.assertIn(s,query)
    def test_context_bodies_unknown_signatures_and_invalid_metadata_are_rejected(self):
        for key,value in [('signature','public.unrelated(uuid)'),('raw_md5','private-do-not-print'),('dispatcher_definer','secret'),('dispatch_mask','1111 secret'),('prosrc','private-do-not-print')]:
            rows=self.rows();rows[0][key]=value
            self.assertEqual(order_rpc_catalog_diagnostics(json.dumps(rows)),{})
        self.assertEqual(order_rpc_catalog_diagnostics('CONTEXT: private-do-not-print'),{})
        self.assertEqual(order_rpc_catalog_diagnostics(json.dumps(self.rows()[:-1])),{})
        rows=self.rows();rows[-1]=rows[0];self.assertEqual(order_rpc_catalog_diagnostics(json.dumps(rows)),{})
    def test_missing_routine_fields_are_bounded_nulls(self):
        rows=self.rows();rows[0].update(dispatcher_definer=None,raw_definer=None,body_md5=None,raw_md5=None,dispatch_mask='0000')
        self.assertEqual(order_rpc_catalog_diagnostics(json.dumps(rows)),{'orders_dispatch_catalog':rows})

if __name__=='__main__':unittest.main()
