-- Generated with supabase migration new, ordered after the repository's existing migrations.
-- All reads retain the caller's native mailbox and document RLS. No mailbox grants are widened.
set local lock_timeout = '3s';
alter table public.email_outbox add column if not exists interlocutore_context jsonb;
-- Replies inherit a document only through exact mail headers or an unambiguous thread.
create or replace function public.conversazioni_contesto_risposta() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
declare procurement jsonb; partner jsonb;
begin
 if new.in_reply_to_id is null then return new;end if;
 with origine as(select * from public.email_inbox m where m.id=new.in_reply_to_id and m.company_id=new.company_id),
 candidati as(select o.procurement_context,o.interlocutore_context from public.email_outbox o join origine m on o.company_id=m.company_id
 where o.status<>'draft' and (
 (m.in_reply_to is not null and m.in_reply_to in(o.provider_message_id,to_jsonb(o)->>'rfc_message_id')) or
 (m.thread_id is not null and m.thread_id=o.thread_id and not exists(select 1 from public.email_outbox exact_match where exact_match.company_id=m.company_id and m.in_reply_to is not null and m.in_reply_to in(exact_match.provider_message_id,to_jsonb(exact_match)->>'rfc_message_id')))))
 select min(procurement_context::text)::jsonb,min(interlocutore_context::text)::jsonb into procurement,partner from candidati
 having count(distinct procurement_context::text)<=1 and count(distinct interlocutore_context::text)<=1;
 new.procurement_context:=coalesce(new.procurement_context,procurement);
 new.interlocutore_context:=coalesce(new.interlocutore_context,partner);
 return new;
end;$$;
revoke all on function public.conversazioni_contesto_risposta() from public,anon,authenticated;
create trigger conversazioni_contesto_risposta before insert or update of in_reply_to_id,company_id on public.email_outbox for each row execute function public.conversazioni_contesto_risposta();
create or replace function public.conversazioni_valida_interlocutore() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if new.interlocutore_context is null then return new;end if;
 if new.interlocutore_context->>'tipo'='fornitore' and exists(select 1 from public.suppliers s where s.company_id=new.company_id and s.id::text=new.interlocutore_context->>'id') then return new;end if;
 if new.interlocutore_context->>'tipo'='subappaltatore' and exists(select 1 from public.subappaltatori s where s.company_id=new.company_id and s.id::text=new.interlocutore_context->>'id') then return new;end if;
 raise exception 'Anagrafica non disponibile';
end;$$;
revoke all on function public.conversazioni_valida_interlocutore() from public,anon,authenticated;
create trigger conversazioni_valida_interlocutore before insert or update of interlocutore_context,company_id on public.email_outbox for each row execute function public.conversazioni_valida_interlocutore();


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
 ), pagina as(select * from messaggi where (p_documento_id is null or(doc_tipo=p_documento_tipo and doc_id=p_documento_id::text)) order by ts desc,id desc limit case when p_offset=-1 then null else 100 end offset greatest(0,least(p_offset,100000)))
 select coalesce(jsonb_agg(to_jsonb(pagina) order by ts,id),'[]') into result from pagina;
 return result;
end;$$;
revoke all on function public.conversazioni_partner_messaggi(uuid,text,uuid,text,uuid,integer) from public,anon;
grant execute on function public.conversazioni_partner_messaggi(uuid,text,uuid,text,uuid,integer) to authenticated;

-- Partners use the same triage overlay as the native inbox. Existing staff and
-- commercial policies stay in force; this additional policy only narrows them.
alter table public.conversazioni drop constraint conversazioni_tipo_chk;
alter table public.conversazioni add constraint conversazioni_tipo_chk check(entita_tipo in ('contatto','cliente','fornitore','subappaltatore'));
create policy conversazioni_partner_visibili on public.conversazioni as restrictive for all to authenticated
using (entita_tipo in ('contatto','cliente') or
 (entita_tipo='fornitore' and public.conversazioni_puo_accedere(company_id) and exists(select 1 from public.suppliers s where s.id=entita_id and s.company_id=conversazioni.company_id)) or
 (entita_tipo='subappaltatore' and public.conversazioni_puo_accedere(company_id) and exists(select 1 from public.subappaltatori s where s.id=entita_id and s.company_id=conversazioni.company_id)))
with check (entita_tipo in ('contatto','cliente') or
 (entita_tipo='fornitore' and public.conversazioni_puo_accedere(company_id) and exists(select 1 from public.suppliers s where s.id=entita_id and s.company_id=conversazioni.company_id)) or
 (entita_tipo='subappaltatore' and public.conversazioni_puo_accedere(company_id) and exists(select 1 from public.subappaltatori s where s.id=entita_id and s.company_id=conversazioni.company_id)));

