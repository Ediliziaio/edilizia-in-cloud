"""Finite split-command metadata for the disposable canonical replay only."""
import json
import re

FILES = {'20290902170000_action_permissions_ledger_split_commands.sql'}
SIGNATURES = (
    'private.prima_nota_divisa_autorizza(uuid,uuid)',
    'private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)',
)

def catalog_query():
    return r"""\pset format unaligned
\pset tuples_only on
set statement_timeout='3s';
with wanted(signature)as(values
 ('private.prima_nota_divisa_autorizza(uuid,uuid)'),
 ('private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)'))
select json_build_object('functions',coalesce(json_agg(json_build_object(
 'signature',w.signature,'exists',p.oid is not null,'body_md5',md5(p.prosrc),'definer',p.prosecdef,
 'owner_kind',case when r.rolname in('postgres','supabase_admin')then r.rolname else 'other'end,
 'acl_count',(select count(*)from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))))
 )order by w.signature),'[]'),
 'executor_exists',exists(select 1 from pg_catalog.pg_roles where rolname='eic_ledger_split_executor'),
 'update_policy_exists',exists(select 1 from pg_catalog.pg_policy where polrelid=to_regclass('public.prima_nota_entries')and polname='authorization_ledger_update'))
from wanted w left join pg_catalog.pg_proc p on p.oid=to_regprocedure(w.signature)
left join pg_catalog.pg_roles r on r.oid=p.proowner;
"""

def catalog_diagnostics(output):
    try:
        value = json.loads(output.strip())
        assert set(value) == {'functions','executor_exists','update_policy_exists'}
        assert isinstance(value, dict) and len(value['functions']) == 2
        assert type(value['executor_exists']) is bool and type(value['update_policy_exists']) is bool
        for item in value['functions']:
            assert set(item) == {'signature','exists','body_md5','definer','owner_kind','acl_count'}
            assert item['signature'] in SIGNATURES and type(item['exists']) is bool
            assert item['body_md5'] is None or re.fullmatch('[a-f0-9]{32}',item['body_md5'])
            assert item['definer'] is None or type(item['definer']) is bool
            assert item['owner_kind'] in ('postgres','supabase_admin','other')
            assert type(item['acl_count']) is int and 0 <= item['acl_count'] <= 64
        assert {item['signature'] for item in value['functions']} == set(SIGNATURES)
        return {'ledger_split_catalog': value}
    except (ValueError,TypeError,KeyError,AssertionError):
        return {}
