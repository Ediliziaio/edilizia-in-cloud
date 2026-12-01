-- Generated with supabase migration new, then moved after the latest unapplied
-- main migration: helpers/views referenced below were introduced in 2029 versions.
-- No source data backfill in this migration. Owner-only batches follow separately.
set local lock_timeout='2s';
do $preflight$
declare table_name text;signature text;
begin
 if current_setting('server_version_num')::integer<150000 then raise exception 'Search requires PostgreSQL15+ security-invoker views';end if;
 if current_setting('server_encoding')<>'UTF8' then raise exception 'Search requires UTF8 normalization';end if;
 foreach table_name in array array['fatture_ricevute','documenti_fiscali','invoices','invoice_lines','fattura_allegati','document_analysis_results','fattura_ddt','ddt_ricezione','ddt_righe','purchase_orders','purchase_order_items','fattura_ricevuta_ordini','rate_fornitori','documenti_fiscali_elenco_operativo'] loop
  if to_regclass('public.'||table_name)is null then raise exception 'Missing search prerequisite: %',table_name;end if;
 end loop;
 foreach signature in array array['public.fatture_ricevute_saldi(uuid,integer)','public.user_can_access_company(uuid)','public.user_can_read_accountant_company(uuid)','public.e_super_admin_dentro(uuid)','public.has_permission_for_company(uuid,text,uuid)','public.utente_bloccato()','public.utente_e_cliente_esterno()','public.e_nota_credito_ricevuta(text)','public.e_autofattura_ricevuta(text)']loop
  if to_regprocedure(signature)is null then raise exception 'Missing search helper: %',signature;end if;
 end loop;
 if not coalesce((select reloptions@>array['security_invoker=true']from pg_class where oid='public.documenti_fiscali_elenco_operativo'::regclass),false)then raise exception 'Authoritative emitted view must preserve caller RLS';end if;
end $preflight$;

-- Unicode mark ranges generated from ECMAScript Unicode 17.0; cross-runtime fixtures verify parity.
-- Production migration projection; source documents remain authoritative.
-- Source schema audited at a7fba5d1d. Search is informational and transactional.
create schema if not exists search_private;
revoke all on schema search_private from public, anon;
grant usage on schema search_private to authenticated;

create or replace function search_private.tokens(value text) returns text[]
language plpgsql immutable strict set search_path='' as $$
declare t text; p text[]; part text; d text[]; u text; factor numeric; val numeric; answer text[]='{}'; dimension text; n text;
begin
 t:=regexp_replace(value,'([0-9]+/[0-9]+)[[:space:]]*["″]','\1in','g');
 t:=lower(regexp_replace(normalize(t,NFKD),'[̀-ͯ҃-҉֑-ֽֿׁ-ׂׄ-ׇׅؐ-ًؚ-ٰٟۖ-ۜ۟-ۤۧ-۪ۨ-ܑۭܰ-݊ަ-ް߫-߽߳ࠖ-࠙ࠛ-ࠣࠥ-ࠧࠩ-࡙࠭-࡛ࢗ-࢟࣊-ࣣ࣡-ःऺ-़ा-ॏ॑-ॗॢ-ॣঁ-ঃ়া-ৄে-ৈো-্ৗৢ-ৣ৾ਁ-ਃ਼ਾ-ੂੇ-ੈੋ-੍ੑੰ-ੱੵઁ-ઃ઼ા-ૅે-ૉો-્ૢ-ૣૺ-૿ଁ-ଃ଼ା-ୄେ-ୈୋ-୍୕-ୗୢ-ୣஂா-ூெ-ைொ-்ௗఀ-ఄ఼ా-ౄె-ైొ-్ౕ-ౖౢ-ౣಁ-ಃ಼ಾ-ೄೆ-ೈೊ-್ೕ-ೖೢ-ೣೳഀ-ഃ഻-഼ാ-ൄെ-ൈൊ-്ൗൢ-ൣඁ-ඃ්ා-ුූෘ-ෟෲ-ෳัิ-ฺ็-๎ັິ-ຼ່-໎༘-༹༙༵༷༾-༿ཱ-྄྆-྇ྍ-ྗྙ-ྼ࿆ါ-ှၖ-ၙၞ-ၠၢ-ၤၧ-ၭၱ-ၴႂ-ႍႏႚ-ႝ፝-፟ᜒ-᜕ᜲ-᜴ᝒ-ᝓᝲ-ᝳ឴-៓៝᠋-᠍᠏ᢅ-ᢆᢩᤠ-ᤫᤰ-᤻ᨗ-ᨛᩕ-ᩞ᩠-᩿᩼᪰-᫝᫠-᫫ᬀ-ᬄ᬴-᭄᭫-᭳ᮀ-ᮂᮡ-ᮭ᯦-᯳ᰤ-᰷᳐-᳔᳒-᳨᳭᳴᳷-᳹᷀-᷿⃐-⃰⳯-⵿⳱ⷠ-〪ⷿ-゙〯-゚꙯-꙲ꙴ-꙽ꚞ-ꚟ꛰-꛱ꠂ꠆ꠋꠣ-ꠧ꠬ꢀ-ꢁꢴ-ꣅ꣠-꣱ꣿꤦ-꤭ꥇ-꥓ꦀ-ꦃ꦳-꧀ꧥꨩ-ꨶꩃꩌ-ꩍꩻ-ꩽꪰꪲ-ꪴꪷ-ꪸꪾ-꪿꫁ꫫ-ꫯꫵ-꫶ꯣ-ꯪ꯬-꯭ﬞ︀-️︠-𐇽𐋠︯𐍶-𐍺𐨁-𐨃𐨅-𐨆𐨌-𐨏𐨸-𐨿𐨺𐫥-𐫦𐴤-𐴧𐵩-𐵭𐺫-𐺬𐻺-𐻿𐽆-𐽐𐾂-𐾅𑀀-𑀂𑀸-𑁆𑁰𑁳-𑁴𑁿-𑂂𑂰-𑂺𑃂𑄀-𑄂𑄧-𑄴𑅅-𑅆𑅳𑆀-𑆂𑆳-𑇀𑇉-𑇌𑇎-𑇏𑈬-𑈷𑈾𑉁𑋟-𑋪𑌀-𑌃𑌻-𑌼𑌾-𑍄𑍇-𑍈𑍋-𑍍𑍗𑍢-𑍣𑍦-𑍬𑍰-𑍴𑎸-𑏀𑏅𑏅𑎸-𑏊𑏌-𑏐𑏒𑏡-𑏢𑐵-𑑆𑑞𑒰-𑓃𑖯-𑖵𑖸-𑗀𑗜-𑗝𑘰-𑙀𑚫-𑚷𑜝-𑜫𑠬-𑠺𑤰-𑤵𑤷-𑤸𑤻-𑤾𑥀𑥂-𑥃𑧑-𑧗𑧚-𑧠𑧤𑨁-𑨊𑨳-𑨹𑨻-𑨾𑩇𑩑-𑩛𑪊-𑪙𑭠-𑭧𑰯-𑰶𑰸-𑰿𑲒-𑲧𑲩-𑲶𑴱-𑴶𑴺𑴼-𑴽𑴿-𑵅𑵇𑶊-𑶎𑶐-𑶑𑶓-𑶗𑻳-𑻶𑼀-𑼁𑼃𑼴-𑼺𑼾-𑽂𑽚𓑀𓑇-𓑕𖄞-𖫰𖄯-𖫴𖬰-𖬶𖽏𖽑-𖾇𖾏-𖾒𖿤𖿰-𖿱𛲝-𛲞𜼀-𜼭𜼰-𜽆𝅥-𝅩𝅭-𝅲𝅻-𝆂𝆅-𝆋𝆪-𝆭𝉂-𝉄𝨀-𝨶𝨻-𝩬𝩵𝪄𝪛-𝪟𝪡-𝪯𞀀-𞀆𞀈-𞀘𞀛-𞀡𞀣-𞀤𞀦-𞀪𞂏𞄰-𞄶𞊮𞋬-𞋯𞓬-𞓯𞗮-𞗯𞛣𞛦𞛮-𞛯𞛵𞣐-𞣖𞥄-𞥊󠄀-󠇯​-‍﻿]','','g'));
 t:=replace(replace(t,'×','x'),'*','x');
 t:=regexp_replace(t,'([0-9])[[:space:]]+per[[:space:]]+([0-9])','\1x\2','g');
 t:=regexp_replace(t,'([0-9])[[:space:]]*x[[:space:]]*([0-9])','\1x\2','g');
 t:=regexp_replace(t,'([0-9])[[:space:]]*x[[:space:]]*([0-9])','\1x\2','g');
 for p in select regexp_matches(t,'[0-9]{1,3}(?:\.[0-9]{3})+,[0-9]+|[0-9]+(?:[.,][0-9]+)?(?:x[0-9]+(?:[.,][0-9]+)?){1,2}(?:[[:space:]]*(?:mm|cm|m)\y)?(?![[:alnum:]])|[0-9]+(?:[.,][0-9]+)?[[:space:]]*(?:mm2|m2|m3|kwh|kw|mm|cm|kg|litri|litro|g|l|m)\y|ø[[:space:]]*[0-9]+(?:[.,][0-9]+)?(?:[[:space:]]*(?:mm|cm|m)\y)?(?![[:alnum:]])|[0-9]+[.,][0-9]+[[:alpha:]][[:alnum:]]*|[0-9]+[.,][0-9]+(?![[:alnum:]])|[[:alnum:]]+(?:[-./_][[:alnum:]]+)*','g') loop
  part:=p[1];
  d:=regexp_match(part,'^([0-9]+(?:[.,][0-9]+)?(?:x[0-9]+(?:[.,][0-9]+)?){1,2})(?:[[:space:]]*(mm|cm|m))?$');
  if d is not null then
   factor:=case d[2] when 'cm' then 10 when 'm' then 1000 else 1 end;
   dimension:='';
   foreach n in array string_to_array(d[1],'x') loop
    val:=replace(n,',','.')::numeric*factor;
    dimension:=dimension||case when dimension='' then '' else 'x' end||trim_scale(val)::text;
   end loop;
   part:=dimension||case when d[2] is null then '' else 'mm' end;
  else
   d:=regexp_match(part,'^([0-9]+(?:[.,][0-9]+)?)[[:space:]]*(mm2|m2|m3|kwh|kw|mm|cm|kg|litri|litro|g|l|m)$');
   if d is not null then
    u:=d[2]; factor:=case when u in ('m','kg','m3') then 1000 when u='cm' then 10 else 1 end;
    u:=case when u in ('mm','cm','m') then 'mm' when u in ('kg','g') then 'g' when u in ('m3','l','litro','litri') then 'l' else u end;
    part:=trim_scale(replace(d[1],',','.')::numeric*factor)::text||u;
   else
    d:=regexp_match(part,'^ø[[:space:]]*([0-9]+(?:[.,][0-9]+)?)(?:[[:space:]]*(mm|cm|m))?$');
    if d is not null then
     factor:=case d[2] when 'cm' then 10 when 'm' then 1000 else 1 end;
     part:='ø'||trim_scale(replace(d[1],',','.')::numeric*factor)::text||case when d[2] is null then '' else 'mm' end;
    else part:=case part when 'tubi' then 'tubo' when 'zincati' then 'zincato' when 'zincata' then 'zincato' when 'zincate' then 'zincato' when 'cartongessi' then 'cartongesso' else regexp_replace(part,'^ø[[:space:]]*','ø') end;
    end if;
   end if;
  end if;
  if part ~ '^[0-9]{1,3}(\.[0-9]{3})+,[0-9]+$' then part:=trim_scale(replace(replace(part,'.',''),',','.')::numeric)::text;
  elsif part ~ '^[0-9]+,[0-9]+$' then part:=replace(part,',','.'); end if;
  answer:=array_append(answer,part);
 end loop;
 return answer;
