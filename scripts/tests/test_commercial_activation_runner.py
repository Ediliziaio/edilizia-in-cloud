"""Check the real replay wrapper without starting Docker or running SQL."""
import ast
import contextlib
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import textwrap
import sys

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
    def test_exact_canonical_hooks_and_injected_script_compile(self):
        namespace = prepare_runner()
        self.assertIsNotNone(namespace['compiled_runner'])
        self.assertEqual(namespace['source'].count('metadata.update(arcore_diagnostics(result.stderr))'), 1)

    def test_fixture_verbosity_is_a_real_psql_command(self):
        hook = ast.parse(textwrap.dedent(prepare_runner()['hook']))
        call = next(node for node in ast.walk(hook) if isinstance(node, ast.Call)
                    and isinstance(node.func, ast.Name) and node.func.id == 'sql')
        self.assertEqual(call.args[0].left.value, '\\set VERBOSITY verbose\n')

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
