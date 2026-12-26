"""Allowlisted catalog metadata; never return SQL, query context or raw errors."""
import json
import re

_IDENTIFIER = r"[a-z_][a-z0-9_]{0,62}"
_QUALIFIED = rf"(?:public|private)\.{_IDENTIFIER}"
_PAIR = re.compile(rf"({_QUALIFIED})\s+→\s+({_QUALIFIED})")
_GUARD = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    r"Funzioni che nominano (?:cose|tabelle) inesistenti:\s*(.*)$"
)
_FINAL = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    r"(EIC_FINAL_(?:FUNCTION_MISSING|CONTRACT_MISMATCH|ANALYZER_UNAVAILABLE|ANALYZER_FAILED|ROUTINE_INVALID))"
    rf"(?:\s+({_QUALIFIED}))?$"
)

_SIGNATURE = rf"{_QUALIFIED}\((?:(?:uuid|integer|public\.rate_fornitori)(?:,\s?(?:uuid|integer|public\.rate_fornitori))*)?\)"
_SALDI = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    rf"EIC_SALDI_GUARD signature=({_SIGNATURE}) "
    r"attribute=(missing|body|security_mode|owner|owner_privileges|search_path|acl) "
    r"normalized_md5=([0-9a-f]{32})$"
)

_ODA_READER = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    r"EIC_ODA_READER_GUARD signature=(public\.materiali_prezzo_da_ordine\(\)|private\.pagamento_fornitore_controllo\(uuid\)) "
    r"body_md5=([0-9a-f]{32})$"
)

_SCADENZE = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    r"EIC_SCADENZE_PROJECTION(_VIEW)?_GUARD signature=(public\.scadenzario_fonti\(uuid\)|public\.scadenze_incassi_canonici) "
    r"attribute=(body|security_mode|owner|owner_privileges|search_path|acl)(?: body_md5=([0-9a-f]{32}))?$"
)



# Finite cancellation/row-lock contracts. Only these signatures, attributes and
# MD5 values enter CI output; raw SQL/context/stderr are never forwarded.
_CANCEL_SIGNATURE = r"(?:public\.annulla_pagamento_importata\(uuid\)|public\.commercial_guard_rpc_[0-9]{1,10}\(uuid\)|private\.commercial_(?:raw|rls)_rpc_[0-9]{1,10}\(uuid\))"
_LOCK_SIGNATURE = r"(?:public\.registra_incasso_importato_idempotente\(uuid,uuid,uuid,numeric,date,text\)|private\.scadenza_incasso_comando\(uuid,numeric,text,date,text,text,uuid\)|private\.scadenza_annulla_incasso_comando\(uuid\)|private\.commercial_rls_rpc_[0-9]{1,10}\(uuid\)|private\.incasso_importato_blocca_fattura\(uuid,uuid\))"
_INCASSO_CANCEL = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    rf"EIC_INCASSO_CANCEL_GUARD signature=({_CANCEL_SIGNATURE}) "
    r"attribute=(missing|body|security_mode|owner|owner_privileges|search_path|acl) normalized_md5=([0-9a-f]{32})$"
)
_INCASSO_LOCK = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    rf"EIC_INCASSO_LOCK_GUARD signature=({_LOCK_SIGNATURE}) "
    r"attribute=(missing|body|security_mode|owner|owner_privileges|search_path|acl|capability) normalized_md5=([0-9a-f]{32})$"
)

_RECEIVED_POLICY = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:[A-Z0-9]{5}:\s+)?"
    r"EIC_RECEIVED_READER_POLICY_DRIFT relation=(all|company_costs|fatture_ricevute|rate_fornitori) "
    r"policy=([0-9]{1,2}) attribute=(count|rls|missing|command|permissive|roles|qual) "
    r"actual_md5=([0-9a-f]{32}) expected_md5=([0-9a-f]{32})$"
)

