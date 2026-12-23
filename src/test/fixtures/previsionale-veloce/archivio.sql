-- Archivio finto per i test di 20300118163700_previsionale_scadenzario_veloci: tabelle ridotte alle colonne che le
-- funzioni leggono, permessi «a comando» (impostazioni t.*) e righe inventate, sempre le stesse a ogni giro.
-- Una funzione qui sotto ne chiama una che il test carica dopo.
set check_function_bodies = off;
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private; create schema fatture_verifica_accesso;
create type public.app_role as enum ('super_admin','company_admin','company_staff');

-- Un numero fra 0 e n-1 che dipende solo dal testo, e un id che dipende solo da nome e numero.
create function public.caso(seme text, n integer) returns integer language sql immutable as $$ select (abs(hashtext(seme)::bigint) % n)::integer $$;
create function public.uid(tipo text, n integer) returns uuid language sql immutable as $$ select md5(tipo||':'||n)::uuid $$;
create function public.acceso(nome text) returns boolean language sql stable as $$ select coalesce(current_setting('t.'||nome,true),'')='si' $$;
-- Il risultato di una lettura come testo, righe nell'ordine restituito; oppure il suo rifiuto.
create function public.esito(lettura text) returns text language plpgsql as $$
declare r text;
begin
  execute 'select coalesce(string_agg(x::text, E''\n''), ''(vuoto)'') from ('||lettura||') x' into r;
  return r;
exception when others then return sqlstate||' '||sqlerrm;
end $$;
create sequence public.conta_catena; create sequence public.conta_crediti; create sequence public.conta_commessa;
create sequence public.conta_azienda;

create table public.orders(id uuid primary key, company_id uuid, order_code text, client_company text, client_name text, deleted_at timestamptz,
  order_type text, valorizzazione text, total_amount numeric, vat_rate numeric, payment_type text, financing_cost_mode text, financing_cost numeric,
  created_at timestamptz default '2026-01-01', updated_at timestamptz default '2026-01-02',
  deposit_amount numeric, deposit_paid boolean, deposit_paid_date date, deposit_expected_date date,
  deposit_2_amount numeric, deposit_2_paid boolean, deposit_2_paid_date date, deposit_2_expected_date date,
  financing_amount numeric, financing_paid boolean, financing_paid_date date, financing_expected_date date,
  balance_amount numeric, balance_paid boolean, balance_paid_date date, balance_expected_date date);
create view public.orders_visibili as select * from public.orders;
create table public.order_installments(id uuid primary key, order_id uuid, type text, position integer, label text, amount numeric, is_paid boolean,
  paid_date date, expected_date date, documento_fiscale_id uuid, invoice_id uuid, documento_quota_lorda numeric);
create table public.ordini_variazione(order_id uuid, status text, impatto_economico numeric, offline_signed_on date, firmato_il timestamptz,
  approval_recorded_at timestamptz, richiesto_il timestamptz, created_at timestamptz);
create table public.unita_immobiliari(id uuid, company_id uuid, order_id uuid, stato_vendita text);
create table public.unita_movimenti(unita_id uuid, tipo text, importo numeric, stornato_at timestamptz);
create table public.documenti_fiscali(id uuid primary key, company_id uuid, ordine_id uuid, numero text, tipo text, stato text, sdi_stato text,
  totale_documento numeric, totale_da_pagare numeric, importo_pagato numeric, pagato_at timestamptz, data_scadenza date, deleted_at timestamptz);
create table public.fattura_ordine(company_id uuid, fattura_id uuid, ordine_id uuid);
create table private.fattura_commessa_quote(company_id uuid, fattura_id uuid, ordine_id uuid);
create table private.fattura_collisioni_pendenti(company_id uuid, archivio_a text, id_a uuid, archivio_b text, id_b uuid);
create table public.movimenti_cassa_native(id uuid, company_id uuid, documento_id uuid, data_movimento date, created_at timestamptz, importo numeric, tipo text);
create table public.invoices(id uuid primary key, company_id uuid, order_id uuid, invoice_number text, total numeric, status text, paid_amount numeric,
  payment_date date, due_date date, deleted_at timestamptz, document_type text, credited_invoice_id uuid, external_provider text);