-- Summaries contain only messages already visible through the exact history
-- reader. No separate privileged mailbox path or approximation of unread counts.
create function public.conversazioni_partner_sommari(p_company_id uuid,p_persone jsonb)
returns table(tipo text,id uuid,stato text,assegnato_a uuid,non_letti bigint,ultimo_ts timestamptz,anteprima text)
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare p jsonb; msgs jsonb; letto timestamptz;
begin
 if jsonb_typeof(p_persone)<>'array' or jsonb_array_length(p_persone)>100 then raise exception 'Elenco interlocutori non valido';end if;
 for p in select value from jsonb_array_elements(p_persone) loop
  tipo:=p->>'tipo';id:=(p->>'id')::uuid;
  msgs:=public.conversazioni_partner_messaggi(p_company_id,tipo,id,null,null,-1);
  stato:='aperta';assegnato_a:=null;letto:=null;
  select c.stato,c.assegnato_a,c.last_read_at into stato,assegnato_a,letto from public.conversazioni c where c.company_id=p_company_id and c.entita_tipo=conversazioni_partner_sommari.tipo and c.entita_id=conversazioni_partner_sommari.id;
  stato:=coalesce(stato,'aperta');
  select count(*) filter(where m->>'direzione'='in' and (m->>'ts')::timestamptz>coalesce(letto,'-infinity'::timestamptz)),max((m->>'ts')::timestamptz) into non_letti,ultimo_ts from jsonb_array_elements(msgs) m;
  select left(coalesce(m->>'testo',m->>'oggetto'),140) into anteprima from jsonb_array_elements(msgs)m order by (m->>'ts')::timestamptz desc,m->>'id' desc limit 1;
  return next;
 end loop;
end;$$;
revoke all on function public.conversazioni_partner_sommari(uuid,jsonb) from public,anon;
grant execute on function public.conversazioni_partner_sommari(uuid,jsonb) to authenticated;

create or replace function public.conversazioni_partner(p_company_id uuid, p_cerca text default '', p_offset integer default 0,p_tipo text default null)
returns table(tipo text,id uuid,nome text,email text,telefono text,indirizzi text[])
language sql stable security invoker set search_path = public, pg_temp as $$
 with persone as (
 select 'fornitore'::text tipo,s.id,s.name nome,s.email,s.phone telefono,
 array(select distinct lower(trim(v)) from unnest(array[s.email,s.contact_email,to_jsonb(s)->>'email_ordini'] ||
 array(select x->>'email' from jsonb_array_elements(case when jsonb_typeof(s.altri_referenti)='array' then s.altri_referenti else '[]'::jsonb end) x)) v where nullif(trim(v),'') is not null) indirizzi
 from public.suppliers s where s.company_id=p_company_id and public.conversazioni_puo_accedere(p_company_id)
 union all
 select 'subappaltatore',s.id,s.ragione_sociale,s.email,s.telefono,
 case when nullif(trim(s.email),'') is null then array[]::text[] else array[lower(trim(s.email))] end
 from public.subappaltatori s where s.company_id=p_company_id and public.conversazioni_puo_accedere(p_company_id)
 -- A linked supplier remains one counterpart, rather than a second conversation.
 and not exists(select 1 from public.suppliers f where f.company_id=s.company_id and (f.id::text=to_jsonb(s)->>'supplier_id' or to_jsonb(f)->>'subappaltatore_id'=s.id::text))
 ) select p.* from persone p where (p_tipo is null or p.tipo=p_tipo) and (p_cerca='' or strpos(lower(concat_ws(' ',nome,email,telefono,array_to_string(indirizzi,' '))),lower(left(p_cerca,200)))>0
 or (length(trim(p_cerca))>=3 and exists(
 select 1 from jsonb_array_elements(public.conversazioni_partner_messaggi(p_company_id,p.tipo,p.id,null,null,-1)) m
 where strpos(lower(concat_ws(' ',m->>'oggetto',m->>'testo')),lower(left(p_cerca,200)))>0
 ))
 ) order by lower(nome),tipo,id limit 50 offset greatest(0,least(p_offset,100000));
$$;
revoke all on function public.conversazioni_partner(uuid,text,integer,text) from public,anon;
grant execute on function public.conversazioni_partner(uuid,text,integer,text) to authenticated;
