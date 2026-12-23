-- Report attività: il nome vero al posto dei codici, la commessa e l'andamento.
--
-- Al 22/12/2026 il registro mostrava «Attività · bbe8c2a4» per messaggi, checklist e allegati, e niente
-- per fatture ricevute, rapportini, movimenti di magazzino, SAL e giornale lavori (in 45 giorni 19.000
-- righe senza nome): chi scrive il registro cerca un elenco fisso di colonne, che quelle tabelle non hanno.
-- Il nome si ricava alla lettura, così vale anche per lo storico. Nessuna riga viene riscritta.
--
-- NON applicata in produzione: va applicata con apply_migration e riallineata prima di pubblicare la pagina.
-- La pagina funziona anche con la versione precedente della funzione (senza commessa e andamento).
set local lock_timeout = '3s';

create or replace function private.registro_nome(p_company uuid, p_tabella text, p_record text, p_etichetta text)
returns text
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_nome text := nullif(btrim(p_etichetta), '');
  v_id uuid;
begin
  if p_tabella in ('task_comments','task_checklist_items','task_attachments') and v_nome ~ '^Attività · [0-9a-fA-F]{8}$' then
    v_nome := null;
  end if;
  if v_nome is not null or p_record is null
    or p_record !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    return v_nome;
  end if;
  v_id := p_record::uuid;
  case p_tabella
    when 'task_comments', 'task_checklist_items', 'task_attachments' then
      select x.title into v_nome from public.tasks x where x.id = v_id and x.company_id = p_company;
    when 'fatture_ricevute' then
      select concat_ws(' · ', nullif(btrim(x.numero_fattura), ''), nullif(btrim(x.cedente_ragione_sociale), ''))
        into v_nome from public.fatture_ricevute x where x.id = v_id and x.company_id = p_company;
    when 'warehouse_movements' then
      select s.name into v_nome from public.warehouse_movements x join public.warehouse_stock s on s.id = x.stock_item_id
       where x.id = v_id and x.company_id = p_company;
    when 'campo_rapportini' then
      select to_char(x.data_lavoro, 'DD/MM/YYYY') into v_nome from public.campo_rapportini x where x.id = v_id and x.company_id = p_company;
    when 'giornale_lavori' then
      select to_char(x.data_lavori, 'DD/MM/YYYY') into v_nome from public.giornale_lavori x where x.id = v_id and x.company_id = p_company;
    when 'sal_records' then
      select 'SAL ' || x.numero_sal into v_nome from public.sal_records x where x.id = v_id and x.company_id = p_company;
    when 'ddt_ricezione' then
      select to_char(x.data_ricezione, 'DD/MM/YYYY') into v_nome from public.ddt_ricezione x where x.id = v_id and x.company_id = p_company;
    when 'goods_receipts' then
      select x.ddt_number into v_nome from public.goods_receipts x where x.id = v_id and x.company_id = p_company;
    when 'site_deliveries' then
      select to_char(x.delivery_date at time zone 'Europe/Rome', 'DD/MM/YYYY') into v_nome from public.site_deliveries x where x.id = v_id and x.company_id = p_company;
    when 'invoice_payments' then
      select i.invoice_number into v_nome from public.invoice_payments x join public.invoices i on i.id = x.invoice_id
       where x.id = v_id and x.company_id = p_company;
    else null;
  end case;
  return left(nullif(btrim(v_nome), ''), 200);
end;
$function$;
revoke all on function private.registro_nome(uuid, text, text, text) from public, anon, authenticated;

-- L'id si restituisce solo se la scheda c'è ancora: la pagina può mettere il collegamento senza chiederlo riga per riga.
-- Messaggi, checklist e allegati puntano all'attività a cui appartengono, anche dopo essere stati eliminati.
create or replace function private.registro_scheda(p_company uuid, p_tabella text, p_record text)
returns text
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_tabella text := case when p_tabella in ('task_comments','task_checklist_items','task_attachments') then 'tasks' else p_tabella end;
  v_esiste boolean;
begin
  if p_record is null or p_record !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
    or v_tabella <> all (array['tasks','task_projects','tickets','orders','campo_rapportini','quotes','appointments','marketing_contacts','marketing_opportunities',
      'suppliers','purchase_orders','ddt_ricezione','warehouse_stock','invoices','documenti_fiscali','fatture_ricevute','scadenze']) then
    return null;
  end if;
  execute format('select exists(select from public.%I x where x.id = $1 and x.company_id = $2)', v_tabella)
    into v_esiste using p_record::uuid, p_company;
  return case when v_esiste then p_record end;
