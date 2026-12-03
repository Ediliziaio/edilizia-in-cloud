-- Generated locally by Supabase CLI as 20261201222822; ordered after repository dependencies.
-- LOCAL ONLY: progressive public DTO, private costs, documentary price snapshots, atomic copies.
set local lock_timeout='3s';
set local statement_timeout='60s';

create or replace function public.preventivo_stato_dato_valido(j jsonb) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare k text;
begin
 if j is null or jsonb_typeof(j)<>'object' then return false; end if;
 if j->>'stato' not in ('da_definire','attesa_fornitore','attesa_misura','indicativo','confermato','non_applicabile') or not(j?'stato') then return false; end if;
 for k in select jsonb_object_keys(j) loop
  if k not in ('stato','motivo','responsabileId','fornitoreId','dataPrevista') then return false; end if;
  if jsonb_typeof(j->k)<>'string' or length(j->>k)>(case when k='motivo' then 2000 when k='stato' then 32 else 100 end) then return false; end if;
  if k='dataPrevista' and j->>k!~'^\d{4}-\d{2}-\d{2}$'then return false;end if;
 end loop;
 return true;
end $$;
create or replace function public.preventivo_progressione_valida(j jsonb) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare k text;
begin
 if j is null or j='null'::jsonb then return true; end if;
 if jsonb_typeof(j)<>'object' or j->'version'<>'1'::jsonb or not(j?'version') or octet_length(j::text)>16384 then return false; end if;
 for k in select jsonb_object_keys(j) loop
  if k in ('quantita','materiale','vendita') then
   if not public.preventivo_stato_dato_valido(j->k) then return false; end if;
  elsif k in ('compresoInId','gruppoAlternativa') then
   if jsonb_typeof(j->k)<>'string' or length(j->>k)>100 then return false; end if;
  elsif k='alternativaSelezionata' then
   if jsonb_typeof(j->k)<>'boolean' then return false; end if;
  elsif k='trattamento' then
   if j->>k not in ('normale','omaggio','compreso') or jsonb_typeof(j->k)<>'string' then return false; end if;
  elsif k='partecipazione' then
   if j->>k not in ('inclusa','esclusa','alternativa') or jsonb_typeof(j->k)<>'string' then return false; end if;
  elsif k='basePrezzo' then
   if j->>k not in ('misura','corpo') or jsonb_typeof(j->k)<>'string' then return false; end if;
  elsif k<>'version' then return false;
  end if;
 end loop;
 if not(j?'quantita' and j?'materiale' and j?'vendita')then return false;end if;
 if j->>'partecipazione'='alternativa'and coalesce(trim(j->>'gruppoAlternativa'),'')=''then return false;end if;
 if j->>'trattamento'='compreso' and coalesce(j->>'compresoInId','')='' then return false; end if;
 return true;
end $$;
create or replace function public.preventivo_provenienza_valida(j jsonb) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare k text;r jsonb;
begin
 if j is null or j='null'::jsonb then return true; end if;
 if jsonb_typeof(j)<>'object' or j->'version'<>'1'::jsonb or not(j?'version') or octet_length(j::text)>16384 then return false; end if;
 if coalesce(j->>'origin','') not in ('catalogue','estimate','manual','company','supplier','demo') then return false; end if;
 for k in select jsonb_object_keys(j) loop
  if k not in ('version','origin','reference','acquiredAt','manualOverride','basis','estimate') then return false; end if;
 end loop;
 if not(j?&array['version','origin','reference','acquiredAt','manualOverride','basis'])then return false;end if;
 if jsonb_typeof(j->'manualOverride') is distinct from 'boolean' then return false; end if;
 if j->'basis'<>'null'::jsonb and (jsonb_typeof(j->'basis')<>'string' or length(j->>'basis')>1000) then return false; end if;
 if j->'acquiredAt'<>'null'::jsonb and (jsonb_typeof(j->'acquiredAt')<>'string' or length(j->>'acquiredAt')>80) then return false; end if;
 if j?'estimate'then
  r:=j->'estimate';
  if jsonb_typeof(r)<>'object' or not(r?'low'and r?'high'and r?'unit'and r?'basis')
   or exists(select 1 from jsonb_object_keys(r)e(key) where e.key not in('low','high','unit','basis'))then return false;end if;
  if jsonb_typeof(r->'low')<>'number'or jsonb_typeof(r->'high')<>'number'then return false;end if;
  if (r->>'low')::numeric<0 or (r->>'high')::numeric<(r->>'low')::numeric or (r->>'high')::numeric>1e9 then return false;end if;
  if jsonb_typeof(r->'unit')<>'string'or length(r->>'unit')>100 or jsonb_typeof(r->'basis')<>'string'or length(r->>'basis')>1000 then return false;end if;
 end if;
 r:=j->'reference';
 if j->>'origin'='catalogue' and (r is null or r='null'::jsonb) then return false; end if;
 if r is not null and r<>'null'::jsonb then
  if jsonb_typeof(r)<>'object' or not(r?&array['sourceId','sourceName','edition','id','code','description','unit','price'])then return false; end if;
  for k in select jsonb_object_keys(r) loop
   if k not in ('sourceId','sourceName','edition','id','code','description','unit','price') then return false; end if;
   if k='price' then
    if r->k<>'null'::jsonb and (jsonb_typeof(r->k)<>'number' or ((r->>k)::numeric<0 or (r->>k)::numeric>1e9)) then return false; end if;
   elsif r->k<>'null'::jsonb then
    if k in('sourceId','sourceName','id','code','description')and length(r->>k)=0 then return false;end if;
    if jsonb_typeof(r->k)<>'string' or length(r->>k)>(case when k='description'then 6000 when k='unit'then 24 when k='sourceName'then 300 else 200 end) then return false; end if;
   elsif k<>'edition'then return false;
   end if;
  end loop;
 end if;
 return true;
end $$;

