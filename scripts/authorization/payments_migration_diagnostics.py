"""Bounded schema-only diagnostics for the payment native entrypoint fingerprints.

Reports only fixed classifications, known routine names and md5 body hashes:
never SQL bodies, error context, ACL payloads or user data.
"""
import json
import re

FILE = '20290814211000_action_permissions_payments_native_commands.sql'
SOURCE_FILE = '20290814212500_action_permissions_payments_source_commands.sql'
SOURCE_ROUTINES = ('pagamento_costo_annulla_dedicato', 'registra_pagamenti_costi_autorizzato',
                   'collega_pagamento_sal_fattura', 'bank_conferma_ripartizione', 'annulla_saldo_fattura_ricevuta')
# The fingerprinted entrypoints of that migration, in its own order.
ROOTS = (
    ('registra_incasso_singolo_idempotente', 'public.registra_incasso_singolo_idempotente(uuid,uuid,uuid,numeric,text,date,text,text)'),
    ('registra_incasso_quote_commesse', 'public.registra_incasso_quote_commesse(uuid,uuid,uuid,numeric,text,date,text,text,jsonb)'),
    ('fattura_incasso_idempotente_interno', 'private.fattura_incasso_idempotente_interno(uuid,uuid,uuid,numeric,text,date,text,text,jsonb)'),
    ('registra_incasso_base_interna', 'private.registra_incasso_base_interna(uuid,uuid,numeric,text,date,text,text)'),
    ('registra_incasso_importato_idempotente', 'public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)'),
    ('incasso_importato_ricevuta', 'private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'),
    ('storna_incasso_base_interna', 'private.storna_incasso_base_interna(uuid,uuid)'),
    ('incasso_prima_nota_attesta', 'private.incasso_prima_nota_attesta(uuid,uuid,uuid)'),
    ('storna_incasso_ledger', 'private.storna_incasso_ledger(uuid,uuid)'),
    ('registra_pagamento_costo', 'public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'),
    ('registra_pagamento_costo_con_conto_autorizzato', 'private.registra_pagamento_costo_con_conto_autorizzato(uuid,uuid,numeric,date,text,text,uuid,uuid)'),
    ('storna_pagamenti_costo_autorizzato', 'private.storna_pagamenti_costo_autorizzato(uuid,date)'),
    ('annulla_pagamento_importata', 'public.annulla_pagamento_importata(uuid)'),
    ('registra_bonifico_parlante', 'public.registra_bonifico_parlante(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)'),
)
NAMES = tuple(name for name, _ in ROOTS)
_KNOWN = re.compile(r'(?:(?:public|private)\.)?(' + '|'.join(NAMES + SOURCE_ROUTINES) + r')\(')


def guard_diagnostics(stderr):
    fixed = {
        'Payment native entry missing': 'entry_missing',
        'Payment original privileges changed': 'privileges',
        'Imported reversal row lock drift': 'reversal_row_lock',
        'Imported reversal invoice lock drift': 'reversal_invoice_lock',
        'Cost bank row lock drift': 'cost_bank_lock',
        'Payment source gate missing': 'source_gate_missing',
        'Payment source native metadata changed': 'source_metadata',
        'Supplier payment reversal drift': 'supplier_reversal_source',
        'Supplier reversal metadata changed': 'supplier_reversal_metadata',
        'Supplier reversal owner callback missing': 'supplier_reversal_callback',
    }
    for line in stderr.splitlines():
        match = re.fullmatch(r'(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?(.{1,320})', line)
        if not match:
            continue
        message = match[1]
        if message in fixed:
            return {'reason': 'payments_native_dependency_drift', 'guard_stage': fixed[message]}
        supplier = re.fullmatch(r'Supplier payment reversal drift \(([a-f0-9]{32})\)', message)
        if supplier:
            return {'reason': 'payments_native_dependency_drift', 'guard_stage': 'supplier_reversal_source',
                    'routine': 'annulla_saldo_fattura_ricevuta', 'body_hash': supplier[1]}
        drift = re.fullmatch(r'Payment (?:native|source command) drift: ?([a-zA-Z0-9_()., \[\]]{1,200}) \(([a-f0-9]{32})\)', message)
        if drift:
            known = _KNOWN.match(drift[1])
            # A cloned implementation (commercial_*_rpc_N) is reported only as such.
            return {'reason': 'payments_native_dependency_drift', 'guard_stage': 'command_source',
                    'routine': known[1] if known else 'implementation', 'body_hash': drift[2]}
    return {}


def catalog_query():
    roots = ',\n '.join(f"('{name}','{signature}')" for name, signature in ROOTS)
    return r"""\pset format unaligned
\pset tuples_only on
SET statement_timeout='5s';
WITH RECURSIVE roots(name,signature) AS (VALUES
 """ + roots + r"""
), candidates(name,oid,depth) AS (
 SELECT name,to_regprocedure(signature)::oid,0 FROM roots WHERE to_regprocedure(signature) IS NOT NULL
 UNION ALL
 SELECT c.name,p.oid,c.depth+1 FROM candidates c
 JOIN pg_catalog.pg_proc parent ON parent.oid=c.oid
 CROSS JOIN LATERAL regexp_matches(parent.prosrc,'(private|public)\.(commercial_[a-z]+_rpc_[0-9]+)\(','g') m
 JOIN pg_catalog.pg_namespace n ON n.nspname=m[1]
 JOIN pg_catalog.pg_proc p ON p.pronamespace=n.oid AND p.proname=m[2] AND p.proargtypes=parent.proargtypes
 WHERE c.depth<2
), unique_candidates AS (
 SELECT DISTINCT name,oid FROM candidates
), bounded AS (
 SELECT c.name,(p.proname=c.name) public_entry,p.prosecdef definer,
 pg_catalog.md5(p.prosrc) body_hash,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
 FROM unique_candidates c JOIN pg_catalog.pg_proc p ON p.oid=c.oid
 ORDER BY c.name,public_entry DESC,p.oid LIMIT 40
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
    if not isinstance(rows, list) or not 1 <= len(rows) <= 40:
        return {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != keys or row['name'] not in NAMES:
            return {}
        if not re.fullmatch('[a-f0-9]{32}', str(row['body_hash'])):
            return {}
        if any(type(row[k]) is not bool for k in ('public_entry', 'definer', 'authenticated_execute')):
            return {}
    return {'payments_native_catalog': rows}