def received_policy_diagnostics(stderr):
    for line in stderr.splitlines():
        match = _RECEIVED_POLICY.fullmatch(line)
        if not match:
            continue
        relation, policy, attribute, actual, expected = match.groups()
        index = int(policy)
        allowed = {"all":{0},"company_costs":set(range(1,8)),"fatture_ricevute":set(range(8,13)),"rate_fornitori":{13,14}}
        if index not in allowed[relation] or ((relation=="all") != (attribute=="count")):
            continue
        return {"reason":"received_reader_policy_drift","relation":relation,"policy_id":index,
                "attribute":attribute,"actual_md5":actual,"expected_md5":expected}
    return {}


_SCADENZE_FINITE = re.compile(
    r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:([A-Z0-9]{5}):\s+)?"
    r"EIC_SCADENZE_FINITE_(GUARD|POLICY) "
    r"(owner|view|acl|helper|scoped_source|scoped_references|scoped_body|detail|count|rls|missing|definition|source|flags|obsolete)$"
)
_SQLSTATE = re.compile(r"^(?:psql:[^\r\n]*:\s*)?ERROR:\s+([A-Z0-9]{5}):(?:\s+.*)?$")


def scadenze_finite_error_diagnostics(stderr):
    """Only fixed22 guard enums and a synthetic SQLSTATE class; no raw message."""
    classes={"42501":"permission_denied","42703":"undefined_column","42883":"undefined_function","42P01":"undefined_relation","42804":"datatype_mismatch","42601":"syntax_error","42704":"undefined_object","55000":"object_state","P0001":"controlled_exception","22023":"invalid_parameter","57014":"query_cancelled","55P03":"lock_unavailable"}
    state=None
    for line in stderr.splitlines():
        match=_SCADENZE_FINITE.fullmatch(line)
        if match:
            code,family,stage=match.groups()
            allowed={"GUARD":{"owner","view","acl","helper","scoped_source","scoped_references","scoped_body","detail"},"POLICY":{"count","rls","missing","definition","source","flags","obsolete"}}
            if stage not in allowed[family]:
                continue
            out={"reason":"scadenze_finite_guard","guard_family":family.lower(),"guard_stage":stage}
            if code:
                out.update({"sqlstate":code,"database_error_class":classes.get(code,"other_database_error")})
            return out
        match=_SQLSTATE.fullmatch(line)
        if match and state is None:
            state=match[1]
    return {"sqlstate":state,"database_error_class":classes.get(state,"other_database_error")}if state else {}

_PN_SIGNATURES = (
    'private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)',
    'private.bank_record_imported(uuid,uuid,jsonb)',
    'private.prima_nota_allinea_banca(uuid,boolean)',
    'private.prima_nota_allinea_incasso(uuid,boolean)',
)
_PN_INSERT = re.compile(
    r'^(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:([A-Z0-9]{5}):\s+)?'
    r'EIC_PN_INSERT_GUARD (owner|origins|origins_acl|helper|trigger|dependency|dependency_owner|acl)'
    r'(?: (' + '|'.join(re.escape(signature) for signature in _PN_SIGNATURES) + r'))?$'
)

def pn_insert_guard_diagnostics(stderr):
    for line in stderr.splitlines():
        match = _PN_INSERT.fullmatch(line)
        if not match:
            continue
        state, stage, signature = match.groups()
        if (stage in ('dependency','dependency_owner','acl')) != bool(signature):
            continue
        result = {'reason':'pn_insert_guard_drift','guard':'EIC_PN_INSERT_GUARD','attribute':stage}
        if signature:
            result['function'] = signature
        if state:
            result['sqlstate'] = state
        return result
    return {}

