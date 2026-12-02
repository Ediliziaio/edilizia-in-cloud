-- Posizione zero-based nel file condiviso: NULL per importazioni storiche non ricostruite.
alter table public.invoices add column if not exists external_xml_body_index integer;
alter table public.invoices drop constraint if exists invoices_external_xml_body_index_check;
alter table public.invoices add constraint invoices_external_xml_body_index_check check (external_xml_body_index is null or external_xml_body_index >= 0);

create or replace function public.importa_xml_emessa_un_corpo(p_company uuid,p_document jsonb,p_lines jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare d public.invoices%rowtype; r public.invoice_lines%rowtype; item jsonb; out_id uuid;
begin
 if p_company is null or jsonb_typeof(p_document) is distinct from 'object' or jsonb_typeof(p_lines) is distinct from 'array' then
  raise exception 'Dati fattura o righe mancanti'; end if;
 d := jsonb_populate_record(null::public.invoices,p_document);
 if d.company_id is distinct from p_company or d.external_provider is distinct from 'xml_import' or d.status is distinct from 'issued' or nullif(btrim(d.invoice_number),'') is null or d.issue_date is null or d.external_id is distinct from d.document_type||'|'||d.invoice_number||'|'||d.issue_date::text or d.external_xml_url is null or d.external_xml_url not like 'fatture-xml/'||p_company::text||'/emesse-importate/%' or position('..' in d.external_xml_url)>0 or d.external_xml_body_index is null or d.external_xml_body_index<0 then
   raise exception 'Dati di origine XML non validi';end if;
 if coalesce(d.external_document_type,'') !~ '^TD[0-9]{2}$'
    or jsonb_typeof(d.external_tax_summary) is distinct from 'array' then
   raise exception 'Riepilogo IVA XML non valido' using errcode='22023';
 end if;
 if jsonb_array_length(d.external_tax_summary)=0 or exists (
   select 1 from jsonb_array_elements(d.external_tax_summary) riepilogo(iva)
   where jsonb_typeof(riepilogo.iva) is distinct from 'object'
     or coalesce(riepilogo.iva->>'aliquota','') !~ '^[-+]?[0-9]+([.,][0-9]+)?$'
     or jsonb_typeof(riepilogo.iva->'imponibile') is distinct from 'number'
     or jsonb_typeof(riepilogo.iva->'imposta') is distinct from 'number'
     or coalesce(riepilogo.iva->>'esigibilita','') not in ('I','D','S')
 ) then raise exception 'Riepilogo IVA XML non valido' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('xml-emessa:'||p_company::text||':'||d.invoice_number,0));
 -- Un numero può ripetersi in anni o tipi diversi. In caso di anno mancante
 -- la corrispondenza resta incerta e si chiede verifica, senza presumere identità.
 if exists(select 1 from public.invoices i where i.company_id=p_company and i.invoice_number=d.invoice_number
    and (i.issue_date is null or extract(year from i.issue_date)=extract(year from d.issue_date))
    and ((d.document_type='credit_note' and i.document_type in ('credit_note','nota_credito'))
      or (d.document_type='invoice' and i.document_type in ('invoice','fattura','fattura_accompagnatoria','parcella'))))
  or exists(select 1 from public.documenti_fiscali n where n.company_id=p_company and n.numero=d.invoice_number and n.deleted_at is null
    and (coalesce(n.anno,extract(year from n.data_emissione)::integer) is null
      or coalesce(n.anno,extract(year from n.data_emissione)::integer)=extract(year from d.issue_date))
    and ((d.document_type='credit_note' and n.tipo in ('nota_credito','credit_note','TD04','TD08'))
      or (d.document_type='invoice' and n.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','invoice','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25')))) then
   raise exception 'Numero compatibile già presente: verifica i documenti prima di importare' using errcode='23505';end if;
 insert into public.invoices(company_id,document_type,status,invoice_number,progressive_number,client_id,client_company_name,client_vat_number,client_fiscal_code,client_address,client_city,client_zip,client_country,client_pec,client_sdi_code,issue_date,due_date,subtotal,tax_amount,total,paid_amount,payment_method,bank_iban,piano_pagamento,condizioni_pagamento,notes,external_provider,external_id,external_xml_url,external_xml_body_index,external_document_type,external_tax_summary,last_synced_at,created_by)
 values(p_company,d.document_type,d.status,d.invoice_number,d.progressive_number,null,d.client_company_name,d.client_vat_number,d.client_fiscal_code,d.client_address,d.client_city,d.client_zip,d.client_country,d.client_pec,d.client_sdi_code,d.issue_date,d.due_date,d.subtotal,d.tax_amount,d.total,0,d.payment_method,d.bank_iban,d.piano_pagamento,d.condizioni_pagamento,d.notes,d.external_provider,d.external_id,d.external_xml_url,d.external_xml_body_index,d.external_document_type,d.external_tax_summary,d.last_synced_at,d.created_by) returning id into out_id;
 for item in select value from jsonb_array_elements(p_lines) loop
  r := jsonb_populate_record(null::public.invoice_lines,item);
  insert into public.invoice_lines(invoice_id,sort_order,description,product_code,unit,quantity,unit_price,discount_percent,tax_rate,tax_nature,line_net,line_tax,line_gross)
  values(out_id,coalesce(r.sort_order,0),r.description,r.product_code,r.unit,r.quantity,r.unit_price,r.discount_percent,r.tax_rate,r.tax_nature,r.line_net,r.line_tax,r.line_gross) returning id into r.id;
  if not exists (
   select 1 from public.invoice_lines l where l.id=r.id and l.invoice_id=out_id
     and public.commercial_ancestor_access(null::uuid,to_jsonb(l),'create') is true
  ) then raise exception 'Importazione non autorizzata' using errcode='42501';end if;
 end loop;
 return out_id;
end$$;
revoke all on function public.importa_xml_emessa_un_corpo(uuid,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.importa_xml_emessa_un_corpo(uuid,jsonb,jsonb) from service_role;

-- Il servizio confronta gli identificativi già letti con il JWT. L'esito
-- conferma che il file può essere confrontato per intero senza esporre righe.
create or replace function public.importa_xml_emessa_originale_completo(
 p_actor uuid, p_company uuid, p_riferimento text, p_fatture uuid[], p_righe uuid[]
) returns boolean language plpgsql security invoker
set search_path='' as $$
declare previous text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);completo boolean;
begin
 if p_actor is null or p_company is null or cardinality(p_fatture) not between 1 and 100
    or p_fatture is null or p_righe is null or p_riferimento is null
    or p_riferimento not like 'fatture-xml/'||p_company::text||'/%'
    or p_riferimento ~ '(^|/)[.]{1,2}(/|$)|//|/$|[?#%]' or position(chr(92) in p_riferimento)>0 then return false;end if;
 -- Il ruolo di migrazione non può inserire queste GUC nella clausola SET di
 -- CREATE FUNCTION. Conserviamo e ripristiniamo l'identità anche su errore.
 begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',p_actor::text,true);
  completo := (
  with riferimenti as (
   select p_riferimento as completo, substr(p_riferimento,length('fatture-xml/')+1) as oggetto
  ), corpi as materialized (
   select i.* from public.invoices i, riferimenti r where i.external_xml_url in (r.completo,r.oggetto)
  ), righe as materialized (
   select l.* from public.invoice_lines l join corpi i on i.id=l.invoice_id
  )
  select auth.uid()=p_actor and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
   and public.user_can_access_company(p_company) is true
   and public.puo_gestire_documento_fiscale(p_company,'fattura') is true
   and public.has_permission_for_company(p_actor,'can_manage_payments',p_company) is true
   and array(select id from corpi order by id)=array(select unnest(p_fatture) order by 1)
   and array(select id from righe order by id)=array(select unnest(p_righe) order by 1)
   and not exists (
    select 1 from corpi i where i.company_id is distinct from p_company or i.deleted_at is not null
     or i.external_xml_url is distinct from p_riferimento or i.external_provider is distinct from 'xml_import'
     or (i.external_xml_body_index is null and cardinality(p_fatture)<>1)
     or (i.external_xml_body_index is not null and
         array_position(p_fatture,i.id) is distinct from i.external_xml_body_index+1)
     or public.commercial_ancestor_access(i.company_id,to_jsonb(i),'view') is not true
   )
   and not exists (
    select 1 from public.documenti_fiscali n, riferimenti r where n.sdi_file_xml_url in (r.oggetto,r.completo)
   )
   and not exists (
    select 1 from public.fatture_ricevute f, riferimenti r where f.xml_url in (r.oggetto,r.completo)
   )
   and not exists (
    select 1 from righe l where public.commercial_ancestor_access(null::uuid,to_jsonb(l),'view') is not true
   )
  );
 exception when others then
  perform set_config('request.jwt.claims',coalesce(previous,''),true);
  perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
  raise;
 end;
 perform set_config('request.jwt.claims',coalesce(previous,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return completo;
end$$;
revoke all on function public.importa_xml_emessa_originale_completo(uuid,uuid,text,uuid[],uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.importa_xml_emessa_originale_completo(uuid,uuid,text,uuid[],uuid[]) to service_role;

-- Solo il servizio può indicare l'utente già verificato tramite auth.getUser.
-- Tutti i corpi sono inseriti nello stesso statement e pertanto nella stessa transazione.
create or replace function public.importa_xml_emessa_atomica(p_actor uuid,p_company uuid,p_corpi jsonb)
returns uuid[] language plpgsql security definer set search_path='' as $$
declare previous text:=current_setting('request.jwt.claims',true);old_sub text:=current_setting('request.jwt.claim.sub',true);x record;ids uuid[]:='{}';
begin
 if p_actor is null or jsonb_typeof(p_corpi) is distinct from 'array' or jsonb_array_length(p_corpi)=0 then raise exception 'Utente o corpi XML mancanti' using errcode='22023';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 begin
  if public.utente_bloccato() or public.utente_e_cliente_esterno() or public.user_can_access_company(p_company) is not true or public.puo_gestire_documento_fiscale(p_company,'fattura') is not true
     or public.has_permission_for_company(p_actor,'can_manage_payments',p_company) is not true then raise exception 'Azienda non autorizzata' using errcode='42501';end if;
  for x in select value, ordinality from jsonb_array_elements(p_corpi) with ordinality order by value->'documento'->>'invoice_number',value->'documento'->>'issue_date' loop
   ids[x.ordinality]:=public.importa_xml_emessa_un_corpo(p_company,jsonb_set(jsonb_set(x.value->'documento','{created_by}',to_jsonb(p_actor),true),'{external_xml_body_index}',to_jsonb(x.ordinality-1),true),x.value->'righe');
  end loop;
  -- Rileggere dopo gli INSERT include default e modifiche dei trigger dell'intero lotto.
  if exists (
   select 1 from unnest(ids) as attesa(id) left join public.invoices i on i.id=attesa.id
   where i.id is null or i.company_id is distinct from p_company
      or public.commercial_ancestor_access(i.company_id,to_jsonb(i),'create') is not true
  ) or exists (
   select 1 from public.invoice_lines l where l.invoice_id=any(ids)
     and public.commercial_ancestor_access(null::uuid,to_jsonb(l),'create') is not true
  ) then raise exception 'Importazione non autorizzata' using errcode='42501';end if;
 exception when others then
  perform set_config('request.jwt.claims',coalesce(previous,''),true);perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);raise;
 end;
 perform set_config('request.jwt.claims',coalesce(previous,''),true);perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 return ids;
end$$;
revoke all on function public.importa_xml_emessa_atomica(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.importa_xml_emessa_atomica(uuid,uuid,jsonb) to service_role;