create view public.documenti_fiscali_elenco_con_importate as
  select id, company_id, 'importata'::text origine, deleted_at, total totale_da_pagare, paid_amount importo_pagato from public.invoices;
create table public.suppliers(id uuid primary key, company_id uuid, name text);
create table public.company_costs(id uuid primary key, company_id uuid, supplier_id uuid, is_paid boolean, paid_date date, annullato_il timestamptz);
create table public.fatture_ricevute(id uuid primary key, company_id uuid, company_cost_id uuid, numero_fattura text, cedente_ragione_sociale text,
  tipo_documento text, stato text, data_fattura date, netto_a_pagare numeric, totale_documento numeric, imponibile_totale numeric, iva_totale numeric,
  ritenuta_importo numeric, riepilogo_iva jsonb, piano_pagamento jsonb, pagata_il date);
create table public.rate_fornitori(id uuid primary key, company_id uuid, company_cost_id uuid, fattura_ricevuta_id uuid, numero integer, importo numeric,
  scadenza date, metodo text, stato text, pagata_il date, updated_at timestamptz);
create table public.prima_nota_entries(id uuid primary key, company_id uuid, cost_id uuid, order_id uuid, scadenza_id uuid, bank_transaction_id uuid,
  direction text, amount numeric, entry_date date, reversal_of uuid);
create table public.bank_reconciliations(id uuid primary key, company_id uuid, transaction_id uuid, prima_nota_id uuid, matched_amount numeric,
  rata_fornitore_id uuid, fattura_ricevuta_id uuid, unmatched_at timestamptz, payment_source jsonb);
create table public.note_credito_storni(company_id uuid, fattura_id uuid, importo numeric);
create table public.scadenze(id uuid primary key, company_id uuid, order_id uuid, cost_id uuid, invoice_id uuid, tipo text, direction text, description text,
  amount numeric, due_date date, paid_amount numeric, paid_date date, status text, payment_method text, notes text, is_auto_generated boolean,
  auto_source text, created_at timestamptz, updated_at timestamptz);

-- Chi è l'utente e cosa può fare: ogni risposta dipende da un'impostazione.
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.utente',true),'')::uuid $$;
-- I permessi sull'azienda in un numero solo, un bit ciascuno, per provarli tutti.
create function public.bit(n integer) returns boolean language sql stable as $$ select (coalesce(nullif(current_setting('t.bit',true),''),'0')::integer >> n) & 1 = 1 $$;
create function public.utente_bloccato() returns boolean language sql stable as $$ select public.bit(0) $$;
create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $$ select case $2 when 'super_admin' then public.bit(1) when 'company_admin' then public.bit(9) else false end $$;
create function public.user_can_read_accountant_company(uuid) returns boolean language sql stable as $$ select public.bit(2) $$;
create function public.get_my_company_id() returns uuid language plpgsql stable as $$ begin
  perform pg_catalog.nextval('public.conta_azienda'); return case when public.bit(3) then public.uid('azienda',1) end; end $$;
create function public.get_user_company_id(uuid) returns uuid language sql stable as $$ select public.get_my_company_id() $$;
create function public.puo_vedere_scadenze(uuid) returns boolean language sql stable as $$ select public.bit(12) $$;
create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select public.bit(4) $$;
create function public.aziende_con_permesso(text) returns uuid[] language sql stable as $$ select case when public.bit(case $1 when 'can_manage_purchasing' then 11 else 5 end) then array[public.uid('azienda',1)] else '{}'::uuid[] end $$;
create function public.aziende_con_uno_dei_permessi(text[]) returns uuid[] language sql stable as $$ select case when public.bit(
  case when 'can_view_employees'=any($1) then 6 when 'can_view_tickets'=any($1) then 7 else 8 end) then array[public.uid('azienda',1)] else '{}'::uuid[] end $$;
create function public.commercial_ancestor_access(uuid, jsonb, text default 'view') returns boolean language sql stable as $$
  select case when public.acceso('commerciale_nullo') then null else not public.acceso('commerciale_negato') or public.caso($2->>'id',2)=0 end $$;