-- Neither public DTO can carry private cost values, cost states or arbitrary nested metadata.
do $$ declare t text;c text;begin
 foreach t in array array['quote_items','rst_computo_voci','bgn_computo_voci','tet_computo_voci','clm_computo_voci','ele_computo_voci','idr_computo_voci','pav_computo_voci','pis_computo_voci'] loop
  execute format('alter table public.%I add column if not exists progressione_dati jsonb, add column if not exists provenienza_prezzo jsonb, add column if not exists analisi_riga_id uuid default gen_random_uuid()',t);
  execute format('alter table public.%I add constraint %I check(public.preventivo_progressione_valida(progressione_dati)), add constraint %I check(public.preventivo_provenienza_valida(provenienza_prezzo))',t,t||'_progressione_valida',t||'_provenienza_valida');
  if t<>'quote_items' then
   foreach c in array array['quantita','prezzo_unitario','costo_materiali','costo_manodopera','importo','margine_eur','margine_pct'] loop
    if exists(select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name=c) then
     execute format('alter table public.%I alter column %I drop not null, alter column %I drop default',t,c,c);
    end if;
   end loop;
  end if;
 end loop;
end $$;

-- Preserve new row metadata through the existing atomic quote-item save, without replacing its permission checks.
do $$ declare d text;begin
 d:=pg_get_functiondef('public.save_quote_items_atomic(uuid,uuid,jsonb)'::regprocedure);
 if strpos(d,'progressione_dati')=0 then
  if strpos(d,'computo_voce_id, analisi_riga_id')=0 or strpos(d,'gen_random_uuid())')=0 then raise exception 'Unexpected save_quote_items_atomic contract';end if;
  d:=replace(d,'computo_voce_id, analisi_riga_id','computo_voce_id, analisi_riga_id, progressione_dati, provenienza_prezzo');
  d:=replace(d,'gen_random_uuid())','gen_random_uuid()), v_item->''progressione_dati'', v_item->''provenienza_prezzo''');
  d:=replace(d,$s$COALESCE((v_item->>'prezzo_acquisto')::numeric, 0)$s$,$s$case when v_item?'progressione_dati' then (v_item->>'prezzo_acquisto')::numeric else COALESCE((v_item->>'prezzo_acquisto')::numeric, 0)end$s$);
  execute d;
 end if;
end $$;

-- Whitelisted source mapping shared by RLS and the atomic copy; identifiers never come from free-form SQL.
create or replace function public.preventivo_tabella_copia(tipo text) returns text
language sql immutable security invoker set search_path='' as $$
 select case tipo when 'classico' then 'quotes' when 'computo' then 'computo_preventivo_drafts'
 when 'ristrutturazione' then 'rst_progetti' when 'bagni' then 'bgn_progetti' when 'tetti' then 'tet_progetti'
 when 'climatizzazione' then 'clm_progetti' when 'elettrico' then 'ele_progetti' when 'termoidraulico' then 'idr_progetti'
 when 'pavimenti' then 'pav_progetti' when 'piscine' then 'pis_progetti' when 'fv' then 'fv_progetti' when 'sr' then 'sr_progetti' end
$$;

-- New cost metadata remains behind the existing costs+margins+feature gates, including the eight verticals.
alter table public.preventivo_analisi_costi drop constraint if exists preventivo_analisi_costi_tipo_check;
alter table public.preventivo_analisi_costi add constraint preventivo_analisi_costi_tipo_check
 check(tipo in ('computo','preventivo','ristrutturazione','bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine'));
create or replace function public.puo_leggere_analisi_preventivo(p_azienda uuid,p_tipo text,p_id uuid) returns boolean
language plpgsql stable security invoker set search_path='' as $$
declare t text;ok boolean;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not public.user_can_access_company(p_azienda)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',p_azienda),false)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_margins',p_azienda),false) then return false;end if;
 if not exists(select 1 from public.resolve_company_feature(p_azienda,'preventivi_analisi_costi') f where f.is_enabled and f.access_level::text='enabled')then return false;end if;
 t:=public.preventivo_tabella_copia(case when p_tipo='preventivo' then 'classico' else p_tipo end);
 if t is null or p_tipo in ('fv','sr') then return false;end if;
 execute format('select exists(select 1 from public.%I where id=$1 and company_id=$2)',t) into ok using p_id,p_azienda;
 return ok;
end $$;

create table public.preventivo_copy_requests (
 company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null default auth.uid(),request_id uuid not null,
 source_type text not null,source_id uuid not null,opzioni jsonb not null,
 target_id uuid not null,risultato jsonb not null,created_at timestamptz not null default now(),
 primary key(company_id,user_id,request_id),
 check(jsonb_typeof(opzioni)='object' and octet_length(opzioni::text)<=4096),
 check(jsonb_typeof(risultato)='object' and octet_length(risultato::text)<=16384)
);
alter table public.preventivo_copy_requests enable row level security;
revoke all on public.preventivo_copy_requests from public,anon,authenticated;
grant select,insert on public.preventivo_copy_requests to authenticated;
grant all on public.preventivo_copy_requests to service_role;
create policy preventivo_copie_actor on public.preventivo_copy_requests for select to authenticated using
 (user_id=auth.uid() and public.user_can_access_company(company_id) and not public.utente_bloccato() and not public.utente_e_cliente_esterno());
create policy preventivo_copie_insert on public.preventivo_copy_requests for insert to authenticated with check
 (user_id=auth.uid() and public.user_can_access_company(company_id) and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and not public.utente_sola_lettura(company_id) and public.has_permission_for_company(auth.uid(),'can_edit_preventivi',company_id));

