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


def guard_diagnostics(stderr):
    """Only the identifier pairs generated by riferimenti_rotti's exception."""
    finite = scadenze_finite_error_diagnostics(stderr)
    if finite.get('reason')=='scadenze_finite_guard':
        return finite
    policy = received_policy_diagnostics(stderr)
    if policy:
        return policy
    for line in stderr.splitlines():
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