create function public.ai_is_service_role() returns boolean language sql stable as $$ select public.acceso('servizio') $$;
create function public.e_amministratore_di(uuid) returns boolean language sql stable as $$ select public.acceso('amministratore') $$;
create function public.has_permission(uuid, text) returns boolean language sql stable as $$ select case $2 when 'can_view_forecast' then public.bit(10) else public.acceso('prima_nota') end $$;
create function public.user_can_access_company(uuid) returns boolean language sql stable as $$ select not public.acceso('fuori') $$;
create function public.puo_gestire_documento_fiscale(uuid, text) returns boolean language sql stable as $$ select public.acceso('fiscale') $$;
create table private.commercial_rpc_versions(firma text);
create function private.commercial_ancestor_coppia(p_actor uuid, p_company uuid, p_row jsonb, p_action text, p_depth integer, p_seen text[])
  returns table(allowed boolean, values_allowed boolean) language plpgsql stable as $$
begin
  perform pg_catalog.nextval('public.conta_catena');
  values_allowed := case public.caso((p_row->>'id')||'v',5) when 0 then false when 1 then null else true end;
  allowed := case when p_action='view_values' then values_allowed else case public.caso((p_row->>'id')||'a',5) when 0 then false when 1 then null else true end end;
  return next;
end $$;
create function private.commercial_ancestor_allowed(p_actor uuid, p_company uuid, p_row jsonb, p_action text, p_depth integer default 0, p_seen text[] default '{}')
  returns boolean language sql stable as $$ select a.allowed from private.commercial_ancestor_coppia(p_actor,p_company,p_row,p_action,p_depth,p_seen) a $$;

-- I controlli e i conti che le funzioni dei crediti chiamano.
create function private.office_visible_order(p_id uuid) returns boolean language sql stable as $$ select public.caso(p_id::text||'vede',7)<>0 $$;
create function private.office_order_rights(p_id uuid) returns jsonb language sql stable as $$ select case public.caso(p_id::text||'diritti',5) when 0 then null
  when 1 then '{}'::jsonb when 2 then '{"amounts":false}'::jsonb else '{"amounts":true}'::jsonb end $$;
create function private.fattura_commessa_commerciale_visibile(p_company uuid, p_ordine uuid) returns boolean language plpgsql stable as $$ begin
  perform pg_catalog.nextval('public.conta_commessa');
  return exists(select 1 from public.orders o where o.id=p_ordine and o.company_id=p_company and o.deleted_at is null) and public.caso(p_ordine::text||'commerciale',8)<>0; end $$;
create function private.fattura_quota_stato(p_company uuid, p_fattura uuid, p_ordine uuid) returns table(stato text, importo numeric) language sql stable as $$
  select case when public.acceso('incerte') and public.caso(p_fattura::text||'incerta',9)=0 then 'da_verificare' when n.quante=1 then 'intera'
      when public.caso(p_fattura::text||p_ordine::text,9)=0 then 'esclusa' else 'quota' end,
    round(abs(d.totale_documento)*(1+public.caso(p_ordine::text||p_fattura::text,3))/7,2)
  from public.documenti_fiscali d cross join lateral (select count(*) quante from (select d.ordine_id id where d.ordine_id is not null
    union select f.ordine_id from public.fattura_ordine f where f.fattura_id=d.id
    union select q.ordine_id from private.fattura_commessa_quote q where q.fattura_id=d.id) x) n
  where d.id=p_fattura and d.company_id=p_company $$;
create function public.documento_stornato_totale(p_documento uuid) returns numeric language sql stable as $$ select case when public.caso(p_documento::text||'nota',4)=0 then 41.5 else 0 end $$;
create function private.fattura_note_per_commessa(p_company uuid, p_fattura uuid) returns table(ordine_id uuid, importo numeric) language sql stable as $$
  select f.ordine_id,round(41.5/3,2) from public.fattura_ordine f where f.fattura_id=p_fattura and f.company_id=p_company $$;
create function private.fattura_nc_importate_importo(p_company uuid, p_invoice uuid) returns numeric language plpgsql stable as $$
declare n numeric; quante integer; begin
  select coalesce(sum(nc.total),0),count(*) into n,quante from public.invoices nc where nc.credited_invoice_id=p_invoice
    and nc.document_type in ('credit_note','nota_credito') and nc.deleted_at is null and coalesce(nc.status,'')<>'cancelled';
  if quante>0 and public.acceso('nota_riservata') then raise exception 'Credito non disponibile con i permessi correnti' using errcode='42501'; end if;
  return n; end $$;
