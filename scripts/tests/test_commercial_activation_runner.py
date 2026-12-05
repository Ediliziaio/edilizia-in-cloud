"""Check the real replay wrapper without starting Docker or running SQL."""
import ast
import contextlib
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import textwrap
import subprocess
import tempfile
import json
import sys
from scripts.rollback_fixture import run_rollback_fixtures, assert_rollback_fixture

ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / 'scripts/test-commercial-financial-activation.py'


def prepare_runner():
    tree = ast.parse(RUNNER.read_text())
    final = tree.body[-1]
    assert isinstance(final, ast.Expr) and isinstance(final.value, ast.Call)
    assert isinstance(final.value.func, ast.Name) and final.value.func.id == 'exec'
    # Compile the exact injected canonical runner, but never execute its SQL.
    tree.body[-1] = ast.Assign(
        targets=[ast.Name(id='compiled_runner', ctx=ast.Store())],
        value=final.value.args[0],
    )
    ast.fix_missing_locations(tree)
    namespace = {'__file__': str(RUNNER), '__name__': 'wrapper_contract'}
    # Match `python scripts/test-commercial-financial-activation.py`: the
    # script directory is on sys.path even though this test executes its AST.
    with patch.object(sys, 'path', [str(RUNNER.parent), *sys.path]):
        with patch('subprocess.run', return_value=SimpleNamespace(returncode=0)):
            with contextlib.redirect_stdout(io.StringIO()):
                exec(compile(tree, str(RUNNER), 'exec'), namespace)
    return namespace


