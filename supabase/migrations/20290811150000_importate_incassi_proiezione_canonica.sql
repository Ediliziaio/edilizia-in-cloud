begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog,public;
-- Solo proiezione INVOKER: fonti potenzialmente speculari sono confrontate, mai sommate.
do $guard$
declare v record;owner_oid oid;actual text[];expected text[];restricted_expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select relowner into owner_oid from pg_class where oid='public.documenti_fiscali_elenco_con_importate'::regclass;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_IMPORTATE_PROJECTION_GUARD attribute=owner_privileges';end if;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid='public.documenti_fiscali_elenco_con_importate'::regclass;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(values('@owner'),('authenticated'),('service_role'))r(role)cross join(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv);
 -- Solo il grant tecnico ereditato dai default ACL ufficiali public.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='r' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=owner_oid and owner_role.rolname='supabase_admin' and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=owner_oid group by d.oid having array_agg(a.privilege_type order by a.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[] and bool_and(not a.is_grantable and a.grantor=owner_oid))into platform_postgres_acl;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantee=platform_postgres)then
  select array_agg(x order by x collate "C")into expected from(select unnest(expected)x union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)q;
 end if;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 -- Preserve the exact hosted read-only hardening: I/U/D revoked for both
 -- client roles. Do not repair ACLs by adding permissions or accept partial sets.
 select array_agg(x order by x collate "C")into restricted_expected from unnest(expected)x
 where x not in('authenticated:INSERT:false','authenticated:UPDATE:false','authenticated:DELETE:false','service_role:INSERT:false','service_role:UPDATE:false','service_role:DELETE:false');
 attribute:=case when md5(v.definition)not in('440aa7e4f50166da73bb1de16fc9470e','93b82477c90c57a59a343a1daf9537c4')then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when(actual is distinct from expected and actual is distinct from restricted_expected)or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_IMPORTATE_PROJECTION_GUARD signature=documenti_fiscali_elenco_con_importate attribute=%',attribute;end if;
end $guard$;
create or replace view public.documenti_fiscali_elenco_con_importate with(security_invoker=true)as
 SELECT e.id,
    e.company_id,
    'nativa'::text AS origine,
    NULL::text AS external_provider,
    e.tipo,
    e.numero,
    e.numero_progressivo,
    e.anno,
    e.serie,
    e.data_emissione,
    e.data_scadenza,
    e.anagrafica_id,
    e.cliente_snapshot,
    e.stato,
    e.sdi_id_trasmissione,
    e.sdi_stato,
    e.sdi_file_xml_url,
    e.trasmissione,
    e.imponibile_totale,
    e.iva_totale,
    e.totale_documento,
    e.totale_da_pagare,
    e.importo_pagato,
    e.pagato_at,
    e.documento_correlato_id,
    e.ddt_fattura_id,
    e.ddt_fatturato,
    e.note_documento,
    e.deleted_at,
    e.created_at,
    e.updated_at,
    e.elenco_cliente,
    e.elenco_scaduta,
    e.elenco_fase_sdi,
    false AS incasso_esterno_da_verificare
   FROM documenti_fiscali_elenco e
