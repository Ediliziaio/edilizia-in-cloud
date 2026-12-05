"""Bounded schema-only diagnostics for the failed fiscal native discovery."""
import json
import re

FILE = '20290810204000_action_permissions_billing_delete_commands.sql'
NAMES = ('documento_fattura_mai_uscita', 'documento_elimina_bozza', 'documento_ripristina', 'authorization_billing_content_row')


def guard_diagnostics(stderr):
    fixed = {
        'Fiscal evidence owner predicate missing': 'evidence_missing',
        'Fiscal removal/restore original privileges changed': 'privileges',
        'Fiscal native counter block missing': 'counter',
        'Fiscal native financial evidence block missing': 'financial_evidence',
        'Fiscal removal/restore invoker missing': 'invoker_missing',
        'Fiscal content guard drift': 'content',
    }
    for line in stderr.splitlines():
        match = re.fullmatch(r'(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?(.{1,256})', line)
        if not match:
            continue
        message = match[1]
        stage = fixed.get(message)
        discovery = {
            'Ingresso RPC inatteso': 'entry',
            'RPC non registrata e non diretta': 'unregistered',
            'Registro RPC incompatibile': 'registry',
            'Delega RPC ambigua': 'dispatcher',
            'Confine RPC inatteso': 'boundary',
            'Implementazione RPC mancante': 'implementation_missing',
            'Guardia RPC incompatibile': 'guard',
            'Firma o privilegi RPC incompatibili': 'signature',
            'Implementazione privata RPC esposta': 'exposed',
        }
        for prefix, classification in discovery.items():
            if message.startswith(prefix + ': ') and len(message) <= len(prefix) + 162:
                # The routine parameter is deliberately not relayed.
                stage = 'discovery_' + classification
        evidence = re.fullmatch(r'Fiscal evidence predicate drift: ([a-f0-9]{32})', message)
        command = re.fullmatch(r'Fiscal removal/restore native drift: [a-zA-Z0-9_()., ]{1,160} \(([a-f0-9]{32})\)', message)
        hashed = evidence or command
        if hashed:
            stage = 'evidence_predicate' if evidence else 'command_source'
        if stage:
            result = {'reason': 'billing_native_dependency_drift', 'guard_stage': stage}
            if hashed:
                result['body_hash'] = hashed[1]
            return result
    return {}


def catalog_query():
    return r"""\pset format unaligned
\pset tuples_only on
SET statement_timeout='5s';
WITH RECURSIVE roots(name,signature) AS (VALUES
 ('documento_fattura_mai_uscita','public.documento_fattura_mai_uscita(public.documenti_fiscali)'),
 ('documento_elimina_bozza','public.documento_elimina_bozza(uuid)'),
 ('documento_ripristina','public.documento_ripristina(uuid)')
), candidates(name,oid,depth) AS (
 SELECT name,to_regprocedure(signature)::oid,0 FROM roots
 UNION ALL
 SELECT c.name,p.oid,c.depth+1 FROM candidates c
 JOIN pg_catalog.pg_proc parent ON parent.oid=c.oid
 CROSS JOIN LATERAL regexp_matches(parent.prosrc,'(private|public)\.(commercial_[a-z]+_rpc_[0-9]+)\(','g') m
 JOIN pg_catalog.pg_namespace n ON n.nspname=m[1]
 JOIN pg_catalog.pg_proc p ON p.pronamespace=n.oid AND p.proname=m[2] AND p.proargtypes=parent.proargtypes
 WHERE c.depth<2
), unique_candidates AS (
 SELECT DISTINCT name,oid FROM candidates
 UNION SELECT 'authorization_billing_content_row',to_regprocedure('private.authorization_billing_content_row()')::oid
), bounded AS (
 SELECT c.name,(n.nspname='public' AND p.proname=c.name) public_entry,p.prosecdef definer,
 pg_catalog.md5(p.prosrc) body_hash,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
 FROM unique_candidates c JOIN pg_catalog.pg_proc p ON p.oid=c.oid
 JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 ORDER BY c.name,public_entry DESC,p.oid LIMIT 25
)
SELECT coalesce(json_agg(b),'[]') FROM bounded b;
"""


def catalog_diagnostics(text):
    if not isinstance(text, str) or len(text) > 16384:
        return {}
    try:
        rows = json.loads(text.strip())
    except (ValueError, TypeError):
        return {}
    keys = {'name', 'public_entry', 'definer', 'body_hash', 'authenticated_execute'}
    if not isinstance(rows, list) or not 1 <= len(rows) <= 24:
        return {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != keys or row['name'] not in NAMES:
            return {}
        if not re.fullmatch('[a-f0-9]{32}', str(row['body_hash'])):
            return {}
        if any(type(row[k]) is not bool for k in ('public_entry', 'definer', 'authenticated_execute')):
            return {}
    return {'billing_native_catalog': rows}