class ActivationRunnerContract(unittest.TestCase):
    def test_application_fixtures_run_after_independent_failures_but_never_report_partial_success(self):
        fixtures=[(str(n),'BEGIN;SELECT '+str(n)+';ROLLBACK;')for n in range(3)]
        calls=[]
        def execute(name,body):
            calls.append(name)
            return int(name in ('0','2'))
        with self.assertRaisesRegex(RuntimeError,'2 of 3'):
            run_rollback_fixtures(fixtures,execute)
        self.assertEqual(calls,['0','1','2'])
        calls.clear()
        with self.assertRaisesRegex(ValueError,'isolation not proven'):
            run_rollback_fixtures([fixtures[0],('bad','BEGIN;COMMIT;ROLLBACK;')],execute)
        self.assertEqual(calls,[])

    def test_every_canonical_application_fixture_rolls_back_before_the_next_session(self):
        source=ast.parse((ROOT/'scripts/test-migration-history.py').read_text())
        call=next(n for n in ast.walk(source)if isinstance(n,ast.Call)and isinstance(n.func,ast.Name)and n.func.id=='run_rollback_fixtures')
        names=ast.literal_eval(call.args[0].generators[0].iter)
        self.assertEqual(len(names),len(set(names)))
        self.assertGreaterEqual(len(names),24)
        for name in names:
            with self.subTest(fixture=name):assert_rollback_fixture((ROOT/'scripts/fixtures'/name).read_text())
    def test_exact_canonical_hooks_and_injected_script_compile(self):
        namespace = prepare_runner()
        self.assertIsNotNone(namespace['compiled_runner'])
        self.assertEqual(namespace['source'].count('metadata.update(arcore_diagnostics(result.stderr))'), 1)

    def test_fixture_verbosity_is_a_real_psql_command(self):
        tree = ast.parse(RUNNER.read_text())
        suite = next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='run_financial_contracts')
        call = next(node for node in ast.walk(suite) if isinstance(node,ast.Call) and isinstance(node.func,ast.Name) and node.func.id=='sql')
        self.assertEqual(call.args[0].left.value, '\\set VERBOSITY verbose\n')

    def test_required_column_diagnostics_never_include_row_values(self):
        diagnose=prepare_runner()['fixture_schema_diagnostics']
        value='ERROR: 23502: null value in column "due_date" of relation "company_costs" violates not-null constraint\nDETAIL: Failing row contains (private customer text, 99999).'
        self.assertEqual(diagnose(value),{'fixture_schema':{'table':'company_costs','column':'due_date'}})
        self.assertEqual(diagnose('DETAIL: Failing row contains (private customer text).'),{})

    def test_all_actual_financial_fixtures_are_isolated_and_the_psql_adapter_is_fresh(self):
        namespace=prepare_runner()
        namespace['assert_isolated_psql_runner'](namespace['CANONICAL'].read_text())
        hook=ast.parse(textwrap.dedent(namespace['hook']))
        call=next(n for n in ast.walk(hook)if isinstance(n,ast.Call)and isinstance(n.func,ast.Name)and n.func.id=='run_financial_contracts')
        fixtures=eval(compile(ast.Expression(call.args[1]),'<fixture-list>','eval'),{'Path':Path,'ROOT':ROOT,'ARCORE_ACTIVATION_FIXTURE':str(namespace['FIXTURE'])})
        self.assertEqual(len(fixtures),13)
        self.assertEqual(len(set(fixtures)),13)
        for fixture in fixtures:
            namespace['assert_rollback_fixture'](fixture.read_text())
        with self.assertRaises(RuntimeError):
            namespace['assert_isolated_psql_runner'](namespace['CANONICAL'].read_text().replace('ON_ERROR_STOP=1','ON_ERROR_STOP=0'))

    def test_transaction_guard_understands_literals_blocks_comments_and_rejects_escape(self):
        guard=prepare_runner()['assert_rollback_fixture']
        guard("-- BEGIN fake\nBEGIN; /* nested /* COMMIT; */ */ DO $check$ BEGIN RAISE NOTICE 'COMMIT;'; END $check$; SAVEPOINT prior; ROLLBACK TO SAVEPOINT prior; RELEASE SAVEPOINT prior; ROLLBACK;")
        for text in ["SELECT 1;ROLLBACK;","BEGIN;SELECT 1;","BEGIN;COMMIT;ROLLBACK;","BEGIN;END;ROLLBACK;","BEGIN;PREPARE TRANSACTION 'escape';ROLLBACK;","BEGIN;ROLLBACK;BEGIN;ROLLBACK;","BEGIN;ROLLBACK;SELECT 1;","BEGIN;\\connect other;ROLLBACK;","BEGIN;DO $$unclosed;ROLLBACK;","BEGIN;/*unclosed ROLLBACK;"]:
            with self.subTest(text=text):
                with self.assertRaises(ValueError):guard(text)

    def test_collects_multiple_failures_runs_every_isolated_fixture_then_fails_without_partial_pass(self):
        namespace=prepare_runner();calls=[];output=io.StringIO()
        with tempfile.TemporaryDirectory()as directory:
            fixtures=[]
            for i,name in enumerate(('master-oda-contracts.sql','master-imported-payments-contracts.sql','master-bank-imported-budget-contracts.sql'),1):
                fixture=Path(directory)/name;fixture.write_text('BEGIN;SELECT '+str(i)+';ROLLBACK;');fixtures.append(fixture)
            def sql(body):
                calls.append(body)
                if 'SELECT 1;'in body or 'SELECT 3;'in body:
                    raise subprocess.CalledProcessError(1,'psql',stderr='ERROR: 42501: secret-DO-NOT-PRINT\nCONTEXT: hidden-query-DO-NOT-PRINT')
                return SimpleNamespace(stdout='')
            with contextlib.redirect_stdout(output),self.assertRaisesRegex(RuntimeError,'2 of 3'):
                namespace['run_financial_contracts'](sql,fixtures)
        self.assertEqual(len(calls),3)
        rows=[json.loads(line)for line in output.getvalue().splitlines()]
        self.assertEqual([r['fixture']for r in rows],['master-oda-contracts.sql','master-bank-imported-budget-contracts.sql'])
        self.assertTrue(all(r['ok']is False and r['sqlstate']=='42501'for r in rows))
        self.assertNotIn('DO-NOT-PRINT',output.getvalue())
        self.assertNotIn('synthetic_primary_error',output.getvalue())

    def test_diagnostic_lookup_failure_does_not_skip_the_next_fixture_or_emit_sql(self):
        namespace=prepare_runner();attempts=[];output=io.StringIO()
        with tempfile.TemporaryDirectory()as directory:
            fixtures=[]
            for i,name in enumerate(('master-oda-contracts.sql','master-imported-payments-contracts.sql'),1):
                f=Path(directory)/name;f.write_text('BEGIN;SELECT '+str(i)+';ROLLBACK;');fixtures.append(f)
            def sql(body):
                if body.startswith('\\pset'):
                    raise subprocess.CalledProcessError(1,'psql',stderr='lookup-secret-DO-NOT-PRINT')
                attempts.append(body)
                if 'SELECT 1;'in body:
                    raise subprocess.CalledProcessError(1,'psql',stderr='ERROR: P0001: EIC_MASTER_ODA_ATOMICITY\nCONTEXT: PL/pgSQL function commercial_rls_rpc_123(uuid) line 1 at SQL statement\nQUERY: secret-DO-NOT-PRINT')
                return SimpleNamespace(stdout='')
            with contextlib.redirect_stdout(output),self.assertRaisesRegex(RuntimeError,'1 of 2'):
                namespace['run_financial_contracts'](sql,fixtures)
        self.assertEqual(len(attempts),2)
        row=json.loads(output.getvalue())
        self.assertEqual(row['contract'],'EIC_MASTER_ODA_ATOMICITY')
        self.assertEqual(row['synthetic_routines'],['commercial_rls_rpc_123'])
        self.assertEqual(row['synthetic_rpc_sources'],[])
        self.assertNotIn('DO-NOT-PRINT',output.getvalue())

    def test_unproven_fixture_aborts_before_any_execution_and_no_success_is_emitted(self):
        namespace=prepare_runner();calls=[];output=io.StringIO()
        with tempfile.TemporaryDirectory()as directory:
            first=Path(directory)/'master-oda-contracts.sql';first.write_text('BEGIN;SELECT 1;ROLLBACK;')
            second=Path(directory)/'master-imported-payments-contracts.sql';second.write_text('BEGIN;COMMIT;ROLLBACK;')
            with contextlib.redirect_stdout(output),self.assertRaisesRegex(RuntimeError,'isolation not proven'):
                namespace['run_financial_contracts'](calls.append,[first,second])
        self.assertEqual(calls,[])
        self.assertEqual(json.loads(output.getvalue())['contract'],'fixture_isolation_not_proven')

    def test_empty_collection_cannot_produce_a_green_run(self):
        calls=[]
        with self.assertRaisesRegex(RuntimeError,'list is empty'):
            prepare_runner()['run_financial_contracts'](calls.append,[])
        self.assertEqual(calls,[])

    def test_failed_collection_prevents_hook_success(self):
        namespace=prepare_runner();output=io.StringIO()
        def fail(*args):raise RuntimeError('bounded failure')
        context={'run_financial_contracts':fail,'sql':None,'Path':Path,'ROOT':ROOT,'ARCORE_ACTIVATION_FIXTURE':str(namespace['FIXTURE']),'json':json}
        with contextlib.redirect_stdout(output),self.assertRaisesRegex(RuntimeError,'bounded failure'):
            exec(compile(textwrap.dedent(namespace['hook']),'<exact-hook>','exec'),context)
        self.assertEqual(output.getvalue(),'')

    def test_margin_contract_reports_only_code_and_routine(self):
        diagnose = prepare_runner()['arcore_diagnostics']
        self.assertEqual(
            diagnose('ERROR: EIC_MARGIN_INTERNAL_RAW_BOUNDARY public.example(uuid)\nCONTEXT: hidden SQL body'),
            {'financial_contract': 'EIC_MARGIN_INTERNAL_RAW_BOUNDARY', 'function': 'public.example'},
        )
        self.assertEqual(diagnose('CONTEXT: EIC_MARGIN_INTERNAL_RAW_BOUNDARY private.example'), {})

    def test_commission_contract_withholds_definition_and_detail(self):
        diagnose = prepare_runner()['arcore_diagnostics']
        self.assertEqual(
            diagnose('ERROR: EIC_COMMISSION_CALLER_BOUNDARY public.example()\nDETAIL: private payload'),
            {'financial_contract': 'EIC_COMMISSION_CALLER_BOUNDARY', 'function': 'public.example'},
        )
        self.assertEqual(diagnose('DETAIL: EIC_COMMISSION_RAW_SOURCE private.example'), {})

    def test_installment_contract_reports_only_primary_code(self):
        diagnose = prepare_runner()['arcore_diagnostics']
        self.assertEqual(
            diagnose('ERROR: EIC_INSTALLMENT_RAW_BOUNDARY\nCONTEXT: private payload'),
            {'financial_contract': 'EIC_INSTALLMENT_RAW_BOUNDARY'},
        )


if __name__ == '__main__':
    unittest.main()