-- INVOKER: normal table grants, insert policies and constraints remain authoritative.
-- Inserts only supplied keys, so defaults are evaluated and generated columns are excluded.
create or replace function public.preventivo_inserisci_copia(p_table text,p_data jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare cols text;out_id uuid;
begin
 if p_table not in ('quotes','quote_items','computo_preventivo_drafts','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti',
 'rst_computo_voci','bgn_computo_voci','tet_computo_voci','clm_computo_voci','ele_computo_voci','idr_computo_voci','pav_computo_voci','pis_computo_voci',
 'fv_progetti','fv_componenti_progetto','fv_manodopera_progetto','fv_servizi_progetto','fv_pannelli_layout','fv_calcolo_finanziario',
 'sr_progetti','sr_serramenti_progetto','sr_accessori_progetto','sr_manodopera_progetto','sr_servizi_progetto','sr_calcolo_risparmio')then raise exception 'Unsupported table' using errcode='22023';end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum)into cols
 from pg_catalog.pg_attribute a where a.attrelid=format('public.%I',p_table)::regclass and a.attnum>0 and not a.attisdropped
 and a.attgenerated='' and a.attidentity='' and p_data?a.attname;
 if cols is null then raise exception 'Empty copy payload' using errcode='22023';end if;
 execute format('insert into public.%1$I(%2$s) select %2$s from jsonb_populate_record(null::public.%1$I,$1) returning id',p_table,cols)into out_id using p_data;
 return out_id;
end $$;

-- Only revision numbering sees hidden sibling numbers, like the existing document-number allocator.
-- It cannot copy/read document payloads or mutate a source; caller permissions remain checked by the invoker RPC.
create or replace function public.preventivo_prossima_revisione(c uuid,root_id uuid)returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid()is null or public.utente_bloccato()or public.utente_e_cliente_esterno()or not public.user_can_access_company(c)
 or public.utente_sola_lettura(c)or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_preventivi',c),false)
 or not exists(select 1 from public.quotes where id=root_id and company_id=c)then raise exception 'Revision number not permitted'using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('preventivo-revision:'||c::text||':'||root_id::text,20261201));
 select coalesce(max(revision_number),0)+1 into n from public.quotes where company_id=c and parent_quote_id=root_id;
 return n;
end $$;
revoke all on function public.preventivo_prossima_revisione(uuid,uuid)from public,anon;
grant execute on function public.preventivo_prossima_revisione(uuid,uuid)to authenticated,service_role;

do $$declare t text;begin
 foreach t in array array['quotes','computo_preventivo_drafts','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','fv_progetti','sr_progetti']loop
  execute format('alter table public.%I add column if not exists origine_preventivo_id uuid',t);
 end loop;
end $$;

-- STABLE captures all reads in one PostgreSQL statement snapshot, without locking/mutating the source.
-- Child writes performed later by the invoker RPC use only this immutable photograph.
create or replace function public.preventivo_istantanea_copia(c uuid,p_tipo text,doc uuid,costs boolean)returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare t text;parent jsonb;child text;children text[];rows jsonb;allrows jsonb:='{}';attachments jsonb:='[]';analysis jsonb;nativecost jsonb;
begin
 t:=public.preventivo_tabella_copia(p_tipo);if t is null then raise exception 'Unsupported type'using errcode='22023';end if;
 execute format('select to_jsonb(s) from public.%I s where id=$1 and company_id=$2',t)into parent using doc,c;
 if parent is null or parent->>'deleted_at'is not null then raise exception 'Source not permitted'using errcode='42501';end if;
 if p_tipo='classico'then children:=array['quote_items'];
 elsif p_tipo='computo'then children:='{}';
 elsif p_tipo='fv'then children:=array['fv_componenti_progetto','fv_manodopera_progetto','fv_servizi_progetto','fv_pannelli_layout','fv_calcolo_finanziario'];
 elsif p_tipo='sr'then children:=array['sr_serramenti_progetto','sr_accessori_progetto','sr_manodopera_progetto','sr_servizi_progetto','sr_calcolo_risparmio'];
 else children:=array[replace(t,'_progetti','_computo_voci')];end if;
 foreach child in array children loop
  execute format('select coalesce(jsonb_agg(to_jsonb(s)order by id),''[]'')from public.%I s where %I=$1',child,case when p_tipo='classico'then 'quote_id'else 'progetto_id'end)into rows using doc;
  allrows:=allrows||jsonb_build_object(child,rows);
 end loop;
 if p_tipo='classico'then
  select coalesce(jsonb_agg(jsonb_build_object('material_id',a.material_id,'sort_order',a.sort_order,'allowed',m.id is not null and m.company_id=c and split_part(m.storage_path,'/',1)=c::text)),'[]')into attachments
   from public.quote_pdf_attachments a left join public.quote_pdf_materials m on m.id=a.material_id where a.quote_id=doc;
 end if;
 if costs and p_tipo not in('fv','sr')then
  select dati into analysis from public.preventivo_analisi_costi where company_id=c and preventivo_analisi_costi.tipo=case when p_tipo='classico'then 'preventivo'else p_tipo end and documento_id=doc and revisione='';
  if p_tipo='computo'then select costi into nativecost from public.computo_preventivo_costi where company_id=c and draft_id=doc;end if;
 end if;
 return jsonb_build_object('parent',parent,'children',allrows,'attachments',attachments,'analysis',analysis,'nativecost',nativecost);
end $$;
revoke all on function public.preventivo_istantanea_copia(uuid,text,uuid,boolean)from public,anon;
grant execute on function public.preventivo_istantanea_copia(uuid,text,uuid,boolean)to authenticated,service_role;

