-- Reuse each permitted email row once instead of repeating RLS for every supplier.
-- SECURITY INVOKER, existing grants and every counterpart predicate are preserved.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF md5(pg_get_functiondef('public.conversazioni_partner_ha_messaggi(uuid,text,uuid,text[])'::regprocedure)) <> '1f1bf4d38f0598203c69567abc53ce56' THEN
  RAISE EXCEPTION 'Partner message predicate changed: review optimization';
 END IF;
 IF md5(pg_get_functiondef('public.conversazioni_partner(uuid,text,integer,text)'::regprocedure)) NOT IN ('be6babcd386548bdb4fb096dd4dafe4c','affcbac1bca0c5a6663cecc226d1d0cb') THEN
  RAISE EXCEPTION 'Partner listing changed: review optimization';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.conversazioni_partner(p_company_id uuid, p_cerca text DEFAULT ''::text, p_offset integer DEFAULT 0, p_tipo text DEFAULT NULL::text)
 RETURNS TABLE(tipo text, id uuid, nome text, email text, telefono text, indirizzi text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 with accesso as materialized (
 select coalesce(public.conversazioni_puo_accedere(p_company_id),false) allowed
), posta_inviata as materialized (
 select company_id,status,to_emails,interlocutore_context,procurement_context
 from public.email_outbox where company_id=p_company_id and status<>'draft' and (select allowed from accesso)
), posta_ricevuta as materialized (
 select company_id,from_email,is_personale,is_trashed from public.email_inbox
 where company_id=p_company_id and not coalesce(is_personale,false) and not coalesce(is_trashed,false) and (select allowed from accesso)
), eventi_documenti as materialized (
 select company_id,kind,purchase_order_id,rfq_id from public.procurement_document_events
 where company_id=p_company_id and kind='email' and (select allowed from accesso)
), persone as (
 select 'fornitore'::text tipo,s.id,s.name nome,s.email,s.phone telefono,
 array(select distinct lower(trim(v)) from unnest(array[s.email,s.contact_email,to_jsonb(s)->>'email_ordini'] ||
 array(select x->>'email' from jsonb_array_elements(case when jsonb_typeof(s.altri_referenti)='array' then s.altri_referenti else '[]'::jsonb end) x)) v where nullif(trim(v),'') is not null) indirizzi
 from public.suppliers s where s.company_id=p_company_id and (select allowed from accesso)
 union all
 select 'subappaltatore',s.id,s.ragione_sociale,s.email,s.telefono,
 case when nullif(trim(s.email),'') is null then array[]::text[] else array[lower(trim(s.email))] end
 from public.subappaltatori s where s.company_id=p_company_id and (select allowed from accesso)
 -- A linked supplier remains one counterpart, rather than a second conversation.
 and not exists(select 1 from public.suppliers f where f.company_id=s.company_id and (f.id::text=to_jsonb(s)->>'supplier_id' or to_jsonb(f)->>'subappaltatore_id'=s.id::text))
 ), persone_avvenute as (
 select p.* from persone p where (exists(
 select 1 from posta_inviata o where o.company_id=p_company_id and o.status<>'draft' and (
 (o.interlocutore_context->>'tipo'=p.tipo and o.interlocutore_context->>'id'=p.id::text)
 or (p.indirizzi<>'{}' and exists(select 1 from unnest(o.to_emails) e where lower(trim(e))=any(p.indirizzi)))
 or (p.tipo='fornitore' and o.procurement_context->>'tipo'='oda' and exists(select 1 from public.purchase_orders po where po.company_id=p_company_id and po.supplier_id=p.id and po.id::text=o.procurement_context->>'id'))
 or (p.tipo='fornitore' and o.procurement_context->>'tipo'='rdo' and exists(select 1 from public.supplier_rfq_suppliers r join public.supplier_rfqs f on f.id=r.rfq_id and f.company_id=p_company_id where r.supplier_id=p.id and r.rfq_id::text=o.procurement_context->>'id'))
 )
 )
 or (p.indirizzi<>'{}' and exists(
 select 1 from posta_ricevuta m where m.company_id=p_company_id and not coalesce(m.is_personale,false) and not coalesce(m.is_trashed,false) and lower(trim(m.from_email))=any(p.indirizzi)
 ))
 or exists(select 1 from public.conversazioni_partner_email_sistema(p_company_id, p.indirizzi))
 or exists(
 select 1 from eventi_documenti e where e.company_id=p_company_id and e.kind='email' and p.tipo='fornitore' and (
 exists(select 1 from public.purchase_orders po where po.id=e.purchase_order_id and po.company_id=p_company_id and po.supplier_id=p.id)
 or exists(select 1 from public.supplier_rfq_suppliers r where r.rfq_id=e.rfq_id and r.supplier_id=p.id)
 )
 ))
 ) select p.* from persone_avvenute p where (p_tipo is null or p.tipo=p_tipo) and (p_cerca='' or strpos(lower(concat_ws(' ',nome,email,telefono,array_to_string(indirizzi,' '))),lower(left(p_cerca,200)))>0
 or (length(trim(p_cerca))>=3 and exists(
 select 1 from jsonb_array_elements(public.conversazioni_partner_messaggi(p_company_id,p.tipo,p.id,null,null,-1)) m
 where strpos(lower(concat_ws(' ',m->>'oggetto',m->>'testo')),lower(left(p_cerca,200)))>0
 ))
 ) order by lower(nome),tipo,id limit 50 offset greatest(0,least(p_offset,100000));
$function$;

COMMIT;