end $$;

-- Only scalar text VALUES from known structured fields, never JSON property names.
create or replace function search_private.text_values(value jsonb) returns text[]
language plpgsql immutable set search_path='' as $$
declare child jsonb; answer text[]='{}';
begin
 if jsonb_typeof(value) in ('string','number') then return array[value#>>'{}'];
 elsif jsonb_typeof(value)='array' then for child in select * from jsonb_array_elements(value) loop answer:=answer||search_private.text_values(child);end loop;
 elsif jsonb_typeof(value)='object' then for child in select v from jsonb_each(value) e(k,v) order by k loop answer:=answer||search_private.text_values(child);end loop;
 end if;
 return answer;
end $$;

create or replace function search_private.number(value text) returns numeric
language plpgsql immutable set search_path='' as $$
begin
 if value is null or length(value)>40 or value !~ '^-?[0-9]+([.,][0-9]+)?$' then return null; end if;
 return replace(value,',','.')::numeric;
exception when numeric_value_out_of_range then return null;
end $$;

create or replace function search_private.safe_uuid(value text) returns uuid
language plpgsql immutable set search_path='' as $$
begin
 if value~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return value::uuid;end if;return null;
end $$;

create or replace function search_private.extra_visible(src text,doc uuid,company uuid,key text) returns boolean
language plpgsql stable security invoker set search_path='' as $$
declare a uuid:=search_private.safe_uuid(split_part(key,':',2));b uuid:=search_private.safe_uuid(split_part(key,':',3));
begin
 if key!~'^(attachment:|attachment_ocr:|related_ddt:|related_oda:|related_native_ddt:)' then return true;end if;
 -- A direct SQL caller must not infer relationships for an unreadable parent.
 if not((src='ricevute' and exists(select 1 from public.fatture_ricevute f where f.id=doc and f.company_id=company)) or
 (src='native' and exists(select 1 from public.documenti_fiscali f where f.id=doc and f.company_id=company and f.deleted_at is null)) or
 (src='importate' and exists(select 1 from public.invoices f where f.id=doc and f.company_id=company and f.deleted_at is null)))then return false;end if;
 if key like 'attachment:%' then
  return exists(select 1 from public.fattura_allegati f where f.id=a and f.company_id=company and
   ((src='ricevute' and f.fattura_ricevuta_id=doc)or(src='native' and f.documento_fiscale_id=doc)or(src='importate' and f.invoice_id=doc)));
 elsif key like 'attachment_ocr:%' then
  return exists(select 1 from public.fattura_allegati f join public.document_analysis_results r on r.company_id=f.company_id and r.storage_bucket='fatture-allegati' and r.storage_path=f.storage_path
   where f.id=a and r.id=b and r.status='success' and f.company_id=company and
    ((src='ricevute' and f.fattura_ricevuta_id=doc)or(src='native' and f.documento_fiscale_id=doc)or(src='importate' and f.invoice_id=doc))
    and not exists(select 1 from public.document_analysis_results newer where newer.company_id=r.company_id and newer.storage_bucket=r.storage_bucket and newer.storage_path=r.storage_path and(newer.updated_at,newer.id)>(r.updated_at,r.id)));
 elsif key like 'related_ddt:%' then
  return src='ricevute' and exists(select 1 from public.fattura_ddt l join public.ddt_ricezione d on d.id=l.ddt_ricezione_id and d.company_id=l.company_id join public.ddt_righe r on r.ddt_ricezione_id=d.id and r.company_id=d.company_id
   where l.ddt_ricezione_id=a and l.company_id=company and l.fattura_ricevuta_id=doc and r.id=b);
 elsif key like 'related_oda:%' then
  return src='ricevute' and exists(select 1 from public.purchase_orders p join public.purchase_order_items i on i.purchase_order_id=p.id and i.company_id=p.company_id
   where p.id=a and i.id=b and p.company_id=company and(
    exists(select 1 from public.fatture_ricevute f where f.id=doc and f.company_id=company and f.purchase_order_id=p.id)or
    exists(select 1 from public.fattura_ricevuta_ordini l where l.fattura_id=doc and l.company_id=company and l.purchase_order_id=p.id)));
 elsif key like 'related_native_ddt:%' then
  return src='native' and exists(select 1 from public.documenti_fiscali d where d.id=a and d.company_id=company and d.tipo='ddt' and d.ddt_fattura_id=doc and d.deleted_at is null);
 end if;
 return false;
end $$;

create or replace function search_private.match_origin(src text,doc uuid,company uuid,key text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare a uuid:=search_private.safe_uuid(split_part(key,':',2));b uuid:=search_private.safe_uuid(split_part(key,':',3));result jsonb;name text;line_no integer;
begin
 if not search_private.extra_visible(src,doc,company,key) then return null;end if;
 if key like 'attachment:%' or key like 'attachment_ocr:%' then
  select f.file_name into name from public.fattura_allegati f where f.id=a and f.company_id=company;
  result:=jsonb_build_object('kind','allegato','id',a,'attachmentId',a,'parentDocumentId',doc,'parentSource',src,'label',name,'url',case src when'ricevute'then'/azienda/documenti/fatture-ricevute?fattura='||doc::text when'native'then'/azienda/documenti/'||doc::text||'/dettaglio'else'/azienda/documenti/importata/'||doc::text end,'relation','esplicita','content',case when key like 'attachment_ocr:%' then 'ocr' else 'metadata' end);
  if key like 'attachment_ocr:%'then result:=result||jsonb_build_object('analysisId',b,'analysisUpdatedAt',(select r.updated_at from public.document_analysis_results r where r.id=b));end if;
  return result;
 elsif key like 'related_ddt:%' then
  select d.numero_ddt,r.posizione into name,line_no from public.fattura_ddt l join public.ddt_ricezione d on d.id=l.ddt_ricezione_id and d.company_id=l.company_id join public.ddt_righe r on r.ddt_ricezione_id=d.id and r.company_id=d.company_id where d.id=a and r.id=b;
  return jsonb_build_object('kind','ddt','id',a,'label',name,'line',case when line_no>0 then line_no end,'url','/azienda/ddt/'||a::text,'relation','esplicita','content','riga');
 elsif key like 'related_oda:%' then
  select p.oda_number,case when i.sort_order between 0 and 2147483646 then i.sort_order+1 end into name,line_no from public.purchase_orders p join public.purchase_order_items i on i.purchase_order_id=p.id and i.company_id=p.company_id where p.id=a and i.id=b;
  return jsonb_build_object('kind','ordine','id',a,'label',name,'line',line_no,'url','/azienda/ordini-acquisto/'||a::text,'relation','esplicita','content','riga');
 elsif key like 'related_native_ddt:%' then
  select d.numero into name from public.documenti_fiscali d where d.id=a;
  return jsonb_build_object('kind','ddt','id',a,'label',name,'url','/azienda/documenti/'||a::text||'/dettaglio','relation','esplicita','content','riga');
 end if;
 return null;
end $$;

create or replace function search_private.unit_rank(scope text,line integer) returns integer
language sql immutable set search_path='' as $$select case scope when 'related' then 40 when 'attachment' then 50 else case when line is not null then 100 else 60 end end$$;

-- Index stores only derived lexical data. Prices/states are read from sources.
create table if not exists search_private.invoice_units (
 source text not null check(source in ('ricevute','native','importate')),
 document_id uuid not null,
 company_id uuid not null,
 unit_key text not null,
 field text not null,
 scope text not null default 'original' check(scope in ('original','attachment','related')),
 line integer,
 original text not null,
 document_date date,
 parsed_line jsonb,
 tokens text[] not null,
 normalization_version integer not null default 1,
 primary key(source,document_id,unit_key)
);
create index if not exists invoice_documents_by_date on search_private.invoice_units(company_id,document_date desc,document_id,source) where unit_key='document';
create index if not exists invoice_units_company on search_private.invoice_units(company_id,source,document_id);
-- The former GIN token-array index cannot push through source RLS.
-- Exact-token postings below provide an indexable equality without LEAKPROOF hacks.
drop index if exists search_private.invoice_units_tokens;
alter table search_private.invoice_units enable row level security;
-- EXISTS performs the ORIGINAL row's RLS check, including changes in role/permissions.
drop policy if exists source_visibility on search_private.invoice_units;
create policy source_visibility on search_private.invoice_units for select to authenticated using ((
 (source='ricevute' and exists(select 1 from public.fatture_ricevute f where f.id=document_id and f.company_id=invoice_units.company_id)) or
 (source='native' and exists(select 1 from public.documenti_fiscali f where f.id=document_id and f.company_id=invoice_units.company_id and f.deleted_at is null)) or
 (source='importate' and exists(select 1 from public.invoices f where f.id=document_id and f.company_id=invoice_units.company_id and f.deleted_at is null)
  and (unit_key not like 'import-line:%' or exists(select 1 from public.invoice_lines l where l.id=case when unit_key like 'import-line:%' then split_part(unit_key,':',2)::uuid else null end and l.invoice_id=document_id)))) and search_private.extra_visible(source,document_id,company_id,unit_key)
);
grant select on search_private.invoice_units to authenticated;

-- Bounded derived unit; originals remain untouched. Extremely long fields are
-- explicitly marked partial instead of risking a GIN tuple or memory failure.
-- Minimal inverted lexical index. TEXT equality can use the B-tree BEFORE RLS
-- checks; both the posting and full unit still recheck original source policies.
create table if not exists search_private.invoice_postings(
 company_id uuid not null,token text not null,source text not null,document_id uuid not null,unit_key text not null,token_count integer not null,has_line boolean not null,rank_base integer not null,
 primary key(company_id,token,source,document_id,unit_key),
 foreign key(source,document_id,unit_key) references search_private.invoice_units(source,document_id,unit_key) on delete cascade on update cascade
);
create index if not exists invoice_postings_exact on search_private.invoice_postings(company_id,token,token_count,rank_base);
create index if not exists invoice_postings_unit on search_private.invoice_postings(source,document_id,unit_key);
alter table search_private.invoice_postings enable row level security;
drop policy if exists source_visibility on search_private.invoice_postings;
create policy source_visibility on search_private.invoice_postings for select to authenticated using ((
 (source='ricevute' and exists(select 1 from public.fatture_ricevute f where f.id=document_id and f.company_id=invoice_postings.company_id)) or
 (source='native' and exists(select 1 from public.documenti_fiscali f where f.id=document_id and f.company_id=invoice_postings.company_id and f.deleted_at is null)) or
 (source='importate' and exists(select 1 from public.invoices f where f.id=document_id and f.company_id=invoice_postings.company_id and f.deleted_at is null)
  and (unit_key not like 'import-line:%' or exists(select 1 from public.invoice_lines l where l.id=case when unit_key like 'import-line:%' then split_part(unit_key,':',2)::uuid else null end and l.invoice_id=document_id)))) and search_private.extra_visible(source,document_id,company_id,unit_key)
);
grant select on search_private.invoice_postings to authenticated;
create or replace function search_private.postings_changed() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then delete from search_private.invoice_postings where source=old.source and document_id=old.document_id and unit_key=old.unit_key;end if;
 insert into search_private.invoice_postings(company_id,token,source,document_id,unit_key,token_count,has_line,rank_base)
 select new.company_id,t,new.source,new.document_id,new.unit_key,cardinality(new.tokens),new.line is not null and new.scope='original',search_private.unit_rank(new.scope,new.line) from (select distinct unnest(new.tokens) t) unique_tokens;
 return new;
end $$;
drop trigger if exists invoice_postings_changed on search_private.invoice_units;
create trigger invoice_postings_changed after insert or update of tokens,scope,line on search_private.invoice_units for each row execute function search_private.postings_changed();

-- Deterministic candidate heuristic, not a relevance score: a technical/code
-- token first, then the longest token. All terms are still checked on the unit.
create or replace function search_private.candidate_token(terms text[],phrases text[]) returns text
language sql immutable set search_path='' as $$
 select t from unnest(terms||string_to_array(array_to_string(phrases,' '),' ')) t
 where t<>'' order by (t~'[0-9]') desc,length(t) desc,t limit 1
$$;
grant execute on function search_private.candidate_token(text[],text[]) to authenticated;

create or replace function search_private.add_unit(src text,doc uuid,company uuid,key text,field_name text,line_number integer,content text)
returns void language plpgsql set search_path='' as $$
declare all_tokens text[]; accepted text[];
begin
 if nullif(btrim(content),'') is null then return;end if;
 all_tokens:=search_private.tokens(left(content,50000));
 select coalesce(array_agg(t),'{}') into accepted from unnest(all_tokens) t where length(t)<=400;
 insert into search_private.invoice_units(source,document_id,company_id,unit_key,field,line,original,tokens)
 values(src,doc,company,key,field_name,line_number,left(content,50000),accepted);
 if length(content)>50000 or cardinality(accepted)<cardinality(all_tokens) then
  insert into search_private.invoice_units(source,document_id,company_id,unit_key,field,original,tokens)
  values(src,doc,company,'coverage:text:'||key,'copertura_dati','Campo indicizzato parzialmente: testo o token oltre il limite','{}');
 end if;
end $$;

create table if not exists search_private.index_errors(
 source text not null,document_id uuid not null,company_id uuid,error_code text not null,
 failed_at timestamptz not null default now(),normalization_version integer not null default 1,
 primary key(source,document_id)
);
alter table search_private.index_errors enable row level security;
-- Owner-only operational diagnostics; never store error messages or document content.
revoke all on search_private.index_errors from public,anon,authenticated;

create or replace function search_private.add_extra(src text,doc uuid,company uuid,key text,field_name text,line_number integer,content text,unit_scope text)
returns void language plpgsql set search_path='' as $$
begin
 perform search_private.add_unit(src,doc,company,key,field_name,line_number,content);
 update search_private.invoice_units set scope=unit_scope where source=src and document_id=doc and unit_key=key;
end $$;

-- Monotonic, owner-only version watermark. Deleting a newer analysis never
-- resurrects an older success for the same file path. No document text retained.
create table if not exists search_private.analysis_heads(
 company_id uuid not null,storage_bucket text not null,storage_path text not null,
 analysis_id uuid not null,observed_at timestamptz not null,
 primary key(company_id,storage_bucket,storage_path)
);
alter table search_private.analysis_heads enable row level security;
revoke all on search_private.analysis_heads from public,anon,authenticated;
create or replace function search_private.observe_analysis(row_data jsonb)returns void
language plpgsql security definer set search_path=''as $$
begin
 if row_data is null or row_data->>'storage_bucket'<>'fatture-allegati'or row_data->>'storage_path'is null then return;end if;
 if exists(select 1 from search_private.analysis_heads h where h.company_id=(row_data->>'company_id')::uuid and h.storage_bucket=row_data->>'storage_bucket'and h.storage_path=row_data->>'storage_path'and(h.observed_at,h.analysis_id)>=((row_data->>'updated_at')::timestamptz,(row_data->>'id')::uuid))then return;end if;
 insert into search_private.analysis_heads(company_id,storage_bucket,storage_path,analysis_id,observed_at)
 values((row_data->>'company_id')::uuid,row_data->>'storage_bucket',row_data->>'storage_path',(row_data->>'id')::uuid,(row_data->>'updated_at')::timestamptz)
 on conflict(company_id,storage_bucket,storage_path)do update set analysis_id=excluded.analysis_id,observed_at=excluded.observed_at
 where(excluded.observed_at,excluded.analysis_id)>(analysis_heads.observed_at,analysis_heads.analysis_id);
end $$;

create or replace function search_private.index_extras(src text,doc uuid,company uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a record;r record;line_json jsonb;ord bigint;key text;
begin
 for a in select f.* from public.fattura_allegati f where f.company_id=company and((src='ricevute' and f.fattura_ricevuta_id=doc)or(src='native' and f.documento_fiscale_id=doc)or(src='importate' and f.invoice_id=doc)) loop
  perform search_private.add_extra(src,doc,company,'attachment:'||a.id,'allegato_nome',null,concat_ws(' · ',a.file_name,a.descrizione),'attachment');
  -- Latest analysis wins even if pending/failed; never silently resurrect an older success.
  for r in select d.* from public.document_analysis_results d where d.company_id=company and d.storage_bucket='fatture-allegati' and d.storage_path=a.storage_path order by d.updated_at desc,d.id desc limit 1 loop
   perform search_private.observe_analysis(to_jsonb(r));
   if r.status='success'and nullif(btrim(r.raw_text),'')is not null and exists(select 1 from search_private.analysis_heads h where h.company_id=r.company_id and h.storage_bucket=r.storage_bucket and h.storage_path=r.storage_path and h.analysis_id=r.id and h.observed_at=r.updated_at)then
    perform search_private.add_extra(src,doc,company,'attachment_ocr:'||a.id||':'||r.id,'allegato_ocr',null,r.raw_text,'attachment');
   else
    perform search_private.add_unit(src,doc,company,'coverage:analysis:'||a.id,'copertura_dati',null,'Allegato senza testo acquisito utilizzabile');
   end if;
  end loop;
 end loop;
 if src='ricevute' then
  for r in select distinct d.id ddt_id,d.numero_ddt,i.id row_id,i.posizione,i.codice_articolo,i.descrizione,i.unita_misura,i.note,i.testo_grezzo
   from public.fattura_ddt l join public.ddt_ricezione d on d.id=l.ddt_ricezione_id and d.company_id=l.company_id join public.ddt_righe i on i.ddt_ricezione_id=d.id and i.company_id=d.company_id
   where l.fattura_ricevuta_id=doc and l.company_id=company loop
   perform search_private.add_extra(src,doc,company,'related_ddt:'||r.ddt_id||':'||r.row_id,'ddt_collegato',case when r.posizione>0 then r.posizione end,
    concat_ws(' · ',r.numero_ddt,r.codice_articolo,r.descrizione,r.unita_misura,r.note,r.testo_grezzo),'related');
  end loop;
  for r in select distinct p.id po_id,p.oda_number,i.id row_id,i.sort_order,i.description,i.sku,i.unit_of_measure,i.notes,i.riferimento,i.misure_testo,i.colore
   from public.purchase_orders p join public.purchase_order_items i on i.purchase_order_id=p.id and i.company_id=p.company_id
   where p.company_id=company and(exists(select 1 from public.fatture_ricevute f where f.id=doc and f.company_id=company and f.purchase_order_id=p.id)or exists(select 1 from public.fattura_ricevuta_ordini l where l.fattura_id=doc and l.company_id=company and l.purchase_order_id=p.id)) loop
   perform search_private.add_extra(src,doc,company,'related_oda:'||r.po_id||':'||r.row_id,'ordine_collegato',case when r.sort_order between 0 and 2147483646 then r.sort_order+1 end,
    concat_ws(' · ',r.oda_number,r.description,r.sku,r.unit_of_measure,r.notes,r.riferimento,r.misure_testo,r.colore),'related');
  end loop;
 elsif src='native' then
  for r in select d.id,d.numero,d.righe from public.documenti_fiscali d where d.company_id=company and d.tipo='ddt' and d.ddt_fattura_id=doc and d.deleted_at is null loop
   for line_json,ord in select value,ordinality from jsonb_array_elements(case when jsonb_typeof(r.righe)='array' then r.righe else '[]'::jsonb end)with ordinality loop
    perform search_private.add_extra(src,doc,company,'related_native_ddt:'||r.id||':'||ord,'native_ddt_collegato',case when search_private.number(line_json->>'numero_linea') between 1 and 2147483647 then search_private.number(line_json->>'numero_linea')::integer else ord::integer end,
     concat_ws(' · ',r.numero,line_json->>'descrizione',line_json->>'codice_articolo',line_json->>'unita_misura',line_json->>'note_riga'),'related');
   end loop;
  end loop;
 end if;
end $$;

create or replace function search_private.affected_documents(table_name text,row_data jsonb)
returns table(source text,id uuid) language plpgsql stable security definer set search_path='' as $$
declare company uuid:=search_private.safe_uuid(row_data->>'company_id');ref uuid;
begin
 if row_data is null then return;end if;
 if table_name='fattura_allegati' then
  return query select v.s,v.i from(values('ricevute',search_private.safe_uuid(row_data->>'fattura_ricevuta_id')),('native',search_private.safe_uuid(row_data->>'documento_fiscale_id')),('importate',search_private.safe_uuid(row_data->>'invoice_id')))v(s,i)where v.i is not null;
 elsif table_name='document_analysis_results' then
  if row_data->>'storage_bucket'<>'fatture-allegati' then return;end if;
  return query select v.s,v.i from public.fattura_allegati f cross join lateral(values('ricevute',f.fattura_ricevuta_id),('native',f.documento_fiscale_id),('importate',f.invoice_id))v(s,i)where f.company_id=company and f.storage_path=row_data->>'storage_path' and v.i is not null;
 elsif table_name in('fattura_ddt','fattura_ricevuta_ordini')then
  ref:=search_private.safe_uuid(coalesce(row_data->>'fattura_ricevuta_id',row_data->>'fattura_id'));
  if ref is not null then return query select 'ricevute'::text,ref;end if;
 elsif table_name in('ddt_ricezione','ddt_righe')then
  ref:=search_private.safe_uuid(case when table_name='ddt_ricezione' then row_data->>'id' else row_data->>'ddt_ricezione_id'end);
  return query select 'ricevute'::text,l.fattura_ricevuta_id from public.fattura_ddt l where l.company_id=company and l.ddt_ricezione_id=ref;
 elsif table_name in('purchase_orders','purchase_order_items')then
  ref:=search_private.safe_uuid(case when table_name='purchase_orders'then row_data->>'id' else row_data->>'purchase_order_id'end);
  return query select 'ricevute'::text,f.id from public.fatture_ricevute f where f.company_id=company and f.purchase_order_id=ref union select 'ricevute'::text,l.fattura_id from public.fattura_ricevuta_ordini l where l.company_id=company and l.purchase_order_id=ref;
 elsif table_name='documenti_fiscali'and row_data->>'tipo'='ddt'then
  ref:=search_private.safe_uuid(row_data->>'ddt_fattura_id');if ref is not null then return query select 'native'::text,ref;end if;
 end if;
end $$;

create or replace function search_private.refresh_extras(src text,doc uuid)returns void
language plpgsql security definer set search_path=''as $$
declare company uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(src||doc::text,0));
 delete from search_private.invoice_units where source=src and document_id=doc and(scope<>'original'or unit_key like'coverage:analysis:%'or unit_key like'coverage:text:attachment%'or unit_key like'coverage:text:related_%');
 if src='ricevute'then select f.company_id into company from public.fatture_ricevute f where f.id=doc;
 elsif src='native'then select f.company_id into company from public.documenti_fiscali f where f.id=doc and f.deleted_at is null;
 else select f.company_id into company from public.invoices f where f.id=doc and f.deleted_at is null;end if;
 if company is not null then perform search_private.index_extras(src,doc,company);end if;
 delete from search_private.index_errors where source='extensions:'||src and document_id=doc;
exception when others then
 delete from search_private.invoice_units where source=src and document_id=doc and scope<>'original';
 insert into search_private.index_errors(source,document_id,company_id,error_code)values('extensions:'||src,doc,company,sqlstate)on conflict(source,document_id)do update set error_code=excluded.error_code,failed_at=now();
end $$;

create or replace function search_private.extension_changed()returns trigger
language plpgsql security definer set search_path=''as $$
declare changed record;r record;sql text;affected jsonb='{}';analysis_rows jsonb='[]';company uuid;failure_code text;
begin
 -- Transition tables batch an entire import statement: each parent is rebuilt
 -- ONCE, not once per inserted row. No asynchronous queue or query-time parsing.
 sql:=case tg_op when'INSERT'then'SELECT NULL::jsonb previous,to_jsonb(n) current_row FROM new_rows n'when'DELETE'then'SELECT to_jsonb(o) previous,NULL::jsonb current_row FROM old_rows o'else'SELECT to_jsonb(o) previous,to_jsonb(n) current_row FROM old_rows o FULL JOIN new_rows n ON n.id=o.id'end;
 for changed in execute sql loop
  if tg_table_name='document_analysis_results'then
   if changed.previous is not null then analysis_rows:=analysis_rows||jsonb_build_object('id',changed.previous->'id','company_id',changed.previous->'company_id','storage_bucket',changed.previous->'storage_bucket','storage_path',changed.previous->'storage_path','updated_at',changed.previous->'updated_at');end if;
   if changed.current_row is not null then analysis_rows:=analysis_rows||jsonb_build_object('id',changed.current_row->'id','company_id',changed.current_row->'company_id','storage_bucket',changed.current_row->'storage_bucket','storage_path',changed.current_row->'storage_path','updated_at',changed.current_row->'updated_at');end if;
  end if;
  if tg_op='UPDATE'and tg_table_name in('ddt_righe','purchase_order_items')and(changed.previous-array['unit_price','quantity','vat_rate','prezzo_unitario','quantita','importo','iva_percentuale','line_total','updated_at','quantity_received'])is not distinct from(changed.current_row-array['unit_price','quantity','vat_rate','prezzo_unitario','quantita','importo','iva_percentuale','line_total','updated_at','quantity_received'])then continue;end if;
  for r in select*from search_private.affected_documents(tg_table_name,changed.previous)union select*from search_private.affected_documents(tg_table_name,changed.current_row)loop
   affected:=affected||jsonb_build_object(r.source||'|'||r.id::text,jsonb_build_object('source',r.source,'id',r.id));
  end loop;
 end loop;
 for r in select v->>'source'source,(v->>'id')::uuid id,hashtextextended((v->>'source')||(v->>'id'),0)lock_key from jsonb_each(affected)e(k,v)order by lock_key,source,id loop perform pg_advisory_xact_lock(r.lock_key);end loop;
 -- The same global order everywhere: parent advisory locks, then file-version row locks.
 for r in select v from jsonb_array_elements(analysis_rows)v order by v->>'company_id',v->>'storage_bucket',v->>'storage_path',v->>'updated_at',v->>'id'loop perform search_private.observe_analysis(r.v);end loop;
 for r in select v->>'source'source,(v->>'id')::uuid id from jsonb_each(affected)e(k,v)order by source,id loop perform search_private.refresh_extras(r.source,r.id);end loop;
 return null;
exception when others then
 -- A projection failure before refresh_extras (including relation discovery)
 -- must not roll back the source import. Its subtransaction has already undone
 -- partial index work. Remove only derived extras for affected tenants: a
 -- conservative, explicit coverage gap is safer than stale document text.
 -- Query cancellation and assertion failures retain PostgreSQL semantics.
 failure_code:=sqlstate;
 sql:=case tg_op when 'INSERT' then 'SELECT DISTINCT company_id FROM new_rows'
  when 'DELETE' then 'SELECT DISTINCT company_id FROM old_rows'
  else 'SELECT company_id FROM old_rows UNION SELECT company_id FROM new_rows' end;
 for company in execute sql loop
  if company is null then continue;end if;
  delete from search_private.invoice_units where company_id=company and scope<>'original';
  insert into search_private.index_errors(source,document_id,company_id,error_code)
   values('extensions:tenant',company,company,failure_code)
   on conflict(source,document_id)do update set error_code=excluded.error_code,failed_at=now();
 end loop;
 return null;
end $$;

create or replace function search_private.index_invoice(src text,doc uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r jsonb; company uuid; item jsonb; ord bigint; body xml; node xml; line_no integer; xml_text text; x xml; raw text;
begin
 -- The owner is called only by internal triggers/backfill. Serialize per document;
 -- a deleted row can never be recreated by a stale asynchronous indexing job.
 perform pg_advisory_xact_lock(hashtextextended(src||doc::text,0));
 delete from search_private.invoice_units where source=src and document_id=doc;
 if src='ricevute' then select to_jsonb(f) into r from public.fatture_ricevute f where f.id=doc;
 elsif src='native' then select to_jsonb(f) into r from public.documenti_fiscali f where f.id=doc and f.deleted_at is null;
 elsif src='importate' then select to_jsonb(f) into r from public.invoices f where f.id=doc and f.deleted_at is null;
 else raise exception 'Unsupported invoice source'; end if;
 if r is null or(src='native'and r->>'tipo'in('ddt','preventivo','proforma'))or(src='importate'and r->>'document_type'='proforma')then return;end if;
 company:=(r->>'company_id')::uuid;
 perform search_private.add_unit(src,doc,company,'document','documento',null,doc::text);
 update search_private.invoice_units set document_date=coalesce(r->>'data_fattura',r->>'data_emissione',r->>'issue_date')::date where source=src and document_id=doc and unit_key='document';
 -- Distinct original fields: a phrase cannot straddle notes and invoice numbers.
 for item in select jsonb_build_object('key',key,'value',value) from jsonb_each(r) where key in (
 'numero_fattura','cedente_ragione_sociale','cedente_piva','cedente_cf','cedente_indirizzo','cedente_comune','cedente_cap','cedente_provincia',
 'numero','cliente_snapshot','note','note_interne','rettifica_motivo','note_documento','causale','riferimenti_ddt','riferimenti_ordine','riferimenti_pa','cup','cig','codice_commessa_convenzione',
 'invoice_number','client_company_name','client_vat_number','client_fiscal_code','client_address','client_city','client_zip','notes','footer_text','rif_fattura_numero') loop
  perform search_private.add_unit(src,doc,company,'header:'||(item->>'key'),item->>'key',null,array_to_string(search_private.text_values(item->'value'),' '));
 end loop;
 if src in ('ricevute','native') then
  for item,ord in select value,ordinality from jsonb_array_elements(case when jsonb_typeof(r->'righe')='array' then r->'righe' else '[]'::jsonb end) with ordinality loop
   -- Values stay confined to their original line; never concatenate products.
   perform search_private.add_unit(src,doc,company,'line:'||ord,'riga',case when search_private.number(coalesce(item->>'numero_linea',item->>'numeroLinea')) between 1 and 2147483647 then search_private.number(coalesce(item->>'numero_linea',item->>'numeroLinea'))::integer else ord::integer end,
    concat_ws(' · ',item->>'descrizione',item->>'description',item->>'codice_articolo',item->>'codiceArticolo',item->>'codice',item->>'note_riga',item->>'riferimento_amministrazione',item->>'codice_fornitore',item->>'codice_produttore',item->>'ean',item->>'marca',item->>'modello',item->>'materiale',item->>'colore',item->>'dimensioni',item->>'natura_iva',item->>'unita_misura'));
  end loop;
 else
  for item in select to_jsonb(l) from public.invoice_lines l where l.invoice_id=doc order by l.sort_order nulls last,l.id loop
   perform search_private.add_unit(src,doc,company,'import-line:'||(item->>'id'),'riga_importata',case when (item->>'sort_order')::integer between 0 and 2147483646 then (item->>'sort_order')::integer+1 else null end,
     concat_ws(' · ',item->>'description',item->>'product_code',item->>'unit',item->>'tax_nature'));
  end loop;
 end if;
 -- XML is parsed ONCE during indexing, scoped to the logical invoice body.
 -- No external entities, no file reads, and malformed historic XML does not fail imports.
 raw:=r->>'xml_raw';
 if src='ricevute' and raw is not null and octet_length(raw)<=8388608 and raw !~* '<![[:space:]]*(DOCTYPE|ENTITY)' then
  begin
   x:=xmlparse(document raw);
   body:=(xpath('//*[local-name()="FatturaElettronicaBody"]',x))[coalesce((r->>'indice_corpo')::integer,0)+1];
   if body is not null then
    ord:=0;
    foreach node in array xpath('//*[local-name()="DettaglioLinee"]',body) loop
     ord:=ord+1;
     line_no:=coalesce(search_private.number((xpath('string(/*/*[local-name()="NumeroLinea"])',node))[1]::text)::integer,ord::integer);
     select string_agg(v::text,' · ') into xml_text from unnest(xpath('/*/*[local-name()="Descrizione" or local-name()="CodiceArticolo" or local-name()="AltriDatiGestionali" or local-name()="Natura" or local-name()="UnitaMisura"]//text()',node)) v;
     xml_text:=replace(replace(replace(replace(replace(xml_text,'&lt;','<'),'&gt;','>'),'&quot;','"'),'&apos;',''''),'&amp;','&');
     perform search_private.add_unit(src,doc,company,'xml-line:'||ord,'riga_xml',line_no,xml_text);
   -- Derived technical search cache. Original XML remains the authoritative source.
   update search_private.invoice_units set parsed_line=jsonb_build_object(
    'prezzo_unitario',search_private.number((xpath('string(/*/*[local-name()="PrezzoUnitario"])',node))[1]::text),
    'imponibile',search_private.number((xpath('string(/*/*[local-name()="PrezzoTotale"])',node))[1]::text),
    'aliquota_iva',search_private.number((xpath('string(/*/*[local-name()="AliquotaIVA"])',node))[1]::text),
    'codice_articolo',(select string_agg(v::text,' ') from unnest(xpath('/*/*[local-name()="CodiceArticolo"]/*[local-name()="CodiceValore"]/text()',node)) v)
   ) where source=src and document_id=doc and unit_key='xml-line:'||ord;
    end loop;
    ord:=0;
    foreach node in array xpath('//*[local-name()="DatiGenerali"]//*[local-name()="Causale" or local-name()="DatiDDT" or local-name()="DatiOrdineAcquisto" or local-name()="DatiContratto" or local-name()="DatiConvenzione" or local-name()="DatiRicezione" or local-name()="DatiFattureCollegate"]',body) loop
     ord:=ord+1;
     select string_agg(v::text,' · ') into xml_text from unnest(xpath('.//text()',node)) v;
     xml_text:=replace(replace(replace(replace(replace(xml_text,'&lt;','<'),'&gt;','>'),'&quot;','"'),'&apos;',''''),'&amp;','&');
     perform search_private.add_unit(src,doc,company,'xml-reference:'||ord,'riferimento_xml',null,xml_text);
    end loop;
   else
    perform search_private.add_unit(src,doc,company,'coverage:xml','copertura_xml',null,'XML non indicizzato: corpo della fattura non disponibile');
   end if;
  exception when invalid_xml_document or invalid_xml_content or data_exception then
   -- Exact gap is persisted without retaining another copy of XML.
   perform search_private.add_unit(src,doc,company,'coverage:xml','copertura_xml',null,'XML non indicizzato: formato non leggibile');
  end;
 elsif raw is not null then
  perform search_private.add_unit(src,doc,company,'coverage:xml','copertura_xml',null,'XML non indicizzato: dimensione o entità non ammesse');
 end if;
 perform search_private.index_extras(src,doc,company);
end $$;

-- Failure isolation: a search failure must not roll back an invoice import.
-- The failed document loses stale units and gets an owner-only retry marker.
create or replace function search_private.try_index_invoice(src text,doc uuid) returns void
language plpgsql security definer set search_path='' as $$
declare company uuid;
begin
 begin
  perform search_private.index_invoice(src,doc);
  delete from search_private.index_errors where source in(src,'extensions:'||src)and document_id=doc;
 exception when others then
  delete from search_private.invoice_units where source=src and document_id=doc;
  if src='ricevute' then select f.company_id into company from public.fatture_ricevute f where f.id=doc;
  elsif src='native' then select f.company_id into company from public.documenti_fiscali f where f.id=doc;
  else select f.company_id into company from public.invoices f where f.id=doc;end if;
  insert into search_private.index_errors(source,document_id,company_id,error_code)
   values(src,doc,company,sqlstate) on conflict(source,document_id) do update set company_id=excluded.company_id,error_code=excluded.error_code,failed_at=now();
 end;
end $$;

-- Search-only fingerprint: prices, quantities, VAT and discounts are read from
-- authoritative rows at query time and do not rewrite lexical postings.
create or replace function search_private.lexical_fingerprint(value jsonb) returns text
language plpgsql immutable set search_path='' as $$
declare cleaned jsonb;lines jsonb;
begin
 cleaned:=value-array['updated_at','stato','status','totale_documento','total','imponibile_totale','iva_totale','importo_pagato','paid_amount','subtotal','tax_amount','payment_date','pagata_il','pagamento_segnato_at','pagamento_segnato_da','da_leggere','verifica_at','verifica_da','verifica_manuale'];
 if jsonb_typeof(cleaned->'righe')='array' then
  select coalesce(jsonb_agg(case when jsonb_typeof(item)='object' then item-array['prezzo_unitario','prezzoUnitario','unit_price','quantita','quantity','aliquota_iva','aliquotaIva','vat_rate','tax_rate','imponibile','imposta','totale_riga','prezzo_totale','line_net','line_gross','line_tax','sconto_percentuale','sconto_valore','discount_percent','maggiorazione','quantity_received'] else item end order by ord),'[]'::jsonb) into lines from jsonb_array_elements(cleaned->'righe') with ordinality x(item,ord);
  cleaned:=jsonb_set(cleaned,'{righe}',lines);
 end if;
 -- XML, all text/identifiers, units, document dates and relation FKs remain.
 return md5(cleaned::text);
end $$;

create or replace function search_private.invoice_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare lock_a bigint;lock_b bigint;
begin
 if tg_op='UPDATE' and old.id<>new.id then
  lock_a:=hashtextextended(tg_argv[0]||old.id::text,0);lock_b:=hashtextextended(tg_argv[0]||new.id::text,0);
  perform pg_advisory_xact_lock(least(lock_a,lock_b));
  if lock_a<>lock_b then perform pg_advisory_xact_lock(greatest(lock_a,lock_b));end if;
 end if;
 -- Financial-state updates do not reparse XML or rebuild unchanged search text.
 if tg_op='UPDATE'and(to_jsonb(old)-array['updated_at','stato','status','totale_documento','total','imponibile_totale','iva_totale','importo_pagato','paid_amount','subtotal','tax_amount','payment_date','pagata_il','pagamento_segnato_at','pagamento_segnato_da','da_leggere','verifica_at','verifica_da','verifica_manuale'])is not distinct from(to_jsonb(new)-array['updated_at','stato','status','totale_documento','total','imponibile_totale','iva_totale','importo_pagato','paid_amount','subtotal','tax_amount','payment_date','pagata_il','pagamento_segnato_at','pagamento_segnato_da','da_leggere','verifica_at','verifica_da','verifica_manuale'])then return new;end if;
 if tg_op='UPDATE' and search_private.lexical_fingerprint(to_jsonb(old))=search_private.lexical_fingerprint(to_jsonb(new)) then return new; end if;
 if tg_op='DELETE' then perform search_private.try_index_invoice(tg_argv[0],old.id); return old; end if;
 if tg_op='UPDATE' and old.id<>new.id then perform search_private.try_index_invoice(tg_argv[0],old.id); end if;
 perform search_private.try_index_invoice(tg_argv[0],new.id); return new;
end $$;
create or replace function search_private.import_line_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare company uuid; lock_a bigint; lock_b bigint;
begin
 if tg_op='UPDATE' then
  lock_a:=hashtextextended('importate'||old.invoice_id::text,0);lock_b:=hashtextextended('importate'||new.invoice_id::text,0);
  perform pg_advisory_xact_lock(least(lock_a,lock_b));
  if lock_a<>lock_b then perform pg_advisory_xact_lock(greatest(lock_a,lock_b));end if;
 end if;
 -- One line mutation updates one unit; a bulk invoice import never rebuilds
 -- its N-line document N times. Financial-only changes need no lexical work.
 if tg_op='UPDATE' and row(old.id,old.invoice_id,old.description,old.product_code,old.sort_order,old.unit,old.tax_nature) is not distinct from row(new.id,new.invoice_id,new.description,new.product_code,new.sort_order,new.unit,new.tax_nature) then return null; end if;
 if tg_op in ('DELETE','UPDATE') then
  perform pg_advisory_xact_lock(hashtextextended('importate'||old.invoice_id::text,0));
  delete from search_private.invoice_units where source='importate' and document_id=old.invoice_id and unit_key in ('import-line:'||old.id,'coverage:text:import-line:'||old.id);
 end if;
 if tg_op in ('INSERT','UPDATE') then
  perform pg_advisory_xact_lock(hashtextextended('importate'||new.invoice_id::text,0));
  select i.company_id into company from public.invoices i where i.id=new.invoice_id and i.deleted_at is null;
  if company is not null then perform search_private.add_unit('importate',new.invoice_id,company,'import-line:'||new.id,'riga_importata',case when new.sort_order between 0 and 2147483646 then new.sort_order+1 else null end,concat_ws(' · ',new.description,new.product_code,new.unit,new.tax_nature));end if;
 end if;
 return null;
exception when others then
 perform search_private.try_index_invoice('importate',case when tg_op='DELETE' then old.invoice_id else new.invoice_id end);
 return null;
end $$;
drop trigger if exists search_invoice_changed on public.fatture_ricevute;
create trigger search_invoice_changed after insert or update or delete on public.fatture_ricevute for each row execute function search_private.invoice_changed('ricevute');
drop trigger if exists search_invoice_changed on public.documenti_fiscali;
create trigger search_invoice_changed after insert or update or delete on public.documenti_fiscali for each row execute function search_private.invoice_changed('native');
drop trigger if exists search_invoice_changed on public.invoices;
create trigger search_invoice_changed after insert or update or delete on public.invoices for each row execute function search_private.invoice_changed('importate');
drop trigger if exists search_invoice_line_changed on public.invoice_lines;
create trigger search_invoice_line_changed after insert or update or delete on public.invoice_lines for each row execute function search_private.import_line_changed();

drop trigger if exists search_extra_changed on public.fattura_allegati;
drop trigger if exists search_extra_insert on public.fattura_allegati;
create trigger search_extra_insert after insert on public.fattura_allegati referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.fattura_allegati;
create trigger search_extra_update after update on public.fattura_allegati referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.fattura_allegati;
create trigger search_extra_delete after delete on public.fattura_allegati referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.document_analysis_results;
drop trigger if exists search_extra_insert on public.document_analysis_results;
create trigger search_extra_insert after insert on public.document_analysis_results referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.document_analysis_results;
create trigger search_extra_update after update on public.document_analysis_results referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.document_analysis_results;
create trigger search_extra_delete after delete on public.document_analysis_results referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.fattura_ddt;
drop trigger if exists search_extra_insert on public.fattura_ddt;
create trigger search_extra_insert after insert on public.fattura_ddt referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.fattura_ddt;
create trigger search_extra_update after update on public.fattura_ddt referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.fattura_ddt;
create trigger search_extra_delete after delete on public.fattura_ddt referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.fattura_ricevuta_ordini;
drop trigger if exists search_extra_insert on public.fattura_ricevuta_ordini;
create trigger search_extra_insert after insert on public.fattura_ricevuta_ordini referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.fattura_ricevuta_ordini;
create trigger search_extra_update after update on public.fattura_ricevuta_ordini referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.fattura_ricevuta_ordini;
create trigger search_extra_delete after delete on public.fattura_ricevuta_ordini referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.ddt_ricezione;
drop trigger if exists search_extra_insert on public.ddt_ricezione;
create trigger search_extra_insert after insert on public.ddt_ricezione referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.ddt_ricezione;
create trigger search_extra_update after update on public.ddt_ricezione referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.ddt_ricezione;
create trigger search_extra_delete after delete on public.ddt_ricezione referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.ddt_righe;
drop trigger if exists search_extra_insert on public.ddt_righe;
create trigger search_extra_insert after insert on public.ddt_righe referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.ddt_righe;
create trigger search_extra_update after update on public.ddt_righe referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.ddt_righe;
create trigger search_extra_delete after delete on public.ddt_righe referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.purchase_orders;
drop trigger if exists search_extra_insert on public.purchase_orders;
create trigger search_extra_insert after insert on public.purchase_orders referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.purchase_orders;
create trigger search_extra_update after update on public.purchase_orders referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.purchase_orders;
create trigger search_extra_delete after delete on public.purchase_orders referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.purchase_order_items;
drop trigger if exists search_extra_insert on public.purchase_order_items;
create trigger search_extra_insert after insert on public.purchase_order_items referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.purchase_order_items;
create trigger search_extra_update after update on public.purchase_order_items referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.purchase_order_items;
create trigger search_extra_delete after delete on public.purchase_order_items referencing old table as old_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_changed on public.documenti_fiscali;
drop trigger if exists search_extra_insert on public.documenti_fiscali;
create trigger search_extra_insert after insert on public.documenti_fiscali referencing new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_update on public.documenti_fiscali;
create trigger search_extra_update after update on public.documenti_fiscali referencing old table as old_rows new table as new_rows for each statement execute function search_private.extension_changed();
drop trigger if exists search_extra_delete on public.documenti_fiscali;
create trigger search_extra_delete after delete on public.documenti_fiscali referencing old table as old_rows for each statement execute function search_private.extension_changed();

-- No public execution of indexing helpers or definer functions, even authenticated.
revoke all on all functions in schema search_private from public,anon,authenticated;
grant execute on function search_private.tokens(text),search_private.number(text),search_private.candidate_token(text[],text[]),search_private.safe_uuid(text),search_private.extra_visible(text,uuid,uuid,text),search_private.match_origin(text,uuid,uuid,text),search_private.unit_rank(text,integer) to authenticated;

-- Canonical source values, always subject to their own current RLS.
create or replace view search_private.documents with(security_invoker=true) as
select 'ricevute'::text source,f.id,f.company_id,f.numero_fattura::text numero,f.data_fattura::date data,f.cedente_ragione_sociale::text controparte,
 f.totale_documento::numeric totale,f.stato::text stato,f.tipo_documento::text tipo,jsonb_build_object('id',f.id,'company_id',f.company_id,'numero_fattura',f.numero_fattura,'data_fattura',f.data_fattura,'cedente_ragione_sociale',f.cedente_ragione_sociale,'totale_documento',f.totale_documento,'imponibile_totale',f.imponibile_totale,'iva_totale',f.iva_totale,'stato',f.stato,'righe',f.righe,'data_ricezione_sdi',f.data_ricezione_sdi) doc from public.fatture_ricevute f
union all
select 'native',f.id,f.company_id,f.numero::text,f.data_emissione::date,coalesce(nullif(f.cliente_snapshot->>'ragione_sociale',''),concat_ws(' ',f.cliente_snapshot->>'nome',f.cliente_snapshot->>'cognome')),
 f.totale_documento,f.stato,f.tipo::text,jsonb_build_object('id',f.id,'numero',f.numero,'data_emissione',f.data_emissione,'cliente_snapshot',f.cliente_snapshot,'totale_documento',f.totale_documento,'imponibile_totale',f.imponibile_totale,'iva_totale',f.iva_totale,'stato',f.stato,'righe',f.righe) from public.documenti_fiscali f where f.deleted_at is null and f.tipo not in ('ddt','preventivo','proforma')
union all
select 'importate',f.id,f.company_id,f.invoice_number::text,f.issue_date::date,f.client_company_name::text,f.total,f.status::text,f.document_type::text,jsonb_build_object('id',f.id,'invoice_number',f.invoice_number,'issue_date',f.issue_date,'client_company_name',f.client_company_name,'total',f.total,'subtotal',f.subtotal,'tax_amount',f.tax_amount,'status',f.status) from public.invoices f where f.deleted_at is null and f.document_type<>'proforma';
grant select on search_private.documents to authenticated;

create or replace function search_private.compare(n numeric,op text,value numeric) returns boolean language sql immutable set search_path='' as $$
 select case op when ':' then n=value when '=' then n=value when '<' then n<value when '>' then n>value when '<=' then n<=value when '>=' then n>=value else false end;
$$;
grant execute on function search_private.compare(numeric,text,numeric) to authenticated;

create or replace function search_private.date_value(value text) returns date
language plpgsql immutable set search_path='' as $$
declare p text[];
begin
 p:=regexp_match(value,'^((?:19|20|21)[0-9]{2})-([0-9]{2})-([0-9]{2})$');
 if p is null then return null;end if;return make_date(p[1]::integer,p[2]::integer,p[3]::integer);
exception when datetime_field_overflow then return null;
end $$;
create or replace function search_private.rome_date(value text) returns date
language plpgsql stable set search_path='' as $$
begin
 if value~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'then return search_private.date_value(value);end if;
 if value~'^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ].*(Z|[+-][0-9]{2}(:[0-9]{2})?)$'then return(value::timestamptz at time zone'Europe/Rome')::date;end if;return null;
exception when invalid_datetime_format or datetime_field_overflow then return null;
end $$;
create or replace function search_private.compare_date(n date,op text,value date)returns boolean language sql immutable set search_path=''as $$select case op when ':'then n=value when '='then n=value when '<'then n<value when '>'then n>value when '<='then n<=value when '>='then n>=value else false end$$;

-- A transient per-query map from EXISTING authoritative financial interfaces.
-- No balance, payment or due date is written into the search index.
-- A generic cached plan regresses this tenant/year-dependent authoritative join
-- after the fifth execution. Scope custom planning to this read-only helper only.
create or replace function search_private.financial_context(company uuid,direction text,filters jsonb)returns jsonb
language plpgsql stable security invoker set search_path='' set plan_cache_mode='force_custom_plan'as $$
declare result jsonb;year integer;
begin
 if not exists(select 1 from jsonb_array_elements(filters) f where f->>'field'in('residuo','pagamento','data_scadenza','data_pagamento'))then return '{}'::jsonb;end if;
 if auth.uid()is null or not coalesce(public.user_can_access_company(company)or public.user_can_read_accountant_company(company),false)or public.utente_bloccato()or public.utente_e_cliente_esterno()or not coalesce(public.e_super_admin_dentro(company)or public.user_can_read_accountant_company(company)or public.has_permission_for_company(auth.uid(),'can_view_billing',company)or public.has_permission_for_company(auth.uid(),'can_view_tesoreria',company)or public.has_permission_for_company(auth.uid(),'can_view_scadenzario',company)or public.has_permission_for_company(auth.uid(),'can_view_prima_nota',company)or public.has_permission_for_company(auth.uid(),'can_view_financial_reports',company)or public.has_permission_for_company(auth.uid(),'can_view_cruscotto',company)or public.has_permission_for_company(auth.uid(),'can_view_controllo_gestione',company),false)then raise exception'Permesso finanziario richiesto per pagamenti, residui e scadenze'using errcode='42501';end if;
 select(f->>'value')::integer into year from jsonb_array_elements(filters) f where f->>'field'='anno'and f->>'value'~'^(19|20|21)[0-9]{2}$'limit 1;
 if direction='ricevute'then
  with saldi as materialized(select*from public.fatture_ricevute_saldi(company,year)),known as(
   select f.id,s.residuo,coalesce(s.data_saldo,s.pagata_il)paid_date,
    case when s.stornata or coalesce(public.e_nota_credito_ricevuta(f.tipo_documento),false)or coalesce(public.e_autofattura_ricevuta(f.tipo_documento),false)or f.stato in('rifiutata','scartata','annullata')then'non-previsto'
     when s.residuo is null or s.pagato is null then null
     when s.residuo<=0 and s.pagato>0 then'pagata'
     when s.residuo>0 and s.pagato>0 then'parziale'
     when s.residuo>0 and s.pagato=0 then'da-pagare'else null end payment_state,
    coalesce((select min(r.scadenza)from public.rate_fornitori r where r.company_id=company and r.fattura_ricevuta_id=f.id and r.stato not in('pagata','stornata')),
     (select min(search_private.date_value(r->>'scadenza'))from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento)='array'then f.piano_pagamento else'[]'::jsonb end)r where nullif(r->>'pagata_il','')is null))due_date
   from public.fatture_ricevute f left join saldi s on s.id=f.id where f.company_id=company and(year is null or extract(year from f.data_fattura)=year)
  )select coalesce(jsonb_object_agg('ricevute|'||id::text,jsonb_build_object('residuo',residuo,'data_pagamento',paid_date,'data_scadenza',due_date,'pagamento',payment_state)),'{}'::jsonb)into result from known;
 else
  select coalesce(jsonb_object_agg(case e.origine when'nativa'then'native|'else'importate|'end||e.id::text,
   jsonb_build_object('residuo',e.elenco_residuo,'data_scadenza',e.elenco_prossima_scadenza,'data_pagamento',search_private.rome_date(e.pagato_at::text),'pagamento',case e.elenco_incasso when'incassata'then'pagata'when'parziale'then'parziale'when'da_incassare'then'da-pagare'when'non_previsto'then'non-previsto'else null end)),'{}'::jsonb)into result
   from public.documenti_fiscali_elenco_operativo e where e.company_id=company and e.origine in('nativa','importata');
 end if;
 return coalesce(result,'{}'::jsonb);
end $$;

create or replace function search_private.filters_match(d jsonb,source text,unit_key text,filters jsonb,payments jsonb default '{}'::jsonb) returns boolean
language plpgsql stable security invoker set search_path='' as $$
declare f jsonb; field text; op text; value text; row_data jsonb; n numeric; vals text[]; actual_date date;
begin
 for f in select * from jsonb_array_elements(filters) loop
  field:=f->>'field';op:=f->>'operator';value:=f->>'value';
  if field in ('prezzo','iva','articolo') then
   if unit_key like 'line:%' then row_data:=d->'righe'->(split_part(unit_key,':',2)::integer-1);
   elsif unit_key like 'xml-line:%' then select i.parsed_line into row_data from search_private.invoice_units i where i.source=filters_match.source and i.document_id=(d->>'id')::uuid and i.unit_key=filters_match.unit_key;
   elsif unit_key like 'import-line:%' then select to_jsonb(l) into row_data from public.invoice_lines l where l.id=split_part(unit_key,':',2)::uuid and l.invoice_id=(d->>'id')::uuid;
   else return false; end if;
   if field='articolo' then
    vals:=search_private.tokens(coalesce(row_data->>'codice_articolo',row_data->>'codiceArticolo',row_data->>'codice',row_data->>'product_code',''));
    if not coalesce(vals @> search_private.tokens(value),false) then return false; end if;
   else
    n:=search_private.number(case when field='prezzo' then coalesce(row_data->>'prezzo_unitario',row_data->>'prezzoUnitario',row_data->>'unit_price') else coalesce(row_data->>'aliquota_iva',row_data->>'aliquotaIva',row_data->>'tax_rate') end);
    if not coalesce(search_private.compare(n,op,search_private.number(value)),false) then return false; end if;
   end if;
  elsif field='residuo'then
   if not coalesce(search_private.compare(search_private.number(payments->(source||'|'||(d->>'id'))->>'residuo'),op,search_private.number(value)),false)then return false;end if;
  elsif field='pagamento'then
   if lower(payments->(source||'|'||(d->>'id'))->>'pagamento')is distinct from lower(value)then return false;end if;
  elsif field in('data_emissione','data_ricezione','data_scadenza','data_pagamento')then
   actual_date:=case field when'data_emissione'then search_private.date_value(coalesce(d->>'data_fattura',d->>'data_emissione',d->>'issue_date'))when'data_ricezione'then search_private.rome_date(d->>'data_ricezione_sdi')else search_private.date_value(payments->(source||'|'||(d->>'id'))->>field)end;
   if not coalesce(search_private.compare_date(actual_date,op,search_private.date_value(value)),false)then return false;end if;
  elsif field='importo' then
   if not coalesce(search_private.compare(search_private.number(coalesce(d->>'totale_documento',d->>'total')),op,search_private.number(value)),false) then return false; end if;
  elsif field='anno' then
   if substring(coalesce(d->>'data_fattura',d->>'data_emissione',d->>'issue_date'),1,4) is distinct from value then return false; end if;
  elsif field='fattura' then
   if not coalesce(search_private.tokens(coalesce(d->>'numero_fattura',d->>'numero',d->>'invoice_number')) @> search_private.tokens(value),false) then return false; end if;
  elsif field in ('fornitore','cliente') then
   if (field='fornitore' and source<>'ricevute') or (field='cliente' and source='ricevute') then return false; end if;
   if not coalesce(search_private.tokens(coalesce(d->>'cedente_ragione_sociale',nullif(d->'cliente_snapshot'->>'ragione_sociale',''),d->>'client_company_name',concat_ws(' ',d->'cliente_snapshot'->>'nome',d->'cliente_snapshot'->>'cognome'))) @> search_private.tokens(value),false) then return false; end if;
  elsif field='stato' then
   if lower(coalesce(d->>'stato',d->>'status')) is distinct from lower(value) then return false; end if;
  else return false;
  end if;
 end loop;
 return true;
end $$;
grant execute on function search_private.filters_match(jsonb,text,text,jsonb,jsonb),search_private.date_value(text),search_private.rome_date(text),search_private.compare_date(date,text,date),search_private.financial_context(uuid,text,jsonb) to authenticated;

-- Typed monetary comparisons use original rows, never string matching or an index copy.
create or replace function search_private.financial_units(d jsonb,src text)
returns table(unit_key text,field text,line integer,amount numeric)
language plpgsql stable security invoker set search_path='' as $$
declare pair record; row_data jsonb; ord bigint; item record;
begin
 for pair in select * from (values
  ('totale_documento',coalesce(d->>'totale_documento',d->>'total')),
  ('imponibile_documento',coalesce(d->>'imponibile_totale',d->>'subtotal')),
  ('iva_documento',coalesce(d->>'iva_totale',d->>'tax_amount'))) v(k,v) loop
  unit_key:='amount:'||pair.k;field:=pair.k;line:=null;amount:=search_private.number(pair.v);return next;
 end loop;
 if src in ('ricevute','native') then
  for row_data,ord in select value,ordinality from jsonb_array_elements(case when jsonb_typeof(d->'righe')='array' then d->'righe' else '[]'::jsonb end) with ordinality loop
   unit_key:='line:'||ord;line:=case when search_private.number(coalesce(row_data->>'numero_linea',row_data->>'numeroLinea')) between 1 and 2147483647 then search_private.number(coalesce(row_data->>'numero_linea',row_data->>'numeroLinea'))::integer else ord::integer end;
   field:='prezzo_unitario';amount:=search_private.number(coalesce(row_data->>'prezzo_unitario',row_data->>'prezzoUnitario'));return next;
   field:='imponibile_riga';amount:=search_private.number(coalesce(row_data->>'imponibile',row_data->>'prezzo_totale'));return next;
   field:='totale_riga';amount:=search_private.number(row_data->>'totale_riga');return next;
  end loop;
 else
  for item in select l.id,l.sort_order,l.unit_price,l.line_net,l.line_gross from public.invoice_lines l where l.invoice_id=(d->>'id')::uuid loop
   unit_key:='import-line:'||item.id;line:=case when item.sort_order between 0 and 2147483646 then item.sort_order+1 else null end;
   field:='prezzo_unitario';amount:=item.unit_price;return next;
   field:='imponibile_riga';amount:=item.line_net;return next;
   field:='totale_riga';amount:=item.line_gross;return next;
  end loop;
 end if;
 if src='ricevute' then
  for item in select i.unit_key,i.line,i.parsed_line from search_private.invoice_units i where i.source=src and i.document_id=(d->>'id')::uuid and i.parsed_line is not null loop
   unit_key:=item.unit_key;line:=item.line;
   field:='prezzo_unitario_xml';amount:=search_private.number(item.parsed_line->>'prezzo_unitario');return next;
   field:='imponibile_riga_xml';amount:=search_private.number(item.parsed_line->>'imponibile');return next;
  end loop;
 end if;
end $$;
revoke all on function search_private.financial_units(jsonb,text) from public,anon;
grant execute on function search_private.financial_units(jsonb,text) to authenticated;

create or replace function public.search_invoice_documents(p_company_id uuid,p_direction text,p_query jsonb,p_limit integer default 25,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare terms text[]; exclusions text[]; phrases text[]; q jsonb; f jsonb; answer jsonb; candidate text; candidate_count integer; payments jsonb;
begin
 if auth.uid() is null then raise exception 'Autenticazione richiesta' using errcode='42501'; end if;
 if p_direction not in ('ricevute','emesse') or p_direction is null or p_company_id is null or p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Parametri ricerca non validi' using errcode='22023'; end if;
 if jsonb_typeof(p_query)<>'object' or p_query is null or p_query->>'version' is distinct from '1' or length(coalesce(p_query->>'raw',''))>400 then raise exception 'Contratto ricerca non valido' using errcode='22023'; end if;
 foreach q in array array[p_query->'terms',p_query->'phrases',p_query->'excluded',p_query->'filters',p_query->'errors'] loop
  if jsonb_typeof(q) is distinct from 'array' then raise exception 'Array ricerca non valido' using errcode='22023'; end if;
 end loop;
 if jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'filters')=0 then raise exception 'Inserisci almeno un termine o filtro' using errcode='22023'; end if;
 if jsonb_array_length(p_query->'errors')>0 or jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'excluded')>20 or jsonb_array_length(p_query->'filters')>10 then raise exception 'Ricerca non valida o troppo complessa' using errcode='22023'; end if;
 for q in select value from jsonb_array_elements((p_query->'terms')||(p_query->'phrases')||(p_query->'excluded')) loop
  if jsonb_typeof(q)<>'string' or length(q#>>'{}')>400 or length(q#>>'{}')=0 then raise exception 'Termine non valido' using errcode='22023'; end if;
 end loop;
 for f in select value from jsonb_array_elements(p_query->'filters') loop
  if jsonb_typeof(f)<>'object' or coalesce(f->>'field','') not in ('fattura','fornitore','cliente','articolo','anno','prezzo','importo','iva','stato','residuo','pagamento','data_emissione','data_ricezione','data_scadenza','data_pagamento') or coalesce(f->>'operator','') not in (':','=','<','>','<=','>=') or jsonb_typeof(f->'value') is distinct from 'string' or length(f->>'value') not between 1 and 200 then raise exception 'Filtro non valido' using errcode='22023'; end if;
  if f->>'field' in ('prezzo','importo','iva','residuo') then
   if search_private.number(f->>'value') is null then raise exception 'Numero filtro non valido' using errcode='22023'; end if;
  elsif f->>'field'in('data_emissione','data_ricezione','data_scadenza','data_pagamento')then
   if search_private.date_value(f->>'value')is null then raise exception'Data filtro non valida'using errcode='22023';end if;
  elsif f->>'operator' not in (':','=') then raise exception 'Operatore filtro non valido' using errcode='22023'; end if;
  if f->>'field' in ('fattura','fornitore','cliente','articolo','stato') and cardinality(search_private.tokens(f->>'value'))=0 then raise exception 'Filtro senza termini' using errcode='22023'; end if;
  if f->>'field'='pagamento'and lower(f->>'value')not in('pagata','parziale','da-pagare','non-previsto')then raise exception'Stato pagamento non valido'using errcode='22023';end if;
  if f->>'field'='anno' and f->>'value' !~ '^(19|20|21)[0-9]{2}$' then raise exception 'Anno non valido' using errcode='22023'; end if;
 end loop;
 if jsonb_array_length(p_query->'excluded')>0 and jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') ff where ff->>'field' in ('articolo','prezzo','iva')) then raise exception 'Aggiungi un termine positivo o un filtro di riga' using errcode='22023';end if;
 select coalesce(array_agg(value),'{}') into terms from jsonb_array_elements_text(p_query->'terms');
 select coalesce(array_agg(value),'{}') into exclusions from jsonb_array_elements_text(p_query->'excluded');
 select coalesce(array_agg(value),'{}') into phrases from jsonb_array_elements_text(p_query->'phrases');
 payments:=search_private.financial_context(p_company_id,p_direction,p_query->'filters');
 candidate:=search_private.candidate_token(terms,phrases);
 if candidate is not null then
  select count(*) into candidate_count from (select 1 from search_private.invoice_postings p where p.company_id=p_company_id and p.token=candidate and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate'))) limit 201) probe;
 end if;
 if candidate is null or candidate_count>200 or (cardinality(terms)=1 and search_private.number(terms[1]) is not null) then
  return search_private.search_broad_documents(p_company_id,p_direction,p_query,p_limit,p_offset,payments);
 end if;
 -- Equality postings narrow rows before expensive source checks; the complete
 -- unit predicate below enforces every term and the same-original-line rule.
 with candidate_units as (
  select i.* from search_private.invoice_postings p join search_private.invoice_units i
   on i.source=p.source and i.document_id=p.document_id and i.unit_key=p.unit_key
  where candidate is not null and p.company_id=p_company_id and p.token=candidate
  union all
  select i.* from search_private.invoice_units i where candidate is null and i.company_id=p_company_id
 ), candidates as materialized (
  select i.source,i.document_id,i.company_id,i.unit_key,
   case when cardinality(terms)=0 and cardinality(phrases)=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) then 'filtri_documento' else i.field end field,
   i.line,
   case when cardinality(terms)=0 and cardinality(phrases)=0 and not exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) then (select string_agg((flt.v->>'field')||(flt.v->>'operator')||(flt.v->>'value'),' · ') from jsonb_array_elements(p_query->'filters') flt(v)) else i.original end original,
   search_private.unit_rank(i.scope,i.line) + case when i.scope='original' and cardinality(terms)>0 and i.tokens=terms then 20 else 0 end score
  from candidate_units i
  where i.company_id=p_company_id and ((p_direction='ricevute' and i.source='ricevute') or (p_direction='emesse' and i.source in ('native','importate')))
   and (cardinality(terms)>0 or cardinality(phrases)>0 or exists(select 1 from jsonb_array_elements(p_query->'filters') flt(v) where flt.v->>'field' in ('prezzo','iva','articolo')) or i.unit_key='document')
   and i.field not in ('copertura_xml','copertura_dati') and i.tokens @> terms and not(i.tokens && exclusions)
   and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(i.tokens,' ')||' ')=0)
 ), numeric_candidates as (
  select d.source,d.id document_id,d.company_id,a.unit_key,a.field,a.line,a.amount::text original,90 score
  from search_private.documents d
  cross join lateral search_private.financial_units(d.doc,d.source) a
  where cardinality(terms)=1 and search_private.number(terms[1]) is not null
   and cardinality(phrases)=0 and cardinality(exclusions)=0
   and d.company_id=p_company_id and ((p_direction='ricevute' and d.source='ricevute') or (p_direction='emesse' and d.source in ('native','importate')))
   and a.amount=search_private.number(terms[1])
 ), combined as (
  select c.source,c.document_id,c.company_id,c.unit_key,c.field,c.line,c.original,c.score from candidates c
  union all select * from numeric_candidates
 ), ranked_matches as (
  select d.*,c.field,c.line,c.original,c.score,c.unit_key,
   row_number() over(partition by d.source,d.id order by c.score desc,c.unit_key,c.field) rn
  from combined c join search_private.documents d on d.source=c.source and d.id=c.document_id and d.company_id=c.company_id
  where search_private.filters_match(d.doc,d.source,c.unit_key,p_query->'filters',payments)
 ), matched as (
  select d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo,payments->(d.source||'|'||d.id::text)payment_info,max(d.score) score,
   count(*)::integer match_count,
   jsonb_agg(jsonb_build_object('field',d.field,'line',d.line,'text',left(d.original,400),'origin',search_private.match_origin(d.source,d.id,p_company_id,d.unit_key)) order by d.score desc,d.unit_key,d.field) filter(where d.rn<=5) matches
  from ranked_matches d
  group by d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo
 ), page as (select * from matched order by score desc,data desc,id,source limit p_limit+1 offset p_offset),
 chosen as (select * from page order by score desc,data desc,id,source limit p_limit)
 select jsonb_build_object('results',coalesce((select jsonb_agg(to_jsonb(chosen) order by score desc,data desc,id,source) from chosen),'[]'::jsonb),
  'hasMore',(select count(*)>p_limit from page),
  'coverage',jsonb_build_object('version',1,'scope','Fatture, testi degli allegati già acquisiti e documenti collegati esplicitamente','partial',true,
    'limitations',jsonb_build_array('I file senza testo acquisito non vengono riletti','I documenti collegati non dimostrano fatturazione, consegna o pagamento')))
 into answer;
 return answer;