create or replace function public.duplica_preventivo_atomic(
 p_company_id uuid,p_tipo text,p_source_id uuid,p_request_id uuid,p_opzioni jsonb default '{}'
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 t text;child text;src jsonb;d jsonb;snapshot jsonb;r record;newid uuid:=gen_random_uuid();rid uuid;oldid uuid;
 warnings jsonb:='[]';opts jsonb;existing public.preventivo_copy_requests%rowtype;result jsonb;radice uuid;rev integer;num text;
 children text[];maps jsonb:='{}';rowcount integer:=0;copycost boolean;keepclient boolean;revision boolean;copyfiles boolean;
 fk text; resetkeys text[]:=array['id','created_at','updated_at','created_by','updated_by','ultima_modifica_by','deleted_at','deleted_by',
 'quote_number','code','numero','sent_at','viewed_at','signed_at','signed_by_ip','signed_by_name','signature_token','contratto_firmato',
 'refused_at','refused_reason','refused_motivo','variante_id','expires_at','pdf_generated_at','pdf_storage_path','pdf_vendita_url','pdf_tecnico_url','pdf_mobile_url',
 'render_session_id','render_url','emesso_il','firmato_il','annullato_il','annullato_motivo','ordine_id','commessa_id',
 'ai_pdf_run_id','ai_cost_billed_eur','ai_last_predicted_at','ai_predicted_close_date','ai_close_probability_pct','ai_close_factors',
 'approval_status','sconto_richiesto_pct','sconto_autorizzato_pct','parent_quote_id','revision_number','versione_padre_id','versione','version'];
 clientkeys text[]:=array['customer_id','contact_id','opportunity_id','cliente_id','opportunita_id','client_name','client_email','client_phone','client_address','client_fiscal_code','client_vat_number','client_company',
 'cliente_nome','cliente_cognome','cliente_email','cliente_telefono','cantiere_indirizzo','cantiere_citta','cantiere_cap','cantiere_provincia','immobile_tipo','immobile_superficie_mq'];
begin
 if p_request_id is null or p_company_id is null or p_source_id is null or jsonb_typeof(p_opzioni)<>'object' or p_opzioni is null
 or exists(select 1 from jsonb_object_keys(p_opzioni)k where k not in ('comeRevisione','conAnalisiCosti','mantieniCliente','conAllegati'))
 or exists(select 1 from jsonb_each(p_opzioni)e where jsonb_typeof(e.value)<>'boolean')then raise exception 'Invalid copy request' using errcode='22023';end if;
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not public.user_can_access_company(p_company_id)
 or public.utente_sola_lettura(p_company_id) or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_preventivi',p_company_id),false) then
 raise exception 'Copy not permitted' using errcode='42501';end if;
 t:=public.preventivo_tabella_copia(p_tipo);if t is null then raise exception 'Unsupported document type' using errcode='22023';end if;
 copycost:=coalesce((p_opzioni->>'conAnalisiCosti')::boolean,false);
 revision:=coalesce((p_opzioni->>'comeRevisione')::boolean,false);
 keepclient:=coalesce((p_opzioni->>'mantieniCliente')::boolean,p_tipo='classico');
 copyfiles:=coalesce((p_opzioni->>'conAllegati')::boolean,p_tipo='classico');
 opts:=jsonb_build_object('comeRevisione',revision,'conAnalisiCosti',copycost,'mantieniCliente',keepclient,'conAllegati',copyfiles);
 if revision and p_tipo<>'classico'then raise exception 'Revision unsupported for this document type'using errcode='22023';end if;
 if copycost and (not coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',p_company_id),false)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_margins',p_company_id),false))then raise exception 'Private cost copy not permitted'using errcode='42501';end if;
 -- A single nonce is serialized across devices. The source SELECT is under the caller's RLS, on every retry.
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||auth.uid()::text||':'||p_request_id::text,20261201));
 execute format('select to_jsonb(s) from public.%I s where id=$1 and company_id=$2',t)into src using p_source_id,p_company_id;
 if src is null or src->>'deleted_at' is not null then raise exception 'Source not found or not permitted'using errcode='42501';end if;
 select * into existing from public.preventivo_copy_requests where company_id=p_company_id and user_id=auth.uid() and request_id=p_request_id;
 if found then
  if existing.source_type<>p_tipo or existing.source_id<>p_source_id or existing.opzioni<>opts then raise exception 'Request reused with different source or options'using errcode='22023';end if;
  execute format('select to_jsonb(s) from public.%I s where id=$1 and company_id=$2',t)into d using existing.target_id,p_company_id;
  if d is null or d->>'deleted_at' is not null then raise exception 'Copy no longer accessible'using errcode='42501';end if;
  return existing.risultato||'{"riusata":true}'::jsonb;
 end if;
 if copycost and p_tipo not in ('fv','sr')and not public.puo_leggere_analisi_preventivo(p_company_id,case when p_tipo='classico'then 'preventivo'else p_tipo end,p_source_id)then raise exception 'Private cost feature not available'using errcode='42501';end if;
 snapshot:=public.preventivo_istantanea_copia(p_company_id,p_tipo,p_source_id,copycost);src:=snapshot->'parent';
 if revision then
  radice:=coalesce(nullif(src->>'parent_quote_id','')::uuid,p_source_id);
  perform pg_advisory_xact_lock(hashtextextended('preventivo-revision:'||p_company_id::text||':'||radice::text,20261201));
  if p_tipo='classico'then
   rev:=public.preventivo_prossima_revisione(p_company_id,radice);
  end if;
 end if;
 d:=src-resetkeys;
 if not keepclient then
  d:=d-clientkeys-array(select k from jsonb_object_keys(d)k where k~'^(cliente_|client_|cointestatario_|cantiere_|immobile_)');
 end if;
 d:=d||jsonb_build_object('id',newid,'company_id',p_company_id,'created_by',auth.uid(),'created_at',now(),'updated_at',now(),
 'status','bozza','stato','bozza','annullato',false,'origine_preventivo_id',p_source_id);
 if t='quotes'then
  num:=public.generate_quote_number(p_company_id);
  d:=d||jsonb_build_object('quote_number',num,'title',case when revision then src->>'title' else coalesce(nullif(src->>'title',''),'Preventivo')||' (copia)'end,
  'custom_field_values',coalesce(src->'custom_field_values','{}')-'prova_firma');
  if revision then d:=d||jsonb_build_object('parent_quote_id',radice,'revision_number',rev);end if;
 elsif p_tipo='computo'then
  num:=public.generate_quote_number(p_company_id);
  d:=d||jsonb_build_object('revision',1,'payload',(src->'payload')-array['firma','prova_firma','contrattoFirmato','revisioni','piantaOrigine','fontePlanimetria','commessaId','ordineId']
   ||jsonb_build_object('numero',num,'dataDocumento',current_date::text,'revisione','','titolo',coalesce(src->'payload'->>'titolo','Preventivo')||' (copia)'));
  if not keepclient then
   d:=jsonb_set(d,'{payload}',(d->'payload')-array['committente','indirizzo','clienteId','clienteAnagraficaId','clienteEmail','clienteTelefono','clienteCodiceFiscale','clientePartitaIva','clientePec','clienteSdi','cointestatario_nome','cointestatario_cognome','cointestatario_codice_fiscale','cointestatario_email','cointestatario_telefono','cantiere_indirizzo','cantiere_citta','cantiere_cap','cantiere_provincia']);
  end if;
 elsif p_tipo='fv'then
  perform pg_advisory_xact_lock(hashtext('fv_numero_progetto_'||p_company_id::text));
  num:=public.fv_genera_numero_progetto(p_company_id);
  d:=d||jsonb_build_object('numero',num,'versione',1,'versione_padre_id',p_source_id);
 elsif p_tipo='sr'then
  d:=d||jsonb_build_object('code','','versione',1);
 else
  num:=public.genera_codice_progetto(p_company_id,p_tipo);
  d:=d||jsonb_build_object('code',num);
 end if;
 if p_tipo='computo'then
  if not public.preventivo_payload_progressivo_valido(d->'payload')then raise exception 'Historical public cost payload requires explicit migration before copy'using errcode='22023';end if;
  rowcount:=jsonb_array_length(coalesce(d->'payload'->'voci','[]'));
  if jsonb_array_length(coalesce(d->'payload'->'allegati','[]'))>0 then
   if copyfiles then raise exception 'Generic attachment bytes require an explicit storage copy before duplication'using errcode='0A000';end if;
   select coalesce(jsonb_agg(jsonb_build_object('material_id',a->'id','nome',a->>'nome','errore',jsonb_build_object('code','STORAGE_COPY_REQUIRED','message','Allegato non copiato: richiede copia del file nella nuova bozza'))),'[]')into warnings from jsonb_array_elements(d->'payload'->'allegati')a;
   d:=jsonb_set(d,'{payload,allegati}','[]');
  end if;
 end if;
 perform public.preventivo_inserisci_copia(t,d);
 if p_tipo='sr'then select code into num from public.sr_progetti where id=newid;end if;
 if p_tipo='classico'then children:=array['quote_items'];
 elsif p_tipo='computo'then children:='{}';
 elsif p_tipo='fv'then children:=array['fv_componenti_progetto','fv_manodopera_progetto','fv_servizi_progetto','fv_pannelli_layout','fv_calcolo_finanziario'];
 elsif p_tipo='sr'then children:=array['sr_serramenti_progetto','sr_accessori_progetto','sr_manodopera_progetto','sr_servizi_progetto','sr_calcolo_risparmio'];
 else children:=array[replace(t,'_progetti','_computo_voci')];end if;
 foreach child in array children loop
  select maps||coalesce(jsonb_object_agg(j->>'id',gen_random_uuid()::text),'{}')into maps from jsonb_array_elements(snapshot->'children'->child)j;
 end loop;
 foreach child in array children loop
  for r in select value j from jsonb_array_elements(snapshot->'children'->child) loop
   oldid:=(r.j->>'id')::uuid;rid:=(maps->>oldid::text)::uuid;
   d:=(r.j-array['id','created_at','updated_at','parent_item_id'])||jsonb_build_object('id',rid,'company_id',p_company_id,case when p_tipo='classico'then 'quote_id'else 'progetto_id'end,newid);
   if d?'analisi_riga_id'and d->>'analisi_riga_id'is null then d:=d||jsonb_build_object('analisi_riga_id',oldid);end if;
   for fk in select jsonb_object_keys(d) loop
    if fk not in ('id','analisi_riga_id') and right(fk,3)='_id' and maps?(d->>fk)then d:=jsonb_set(d,array[fk],maps->(d->>fk));end if;
   end loop;
   perform public.preventivo_inserisci_copia(child,d);rowcount:=rowcount+1;
  end loop;
  if p_tipo='classico'then
   for r in select (j->>'id')::uuid id,(j->>'parent_item_id')::uuid parent_item_id from jsonb_array_elements(snapshot->'children'->'quote_items')j where j->>'parent_item_id'is not null loop
    update public.quote_items set parent_item_id=(maps->>r.parent_item_id::text)::uuid where id=(maps->>r.id::text)::uuid and quote_id=newid and company_id=p_company_id;
   end loop;
  end if;
 end loop;
 if p_tipo='classico'and copyfiles then
  select coalesce(jsonb_agg(jsonb_build_object('material_id',a->'material_id','nome',null,'errore',jsonb_build_object('code','42501','message','Scheda tecnica non autorizzata per questa copia'))),'[]')into warnings
   from jsonb_array_elements(snapshot->'attachments')a where not coalesce((a->>'allowed')::boolean,false);
  insert into public.quote_pdf_attachments(quote_id,material_id,sort_order)
   select newid,(a->>'material_id')::uuid,(a->>'sort_order')::integer from jsonb_array_elements(snapshot->'attachments')a where(a->>'allowed')::boolean;
 end if;
 if copycost and p_tipo not in ('fv','sr')then
  if snapshot->'analysis'<>'null'::jsonb then
   insert into public.preventivo_analisi_costi(company_id,tipo,documento_id,revisione,versione,dati)
   values(p_company_id,case when p_tipo='classico'then 'preventivo'else p_tipo end,newid,'',1,snapshot->'analysis');
  end if;
  if p_tipo='computo'and snapshot->'nativecost'<>'null'::jsonb then
   insert into public.computo_preventivo_costi(company_id,draft_id,costi)values(p_company_id,newid,snapshot->'nativecost');
  end if;
 end if;
 result:=jsonb_build_object('id',newid,'numero',num,'righe',rowcount,'nonAllegate',warnings,'riusata',false);
 insert into public.preventivo_copy_requests(company_id,user_id,request_id,source_type,source_id,opzioni,target_id,risultato)
 values(p_company_id,auth.uid(),p_request_id,p_tipo,p_source_id,opts,newid,result);
 return result;