UNION ALL
 SELECT i.id,
    i.company_id,
    'importata'::text AS origine,
    i.external_provider,
    x.tipo,
    i.invoice_number AS numero,
    x.progressivo AS numero_progressivo,
    x.anno,
    NULL::text AS serie,
    i.issue_date AS data_emissione,
    i.due_date AS data_scadenza,
    NULL::uuid AS anagrafica_id,
    jsonb_strip_nulls(jsonb_build_object('ragione_sociale', NULLIF(btrim(i.client_company_name), ''::text), 'partita_iva', NULLIF(btrim(i.client_vat_number), ''::text), 'codice_fiscale', NULLIF(btrim(i.client_fiscal_code), ''::text), 'indirizzo', NULLIF(btrim(i.client_address), ''::text), 'cap', NULLIF(btrim(i.client_zip), ''::text), 'comune', NULLIF(btrim(i.client_city), ''::text), 'pec', NULLIF(btrim(i.client_pec), ''::text), 'codice_destinatario', NULLIF(btrim(i.client_sdi_code), ''::text))) AS cliente_snapshot,
    x.stato,
    i.external_sdi_id AS sdi_id_trasmissione,
    NULL::text AS sdi_stato,
    NULL::text AS sdi_file_xml_url,
    'esterna'::text AS trasmissione,
    COALESCE(i.subtotal, 0::numeric) AS imponibile_totale,
    COALESCE(i.tax_amount, 0::numeric) AS iva_totale,
    COALESCE(i.total, 0::numeric) AS totale_documento,
    x.da_pagare AS totale_da_pagare,
    p.pagato AS importo_pagato,
    CASE WHEN p.pagato > 0 THEN CASE WHEN COALESCE(lp.importo,0) >= COALESCE(i.paid_amount,0) AND COALESCE(lp.importo,0)>0 THEN lp.ultima::timestamp with time zone ELSE i.payment_date::timestamp with time zone END END AS pagato_at,
    i.credited_invoice_id AS documento_correlato_id,
    NULL::uuid AS ddt_fattura_id,
    NULL::boolean AS ddt_fatturato,
    i.notes AS note_documento,
    i.deleted_at,
    i.created_at,
    i.updated_at,
    NULLIF(btrim(i.client_company_name), ''::text) AS elenco_cliente,
    COALESCE(i.deleted_at IS NULL AND (x.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'stornata'::text, 'pagata'::text])) AND x.tipo <> 'nota_credito'::text AND i.due_date < (now() AT TIME ZONE 'Europe/Rome'::text)::date AND round(x.da_pagare - p.pagato, 2) > 0::numeric, false) AS elenco_scaduta,
    NULL::text AS elenco_fase_sdi,
    (i.external_provider='fattureincloud' AND COALESCE(lp.importo,0)>COALESCE(i.paid_amount,0)+0.005) AS incasso_esterno_da_verificare
   FROM invoices i
     CROSS JOIN LATERAL (SELECT sum(pm.amount) AS importo, max(pm.payment_date) FILTER(WHERE pm.amount>0) AS ultima FROM invoice_payments pm WHERE pm.company_id=i.company_id AND pm.invoice_id=i.id)lp
     CROSS JOIN LATERAL (SELECT greatest(COALESCE(i.paid_amount,0),COALESCE(lp.importo,0)) AS pagato)p
     CROSS JOIN LATERAL ( SELECT COALESCE(sum(nc.total), 0::numeric) AS stornato
           FROM invoices nc
          WHERE nc.credited_invoice_id = i.id AND nc.company_id = i.company_id AND nc.deleted_at IS NULL AND (nc.status <> ALL (ARRAY['cancelled'::text, 'draft'::text]))) s
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN i.document_type = ANY (ARRAY['credit_note'::text, 'TD04'::text, 'TD08'::text]) THEN 'nota_credito'::text
                    WHEN i.document_type = 'proforma'::text THEN 'proforma'::text
                    WHEN i.external_document_type = 'TD05'::text OR (i.document_type = ANY (ARRAY['debit_note'::text, 'TD05'::text])) THEN 'nota_debito'::text
                    ELSE 'fattura'::text
                END AS tipo,
            COALESCE(i.invoice_year, EXTRACT(year FROM i.issue_date)::integer) AS anno,
            COALESCE(i.progressive_number, NULLIF("substring"(i.invoice_number, '(\d{1,9})\s*/\s*\d{2,4}\s*$'::text), ''::text)::integer, NULLIF("substring"(i.invoice_number, '(\d{1,9})\s*$'::text), ''::text)::integer) AS progressivo,
            GREATEST(round(COALESCE(i.total, 0::numeric) - s.stornato, 2), 0::numeric) AS da_pagare,
                CASE
                    WHEN i.status = 'draft'::text THEN 'bozza'::text
                    WHEN i.status = ANY (ARRAY['cancelled'::text, 'canceled'::text, 'void'::text, 'deleted'::text]) THEN 'annullata'::text
                    WHEN i.status = 'credited'::text THEN 'stornata'::text
                    WHEN i.document_type = ANY (ARRAY['credit_note'::text, 'TD04'::text, 'TD08'::text]) THEN 'emessa'::text
                    WHEN COALESCE(i.total, 0::numeric) > 0::numeric AND s.stornato >= (COALESCE(i.total, 0::numeric) - 0.005) THEN 'stornata'::text
                    WHEN i.status = 'paid'::text THEN 'pagata'::text
                    WHEN p.pagato > 0.005 AND p.pagato >= (GREATEST(COALESCE(i.total, 0::numeric) - s.stornato, 0::numeric) - 0.005) THEN 'pagata'::text
                    WHEN p.pagato > 0.005 THEN 'parzialmente_pagata'::text
                    ELSE 'emessa'::text
                END AS stato) x;