create function private.fattura_riparto_monotono(p_pesi numeric[], p_importo numeric) returns numeric[] language sql immutable as $$
  select array_agg(floor(x.peso*p_importo/greatest(1,(select sum(y) from unnest(p_pesi) y)))+x.n order by x.n) from unnest(p_pesi) with ordinality x(peso,n) $$;
create function private.fattura_incasso_da_ledger(p_company uuid, p_doc uuid, p_order uuid, p_credito numeric, p_pagato numeric, p_bucket bigint, p_riparto numeric)
  returns numeric language sql stable as $$ select case when p_bucket<=1 then p_riparto else p_riparto+p_bucket/1000.0+p_credito-p_pagato end $$;
create function fatture_verifica_accesso.collisione_riga(p_company uuid, p_archivio text, p_id uuid) returns boolean language plpgsql stable as $$ begin
  if exists(select 1 from private.fattura_collisioni_pendenti s where s.company_id=p_company and ((s.archivio_a,s.id_a)=(p_archivio,p_id) or (s.archivio_b,s.id_b)=(p_archivio,p_id))) then
    raise exception 'Documenti potenzialmente sovrapposti: riepilogo da verificare' using errcode='P0001'; end if;
  return true; end $$;
create function private.quote_fattura_rate(p_documento uuid) returns table(rata_id uuid, order_id uuid, quota_lorda numeric, inizio numeric, fine numeric, incassato numeric, non_esigibile numeric)
  language sql stable as $$ select i.id,i.order_id,i.documento_quota_lorda,sum(i.documento_quota_lorda) over w-i.documento_quota_lorda,sum(i.documento_quota_lorda) over w,10::numeric,1::numeric
  from public.order_installments i where i.documento_fiscale_id=p_documento and i.documento_quota_lorda is not null window w as (order by i.position,i.id) $$;
create function private.scadenzario_crediti_a_misura(p_company uuid) returns table(order_id uuid, documento_id uuid, invoice_id uuid, numero text,
  da_pagare_originale numeric, credito_lordo numeric, pagato_lordo numeric, pagato_il date, scadenza date) language plpgsql stable as $$ begin
  perform pg_catalog.nextval('public.conta_crediti');
  return query select o.id,case when k<3 then public.uid('misura'||o.id,k) end,case when k=3 then public.uid('misura'||o.id,k) end,'M'||k,500.0+k,450.0+k,
    case k when 1 then 0 when 2 then 100.25 else 453 end,case when k>1 then date '2026-06-10' end,date '2026-07-01'+k
  from public.orders o cross join generate_series(1,3) k
  where o.company_id=p_company and o.deleted_at is null and o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura' order by o.id,k; end $$;

-- Fornitori: quote di banca, anticipi compensati, tipi di documento.
create function public.fornitore_quote_per_scadenze(p_company uuid) returns table(costo_id uuid, rata_id uuid, importo numeric) language plpgsql stable as $$ begin
  if public.acceso('quote_negate') then raise exception 'Quote non disponibili' using errcode='42501'; end if;
  return query select r.company_cost_id,r.id,round(coalesce(r.importo,100)*(1+public.caso(r.id::text,4))/3,2) from public.rate_fornitori r
    where r.company_id=p_company and public.caso(r.id::text||'quota',4)=0
  union all select c.id,null::uuid,75.5 from public.company_costs c where c.company_id=p_company and public.caso(c.id::text||'quota',5)=0; end $$;
create function public.previsionale_compensazioni_anticipi(p_company uuid, p_al date) returns table(cost_id uuid, amount numeric) language plpgsql stable as $$ begin
  if public.acceso('anticipi_negati') then raise exception 'Anticipi non disponibili' using errcode='42501'; end if;
  return query select c.id,(20+k)::numeric from public.company_costs c cross join generate_series(1,2) k where c.company_id=p_company and public.caso(c.id::text||'anticipo',4)=0; end $$;