def pn_insert_catalog_query():
    # Fixed catalog objects only. Neither monetary tables nor row identifiers
    # enter the probe. Arbitrary settings and role names become fixed classes.
    return r"""\pset format unaligned
\pset tuples_only on
with wanted(signature)as(values
 ('private.incasso_importato_ricevuta(uuid,uuid,uuid,jsonb,uuid,boolean)'),
 ('private.bank_record_imported(uuid,uuid,jsonb)'),
 ('private.prima_nota_allinea_banca(uuid,boolean)'),
 ('private.prima_nota_allinea_incasso(uuid,boolean)'))
select coalesce(json_agg(json_build_object(
 'signature',w.signature,'exists',p.oid is not null,'body_md5',md5(p.prosrc),'definer',p.prosecdef,
 'owner_kind',case when r.rolname in('postgres','supabase_admin')then r.rolname else 'other' end,
 'owner_privileged',coalesce(r.rolsuper or r.rolbypassrls,false),
 'owner_client_assumable',coalesce(exists(select 1 from pg_catalog.pg_roles c where c.rolname in('anon','authenticated','service_role')and pg_catalog.pg_has_role(c.oid,p.proowner,'MEMBER')),false),
 'config_kind',case when p.proconfig=array['search_path=""']::text[]then 'empty_path'when p.proconfig=array['search_path=public, private']::text[]then 'public_private'else 'other'end,
 'acl_entry_count',(select count(*)from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner)))),
 'acl',coalesce((select json_agg(a)from(
   select case when g.rolname in('postgres','supabase_admin','authenticated','service_role','anon')then g.rolname when x.grantee=0 then 'PUBLIC'else 'other'end grantee,
    case when grant_role.rolname in('postgres','supabase_admin','authenticated','service_role','anon')then grant_role.rolname when x.grantor=0 then 'PUBLIC'else 'other'end grantor,
    x.privilege_type privilege,x.is_grantable grantable
   from pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner)))x
   left join pg_catalog.pg_roles g on g.oid=x.grantee left join pg_catalog.pg_roles grant_role on grant_role.oid=x.grantor
   order by grantee,grantor,privilege limit 16)a),'[]'::json))),'[]'::json)
from wanted w left join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(w.signature)
left join pg_catalog.pg_roles r on r.oid=p.proowner;
"""


def pn_insert_catalog_diagnostics(stdout):
    try:
        rows = json.loads(stdout.strip())
    except (ValueError,TypeError):
        return {}
    if not isinstance(rows,list) or len(rows)!=4:
        return {}
    allowed_roles={'postgres','supabase_admin','authenticated','service_role','anon','PUBLIC','other'}
    safe=[]
    for row in rows:
        if not isinstance(row,dict) or row.get('signature')not in _PN_SIGNATURES:
            return {}
        if any(type(row.get(field))is not bool for field in ('exists','owner_privileged','owner_client_assumable')):
            return {}
        if (row.get('exists')and(type(row.get('definer'))is not bool or not isinstance(row.get('body_md5'),str)or not re.fullmatch(r'[0-9a-f]{32}',row['body_md5'])))or(not row.get('exists')and(row.get('definer')is not None or row.get('body_md5')is not None)):
            return {}
        if row.get('owner_kind')not in('postgres','supabase_admin','other')or row.get('config_kind')not in('empty_path','public_private','other'):
            return {}
        count=row.get('acl_entry_count');acl=row.get('acl')
        if type(count)is not int or count<0 or count>100000 or not isinstance(acl,list)or len(acl)>16 or count<len(acl):
            return {}
        entries=[]
        for entry in acl:
            if not isinstance(entry,dict)or entry.get('grantee')not in allowed_roles or entry.get('grantor')not in allowed_roles or entry.get('privilege')!='EXECUTE'or type(entry.get('grantable'))is not bool:
                return {}
            entries.append({key:entry[key]for key in('grantee','grantor','privilege','grantable')})
        item={key:row[key]for key in('signature','exists','body_md5','definer','owner_kind','owner_privileged','owner_client_assumable','config_kind','acl_entry_count')}
        item['acl']=entries;item['acl_truncated']=count>len(entries);safe.append(item)
    if len({row['signature']for row in safe})!=4:
        return {}
    return {'pn_insert_dependencies':sorted(safe,key=lambda row:row['signature'])}


