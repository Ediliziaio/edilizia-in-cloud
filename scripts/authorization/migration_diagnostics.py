"""Finite metadata for the five reviewed order dispatchers, never SQL bodies."""
import json
import re

SIGNATURES = (
    'public.change_order_status(uuid,uuid,uuid)',
    'public.commessa_salva(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer)',
    'public.create_order_atomic(jsonb,jsonb,jsonb,uuid,jsonb)',
    'public.crea_commessa_preventivo_atomic(uuid,jsonb,jsonb,jsonb,jsonb,integer)',
    'public.set_order_trashed(uuid,uuid,boolean,boolean)',
)
FILES = frozenset((
    '20290810121000_action_permissions_order_native_entries.sql',
    '20290810122000_action_permissions_order_save.sql',
    '20290810122500_action_permissions_order_status.sql',
))

READ_FILE='20290810125000_action_permissions_order_reads.sql'
ECONOMIC_FILE='20290810166500_action_permissions_order_generic_read_gate.sql'

def order_economic_catalog_query():
    return r"""\pset format unaligned
\pset tuples_only on
BEGIN READ ONLY;SET LOCAL statement_timeout='3s';
SELECT json_build_object(
 'public_md5',(SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.economia_commesse(uuid[])')),
 'raw_md5',(SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||to_regprocedure('public.economia_commesse(uuid[])')::oid::text),
 'rls_md5',(SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||to_regprocedure('public.economia_commesse(uuid[])')::oid::text),
 'projection_md5',(SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('private.office_order_economics_projection()')),
 'projection_base',(SELECT position('from private.office_order_economics_base b' in prosrc)>0 FROM pg_proc WHERE oid=to_regprocedure('private.office_order_economics_projection()')),
 'projection_anchor',(SELECT (length(prosrc)-length(replace(prosrc,'private.office_visible_order(b.id)','')))/length('private.office_visible_order(b.id)') FROM pg_proc WHERE oid=to_regprocedure('private.office_order_economics_projection()')));
ROLLBACK;"""

def order_economic_catalog_diagnostics(stdout):
    try:
        value=json.loads(stdout.strip())
        hashes={'public_md5','raw_md5','rls_md5','projection_md5'}
        if not isinstance(value,dict) or set(value)!=hashes|{'projection_base','projection_anchor'}:return {}
        if any(value[k] is not None and not(isinstance(value[k],str)and re.fullmatch('[0-9a-f]{32}',value[k],flags=re.ASCII))for k in hashes):return {}
        if value['projection_base'] is not None and type(value['projection_base'])is not bool:return {}
        if value['projection_anchor'] is not None and(type(value['projection_anchor'])is not int or not 0<=value['projection_anchor']<=10):return {}
        return {'orders_economic_catalog':value}
    except(ValueError,TypeError):return {}

def order_read_catalog_query():
    return r"""\pset format unaligned
\pset tuples_only on
BEGIN READ ONLY;SET LOCAL statement_timeout='3s';
SELECT json_build_object(
 'visibility_md5',(SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('private.office_visible_order(uuid)')),
 'view_md5',md5(pg_get_viewdef('public.orders_visibili'::regclass,true)),
 'raw_md5',(SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||to_regprocedure('public.commesse_importi_finanziari(uuid,uuid[])')::oid::text),
 'rls_md5',(SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_rls_rpc_'||to_regprocedure('public.commesse_importi_finanziari(uuid,uuid[])')::oid::text));
ROLLBACK;"""

def order_read_catalog_diagnostics(stdout):
    try:
        value=json.loads(stdout.strip())
        if not isinstance(value,dict) or set(value)!={'visibility_md5','view_md5','raw_md5','rls_md5'}:return {}
        if any(v is not None and not(isinstance(v,str)and re.fullmatch('[0-9a-f]{32}',v,flags=re.ASCII))for v in value.values()):return {}
        return {'orders_read_catalog':value}
    except(ValueError,TypeError):return {}

def order_rpc_catalog_query():
    rows = ','.join("('%s')" % signature for signature in SIGNATURES)
    return r"""\pset format unaligned
\pset tuples_only on
BEGIN READ ONLY;SET LOCAL statement_timeout='3s';
WITH targets(signature) AS (VALUES """ + rows + r"""), metadata AS (
 SELECT t.signature,p.prosecdef AS dispatcher_definer,r.prosecdef AS raw_definer,
 md5(p.prosrc) AS body_md5,md5(r.prosrc) AS raw_md5,
 (CASE WHEN position('commercial_rpc_restricted(' in p.prosrc)>0 THEN '1' ELSE '0' END)||
 (CASE WHEN position('public.commercial_guard_rpc_'||p.oid::text||'(' in p.prosrc)>0 THEN '1' ELSE '0' END)||
 (CASE WHEN position('private.commercial_rls_rpc_'||p.oid::text||'(' in p.prosrc)>0 THEN '1' ELSE '0' END)||
 (CASE WHEN p.prosrc ~* '^[[:space:]]*BEGIN[[:space:]]' THEN '1' ELSE '0' END) AS dispatch_mask
 FROM targets t LEFT JOIN pg_catalog.pg_proc p ON p.oid=to_regprocedure(t.signature)
 LEFT JOIN pg_catalog.pg_proc r ON r.pronamespace='private'::regnamespace
 AND r.proname='commercial_raw_rpc_'||p.oid::text)
 SELECT coalesce(json_agg(m ORDER BY signature),'[]'::json) FROM metadata m;
ROLLBACK;"""

def order_rpc_catalog_diagnostics(stdout):
    try:
        rows = json.loads(stdout.strip())
        if not isinstance(rows, list) or len(rows) != len(SIGNATURES):
            return {}
        seen = set()
        for row in rows:
            if not isinstance(row, dict) or set(row) != {'signature','dispatcher_definer','raw_definer','body_md5','raw_md5','dispatch_mask'}:
                return {}
            if row['signature'] not in SIGNATURES or row['signature'] in seen:
                return {}
            seen.add(row['signature'])
            if any(row[k] is not None and type(row[k]) is not bool for k in ('dispatcher_definer','raw_definer')):
                return {}
            if any(row[k] is not None and not (isinstance(row[k],str) and re.fullmatch('[0-9a-f]{32}',row[k],flags=re.ASCII)) for k in ('body_md5','raw_md5')):
                return {}
            if not isinstance(row['dispatch_mask'],str) or not re.fullmatch('[01]{4}',row['dispatch_mask'],flags=re.ASCII):
                return {}
        return {'orders_dispatch_catalog':rows}
    except (ValueError,TypeError):
        return {}
