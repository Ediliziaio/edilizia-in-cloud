-- `email_delivery_log` ha RLS abilitata e nessuna policy: un ruolo
-- `authenticated` (il ruolo con cui girano le funzioni SECURITY INVOKER di
-- questo modulo, di proposito, per rispettare la RLS nativa delle caselle)
-- non ne legge mai nessuna riga, a differenza di una vista non-invoker come
-- v_conversazioni_messaggi. Serve un lettore dedicato, come già fa
-- scheda_email_inviate per contatti/clienti, con lo stesso controllo
-- d'accesso (conversazioni_puo_accedere) già usato dal resto del modulo
-- fornitori — non solo i limitati «automation_send»: tutte le email di
-- sistema inviate, esclusi solo gli avvisi interni all'azienda stessa.
create or replace function public.conversazioni_partner_email_sistema(p_company_id uuid, p_indirizzi text[])
returns table(id uuid, ts timestamptz, destinatario text, oggetto text, stato text)
language sql stable security definer set search_path = public, pg_temp as $$
 select l.id, l.sent_at, l.recipient, l.subject, l.status
 from public.email_delivery_log l
 where l.company_id = p_company_id
 and coalesce(public.conversazioni_puo_accedere(p_company_id), false)
 and p_indirizzi <> '{}'
 and lower(trim(l.recipient)) = any(p_indirizzi)
 and not public.email_template_interno(l.template_type)
 order by l.sent_at desc limit 200;
$$;
revoke all on function public.conversazioni_partner_email_sistema(uuid,text[]) from public,anon;
grant execute on function public.conversazioni_partner_email_sistema(uuid,text[]) to authenticated;

create or replace function public.conversazioni_partner_ha_messaggi(p_company_id uuid, p_tipo text, p_id uuid, p_indirizzi text[])
returns boolean language sql stable security invoker set search_path = public, pg_temp as $$
 select
 exists(
 select 1 from public.email_outbox o where o.company_id=p_company_id and o.status<>'draft' and (
 (o.interlocutore_context->>'tipo'=p_tipo and o.interlocutore_context->>'id'=p_id::text)
 or (p_indirizzi<>'{}' and exists(select 1 from unnest(o.to_emails) e where lower(trim(e))=any(p_indirizzi)))
 or (p_tipo='fornitore' and o.procurement_context->>'tipo'='oda' and exists(select 1 from public.purchase_orders po where po.company_id=p_company_id and po.supplier_id=p_id and po.id::text=o.procurement_context->>'id'))
 or (p_tipo='fornitore' and o.procurement_context->>'tipo'='rdo' and exists(select 1 from public.supplier_rfq_suppliers r join public.supplier_rfqs f on f.id=r.rfq_id and f.company_id=p_company_id where r.supplier_id=p_id and r.rfq_id::text=o.procurement_context->>'id'))
 )
 )
 or (p_indirizzi<>'{}' and exists(
 select 1 from public.email_inbox m where m.company_id=p_company_id and not coalesce(m.is_personale,false) and not coalesce(m.is_trashed,false) and lower(trim(m.from_email))=any(p_indirizzi)
 ))
 or exists(select 1 from public.conversazioni_partner_email_sistema(p_company_id, p_indirizzi))
 or exists(
 select 1 from public.procurement_document_events e where e.company_id=p_company_id and e.kind='email' and p_tipo='fornitore' and (
 exists(select 1 from public.purchase_orders po where po.id=e.purchase_order_id and po.company_id=p_company_id and po.supplier_id=p_id)
 or exists(select 1 from public.supplier_rfq_suppliers r where r.rfq_id=e.rfq_id and r.supplier_id=p_id)
 )
 );
$$;
revoke all on function public.conversazioni_partner_ha_messaggi(uuid,text,uuid,text[]) from public,anon;
grant execute on function public.conversazioni_partner_ha_messaggi(uuid,text,uuid,text[]) to authenticated;

