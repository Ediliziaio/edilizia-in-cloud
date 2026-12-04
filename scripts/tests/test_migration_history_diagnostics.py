import unittest

from scripts.migration_history_diagnostics import extension_diagnostics, final_contract_diagnostics, guard_diagnostics


class SafeMigrationDiagnostics(unittest.TestCase):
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