end;
$function$;
revoke all on function private.registro_scheda(uuid, text, text) from public, anon, authenticated;

-- Un argomento in più, col suo valore: chi chiama con i sette di prima continua a funzionare. La firma vecchia va tolta,
-- altrimenti le due si contendono la stessa chiamata.
drop function if exists public.attivita_registro_periodo(uuid, date, date, uuid, text, text, integer);
create or replace function public.attivita_registro_periodo(p_company uuid, p_day date, p_end date, p_person uuid default null::uuid, p_area text default ''::text, p_search text default ''::text, p_offset integer default 0, p_limit integer default 40)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  result jsonb;
  dal timestamptz := p_day::timestamp at time zone 'Europe/Rome';
  fino timestamptz := (p_end + 1)::timestamp at time zone 'Europe/Rome';
  cerca text := lower(btrim(coalesce(p_search, '')));
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.registro_accesso(p_company) is not true or public.utente_bloccato() is not false then
    raise exception 'Registro non disponibile' using errcode = '42501';
  end if;
  if p_end is null or p_end < p_day or p_end-p_day>365 or p_day is null or p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 500 or length(p_search) > 100 then
    raise exception 'Filtri non validi' using errcode = '22023';
  end if;
  with fonti as (select * from public.registro_fonti()), giorno as materialized (
    select l.id, l.created_at, l.user_id, l.volte, f.area, l.tabella, l.azione, l.etichetta, l.record_id as rif, l.order_id, l.campi_modificati,
      nullif(btrim(concat_ws(' ',p.first_name,p.last_name)), '') as persona
    from public.user_action_log l
    join fonti f on l.tabella = any(f.tabelle)
    left join public.profiles p on p.id=l.user_id and p.company_id=l.company_id
    where l.company_id=p_company and l.created_at >= dal and l.created_at < fino
  ), filtrate as materialized (
    select * from giorno g
    where (p_person is null or g.user_id = p_person)
      and (coalesce(p_area,'')='' or g.area=p_area)
      -- I nomi ricavati alla lettura si cercano a insiemi: una sola lettura per tabella, non una per riga.
      and (cerca = ''
        or strpos(lower(concat_ws(' ',g.etichetta,g.persona)),cerca)>0
        or g.order_id in (select o.id from public.orders o where o.company_id=p_company
          and strpos(lower(concat_ws(' ',o.order_code,o.client_name,o.description)),cerca)>0)
        or (g.tabella in ('task_comments','task_checklist_items','task_attachments') and g.rif in (
          select x.id::text from public.tasks x where x.company_id=p_company and strpos(lower(x.title),cerca)>0))
        or (g.tabella='fatture_ricevute' and g.rif in (select x.id::text from public.fatture_ricevute x where x.company_id=p_company
          and strpos(lower(concat_ws(' ',x.numero_fattura,x.cedente_ragione_sociale)),cerca)>0))
        or (g.tabella='warehouse_movements' and g.rif in (select x.id::text from public.warehouse_movements x
          join public.warehouse_stock s on s.id=x.stock_item_id where x.company_id=p_company and strpos(lower(s.name),cerca)>0)))
  ), gruppi as (
    select user_id,persona,tabella,azione,count(*) as numero,
      case when count(*)=1 then private.registro_nome(p_company,tabella,min(rif),min(etichetta)) end as esempio
    from filtrate group by user_id,persona,tabella,azione
  ), riepilogo as (
    select user_id,persona,jsonb_agg(jsonb_build_object(
      'tabella',tabella,'azione',azione,'numero',numero,'esempio',esempio) order by tabella,azione) as operazioni
    from gruppi group by user_id,persona
  ), andamento as (
    select to_char(created_at at time zone 'Europe/Rome', case when p_day=p_end then 'HH24' else 'YYYY-MM-DD' end) as chiave,
      count(*) filter(where azione='insert') as creazioni,
      count(*) filter(where azione='update') as modifiche,
      count(*) filter(where azione='delete') as eliminazioni
    from filtrate group by 1
  ), pagina as (
    select * from filtrate order by created_at desc, id desc offset p_offset limit p_limit
  ), eventi as (
    select g.id::text as id, g.created_at, g.user_id, g.volte, g.area, g.tabella, g.azione, g.persona,
      private.registro_nome(p_company,g.tabella,g.rif,g.etichetta) as etichetta,
      nullif(concat_ws(' · ',nullif(btrim(o.order_code),''),nullif(btrim(coalesce(o.client_name,'')),'')),'') as commessa,
      o.id as commessa_id,
      -- Il calendario apre un appuntamento solo se sa in che giorno cercarlo.
      case when g.tabella='appointments' then (select x.appointment_date from public.appointments x
        where x.id=case when g.rif ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then g.rif::uuid end and x.company_id=p_company) end as giorno,
      private.registro_scheda(p_company,g.tabella,g.rif) as record_id,
      array(select k from unnest(g.campi_modificati) k
        where k = any(array['status','stato','current_status_id','title','name','first_name','last_name','client_name',
          'description','descrizione','descrizione_lavori','causale','due_date','expires_at','data_scadenza','start_date','end_date','planned_start',
          'completed_at','completata_il','appointment_date','appointment_time','appointment_end_time','appointment_type','expected_close_date',
          'assigned_to','call_center_id','follower_id','priority','notes','note','note_interne','internal_notes','testo','tags','source',
          'stage_id','pipeline_id','lost_reason','lost_reason_category','loss_reason','value','total_amount','total','totale_documento','importo_venduto',
          'quantity','quantita_ricevuta','estimated_hours','actual_hours','ore_lavorate','presenze','percentuale','percentuale_avanzamento',
          'order_id','internal_project_id','source_id','quote_id','customer_id','client_id','anagrafica_id','fornitore_id','supplier_id','stock_item_id',
          'company_cost_id','conto_generale_id','pagata_il','paid_amount','paid_date','payment_date','payment_method','metodo_pagamento_codice',
          'balance_paid','deposit_paid','approvato','motivo_rifiuto','da_leggere','deleted_at','city','province','region','country','postal_code',
          'address','client_address','work_address','indirizzo_lavori','phone','client_phone','email','client_email','tipo','product_category',
          'product_categories','vat_rate','iva_totale','righe','numero','order_code','numero_ddt','linked_documents','is_recurring','recurrence_rule',
          'pdf_url','ddt_file_url'])) as campi
    from pagina g left join public.orders o on o.id=g.order_id and o.company_id=p_company
  )
  select jsonb_build_object(
    'persone',coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'nome',persona) order by persona,user_id)
        from (select distinct user_id,persona from giorno) persone),'[]'::jsonb),
    'riepilogo',coalesce((select jsonb_agg(to_jsonb(r) order by persona,user_id) from riepilogo r),'[]'::jsonb),
    'andamento',coalesce((select jsonb_agg(to_jsonb(a) order by chiave) from andamento a),'[]'::jsonb),
    'totale',count(*),'creazioni',count(*) filter(where azione='insert'),
    'modifiche',count(*) filter(where azione='update'),'eliminazioni',count(*) filter(where azione='delete'),
    'eventi',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id::bigint desc) from eventi e),'[]'::jsonb)
  ) into result from filtrate;
  return result;
