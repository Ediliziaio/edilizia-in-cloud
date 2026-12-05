import copy
import json
import unittest
from scripts.authorization.email_migration_diagnostics import EXPECTED, email_rpc_catalog_query, email_rpc_catalog_diagnostics


class EmailCatalogDiagnostics(unittest.TestCase):
    def rows(self):
        return [dict(name=name,argc=args[0],schema='private',kind='raw',exists=True,
                     definer=True,body_hash=args[1],owner_kind='postgres',acl_count=1)
                for name,args in EXPECTED.items()]

    def test_bounded_metadata_accepts_exact_functions_and_classifies_hashes(self):
        rows=self.rows()
        result=email_rpc_catalog_diagnostics(json.dumps(rows))
        self.assertEqual(len(result['email_rpc_catalog']),21)
        self.assertEqual({r['state']for r in result['email_rpc_catalog']},{'before'})
        rows[0]['body_hash']=EXPECTED[rows[0]['name']][2]
        self.assertEqual(email_rpc_catalog_diagnostics(json.dumps(rows))['email_rpc_catalog'][0]['state'],'after')

    def test_does_not_relay_unknown_metadata_context_or_unbounded_values(self):
        for key,value in [('sql','secret SQL'),('body_hash','not a hash'),('owner_kind','untrusted role'),
                          ('schema','auth'),('kind','arbitrary'),('definer','true'),('acl_count',65),
                          ('name','unrelated_function'),('argc',1000)]:
            rows=copy.deepcopy(self.rows());rows[0][key]=value
            self.assertEqual(email_rpc_catalog_diagnostics(json.dumps(rows)),{},key)
        rows=self.rows();rows.append(rows[0])
        self.assertEqual(email_rpc_catalog_diagnostics(json.dumps(rows)),{})
        self.assertEqual(email_rpc_catalog_diagnostics('x'*32769),{})
        self.assertEqual(email_rpc_catalog_diagnostics(json.dumps(self.rows()[:-1])),{})

    def test_probe_never_returns_function_source_raw_acl_or_user_rows(self):
        query=email_rpc_catalog_query()
        self.assertIn('pg_catalog.md5(p.prosrc)',query)
        self.assertNotIn("'body',",query)
        self.assertNotIn('p.proacl::text',query)
        self.assertNotIn('public.profiles',query)
        self.assertIn("set statement_timeout='5s'",query)


if __name__=='__main__':
    unittest.main()