end $$;

-- The copy and read/write helpers remain invoker; only the narrow number allocator is definer.
do $$ declare f regprocedure;begin
 for f in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('preventivo_stato_dato_valido','preventivo_progressione_valida','preventivo_provenienza_valida','preventivo_tabella_copia','preventivo_inserisci_copia','duplica_preventivo_atomic')loop
 execute format('revoke all on function %s from public,anon',f);execute format('grant execute on function %s to authenticated,service_role',f);
 end loop;
end $$;

create or replace function public.preventivo_costi_modificabili(c uuid,tipo text,doc uuid)returns boolean
language plpgsql stable security invoker set search_path='' as $$
declare t text;ok boolean;
begin
 if not public.puo_leggere_analisi_preventivo(c,tipo,doc) or public.utente_sola_lettura(c)
 or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_preventivi',c),false)then return false;end if;
 if tipo='computo'then return true;end if;
 t:=public.preventivo_tabella_copia(case when tipo='preventivo'then 'classico'else tipo end);
 if t is null then return false;end if;
 execute format('select exists(select 1 from public.%I s where id=$1 and company_id=$2 and to_jsonb(s)->>%L in (''bozza'',''draft''))',t,case when tipo='preventivo'then 'status'else 'stato'end)into ok using doc,c;
 return ok;