create function private.anticipi_compensazioni_al(uuid, date) returns table(costo_id uuid, importo numeric) language sql stable as $$ select a.cost_id,a.amount from public.previsionale_compensazioni_anticipi($1,$2) a $$;
-- La stessa lettura per chi passa dai permessi di riga: le quote grezze, il permesso su un costo (testo vero) e il contratto delle regole.
create function private.commercial_raw_rpc_1(p_company uuid) returns table(costo_id uuid, rata_id uuid, importo numeric, rettifica_totale numeric) language sql stable as $$
  select r.company_cost_id,r.id,round(coalesce(r.importo,100)/3,2),case when public.caso(r.id::text||'rettifica',3)=0 then 5.5 else 0 end from public.rate_fornitori r where public.caso(r.id::text||'grezza',2)=0
  union all select c.id,public.uid('rata sparita',1),9.9,0 from public.company_costs c where public.caso(c.id::text||'sparita',6)=0
  union all select c.id,r.id,8.8,0 from public.company_costs c join public.rate_fornitori r on r.id=public.uid('ratafornitore2',1) where public.caso(c.id::text||'altrui',6)=0
  union all select c.id,null::uuid,75.5,1 from public.company_costs c where public.caso(c.id::text||'senza rata',5)=0 $$;
create function private.costo_saldo_native_read(r public.company_costs) returns boolean language sql stable security definer set search_path to 'pg_catalog', 'public' as $$
 select not public.utente_bloccato()and public.commercial_ancestor_access((r).company_id,to_jsonb(r))and(
 (public.has_role(auth.uid(),'company_admin'::public.app_role)and(r).company_id=public.get_user_company_id(auth.uid()))
 or(r).company_id=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
 or(public.has_permission(auth.uid(),'can_view_forecast')and(r).company_id=public.get_user_company_id(auth.uid()))
 or public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company((r).company_id)) $$;
create function private.ricevute_reader_policy_contract() returns void language sql stable as $$ select null::void $$;
create function private.fornitore_quote_banca(uuid, uuid, uuid) returns numeric language sql stable as $$ select 0::numeric $$;
create function public.e_nota_credito_ricevuta(text) returns boolean language sql immutable as $$ select $1 is not distinct from 'TD04' $$;
create function public.e_autofattura_ricevuta(text) returns boolean language sql immutable as $$ select $1 is not distinct from 'TD17' $$;

-- Saldi: il contratto delle regole e il conto vero sono provati altrove, qui contano permessi e rifiuti.
create function private.scadenze_saldi_policy_contract() returns void language sql stable as $$ select null::void $$;
create function private.scadenze_saldi_core_scoped(p_company uuid, p_ids uuid[]) returns table(id uuid, company_id uuid, invoice_id uuid, amount numeric, paid_amount numeric,
  status text, paid_date date, piano_nc_da_verificare boolean, credit_note_applied boolean) language sql stable as $$
  select s.id,s.company_id,s.invoice_id,s.amount,s.paid_amount,s.status,s.paid_date,false,case when s.notes='senza saldo' then null else false end from public.scadenze s where s.company_id=p_company and s.id=any(p_ids) $$;

-- Le righe. L'azienda 1 è quella che si legge; la 2 non deve comparire mai.
insert into public.orders(id,company_id,order_code,client_company,client_name,deleted_at,order_type,valorizzazione,total_amount,vat_rate,payment_type,financing_cost_mode,financing_cost,
  deposit_amount,deposit_paid,deposit_paid_date,deposit_expected_date,deposit_2_amount,deposit_2_paid,deposit_2_paid_date,deposit_2_expected_date,
  financing_amount,financing_paid,financing_paid_date,financing_expected_date,balance_amount,balance_paid,balance_paid_date,balance_expected_date)
select uid('commessa',n),uid('azienda',case when n%12=0 then 2 else 1 end),'C-'||n,case when n%3=0 then 'Ditta '||n end,'Cliente '||n,case when n%11=0 then timestamptz '2026-06-01' end,
  case when n%4=0 then 'appaltatore_lavoro' else 'standard' end,case when n%8=0 then 'a_misura' else 'a_corpo' end,1000+caso('totale'||n,9000)+n/100.0,case when n%5=0 then null else (array[4,10,22])[1+n%3] end,
  case n%6 when 3 then 'financing' when 1 then null else 'standard' end,case n%18 when 3 then 'trattenuto' when 9 then 'separato' end,caso('costo'||n,300),
  300+n,n%4=2,date '2026-03-01'+n,date '2026-02-01'+n,100+n,n%4=3,date '2026-04-01'+n,date '2026-04-01'+n,
  200+n,n%5=1,date '2026-05-01'+n,date '2026-05-01'+n,400+n,n%7=1,case when n%2=0 then date '2026-06-01'+n end,date '2026-08-01'+n