end $$;
revoke all on function public.search_invoice_documents(uuid,text,jsonb,integer,integer) from public,anon;
grant execute on function public.search_invoice_documents(uuid,text,jsonb,integer,integer) to authenticated;

-- Bounded, resumable initial backfill, callable by the database owner ONLY.
-- Run repeatedly per source/company, keeping returned last_id, outside user imports.
create or replace function search_private.backfill(src text,company uuid,after_id uuid default null,batch_size integer default 100)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ids uuid[]; doc uuid;
begin
 if batch_size is null or src is null or company is null or batch_size not between 1 and 500 or src not in ('ricevute','native','importate') then raise exception 'Invalid backfill batch'; end if;
 if src='ricevute' then select array_agg(id order by id) into ids from (select f.id from public.fatture_ricevute f where f.company_id=company and (after_id is null or f.id>after_id) order by f.id limit batch_size) page;
 elsif src='native' then select array_agg(id order by id) into ids from (select f.id from public.documenti_fiscali f where f.company_id=company and (after_id is null or f.id>after_id) order by f.id limit batch_size) page;
 else select array_agg(id order by id) into ids from (select f.id from public.invoices f where f.company_id=company and (after_id is null or f.id>after_id) order by f.id limit batch_size) page; end if;
 foreach doc in array coalesce(ids,'{}') loop perform search_private.try_index_invoice(src,doc); end loop;
 return jsonb_build_object('processed',coalesce(cardinality(ids),0),'last_id',ids[cardinality(ids)],
  'indexed',(select count(*) from search_private.invoice_units u where u.source=src and u.company_id=company and u.unit_key='document' and u.document_id=any(coalesce(ids,'{}'))),
  'failed',(select count(*) from search_private.index_errors e where e.source in(src,'extensions:'||src)and e.company_id=company and e.document_id=any(coalesce(ids,'{}'))));