do $guard$
declare v record;owner_oid oid;actual text[];expected text[];restricted_expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select relowner into owner_oid from pg_class where oid='public.documenti_fiscali_elenco_con_importate'::regclass;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_IMPORTATE_PROJECTION_GUARD attribute=owner_privileges';end if;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid='public.documenti_fiscali_elenco_operativo'::regclass;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(values('@owner'),('authenticated'),('service_role'))r(role)cross join(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv);
 -- Solo il grant tecnico ereditato dai default ACL ufficiali public.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='r' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=owner_oid and owner_role.rolname='supabase_admin' and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=owner_oid group by d.oid having array_agg(a.privilege_type order by a.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[] and bool_and(not a.is_grantable and a.grantor=owner_oid))into platform_postgres_acl;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantee=platform_postgres)then
  select array_agg(x order by x collate "C")into expected from(select unnest(expected)x union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)q;
 end if;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 -- Preserve the exact hosted read-only hardening: I/U/D revoked for both
 -- client roles. Do not repair ACLs by adding permissions or accept partial sets.
 select array_agg(x order by x collate "C")into restricted_expected from unnest(expected)x
 where x not in('authenticated:INSERT:false','authenticated:UPDATE:false','authenticated:DELETE:false','service_role:INSERT:false','service_role:UPDATE:false','service_role:DELETE:false');
 attribute:=case when md5(v.definition)not in('e5cbe49ec4d528b43caca839f4e72575','7a90545c9dd47f6199fbf9cb1c23128c')then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when(actual is distinct from expected and actual is distinct from restricted_expected)or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_IMPORTATE_PROJECTION_GUARD signature=documenti_fiscali_elenco_operativo attribute=%',attribute;end if;