from generate_series(1,70) n;
insert into public.order_installments select uid('rata'||n,k),uid('commessa',n),case when k=4 then 'balance' when k=2 and n%6=3 then 'financing' else 'deposit' end,k,'Rata '||k,
  50+caso('importo'||n||k,900)+k/100.0,caso('pagata'||n||k,3)=0,case when caso('pagata'||n||k,3)=0 and caso('data'||n||k,4)>0 then date '2026-05-01'+n end,
  case when caso('attesa'||n||k,5)>0 then date '2026-07-01'+n*k end,case when caso('documento'||n||k,3)=0 then uid('documento',n) end,case when caso('importata'||n||k,6)=0 then uid('importata',n) end,
  case when caso('quota'||n||k,6)=0 then 120.5 end
from generate_series(1,70) n cross join generate_series(1,4) k where n%3<>0 or n%6=3;
insert into public.ordini_variazione select uid('commessa',1+n%70),case when n%4=0 then 'bozza' else 'approvato' end,(caso('variante'||n,700)-200)::numeric,case when n%3=0 then date '2026-05-20'+n end,
  case when n%3=1 then timestamptz '2026-05-10 09:00+00'+n*interval '1 day' end,null,null,'2026-04-01' from generate_series(1,45) n;
insert into public.unita_immobiliari select uid('unita',n),uid('azienda',1),uid('commessa',n*7),(array['libera','prenotata','venduta'])[1+n%3] from generate_series(1,9) n;
insert into public.unita_movimenti select uid('unita',1+n%9),case when n%2=0 then 'permuta' else 'incasso' end,150+n,case when n%5=0 then now() end from generate_series(1,20) n;
insert into public.documenti_fiscali select uid('documento',n),uid('azienda',case when n%17=0 then 2 else 1 end),case when n%5=0 then null else uid('commessa',1+(n-1)%70) end,'FT-'||n,
  (array['fattura','TD01','nota_debito','preventivo','parcella','fattura'])[1+n%6],(array['emessa','consegnata','pagata','rifiutata','bozza'])[1+n%5],case when n%10 in (3,8) then (array[' ns ','NS','RC'])[1+n%3] end,
  1000+n,900+n+n/100.0,case n%4 when 0 then 0 when 1 then 900+n+n/100.0 when 2 then 333.33 end,case when n%4=1 then timestamptz '2026-08-01 10:00+00' end,date '2026-09-01'+n,case when n%19=0 then now() end
from generate_series(1,140) n;
insert into public.fattura_ordine select uid('azienda',1),uid('documento',n),uid('commessa',1+(n*k)%70) from generate_series(1,140) n cross join generate_series(2,3) k where n%3=0;
insert into private.fattura_commessa_quote select uid('azienda',1),uid('documento',n),uid('commessa',1+(n*5)%70) from generate_series(1,140) n where n%7=0;
insert into public.movimenti_cassa_native select uid('movimento',n),uid('azienda',1),uid('documento',1+n%70),date '2026-05-01'+n%90,timestamptz '2026-05-01'+n*interval '1 hour',40+n,case when n%6=0 then 'storno' else 'incasso' end from generate_series(1,160) n;
insert into public.invoices(id,company_id,order_id,invoice_number,total,status,paid_amount,payment_date,due_date,deleted_at,document_type)
select uid('importata',n),uid('azienda',case when n%23=0 then 2 else 1 end),case when n%9=0 then null else uid('commessa',1+n%70) end,'IM-'||n,300+n,(array['sent','paid','pagata','draft','overdue'])[1+n%5],case when n%3=0 then 120 end,
  case when n%2=0 then date '2026-06-01'+n end,date '2026-07-01'+n,case when n%29=0 then now() end,(array['invoice','fattura','parcella','ddt'])[1+n%4] from generate_series(1,120) n;