end $$;
revoke all on function search_private.backfill(text,uuid,uuid,integer) from public,anon,authenticated;
-- PostgreSQL grants EXECUTE to PUBLIC by default for new functions.
-- Keep only the explicit authenticated grants above, including after reinstallation.
revoke all on all functions in schema search_private from public,anon;

-- Common queries first find the 25+1 document IDs, then build evidence only
-- for that page. Four lexical bands + one monetary band preserve global rank.
create or replace function search_private.search_broad_documents(p_company_id uuid,p_direction text,p_query jsonb,p_limit integer,p_offset integer,payments jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare terms text[];phrases text[];excluded text[];candidate text;filters jsonb;numeric_value numeric;
 metadata_only boolean;row_filters boolean;bands integer[];band integer;remaining integer;probe integer;
 gathered jsonb='[]';skip_keys text[]='{}';rec record;answer jsonb;
begin
 -- The public entry point validates the full contract; this non-exposed helper
 -- also bounds work if called directly from an authenticated SQL session.
 if auth.uid() is null or p_company_id is null or p_direction not in ('ricevute','emesse') or p_direction is null then raise exception 'Parametri ricerca non validi' using errcode='22023';end if;
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 10000 or p_query->>'version' is distinct from '1' then raise exception 'Limiti ricerca non validi' using errcode='22023';end if;
 if jsonb_typeof(p_query->'terms') is distinct from 'array' or jsonb_typeof(p_query->'phrases') is distinct from 'array' or jsonb_typeof(p_query->'excluded') is distinct from 'array' or jsonb_typeof(p_query->'filters') is distinct from 'array' then raise exception 'Query non valida' using errcode='22023';end if;
 if jsonb_array_length(p_query->'terms')+jsonb_array_length(p_query->'phrases')+jsonb_array_length(p_query->'excluded')>20 or jsonb_array_length(p_query->'filters')>10 then raise exception 'Query troppo complessa' using errcode='22023';end if;
 select coalesce(array_agg(value),'{}') into terms from jsonb_array_elements_text(p_query->'terms');
 select coalesce(array_agg(value),'{}') into phrases from jsonb_array_elements_text(p_query->'phrases');
 select coalesce(array_agg(value),'{}') into excluded from jsonb_array_elements_text(p_query->'excluded');
 filters:=p_query->'filters';candidate:=search_private.candidate_token(terms,phrases);
 row_filters:=exists(select 1 from jsonb_array_elements(filters) f where f->>'field' in ('prezzo','iva','articolo'));
 metadata_only:=cardinality(terms)=0 and cardinality(phrases)=0 and not row_filters;
 numeric_value:=case when cardinality(terms)=1 and cardinality(phrases)=0 and cardinality(excluded)=0 then search_private.number(terms[1]) end;
 if metadata_only then bands:=array[60];
 elsif cardinality(terms)=0 then bands:=array[100,60,50,40];
 elsif numeric_value is not null then bands:=array[120,100,90,80,60,50,40];
 else bands:=array[120,100,80,60,50,40];end if;
 foreach band in array bands loop
  remaining:=p_offset+p_limit+1-jsonb_array_length(gathered);
  exit when remaining<=0;
  probe:=201;
  if candidate is not null and band<>90 then
   -- Exact bands are empty immediately when the indexed token count differs.
   select count(*) into probe from (
    select 1 from search_private.invoice_postings p
    where p.company_id=p_company_id and p.token=candidate and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
     and (band not in (120,80) or p.token_count=cardinality(terms))
     and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
    limit 201
   ) limited;
  end if;
  if probe=0 then continue;end if;
  if probe<=200 and candidate is not null and band<>90 then
   -- A rare higher-ranked exact result must precede newer broad results,
   -- without scanning all document headers to locate that rare result.
   for rec in
    select d.source,d.id,d.data
    from search_private.invoice_postings p join search_private.invoice_units u
     on u.source=p.source and u.document_id=p.document_id and u.unit_key=p.unit_key
    join search_private.documents d on d.source=p.source and d.id=p.document_id and d.company_id=p.company_id
    where p.company_id=p_company_id and p.token=candidate and p.rank_base=case band when 120 then 100 when 80 then 60 else band end
     and (band not in (120,80) or p.token_count=cardinality(terms))
     and ((p_direction='ricevute' and p.source='ricevute') or (p_direction='emesse' and p.source in ('native','importate')))
     and not((d.source||'|'||d.id::text)=any(skip_keys))
     and u.field not in ('copertura_xml','copertura_dati') and u.tokens @> terms and not(u.tokens && excluded)
     and ((band in (120,80) and u.tokens=terms) or (band in (100,60) and (cardinality(terms)=0 or u.tokens<>terms)) or band in (50,40))
     and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
     and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
    group by d.source,d.id,d.data order by d.data desc,d.id,d.source limit remaining
   loop
    gathered:=gathered||jsonb_build_object('source',rec.source,'id',rec.id,'data',rec.data,'score',band);
    skip_keys:=array_append(skip_keys,rec.source||'|'||rec.id::text);
   end loop;
  else
   -- The partial metadata index supplies document/date order before LATERAL
   -- checks. OFFSET 0 prevents hoisting the per-document search above LIMIT.
   for rec in
    select d.source,d.id,d.data
    from (
     select h.source,h.document_id,h.company_id,h.document_date,h.unit_key from search_private.invoice_units h
     where h.unit_key='document' and h.company_id=p_company_id
      and ((p_direction='ricevute' and h.source='ricevute') or (p_direction='emesse' and h.source in ('native','importate')))
      and not((h.source||'|'||h.document_id::text)=any(skip_keys))
     order by h.document_date desc,h.document_id,h.source offset 0
    ) h
    join lateral (select d.* from search_private.documents d where d.source=h.source and d.id=h.document_id and d.company_id=h.company_id offset 0) d on true
    join lateral (
     select 1 from search_private.invoice_units u
     where band<>90 and u.source=h.source and u.document_id=h.document_id
      and u.field not in ('copertura_xml','copertura_dati')
      and (not metadata_only or u.unit_key='document')
      and (metadata_only or search_private.unit_rank(u.scope,u.line)=case band when 120 then 100 when 80 then 60 else band end)
      and u.tokens @> terms and not(u.tokens && excluded)
      and (metadata_only or (band in (120,80) and u.tokens=terms) or (band in (100,60) and (cardinality(terms)=0 or u.tokens<>terms)) or band in (50,40))
      and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
      and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
     union all
     select 1 from search_private.financial_units(d.doc,d.source) a
     where band=90 and a.amount=numeric_value and search_private.filters_match(d.doc,d.source,a.unit_key,filters,payments)
     limit 1 offset 0
    ) hit on true
    where h.unit_key='document' and h.company_id=p_company_id
     and ((p_direction='ricevute' and h.source='ricevute') or (p_direction='emesse' and h.source in ('native','importate')))
     and not((h.source||'|'||h.document_id::text)=any(skip_keys))
    order by h.document_date desc,h.document_id,h.source limit remaining
   loop
    gathered:=gathered||jsonb_build_object('source',rec.source,'id',rec.id,'data',rec.data,'score',band);
    skip_keys:=array_append(skip_keys,rec.source||'|'||rec.id::text);
   end loop;
  end if;
 end loop;
 with chosen as materialized (
  select g.source,g.id,g.score from jsonb_to_recordset(gathered) g(source text,id uuid,data date,score integer)
  order by g.score desc,g.data desc,g.id,g.source limit p_limit offset p_offset
 ), page_documents as materialized (
  select d.*,g.score from chosen g join search_private.documents d on d.source=g.source and d.id=g.id and d.company_id=p_company_id
 ), all_hits as (
  select d.source,d.id,
   case when metadata_only then 'filtri_documento' else u.field end field,u.line,u.unit_key,
   case when metadata_only then (select string_agg((f->>'field')||(f->>'operator')||(f->>'value'),' · ') from jsonb_array_elements(filters) f) else u.original end original,
   search_private.unit_rank(u.scope,u.line)+case when u.scope='original' and cardinality(terms)>0 and u.tokens=terms then 20 else 0 end score
  from page_documents d join search_private.invoice_units u on u.source=d.source and u.document_id=d.id
  where u.field not in ('copertura_xml','copertura_dati') and (not metadata_only or u.unit_key='document')
   and u.tokens @> terms and not(u.tokens && excluded)
   and not exists(select 1 from unnest(phrases) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
   and search_private.filters_match(d.doc,d.source,u.unit_key,filters,payments)
  union all
  select d.source,d.id,a.field,a.line,a.unit_key,a.amount::text,90
  from page_documents d cross join lateral search_private.financial_units(d.doc,d.source) a
  where numeric_value is not null and a.amount=numeric_value and search_private.filters_match(d.doc,d.source,a.unit_key,filters,payments)
 ), ranked_hits as (
  select a.*,row_number() over(partition by a.source,a.id order by a.score desc,a.unit_key,a.field) rn from all_hits a
 ), summaries as (
  select source,id,count(*)::integer match_count,
   jsonb_agg(jsonb_build_object('field',field,'line',line,'text',left(original,400),'origin',search_private.match_origin(source,id,p_company_id,unit_key)) order by score desc,unit_key,field) filter(where rn<=5) matches
  from ranked_hits group by source,id
 ), results as (
  select d.source,d.id,d.numero,d.data,d.controparte,d.totale,d.stato,d.tipo,d.score,payments->(d.source||'|'||d.id::text)payment_info,s.match_count,s.matches
  from page_documents d join summaries s on s.source=d.source and s.id=d.id
 )
 select jsonb_build_object('results',coalesce((select jsonb_agg(to_jsonb(r) order by score desc,data desc,id,source) from results r),'[]'::jsonb),
  'hasMore',jsonb_array_length(gathered)>p_offset+p_limit,
  'coverage',jsonb_build_object('version',1,'scope','Fatture, testi degli allegati già acquisiti e documenti collegati esplicitamente','partial',true,
    'limitations',jsonb_build_array('I file senza testo acquisito non vengono riletti','I documenti collegati non dimostrano fatturazione, consegna o pagamento')))
 into answer;
 return answer;
end $$;
revoke all on function search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb) from public,anon;
grant execute on function search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb) to authenticated;