create or replace function public.conversazioni_partner_messaggi(p_company_id uuid,p_tipo text,p_id uuid,p_documento_tipo text default null,p_documento_id uuid default null,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare emails text[]; result jsonb;
begin
 if not coalesce(public.conversazioni_puo_accedere(p_company_id),false) then raise exception 'Accesso negato' using errcode='42501';end if;
 -- The source entity itself must be visible to the caller, even for an explicit document scope.
 if p_tipo='fornitore' then
 select array(select distinct lower(trim(v)) from unnest(array[s.email,s.contact_email,to_jsonb(s)->>'email_ordini'] || array(select x->>'email' from jsonb_array_elements(case when jsonb_typeof(s.altri_referenti)='array' then s.altri_referenti else '[]'::jsonb end)x))v where nullif(trim(v),'') is not null)
 into emails from public.suppliers s where s.company_id=p_company_id and s.id=p_id;
 elsif p_tipo='subappaltatore' then
 select array[lower(trim(s.email))] into emails from public.subappaltatori s where s.company_id=p_company_id and s.id=p_id;
 else raise exception 'Tipo di anagrafica non valido';end if;
 if emails is null then raise exception 'Anagrafica non disponibile';end if;
 -- Shared addresses are not enough to assign a message. Explicit document context still works.
 emails:=array(select e from unnest(emails)e where not exists(
 select 1 from public.suppliers s where s.company_id=p_company_id and not(p_tipo='fornitore' and s.id=p_id)
 and (lower(trim(s.email))=e or lower(trim(s.contact_email))=e or lower(trim(to_jsonb(s)->>'email_ordini'))=e or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(s.altri_referenti)='array' then s.altri_referenti else '[]'::jsonb end)x where lower(trim(x->>'email'))=e))
 ) and not exists(select 1 from public.subappaltatori s where s.company_id=p_company_id and not(p_tipo='subappaltatore' and s.id=p_id) and lower(trim(s.email))=e and not(p_tipo='fornitore' and (to_jsonb(s)->>'supplier_id'=p_id::text or exists(select 1 from public.suppliers f where f.id=p_id and f.company_id=p_company_id and to_jsonb(f)->>'subappaltatore_id'=s.id::text)))));
 with documenti as (
 select 'oda'::text tipo,p.id from public.purchase_orders p where p.company_id=p_company_id and p_tipo='fornitore' and p.supplier_id=p_id
 union all
 select 'rdo',r.rfq_id from public.supplier_rfq_suppliers r join public.supplier_rfqs f on f.id=r.rfq_id and f.company_id=p_company_id where p_tipo='fornitore' and r.supplier_id=p_id
 ), invii as (
 select o.id,o.thread_id,o.provider_message_id,to_jsonb(o)->>'rfc_message_id' rfc_message_id,
 o.procurement_context->>'tipo' doc_tipo,(o.procurement_context->>'id') doc_id
 from public.email_outbox o where o.company_id=p_company_id and o.status<>'draft' and (
 (o.interlocutore_context->>'tipo'=p_tipo and o.interlocutore_context->>'id'=p_id::text) or exists(select 1 from unnest(o.to_emails)e where lower(trim(e))=any(emails)) or exists(select 1 from documenti d where d.tipo=o.procurement_context->>'tipo' and d.id::text=o.procurement_context->>'id'))
 ), messaggi as (
 select 'email_outbox'::text source,o.id,'out'::text direzione,o.subject oggetto,o.body_text testo,coalesce(o.sent_at,o.created_at) ts,o.status stato,coalesce(o.attachments,'[]'::jsonb) allegati,i.doc_tipo,i.doc_id,o.thread_id,o.in_reply_to_id,null::text mittente,array_to_string(o.to_emails,', ') destinatario
 from public.email_outbox o join invii i on i.id=o.id
 union all
 -- Procurement events also cover coworkers' document sends, through the document's own RLS.
 select 'email_outbox',e.outbox_id,'out',e.payload->>'subject',e.payload->>'body',coalesce((e.payload->>'sent_at')::timestamptz,e.created_at),e.payload->>'status',coalesce(e.payload->'attachments','[]'),d.tipo,d.id::text,null::uuid,null::uuid,null::text,e.payload->>'to'
 from public.procurement_document_events e join documenti d on (d.tipo='oda' and e.purchase_order_id=d.id) or(d.tipo='rdo' and e.rfq_id=d.id)
 where e.company_id=p_company_id and e.kind='email' and e.outbox_id is not null and not exists(select 1 from invii i where i.id=e.outbox_id)
 union all
 select 'email_inbox',m.id,'in',m.subject,m.raw_text,m.received_at,m.status,coalesce(to_jsonb(m)->'attachments','[]'),linked.doc_tipo,linked.doc_id,m.thread_id,null::uuid,m.from_email,m.to_email
 from public.email_inbox m left join lateral (
 select min(i.doc_tipo) doc_tipo,min(i.doc_id) doc_id from invii i where (m.in_reply_to is not null and m.in_reply_to in(i.provider_message_id,i.rfc_message_id)) or (m.thread_id is not null and m.thread_id=i.thread_id and not exists(select 1 from invii exact_match where m.in_reply_to is not null and m.in_reply_to in(exact_match.provider_message_id,exact_match.rfc_message_id)))
 having count(distinct (i.doc_tipo,i.doc_id))=1

 ) linked on true
 where m.company_id=p_company_id and not coalesce(m.is_personale,false) and not coalesce(m.is_trashed,false)
 and (lower(trim(m.from_email))=any(emails) or linked.doc_id is not null)
 union all
 select 'email_delivery_log',es.id,'out',es.oggetto,'✉️ Email automatica (il testo non è nel registro degli invii)',es.ts,es.stato,'[]'::jsonb,null,null,null::uuid,null::uuid,null::text,es.destinatario
 from public.conversazioni_partner_email_sistema(p_company_id, emails) es
 ), pagina as(select * from messaggi where (p_documento_id is null or(doc_tipo=p_documento_tipo and doc_id=p_documento_id::text)) order by ts desc,id desc limit case when p_offset=-1 then null else 100 end offset greatest(0,least(p_offset,100000)))
 select coalesce(jsonb_agg(to_jsonb(pagina) order by ts,id),'[]') into result from pagina;
 return result;
end;$$;
revoke all on function public.conversazioni_partner_messaggi(uuid,text,uuid,text,uuid,integer) from public,anon;
grant execute on function public.conversazioni_partner_messaggi(uuid,text,uuid,text,uuid,integer) to authenticated;