insert into public.invoices(id,company_id,invoice_number,total,status,document_type,credited_invoice_id)
select uid('nota',n),uid('azienda',1),'NC-'||n,25+n,case when n%6=0 then 'cancelled' else 'sent' end,case when n%5=0 then 'invoice' else 'nota_credito' end,uid('importata',n*3) from generate_series(1,30) n;
insert into public.suppliers select uid('fornitore',n),uid('azienda',case when n%5=0 then 2 else 1 end),'Fornitore '||n from generate_series(1,12) n;
insert into public.company_costs select uid('costo',n),uid('azienda',case when n%21=0 then 2 else 1 end),case when n%7=0 then null else uid('fornitore',1+n%12) end,n%6=0,null,case when n%13=0 then now() end from generate_series(1,110) n;
insert into public.fatture_ricevute select uid('ricevuta',n),uid('azienda',case when n%21=0 then 2 else 1 end),case when n%10=0 then null else uid('costo',1+(n-1)%110) end,'FR-'||n,case when n%3=0 then '' when n%3=1 then 'Ragione '||n end,
  (array['TD01','TD04','TD17','TD24',null,'TD01'])[1+n%6],(array['letta','contabilizzata','rifiutata','non_letta'])[1+n%4],date '2025-06-01'+n*3,case n%3 when 0 then null when 1 then 800+n else 5 end,
  case when n%8=0 then null when n%8=1 then 1100 else 1200+n end,1000,200+n%3,case n%5 when 0 then 50 when 1 then 99999 end,
  case n%5 when 0 then '[{"imposta":"100.00","esigibilita":"S"},{"imposta":"10.5","esigibilita":"I"}]'::jsonb when 1 then '[{"imposta":"7.35","esigibilita":"S"},{"imposta":"n.d.","esigibilita":"S"}]' when 2 then '{"imposta":"5"}' end,null,null
from generate_series(1,170) n;
insert into public.rate_fornitori select uid('ratafornitore'||n,k),uid('azienda',case when n%21=0 then 2 else 1 end),uid('costo',n),case when caso('conto'||n||k,6)=0 then null when caso('conto'||n||k,6)=1 and n<=60 then uid('ricevuta',n+110) else uid('ricevuta',n) end,
  case when caso('numero'||n||k,8)=0 then 1 else k end,case when caso('vuota'||n||k,15)=0 then null else 100+caso('quanto'||n||k,400)+k/100.0 end,case caso('quando'||n||k,7) when 0 then null when 1 then date '9999-12-31' else date '2026-10-01'+n%9+k*30 end,
  'MP05',(array['da_pagare','pagata','stornata','da_bloccare','richiamata','da_pagare'])[1+caso('stato'||n||k,6)],null,timestamptz '2026-09-01'+n*interval '1 minute'
from generate_series(1,110) n cross join generate_series(1,3) k where k<=1+n%3;
insert into public.prima_nota_entries select uid('nota_cassa',n),uid('azienda',case when n%31=0 then 2 else 1 end),case when n%9=0 then null else uid('costo',1+(n*7)%110) end,case when n%9=0 then uid('commessa',(1+n%10)*7) end,null,
  case when n%3=0 then uid('banca',1+n%25) end,case when n%5=0 or n%9=0 then 'entrata' else 'uscita' end,60+n/4.0,date '2026-10-01'+n%60,case when n%40=0 then uid('nota_cassa',n-9) end from generate_series(1,320) n;
insert into public.bank_reconciliations select uid('riconciliazione',n),uid('azienda',case when n%19=0 then 2 else 1 end),uid('banca',1+n%25),case when n%3>0 then uid('nota_cassa',1+(n*3)%320) end,30+n,
  case when n%2=0 then uid('ratafornitore'||(1+n%110),1) end,uid('ricevuta',1+n%110),case when n%11=0 then now() end,case when n%8=0 then null else jsonb_build_object('tipo',(array['quota_fornitore','rata_fornitore','altro'])[1+n%3]) end from generate_series(1,150) n;
insert into public.scadenze(id,company_id,order_id,cost_id,invoice_id,direction,description,amount,due_date,paid_amount,status,notes,auto_source)
select uid('scadenza',n),uid('azienda',case when n%14=0 then 2 else 1 end),case when n%6=0 then uid('commessa',1+n%70) end,case when n%4=0 then uid('costo',1+n%110) end,case when n%15=0 then uid('importata',n) end,case when n%3=0 then 'entrata' else 'uscita' end,'Scadenza '||n,
  100+n,date '2026-12-01'+n,n%7,(array['da_pagare','pagata','annullata'])[1+n%3],case when n%25=0 then 'Da [DOC:'||uid('documento',n)||']' end,case when n%10=1 then 'stipendio_cedolino' when n%10=2 then 'costo' end from generate_series(1,90) n;