end;
$function$;

revoke all on function public.attivita_registro_periodo(uuid, date, date, uuid, text, text, integer, integer) from public, anon;
grant execute on function public.attivita_registro_periodo(uuid, date, date, uuid, text, text, integer, integer) to authenticated, service_role;

-- Da qui in avanti il titolo si scrive subito: resta leggibile anche se l'attività viene poi eliminata.
create or replace function public.task_collaboration_event()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare r jsonb; c uuid; k uuid; a uuid; m uuid; n text;
begin
 if auth.uid() is null then return null; end if;
 r:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 if tg_table_name='task_projects' then
 c:=(r->>'company_id')::uuid;k:=(r->>'id')::uuid;n:=left(r->>'name',90);
 else
 k:=(r->>'task_id')::uuid;
 select company_id,assigned_to,left(title,200) into c,a,n from public.tasks where id=k;
 if c is null then return null; end if;
 if tg_table_name='task_comments' and tg_op='INSERT' and r->>'mention_user_id' is not null then
 m:=(r->>'mention_user_id')::uuid;
 if m is distinct from a or auth.uid() is distinct from (r->>'user_id')::uuid or
 not exists(select 1 from public.profiles p where p.id=m and p.company_id=c and p.deleted_at is null and not coalesce(p.is_blocked,false)) then raise insufficient_privilege;end if;
 if m<>auth.uid() then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(c,m,'task_mention','Menzione in una tua attività','Apri la conversazione','/azienda/attivita?vista=progetti&commenti='||k);
 end if;
 end if;
 end if;
 insert into public.user_action_log(company_id,user_id,tabella,record_id,azione,etichetta)
 values(c,auth.uid(),tg_table_name,k::text,lower(tg_op),n);
 return null;
end $function$;