end $$;
drop policy if exists preventivo_analisi_inserimento on public.preventivo_analisi_costi;
create policy preventivo_analisi_inserimento on public.preventivo_analisi_costi for insert to authenticated
 with check(revisione='' and fotografia is null and public.preventivo_costi_modificabili(company_id,tipo,documento_id));
drop policy if exists preventivo_analisi_modifica on public.preventivo_analisi_costi;
create policy preventivo_analisi_modifica on public.preventivo_analisi_costi for update to authenticated
 using(revisione='' and public.preventivo_costi_modificabili(company_id,tipo,documento_id))
 with check(revisione='' and fotografia is null and public.preventivo_costi_modificabili(company_id,tipo,documento_id));

create or replace function public.preventivo_salva_progressione_costi(c uuid,tipo text,doc uuid,righe jsonb)returns void
language plpgsql security invoker set search_path='' as $$
declare m jsonb:='{}';r jsonb;k text;
begin
 for r in select value from jsonb_array_elements(righe)loop
  if r?'progressione_costo'then
   if not public.preventivo_stato_dato_valido(r->'progressione_costo')then raise exception 'Invalid private cost state'using errcode='22023';end if;
   k:=r->>'analisi_riga_id';if k is null or k!~'^[0-9a-fA-F-]{36}$'then raise exception 'Stable row identity required for private cost state'using errcode='22023';end if;
   m:=m||jsonb_build_object(k,r->'progressione_costo');
  end if;
 end loop;
 if m='{}'::jsonb then return;end if;
 if not public.preventivo_costi_modificabili(c,tipo,doc)then raise exception 'Private cost state not permitted'using errcode='42501';end if;
 insert into public.preventivo_analisi_costi(company_id,tipo,documento_id,revisione,versione,dati)
 values(c,tipo,doc,'',1,jsonb_build_object('versione',1,'voci','{}'::jsonb,'fasi','{}'::jsonb,'generali','[]'::jsonb,'alternative','{}'::jsonb,'progressioneCosti',m))
 on conflict on constraint preventivo_analisi_costi_pkey do update set
 dati=jsonb_set(preventivo_analisi_costi.dati,'{progressioneCosti}',coalesce(preventivo_analisi_costi.dati->'progressioneCosti','{}')||m),
 versione=preventivo_analisi_costi.versione+1;
end $$;

