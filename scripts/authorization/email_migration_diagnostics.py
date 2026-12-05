"""Bounded schema-only diagnostics for migration1810 in canonical replay."""
import json
import re

FILES = {'20290810181000_action_permissions_email_rpc_dependencies.sql'}
EXPECTED = {
    'email_structured_search': (5, '7d69ab297ebdc5406ba1dd6b0ed53fd9', 'c1753dfec05b053fb836bc7b308103ad'),
    'email_semantic_search': (2, 'f90ad146d9dcbc17d67f0e7baec96f9f', '347a7ab78e73aee05db8ee60efe40a79'),
    'documento_email_storico': (1, '51f40073dde32c9d52dfb6eb1e8c4159', '4effebb5b56b91661149e54cd4088110'),
    'fattura_importata_email_storico': (1, '909d3e71f24aaa760470f6017a6a6320', '0a842e12879d0c28bffa7e954f0803c0'),
    'documenti_email_ultimo_invio': (1, 'ea72e76fe190cc0b1f1ff5e914a40172', '5de2217b3aef681a1b37728905691ace'),
    'fatture_email_ultimo_invio': (1, '90c43c0358216ab3714a277734b4c888', '652bc51c898177f3327141cb1cc77b83'),
    'cliente_email_storico': (2, '2b7994c4f7c2dafeddc1dfd6166fadbf', '5cda33b5ef5e5911df1ccdf2ed6a01ad'),
    'scheda_email_inviate': (3, '30c49125aec5682a8ee4164bb41933e9', '6336ec3bbba7fb5daa0a8551e5f65fe5'),
    'email_scadenza_conferma': (1, '6212514a28c3cc659f8b18b7b2f6b5a3', '6403574abb3bbce1ccb032210fbe2b10'),
    'conferma_carico_ddt': (2, '7602ae12dbcd4ac0aac8b7f22c430c99', '535710e7dc4d361a4506f0c72a41c903'),
    'registra_correzione_email': (5, 'b2918e4e08174e510bc66a75f100eae3', '10df7584e74e424ff9bcb25468740664'),
    'reclassify_email_manuale': (4, 'fba33691ca242473356c68a6a6496d75', '2a3116e7447a19e5b925c58c30673b86'),
    'sequenza_approva_attiva': (2, '91e273aa997e0dd797ab86f989d587f1', '03b37398dc9dea49196d1e940fbb3a0b'),
    'sequenza_enroll': (9, '17dfb11ce206f6f3546405c346f43741', '9bf54b648be358e257f5b45d4e0fe2c9'),
    'sequenza_invio_conferma': (2, 'd6596c599b2a31ceeda1d7b27975b564', 'dfb15f99d9465b91bd177d70fe62a4d8'),
    'sequenza_esecuzione_stato': (2, '2eb285536e9e153d7a1f4b01a9c9563f', '2d40dd1d46ab9a77a858526d9fd8da1c'),
    'bonifica_archivia_categoria': (1, '6e6b9d67b3983a1a1e8ced3ed2411a2d', 'e3258b24d0eaceef49dcc029a24a5521'),
    'bonifica_annulla': (1, '34a26700132fc4a89e20ab62f3fee6d8', '83c4b971c8193ca4aafe419d0a5f28c9'),
    'bonifica_overview': (0, 'cdb67ab89f9800c2b1c8890fd0f4c085', 'd5f88e8588e8e57450d960566e1a70a1'),
    'email_learning_dashboard': (1, 'b27a3c5d54febd649a4d606e16ecb6fe', '08eb3940940da56017f76ea670a3e195'),
    'email_ai_cascade_stats': (1, 'd2aed92a3c1e28da241d72fbc66e2838', '88d3066647dac35f96e937213826fabb'),
}

def email_rpc_catalog_query():
    wanted = ',\n'.join("('%s',%s,'%s','%s')" % (name,*values) for name,values in EXPECTED.items())
    return r"""\pset format unaligned
\pset tuples_only on
set statement_timeout='5s';
with expected(name,argc,before_hash,after_hash)as(values
"""+wanted+r"""
),entries as(
 select e.*,p.oid entry from expected e left join pg_catalog.pg_proc p
 on p.pronamespace='public'::regnamespace and p.proname=e.name and p.pronargs=e.argc
),bodies as(
 select e.name,e.argc,e.before_hash,e.after_hash,p.oid,n.nspname schema,
 case when n.nspname='public' then 'entry' when p.proname='commercial_raw_rpc_'||e.entry::text then 'raw'
 when p.proname='commercial_rls_rpc_'||e.entry::text then 'rls' else null end kind,
 p.prosecdef,pg_catalog.md5(p.prosrc)body_hash,
 case when r.rolname in('postgres','supabase_admin')then r.rolname else 'other'end owner_kind,
 (select count(*)from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))))acl_count
 from entries e left join pg_catalog.pg_proc p on(p.oid=e.entry)
 or(p.pronamespace='private'::regnamespace and p.proname in('commercial_raw_rpc_'||e.entry::text,'commercial_rls_rpc_'||e.entry::text))
 left join pg_catalog.pg_namespace n on n.oid=p.pronamespace left join pg_catalog.pg_roles r on r.oid=p.proowner
)
select coalesce(json_agg(json_build_object('name',name,'argc',argc,'schema',schema,'kind',kind,
 'exists',oid is not null,'definer',prosecdef,'body_hash',body_hash,
 'owner_kind',owner_kind,'acl_count',acl_count)order by name,schema,kind),'[]'::json)from bodies;
"""

def email_rpc_catalog_diagnostics(output):
    try:
        assert isinstance(output,str) and len(output)<=32768
        rows=json.loads(output.strip())
        assert isinstance(rows,list) and 21<=len(rows)<=63
        fields={'name','argc','schema','kind','exists','definer','body_hash','owner_kind','acl_count'}
        seen=set()
        for row in rows:
            assert isinstance(row,dict) and set(row)==fields
            assert row['name'] in EXPECTED
            count,before,after=EXPECTED[row['name']]
            assert type(row['argc'])is int and row['argc']==count
            assert type(row['exists'])is bool
            assert row['schema'] in ('public','private',None)
            assert row['kind'] in ('entry','raw','rls',None)
            assert row['definer']is None or type(row['definer'])is bool
            assert row['body_hash']is None or isinstance(row['body_hash'],str) and re.fullmatch('[a-f0-9]{32}',row['body_hash'])
            assert row['owner_kind']in('postgres','supabase_admin','other')
            assert type(row['acl_count'])is int and 0<=row['acl_count']<=64
            assert row['exists'] or all(row[k]is None for k in ('schema','kind','definer','body_hash'))
            assert row['schema']!='public' or row['kind']=='entry'
            assert row['schema']!='private' or row['kind']in('raw','rls')
            key=(row['name'],row['schema'],row['kind'])
            assert key not in seen
            seen.add(key)
            row['state']='before' if row['body_hash']==before else 'after' if row['body_hash']==after else 'dispatcher' if row['kind']=='entry' else 'drift'
        assert {r['name']for r in rows}==set(EXPECTED)
        return {'email_rpc_catalog':rows}
    except (ValueError,TypeError,KeyError,AssertionError):
        return {}

catalog_query=email_rpc_catalog_query
catalog_diagnostics=email_rpc_catalog_diagnostics