def guard_diagnostics(stderr):
    """Only the identifier pairs generated by riferimenti_rotti's exception."""
    pn_insert = pn_insert_guard_diagnostics(stderr)
    if pn_insert:
        return pn_insert
    finite = scadenze_finite_error_diagnostics(stderr)
    if finite.get('reason')=='scadenze_finite_guard':
        return finite
    policy = received_policy_diagnostics(stderr)
    if policy:
        return policy
    for line in stderr.splitlines():
        marketing = re.fullmatch(
            r'(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:([A-Z0-9]{5}):\s+)?'
            r'Campaign (result signature|results source) drift: '
            r'(get_email_stats_summary|get_email_stats_by_campaign|get_email_stats_by_date|get_email_campaign_recipients)',
            line,
        )
        membership = re.fullmatch(
            r'(?:psql:[^\r\n]*:\s*)?ERROR:\s+(?:([A-Z0-9]{5}):\s+)?'
            r'Campaign recipients membership source drift', line,
        )
        if marketing or membership:
            match = marketing or membership
            result = {
                "reason": "marketing_results_dependency_drift",
                "guard_stage": "membership" if membership else (
                    "signature" if marketing[2] == "result signature" else "source"
                ),
                "function": "public." + (marketing[3] if marketing else "get_email_campaign_recipients"),
            }
            if match[1]:
                result["sqlstate"] = match[1]
            return result
        for pattern, reason in ((_INCASSO_CANCEL,"imported_cancel_dependency_drift"),(_INCASSO_LOCK,"imported_lock_dependency_drift")):
            match=pattern.fullmatch(line)
            if match:
                return {"reason":reason,"function":match[1],"attribute":match[2],"normalized_md5":match[3]}
        scadenze = _SCADENZE.fullmatch(line)
        if scadenze and bool(scadenze[1]) == (scadenze[2] == 'public.scadenze_incassi_canonici'):
            result = {"reason":"scadenze_projection_drift","function":scadenze[2],"attribute":scadenze[3]}
            if scadenze[4]:
                result["body_md5"] = scadenze[4]
            return result
        oda = _ODA_READER.fullmatch(line)
        if oda:
            return {"reason":"oda_reader_dependency_drift","function":oda[1],"body_md5":oda[2]}
        saldi = _SALDI.fullmatch(line)
        if saldi:
            return {"reason": "saldi_dependency_drift", "function": saldi[1],
                    "attribute": saldi[2], "normalized_md5": saldi[3]}
        guard = _GUARD.search(line)
        if not guard:
            continue
        pairs = []
        for entry in guard[1].split(";"):
            match = _PAIR.fullmatch(entry.strip())
            if match:
                pair = {"function": match[1], "reference": match[2]}
                if pair not in pairs:
                    pairs.append(pair)
        if pairs:
            return {"reason": "missing_catalog_reference", "broken_references": pairs}
    return {}


def extension_diagnostics(stdout):
    """psql may format its output; accept only an explicit pg_trgm catalog row."""
    for line in stdout.splitlines():
        try:
            row = json.loads(line.strip())
        except (ValueError, TypeError):
            continue
        if (
            isinstance(row, dict)
            and row.get("name") == "pg_trgm"
            and isinstance(row.get("schema"), str)
            and re.fullmatch(_IDENTIFIER, row["schema"], flags=re.ASCII)
        ):
            return {"extension": {"name": "pg_trgm", "schema": row["schema"]}}
    return {}


def final_contract_diagnostics(stderr):
    """Codes under our control and optional routine identifier, never SQL details."""
    for line in stderr.splitlines():
        match = _FINAL.fullmatch(line)
        if match:
            result = {"reason": "final_schema_contract", "contract": match[1]}
            if match[2]:
                result["function"] = match[2]
            return result
    return {}
def synthetic_fixture_diagnostics(stderr, stdout):
    """Only controlled stage markers and bounded routine names, never SQL/context."""
    out = scadenze_finite_error_diagnostics(stderr)
    stages = re.findall(r'(?m)^EIC_FIXTURE_STAGE_([a-z][a-z_0-9]{0,62})$', stdout)
    if stages:
        out['fixture_stage'] = stages[-1]
    routines = re.findall(r'(?m)^(?:CONTEXT:\s*)?(?:PL/pgSQL|SQL) function (?:(?:public|private|auth)\.)?"?([a-z_][a-z_0-9]{0,62})"?(?:\(|\s+(?:statement|line))', stderr)
    if routines:
        out['synthetic_routines'] = list(dict.fromkeys(routines))[:16]
    return out