-- Keep row and private state writes in each existing save transaction. Absent cost keys are preserved.
do $$ declare d text;begin
 d:=pg_get_functiondef('public.computo_salva_atomico(text,uuid,jsonb,jsonb)'::regprocedure);
 if strpos(d,'preventivo_salva_progressione_costi')=0 then
  if strpos(d,$text$(e - 'id' - 'created_at')$text$)=0 or strpos(d,$text$  return jsonb_build_object('righe'$text$)=0 then raise exception 'Unexpected vertical save contract';end if;
  d:=replace(d,$text$(e - 'id' - 'created_at')$text$,$text$(e - 'id' - 'created_at' - 'progressione_costo')$text$);
  d:=replace(d,$text$  return jsonb_build_object('righe'$text$,$patch$
  perform public.preventivo_salva_progressione_costi(v_azienda,
   case p_prefisso when 'bgn' then 'bagni' when 'rst' then 'ristrutturazione' when 'tet' then 'tetti' when 'clm' then 'climatizzazione' when 'ele' then 'elettrico' when 'idr' then 'termoidraulico' when 'pav' then 'pavimenti' when 'pis' then 'piscine' end,
   p_progetto_id,p_righe);
  return jsonb_build_object('righe'$patch$);
  execute d;
 end if;
 d:=pg_get_functiondef('public.save_quote_items_atomic(uuid,uuid,jsonb)'::regprocedure);
 if strpos(d,'preventivo_salva_progressione_costi')=0 then
  if strpos(d,$text$  RETURN jsonb_build_object('ok'$text$)=0 then raise exception 'Unexpected classic save return';end if;
  d:=replace(d,$text$  RETURN jsonb_build_object('ok'$text$,$patch$
  perform public.preventivo_salva_progressione_costi(p_company_id,'preventivo',p_quote_id,p_items);
  RETURN jsonb_build_object('ok'$patch$);
  execute d;
 end if;
end $$;
revoke all on function public.preventivo_costi_modificabili(uuid,text,uuid),public.preventivo_salva_progressione_costi(uuid,text,uuid,jsonb)from public,anon;
grant execute on function public.preventivo_costi_modificabili(uuid,text,uuid),public.preventivo_salva_progressione_costi(uuid,text,uuid,jsonb)to authenticated,service_role;

-- Native computo public payload + private costs commit together; absent private payload is preserved.
create or replace function public.computo_preventivo_salva_progressivo(
 p_company_id uuid,p_id uuid,p_revision integer,p_payload jsonb,p_total numeric,p_costi jsonb default null
)returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_revision integer;new_revision integer;changed timestamptz;
begin
 if auth.uid()is null or public.utente_bloccato()or public.utente_e_cliente_esterno()or not public.user_can_access_company(p_company_id)
 or public.utente_sola_lettura(p_company_id)or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_preventivi',p_company_id),false)then raise exception 'Save not permitted'using errcode='42501';end if;
 if p_id is null or p_payload is null or jsonb_typeof(p_payload)<>'object'or octet_length(p_payload::text)>6291456
 or (p_costi is not null and(jsonb_typeof(p_costi)<>'object'or octet_length(p_costi::text)>1048576))then raise exception 'Invalid draft payload'using errcode='22023';end if;
 if p_costi is not null and not coalesce(public.has_permission_for_company(auth.uid(),'can_view_costs',p_company_id),false)then raise exception 'Private costs not permitted'using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(p_payload->'voci','[]'))v where (v?'costo'and v->'costo'<>'null'::jsonb and v->>'costo'<>'')or v->'progressione_dati'?'costo'or not public.preventivo_progressione_valida(v->'progressione_dati'))then raise exception 'Private cost metadata in public draft'using errcode='22023';end if;
 perform public.preventivo_valida_collegamenti(coalesce(p_payload->'voci','[]'));
 perform pg_advisory_xact_lock(hashtextextended('computo-save:'||p_company_id::text||':'||p_id::text,20261201));
 select revision into current_revision from public.computo_preventivo_drafts where id=p_id and company_id=p_company_id for update;
 if found then
  if p_revision is distinct from current_revision then raise exception 'Draft revision conflict'using errcode='PT409';end if;
  update public.computo_preventivo_drafts set payload=p_payload,total=p_total,revision=revision+1 where id=p_id and company_id=p_company_id
   returning revision,updated_at into new_revision,changed;
  if not found then raise exception 'Draft update not permitted'using errcode='42501';end if;
 else
  if p_revision is not null and p_revision<>0 then raise exception 'Draft revision conflict'using errcode='PT409';end if;
  insert into public.computo_preventivo_drafts(id,company_id,payload,total,created_by)values(p_id,p_company_id,p_payload,p_total,auth.uid())returning revision,updated_at into new_revision,changed;
 end if;
 if p_costi is not null then
  insert into public.computo_preventivo_costi(company_id,draft_id,costi)values(p_company_id,p_id,p_costi)
   on conflict(company_id,draft_id)do update set costi=excluded.costi;
 end if;
 return jsonb_build_object('id',p_id,'revision',new_revision,'updated_at',changed);
end $$;
revoke all on function public.computo_preventivo_salva_progressivo(uuid,uuid,integer,jsonb,numeric,jsonb)from public,anon;
grant execute on function public.computo_preventivo_salva_progressivo(uuid,uuid,integer,jsonb,numeric,jsonb)to authenticated,service_role;

-- Unknown costs remain NULL in the eight supplier/company lists as well; existing zeros are not reinterpreted.
do $$declare p text;c text;begin
 foreach p in array array['rst','bgn','tet','clm','ele','idr','pav','pis']loop
  foreach c in array array['costo_materiali','costo_manodopera','prezzo_unitario']loop
   if exists(select 1 from information_schema.columns where table_schema='public'and table_name=p||'_listino_voci'and column_name=c)then
    execute format('alter table public.%I alter column %I drop not null,alter column %I drop default',p||'_listino_voci',c,c);
   end if;
  end loop;
 end loop;
end $$;

create or replace function public.preventivo_valida_collegamenti(righe jsonb)returns void
language plpgsql security invoker set search_path='' as $$
declare r jsonb;k text;next_id text;m jsonb:='{}';path text[];
begin
 for r in select value from jsonb_array_elements(righe)loop
  k:=coalesce(r->>'analisi_riga_id',r->>'client_temp_id',r->>'id');
  if k is not null then
   if m?k then raise exception 'Duplicate stable row identity'using errcode='22023';end if;
   m:=m||jsonb_build_object(k,case when r->'progressione_dati'->>'trattamento'='compreso'then r->'progressione_dati'->>'compresoInId'else null end);
  elsif r->'progressione_dati'->>'trattamento'='compreso'then raise exception 'Missing included-row identity'using errcode='22023';end if;
 end loop;
 if exists(
  select 1 from jsonb_array_elements(righe)c join jsonb_array_elements(righe)p
   on coalesce(p->>'analisi_riga_id',p->>'client_temp_id',p->>'id')=c->'progressione_dati'->>'compresoInId'
   where c->'progressione_dati'->>'trattamento'='compreso'and
    (p->'progressione_dati'->>'partecipazione'='esclusa'or(p->'progressione_dati'->>'partecipazione'='alternativa'and not coalesce((p->'progressione_dati'->>'alternativaSelezionata')::boolean,false)))
 )then raise exception 'Included row must reference an included parent'using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(righe)alt(v) where alt.v->'progressione_dati'->>'partecipazione'='alternativa'and coalesce((alt.v->'progressione_dati'->>'alternativaSelezionata')::boolean,false)
  group by alt.v->'progressione_dati'->>'gruppoAlternativa'having count(*)>1)
 then raise exception 'Multiple selected alternatives in one group'using errcode='22023';end if;
 for k in select jsonb_object_keys(m)loop
  next_id:=m->>k;path:=array[k];
  while next_id is not null loop
   if next_id=any(path)or not(m?next_id)then raise exception 'Invalid included-row reference or cycle'using errcode='22023';end if;
   path:=array_append(path,next_id);next_id:=m->>next_id;
  end loop;
 end loop;
end $$;
revoke all on function public.preventivo_valida_collegamenti(jsonb)from public,anon;
grant execute on function public.preventivo_valida_collegamenti(jsonb)to authenticated,service_role;
do $$declare d text;begin
 d:=pg_get_functiondef('public.computo_salva_atomico(text,uuid,jsonb,jsonb)'::regprocedure);
 d:=replace(d,'  -- Fuori le righe di prima.','  perform public.preventivo_valida_collegamenti(p_righe);'||E'\n  -- Fuori le righe di prima.');execute d;
 d:=pg_get_functiondef('public.save_quote_items_atomic(uuid,uuid,jsonb)'::regprocedure);
 d:=replace(d,'  DELETE FROM public.quote_items WHERE quote_id = p_quote_id;','  perform public.preventivo_valida_collegamenti(p_items);'||E'\n  DELETE FROM public.quote_items WHERE quote_id = p_quote_id;');execute d;
end $$;

-- Table-level privacy boundary also covers direct PostgREST INSERT/UPDATE, not only the new save RPC.
-- NOT VALID does not reinterpret or rewrite historical payloads; every new/updated row is checked.
create or replace function public.preventivo_payload_progressivo_valido(j jsonb)returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare v jsonb;
begin
 if jsonb_typeof(j)<>'object'or jsonb_typeof(j->'voci')<>'array'then return false;end if;
 for v in select value from jsonb_array_elements(j->'voci')loop
  if (v?'costo'and v->'costo'<>'null'::jsonb and v->>'costo'<>'')or v->'progressione_dati'?'costo'
   or not public.preventivo_progressione_valida(v->'progressione_dati')or not public.preventivo_provenienza_valida(v->'provenienza_prezzo')then return false;end if;
 end loop;
 return true;
end $$;
revoke all on function public.preventivo_payload_progressivo_valido(jsonb)from public,anon;
grant execute on function public.preventivo_payload_progressivo_valido(jsonb)to authenticated,service_role;
alter table public.computo_preventivo_drafts add constraint computo_payload_progressivo_pubblico
 check(public.preventivo_payload_progressivo_valido(payload))not valid;

-- Supplier offers are private evidence on the cost state, never on a public progression DTO.
create or replace function public.preventivo_stato_costo_valido(j jsonb)returns boolean
language plpgsql immutable security invoker set search_path='' as $$
begin
 if not public.preventivo_stato_dato_valido(j-array['offertaId','offertaRigaId'])then return false;end if;
 if (j?'offertaId')is distinct from(j?'offertaRigaId')then return false;end if;
 if j?'offertaId'then
  return jsonb_typeof(j->'offertaId')='string'and jsonb_typeof(j->'offertaRigaId')='string'
   and j->>'offertaId'~'^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
   and j->>'offertaRigaId'~'^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$';
 end if;
 return true;
end $$;
create or replace function public.preventivo_offerta_costo_accessibile(c uuid,j jsonb)returns boolean
language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.preventivo_stato_costo_valido(j)then return false;end if;
 if not(j?'offertaId')then return true;end if;
 return exists(select 1 from public.supplier_rfq_quotes q
  join public.supplier_rfq_suppliers s on s.id=q.rfq_supplier_id and s.company_id=c
  join public.supplier_rfq_items i on i.id=q.rfq_item_id and i.company_id=c and i.rfq_id=s.rfq_id
  join public.supplier_rfqs f on f.id=s.rfq_id and f.company_id=c
  where q.id=(j->>'offertaRigaId')::uuid and q.company_id=c and f.id=(j->>'offertaId')::uuid
   and s.status='risposta'and q.disponibile and q.prezzo_unitario is not null and q.prezzo_unitario>=0
   and(not(j?'fornitoreId')or j->>'fornitoreId'=s.supplier_id::text));
end $$;
create or replace function public.preventivo_costi_verifica_offerte()returns trigger
language plpgsql security invoker set search_path='' as $$
declare states jsonb;entry jsonb;state jsonb;
begin
 if tg_table_name='preventivo_analisi_costi'then states:=coalesce(new.dati->'progressioneCosti','{}');else states:=new.costi;end if;
 if jsonb_typeof(states)<>'object'then raise exception 'Invalid private cost map'using errcode='22023';end if;
 for entry in select value from jsonb_each(states)loop
  if tg_table_name='computo_preventivo_costi'then
   if jsonb_typeof(entry)='string'then continue;end if;
   if jsonb_typeof(entry)<>'object'or not(entry?'stato'and entry?'valore')or jsonb_typeof(entry->'valore')<>'string'
    or exists(select 1 from jsonb_object_keys(entry)k where k not in('stato','valore'))then raise exception 'Invalid native private cost entry'using errcode='22023';end if;
   state:=entry->'stato';
  else state:=entry;end if;
  if not public.preventivo_stato_costo_valido(state)then raise exception 'Invalid private cost state'using errcode='22023';end if;
  if not public.preventivo_offerta_costo_accessibile(new.company_id,state)then raise exception 'Supplier offer not visible or not associated with this company and request'using errcode='42501';end if;
 end loop;
 return new;
end $$;
create trigger preventivo_costi_offerte_guard before insert or update on public.preventivo_analisi_costi for each row execute function public.preventivo_costi_verifica_offerte();
create trigger computo_costi_offerte_guard before insert or update on public.computo_preventivo_costi for each row execute function public.preventivo_costi_verifica_offerte();
-- The save sidecar accepts the extended private shape; the public validator remains deliberately unchanged.
do $$declare d text;begin
 d:=pg_get_functiondef('public.preventivo_salva_progressione_costi(uuid,text,uuid,jsonb)'::regprocedure);
 d:=replace(d,'public.preventivo_stato_dato_valido(r->''progressione_costo'')','public.preventivo_stato_costo_valido(r->''progressione_costo'')');execute d;
end $$;
revoke all on function public.preventivo_stato_costo_valido(jsonb),public.preventivo_offerta_costo_accessibile(uuid,jsonb),public.preventivo_costi_verifica_offerte()from public,anon;
grant execute on function public.preventivo_stato_costo_valido(jsonb),public.preventivo_offerta_costo_accessibile(uuid,jsonb)to authenticated,service_role;
revoke all on function public.preventivo_costi_verifica_offerte()from authenticated;