-- Le parti costi e commesse dello scadenzario, ridotte: stessi punti di aggancio e stesso collegamento con le rate della funzione vera.
create function public.cruscotto_rate_da_incassare(p_company_id uuid) returns table(id text, order_id uuid, amount numeric, expected_date date) language sql stable as $$
  select coalesce(r.installment_id::text,'non-pianificato-'||r.order_id),r.order_id,r.residuo,r.expected_date from public.rate_da_incassare(p_company_id) r $$;
create function public.rimetti_fonte(p_cerca text default '', p_metti text default '') returns void language plpgsql as $fonte$
declare corpo text := $corpo$
begin
  return query
  with permesso_fonti as materialized (
    select p_company_id company_id where array[p_company_id]::uuid[] is not null
  ), costi as materialized (
    select c.* from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where c.company_id=p_company_id and c.annullato_il is null
      and not exists(select 1 from public.scadenze s where s.company_id=p_company_id and s.cost_id=c.id)
  ), quote as (
    select r.company_cost_id costo,r.id::text chiave,r.importo,nullif(r.scadenza,date '9999-12-31') data
    from public.rate_fornitori r where r.company_id=p_company_id and r.stato<>'stornata'
  )
  select costruita.*
  from costi c join quote q on q.costo=c.id
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object('id',md5('scadenzario:costo:'||c.id::text||':'||q.chiave)::uuid,
    'company_id',c.company_id,'direction','uscita','amount',q.importo,'due_date',q.data,'cost_id',c.id)) costruita
  where q.importo>0;

    return query
    with rate_commesse as materialized (
      select r.* from public.cruscotto_rate_da_incassare(p_company_id) r
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null
    ), scadenze_azienda as materialized (
      select s.order_id, s.direction, s.status, s.invoice_id, s.notes from public.scadenze s where s.company_id=p_company_id
    )
    select costruita.*
    from rate_commesse r
    join ordini o on o.id=r.order_id
    left join public.order_installments i on i.id::text=r.id and i.order_id=o.id
    cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object('id',md5('scadenzario:rata:'||r.id)::uuid,'company_id',o.company_id,
      'description',concat_ws(' — ',coalesce(i.label,'Importo da pianificare'),o.order_code,coalesce(o.client_company,o.client_name)),'amount',r.amount,'due_date',r.expected_date,'order_id',o.id)) costruita
    where r.amount>0
      and not exists(select 1 from scadenze_azienda s where s.order_id=o.id and s.direction='entrata' and s.status<>'annullata')
      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)
      and not exists(select 1 from scadenze_azienda s where s.notes like '%[DOC:'||coalesce(i.documento_fiscale_id::text,r.id)||']%');
end;
$corpo$;
begin
  if p_cerca<>'' then corpo := replace(corpo,p_cerca,p_metti); end if;
  execute format('create or replace function public.scadenzario_fonti(p_company_id uuid) returns setof public.scadenze language plpgsql stable set search_path=public,pg_temp as %L',corpo);
  execute format('create or replace function private.scadenzario_intervallo(p_company_id uuid,p_dal date,p_al date) returns setof public.scadenze language plpgsql stable set search_path=public,pg_temp as %L',
    replace(corpo,'c.annullato_il is null','c.annullato_il is null
      and c.id in (select rf.company_cost_id from public.rate_fornitori rf where rf.company_id=p_company_id and rf.scadenza between p_dal and p_al)'));
  execute format('create or replace function public.scadenzario_periodo(p_company_id uuid,p_dal date,p_al date) returns setof public.scadenze language plpgsql stable set search_path='''' as %L',
    format($p$ begin
      if (select md5(prosrc) from pg_catalog.pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)=%L then
        return query select * from private.scadenzario_intervallo(p_company_id,p_dal,p_al) s where s.due_date between p_dal and p_al;
      else raise exception 'Strada lunga'; end if; end $p$,md5(corpo)));
end $fonte$;
select public.rimetti_fonte();
grant usage on schema private to authenticated, service_role;