end $guard$;
create or replace view public.documenti_fiscali_elenco_operativo with(security_invoker=true)as
 SELECT e.id,
    e.company_id,
    e.origine,
    e.external_provider,
    e.tipo,
    e.numero,
    e.numero_progressivo,
    e.anno,
    e.serie,
    e.data_emissione,
    e.data_scadenza,
    e.anagrafica_id,
    e.cliente_snapshot,
    e.stato,
    e.sdi_id_trasmissione,
    e.sdi_stato,
    e.sdi_file_xml_url,
    e.trasmissione,
    e.imponibile_totale,
    e.iva_totale,
    e.totale_documento,
    e.totale_da_pagare,
    e.importo_pagato,
    e.pagato_at,
    e.documento_correlato_id,
    e.ddt_fattura_id,
    e.ddt_fatturato,
    e.note_documento,
    e.deleted_at,
    e.created_at,
    e.updated_at,
    e.elenco_cliente,
    e.elenco_scaduta,
    e.elenco_fase_sdi,
    COALESCE(d.note_interne, i.note_interne) AS note_interne,
    COALESCE(d.metodo_pagamento_nome, d.metodo_pagamento_codice, i.payment_method) AS metodo_pagamento_nome,
    COALESCE(d.ordine_id, i.order_id) AS ordine_id,
    COALESCE(d.pdf_url, i.pdf_url) AS pdf_url,
    COALESCE(d.scadenze_pagamento, '[]'::jsonb) AS scadenze_pagamento,
    COALESCE(d.allegati, '[]'::jsonb) AS allegati,
    s.stornato,
    round(e.totale_da_pagare - e.importo_pagato - s.stornato, 2) AS elenco_residuo,
    r.prossima AS elenco_prossima_scadenza,
        CASE
            WHEN (e.stato = ANY (ARRAY['bozza'::text, 'annullata'::text, 'stornata'::text])) OR (e.tipo = ANY (ARRAY['nota_credito'::text, 'ddt'::text, 'preventivo'::text])) THEN 'non_previsto'::text
            WHEN round(e.totale_da_pagare - e.importo_pagato - s.stornato, 2) <= 0::numeric THEN 'incassata'::text
            WHEN e.importo_pagato > 0::numeric THEN 'parziale'::text
            ELSE 'da_incassare'::text
        END AS elenco_incasso,
    COALESCE(NULLIF(btrim(e.note_documento), ''::text), NULLIF(btrim(COALESCE(d.note_interne, i.note_interne)), ''::text)) IS NOT NULL AS elenco_con_note,
    a.conteggio +
        CASE
            WHEN jsonb_typeof(d.allegati) = 'array'::text THEN jsonb_array_length(d.allegati)
            ELSE 0
        END AS elenco_allegati,
    COALESCE(c.commesse, '[]'::jsonb) AS commesse,
    COALESCE(c.testo, ''::text) AS elenco_commesse,
    e.incasso_esterno_da_verificare
   FROM documenti_fiscali_elenco_con_importate e
     LEFT JOIN documenti_fiscali d ON e.origine = 'nativa'::text AND d.id = e.id AND d.company_id = e.company_id
     LEFT JOIN invoices i ON e.origine = 'importata'::text AND i.id = e.id AND i.company_id = e.company_id
     LEFT JOIN LATERAL ( SELECT COALESCE(sum(abs(COALESCE(nc.totale_da_pagare, nc.totale_documento, 0::numeric))), 0::numeric) AS stornato
           FROM documenti_fiscali nc
          WHERE e.origine = 'nativa'::text AND nc.company_id = e.company_id AND nc.documento_correlato_id = e.id AND nc.tipo = 'nota_credito'::text AND (nc.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'rifiutata'::text])) AND upper(COALESCE(nc.sdi_stato, ''::text)) <> 'NS'::text AND nc.deleted_at IS NULL) s ON true
     LEFT JOIN LATERAL ( SELECT count(*)::integer AS conteggio
           FROM fattura_allegati fa
          WHERE fa.company_id = e.company_id AND (e.origine = 'nativa'::text AND fa.documento_fiscale_id = e.id OR e.origine = 'importata'::text AND fa.invoice_id = e.id)) a ON true
     LEFT JOIN LATERAL ( SELECT jsonb_agg(o.commessa ORDER BY (o.commessa ->> 'codice'::text), (o.commessa ->> 'id'::text)) AS commesse,
            string_agg(concat_ws(' '::text, o.commessa ->> 'codice'::text, o.commessa ->> 'descrizione'::text), ' '::text ORDER BY (o.commessa ->> 'codice'::text), (o.commessa ->> 'id'::text)) AS testo
           FROM ( SELECT COALESCE(d.ordine_id, i.order_id) AS id
                  WHERE COALESCE(d.ordine_id, i.order_id) IS NOT NULL
                UNION
                 SELECT fo.ordine_id
                   FROM fattura_ordine fo
                  WHERE e.origine = 'nativa'::text AND fo.company_id = e.company_id AND fo.fattura_id = e.id) collegata
             CROSS JOIN LATERAL ( SELECT private.fattura_commessa_visibile(collegata.id, e.company_id) AS commessa
                 OFFSET 0) o
          WHERE o.commessa IS NOT NULL) c ON true
     LEFT JOIN LATERAL ( SELECT
                CASE
                    WHEN e.origine = 'nativa'::text AND jsonb_array_length(
                    CASE
                        WHEN jsonb_typeof(d.scadenze_pagamento) = 'array'::text THEN d.scadenze_pagamento
                        ELSE '[]'::jsonb
                    END) > 0 THEN ( SELECT min(
                            CASE
                                WHEN pg_input_is_valid(rata.value ->> 'data_scadenza'::text, 'date'::text) THEN (rata.value ->> 'data_scadenza'::text)::date
                                ELSE NULL::date
                            END) AS min
                       FROM jsonb_array_elements(d.scadenze_pagamento) rata(value)
                      WHERE COALESCE(rata.value ->> 'pagato'::text, 'false'::text) <> 'true'::text AND (rata.value ->> 'data_scadenza'::text) ~ '^\d{4}-\d{2}-\d{2}$'::text)
                    WHEN e.origine = 'importata'::text AND jsonb_array_length(
                    CASE
                        WHEN jsonb_typeof(i.piano_pagamento) = 'array'::text THEN i.piano_pagamento
                        ELSE '[]'::jsonb
                    END) > 0 THEN ( SELECT min(
                            CASE
                                WHEN pg_input_is_valid(rata.value ->> 'scadenza'::text, 'date'::text) THEN (rata.value ->> 'scadenza'::text)::date
                                ELSE NULL::date
                            END) AS min
                       FROM jsonb_array_elements(i.piano_pagamento) rata(value)
                      WHERE NULLIF(rata.value ->> 'pagata_il'::text, ''::text) IS NULL AND (rata.value ->> 'scadenza'::text) ~ '^\d{4}-\d{2}-\d{2}$'::text)
                    ELSE e.data_scadenza
                END AS prossima) r ON true;
notify pgrst,'reload schema';
commit;
