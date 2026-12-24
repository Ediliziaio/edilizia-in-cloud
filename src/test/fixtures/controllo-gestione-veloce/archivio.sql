-- Archivio finto per i test di 20300122190000_controllo_gestione_veloce: tabelle ridotte alle colonne che le funzioni
-- leggono, permessi «a comando» (impostazioni t.*) e righe inventate, sempre le stesse a ogni giro.
-- Una funzione qui sotto ne chiama una che il test carica dopo.
set check_function_bodies = off;
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
create type public.app_role as enum ('super_admin','company_admin','company_staff');

-- Un numero fra 0 e n-1 che dipende solo dal testo, e un id che dipende solo da nome e numero.
create function public.caso(seme text, n integer) returns integer language sql immutable as $$ select (abs(hashtext(seme)::bigint) % n)::integer $$;
create function public.uid(tipo text, n integer) returns uuid language sql immutable as $$ select md5(tipo||':'||n)::uuid $$;
create function public.acceso(nome text) returns boolean language sql stable as $$ select coalesce(current_setting('t.'||nome,true),'')='si' $$;
-- Il risultato di una lettura come testo, righe in ordine; oppure il suo rifiuto.
create function public.esito(lettura text) returns text language plpgsql as $$
declare r text;
begin
  execute 'select coalesce(string_agg(x::text, E''\n'' order by x::text), ''(vuoto)'') from ('||lettura||') x' into r;
  return r;
exception when others then return sqlstate||' '||sqlerrm;
end $$;
create sequence public.conta_commesse; create sequence public.conta_controlli; create sequence public.conta_cedolini; create sequence public.conta_costi; create sequence public.conta_scarichi;

create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.utente',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('t.ruolo',true),''),'authenticated') $$;
create function public.get_my_company_id() returns uuid language sql stable as $$ select public.uid('azienda', coalesce(nullif(current_setting('t.azienda',true),''),'1')::integer) $$;
create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $$ select public.acceso('super') $$;
create function public.user_can_access_company(p uuid) returns boolean language sql stable as $$ select public.acceso('super') or p=public.get_my_company_id() $$;
create function public._cg_assert_enabled(uuid) returns void language sql stable as $$ select null::void $$;
create function public._cg_assert_lettura(uuid) returns void language plpgsql stable as $$ begin
  if public.acceso('senza_permesso') then raise exception 'Accesso negato: serve il permesso Controllo di gestione' using errcode='42501'; end if; end $$;
create function private._cg_assert_lettura(uuid) returns void language sql stable as $$ select public._cg_assert_lettura($1) $$;

-- Costi, fatture, pagamenti: tutto quello che può muovere un debito verso un fornitore.
create table public.company_costs(id uuid primary key, company_id uuid, supplier_id uuid, amount numeric, vat_rate numeric, mese_competenza date,
  documento_data date, due_date date, created_at timestamptz, annullato_il timestamptz, is_paid boolean, paid_date date, purchase_order_id uuid);
create table public.fatture_ricevute(id uuid primary key, company_id uuid, company_cost_id uuid, tipo_documento text, stato text, netto_a_pagare numeric,
  totale_documento numeric, imponibile_totale numeric, data_fattura date);
create table public.note_credito_storni(id uuid primary key, nota_id uuid, company_cost_id uuid, importo numeric);
create table public.scadenze(id uuid primary key, company_id uuid, cost_id uuid, invoice_id uuid, direction text, is_previsionale boolean, status text,
  tipo text, amount numeric, paid_amount numeric, paid_date date, due_date date, created_at timestamptz);
create table public.prima_nota_entries(id uuid primary key, company_id uuid, cost_id uuid, scadenza_id uuid, bank_transaction_id uuid, direction text,
  amount numeric, entry_date date);
create table public.bank_transactions(id uuid primary key, company_id uuid, linked_cost_id uuid, transaction_type text, status text, value_date date,
  booking_date date, amount_eur numeric, amount numeric);
create table public.contabilita_scritture(id uuid primary key, company_id uuid, storno_di uuid, data_registrazione date);
create table private.compensazioni_anticipi_fornitori(company_id uuid, costo_id uuid, data date, importo numeric, scrittura_id uuid);
create function private.anticipi_compensazioni_al(p_company uuid, p_rif date) returns setof private.compensazioni_anticipi_fornitori language sql stable set search_path to '' as $$
  SELECT a.* FROM private.compensazioni_anticipi_fornitori a
  WHERE a.company_id=$1 AND a.data<=$2 AND NOT EXISTS(
    SELECT 1 FROM public.contabilita_scritture s WHERE s.storno_di=a.scrittura_id AND s.company_id=$1 AND s.data_registrazione<=$2)
$$;
create function public.costo_stornato_da_note(p_costo uuid) returns numeric language plpgsql volatile as $$ begin
  perform nextval('public.conta_costi');
  return (select coalesce(sum(s.importo),0) from public.note_credito_storni s join public.fatture_ricevute n on n.id=s.nota_id
    where s.company_cost_id=p_costo and n.company_cost_id is null);
end $$;

-- Due aziende con 260 costi ciascuna; ogni caso capita da solo e insieme agli altri.
insert into public.company_costs
select public.uid('costo',n), public.uid('azienda',1+n%2), case when public.caso('forn'||n,5)>0 then public.uid('fornitore',public.caso('f'||n,9)) end,
  case when public.caso('imp'||n,19)=0 then null else (public.caso('imp2'||n,90000)-4000)/100.0 end, (array[22,10,0,null])[1+public.caso('iva'||n,4)],
  case when public.caso('comp'||n,3)=0 then date '2026-01-01'+30*public.caso('comp2'||n,12) end,
  case when public.caso('doc'||n,3)=0 then date '2026-01-05'+public.caso('doc2'||n,360) end,
  case when public.caso('due'||n,4)>0 then date '2026-01-20'+public.caso('due2'||n,360) end, timestamptz '2026-01-02 10:00+01'+public.caso('cre'||n,350)*interval '1 day',
  case when public.caso('ann'||n,11)=0 then timestamptz '2026-02-01 10:00+01'+public.caso('ann2'||n,330)*interval '1 day' end,
  public.caso('pag'||n,3)=0, case when public.caso('pag2'||n,3)<2 then date '2026-02-01'+public.caso('pag3'||n,330) end, null
from generate_series(1,520) n;
-- Fatture: nessuna, una o più per costo; note di credito, scartate, senza netto, e con l'azienda di un altro.
insert into public.fatture_ricevute
select public.uid('fattura',n), public.uid('azienda',case when n%37=0 then 1+(n+1)%2 else 1+c%2 end), case when n%9<>0 then public.uid('costo',c) end,
  (array['TD01','TD04','TD08','passive_credit_note','TD24','TD01',null])[1+public.caso('tipo'||n,7)], (array['contabilizzata','da_registrare','annullata','scartata','rifiutata',null,'contabilizzata'])[1+public.caso('stato'||n,7)],
  case when public.caso('netto'||n,4)>0 then (public.caso('netto2'||n,80000)-2000)/100.0 end, case when public.caso('tot'||n,9)>0 then public.caso('tot2'||n,90000)/100.0 end,
  public.caso('imponibile'||n,70000)/100.0, date '2026-01-03'+public.caso('data'||n,360)
from generate_series(1,470) n, lateral (select 1+public.caso('fc'||n,520) c) c;
-- Storni: da note senza un costo loro (contano) e da note che ce l'hanno (no).
insert into public.note_credito_storni select public.uid('storno',n), public.uid('fattura',1+public.caso('sn'||n,470)), case when n%13>0 then public.uid('costo',1+public.caso('sc'||n,520)) end, public.caso('si'||n,30000)/100.0 from generate_series(1,160) n;
insert into public.scadenze
select public.uid('scadenza',n), public.uid('azienda',case when n%41=0 then 1+(c+1)%2 else 1+c%2 end), case when n%5<>0 then public.uid('costo',c) end, case when n%23=0 then public.uid('emessa',n) end,
  case when n%12=0 then 'entrata' else 'uscita' end, (array[true,false,null,false])[1+public.caso('prev'||n,4)], (array['da_pagare','pagata','annullata','parziale','cancelled','scaduta'])[1+public.caso('st'||n,6)],
  (array['pagamento_fornitore','costo_aziendale','f24'])[1+public.caso('ti'||n,3)], public.caso('sa'||n,50000)/100.0, case when n%3=0 then public.caso('sp'||n,40000)/100.0 end,
  case when public.caso('spd'||n,3)=0 then date '2026-02-01'+public.caso('spd2'||n,330) end, date '2026-01-15'+public.caso('sd'||n,360), timestamptz '2026-01-02 09:00+01'+public.caso('scr'||n,350)*interval '1 day'
from generate_series(1,420) n, lateral (select 1+public.caso('sco'||n,520) c) c;
insert into public.bank_transactions
select public.uid('banca',n), public.uid('azienda',1+c%2), case when n%6>0 then public.uid('costo',c) end, case when n%7=0 then 'credit' else 'debit' end, (array['booked',null,'pending','booked'])[1+public.caso('bs'||n,4)],
  case when n%4>0 then date '2026-01-10'+public.caso('bv'||n,340) end, date '2026-01-10'+public.caso('bb'||n,340), case when n%3=0 then -public.caso('be'||n,40000)/100.0 end, -public.caso('ba'||n,40000)/100.0
from generate_series(1,300) n, lateral (select 1+public.caso('bc'||n,520) c) c;
-- Prima nota: legata al costo, alla sua scadenza, a tutti e due o a due costi diversi; uscite ed entrate; alcune dalla banca.
insert into public.prima_nota_entries
select public.uid('nota',n), public.uid('azienda',1+c%2), case when n%4<>1 then public.uid('costo',c) end, case when n%3=0 then public.uid('scadenza',1+public.caso('ns'||n,420)) end,
  case when n%5=0 then public.uid('banca',1+public.caso('nb'||n,300)) end, case when n%8=0 then 'entrata' else 'uscita' end, public.caso('na'||n,40000)/100.0, date '2026-01-10'+public.caso('nd'||n,340)
from generate_series(1,520) n, lateral (select 1+public.caso('nc'||n,520) c) c;
insert into public.prima_nota_entries select public.uid('notadoppia',row_number() over(order by s.id)::integer), s.company_id, s.cost_id, s.id, null, 'uscita', 12.34, date '2026-05-05' from public.scadenze s where s.cost_id is not null order by s.id limit 25;
insert into private.compensazioni_anticipi_fornitori select public.uid('azienda',1+c%2), public.uid('costo',c), date '2026-01-10'+public.caso('cd'||n,340), public.caso('ci'||n,9000)/100.0, public.uid('scrittura',n) from generate_series(1,60) n, lateral (select 1+public.caso('cc'||n,520) c) c;
insert into public.contabilita_scritture select public.uid('contraria',n), public.uid('azienda',1+c%2), public.uid('scrittura',n), date '2026-03-01'+public.caso('cs'||n,200) from generate_series(1,60,4) n, lateral (select 1+public.caso('cc'||n,520) c) c;

create index on public.company_costs(company_id); create index on public.fatture_ricevute(company_cost_id); create index on public.note_credito_storni(company_cost_id);
create index on public.scadenze(company_id,cost_id); create index on public.prima_nota_entries(cost_id); create index on public.prima_nota_entries(scadenza_id);
create index on public.prima_nota_entries(bank_transaction_id); create index on public.bank_transactions(linked_cost_id);

-- Cedolini: la vista aggiunge il nome, passando dai dipendenti.
create table public.hr_cedolini(id uuid primary key, company_id uuid, employee_id uuid, mese integer, anno integer, lordo numeric, contributi_datore numeric, stato text);
create table public.dipendenti(id uuid primary key, company_id uuid, nome text);
create function public.nome_dipendente(p text) returns text language plpgsql volatile as $$ begin perform nextval('public.conta_cedolini'); return p; end $$;
create view public.employees_visibili with (security_barrier=true) as select d.id, d.company_id, public.nome_dipendente(d.nome) nome from public.dipendenti d;
create view public.cedolini with (security_invoker=true, security_barrier=true) as
  select c.id, c.company_id, c.employee_id, e.nome employee_name, c.mese, c.anno, c.lordo, c.contributi_datore, c.stato from public.hr_cedolini c left join public.employees_visibili e on e.id=c.employee_id;
create table public.cg_tfr_destinazioni(company_id uuid, employee_id uuid, destinazione text, dal date);
create table public.cg_tfr_movimenti(company_id uuid, data date, importo numeric, annullato_il timestamptz);
create table public.patrimonio_netto(company_id uuid, esercizio integer, fondo_tfr numeric);
create table public.personale_a_mano(company_id uuid, anno integer, mese integer, importo numeric, sostituisce boolean, con_tfr boolean);
create function private.cg_personale_prima_nota(p uuid,a integer,d integer,m integer) returns table(mese integer,importo numeric,sostituisce boolean,con_tfr boolean) language sql stable as $$
  select x.mese,x.importo,x.sostituisce,x.con_tfr from public.personale_a_mano x where x.company_id=p and x.anno=a and x.mese between d and m $$;
create function public.contabilita_puo_leggere(uuid) returns boolean language sql stable as $$ select not public.acceso('senza_contabilita') $$;
create function private.cg_tfr_coefficiente_anno(a integer) returns table(coefficiente_pct numeric, stimato boolean) language sql stable as $$ select 1.5+0.1*(a%7), a>=2026 $$;
create function private.cg_tfr_rivalutazione_mesi(uuid,integer,integer,integer) returns numeric language sql stable as $$ select round(($2%10+$3)*1.11,2) $$;
insert into public.dipendenti select public.uid('dipendente',n), public.uid('azienda',1+n%2), 'Dipendente '||n from generate_series(1,24) n;
insert into public.hr_cedolini select public.uid('cedolino',n*100000+anno*13+mese), public.uid('azienda',1+n%2), case when n%11=0 then public.uid('dipendente',900+n) else public.uid('dipendente',n) end, mese, anno,
  case when public.caso('lo'||n||anno||mese,17)>0 then 1500+public.caso('l'||n||anno||mese,90000)/100.0 end, 300+public.caso('co'||n||anno||mese,30000)/100.0, (array['emesso','pagato','bozza','pagato'])[1+public.caso('ce'||n||anno||mese,4)]
from generate_series(1,24) n, generate_series(2023,2026) anno, generate_series(1,12) mese where public.caso('c'||n||anno||mese,9)>0;
insert into public.cg_tfr_destinazioni select public.uid('azienda',1+n%2), public.uid('dipendente',n), (array['azienda','tesoreria_inps','fondo_pensione'])[1+n%3], date '2023-01-15'+n*40 from generate_series(1,24) n where n%5>0;
insert into public.cg_tfr_movimenti select public.uid('azienda',1+n%2), date '2023-02-01'+n*41, 100+n*7.77, case when n%6=0 then now() end from generate_series(1,34) n;
insert into public.patrimonio_netto values (public.uid('azienda',1),2024,8123.45),(public.uid('azienda',2),2023,null);
insert into public.personale_a_mano select public.uid('azienda',1+n%2), 2025+n%2, 1+n%12, 1000+n*33.3, n%3=0, n%4=0 from generate_series(1,9) n;

-- Ordini d'acquisto, fatture divise tra ordini e note di credito: un costo ogni due è di un ordine, a volte di un'altra azienda.
create table public.purchase_orders(id uuid primary key, company_id uuid, order_id uuid, subtotal numeric, status text);
create table public.fattura_ricevuta_ordini(fattura_id uuid, company_id uuid, purchase_order_id uuid, importo numeric);
create function public.e_nota_credito_ricevuta(p_tipo text) returns boolean language sql immutable as $$ select coalesce(p_tipo,'') in ('TD04','TD08','passive_credit_note') $$;
insert into public.purchase_orders select public.uid('ordine',n), public.uid('azienda',1+n%2), public.uid('commessa',1+(public.caso('oc'||n,40)/2)*2+(n%2)), case when n%9>0 then public.caso('os'||n,300000)/100.0 end,
  (array['inviato','confermato','parziale','ricevuto','bozza','annullato'])[1+public.caso('ot'||n,6)] from generate_series(1,140) n;
update public.company_costs c set purchase_order_id=public.uid('ordine',1+public.caso('po'||c.id::text,140)) where public.caso('po2'||c.id::text,2)=0;
-- Costi azzerati da una nota di credito, per le fatture annullate e poi rifatte sullo stesso ordine.
update public.company_costs c set amount=0 where public.caso('zero'||c.id::text,6)=0 and purchase_order_id is not null;
insert into public.fattura_ricevuta_ordini select f.id, f.company_id, public.uid('ordine',1+public.caso('fo'||f.id::text,140)), public.caso('foi'||f.id::text,40000)/100.0 from public.fatture_ricevute f where public.caso('fo2'||f.id::text,3)=0;

-- Commesse di quattro aziende: stati, rate aperte, cancellate, interne.
create table public.order_statuses(id uuid primary key, company_id uuid, position integer, is_support_phase boolean);
create table public.orders(id uuid primary key, company_id uuid, order_code text, description text, status text, fulfillment_status text, current_status_id uuid, order_type text, percentuale_avanzamento numeric,
  created_at timestamptz, deleted_at timestamptz, customer_id uuid, inizio date, fine date, contratto numeric, costo numeric);
create table public.order_installments(order_id uuid, is_paid boolean, amount numeric);
insert into public.order_statuses select public.uid('stato',a*10+p), public.uid('azienda',a), p, p=5 from generate_series(1,4) a, generate_series(1,5) p;
insert into public.orders select public.uid('commessa',n), public.uid('azienda',1+n%4), 'C-'||n, case when n%7>0 then 'Lavori '||n end, (array['in_lavorazione','completato','annullato','programmazione'])[1+public.caso('cs'||n,4)],
  case when n%6=0 then 'completed' end, case when n%3>0 then public.uid('stato',(1+n%4)*10+1+public.caso('cf'||n,5)) end, case when n%19=0 then 'interna' else 'cliente' end, case when n%8>0 then public.caso('cp'||n,125) end,
  timestamptz '2024-01-15 10:00+01'+public.caso('cd'||n,1070)*interval '1 day', case when n%17=0 then now() end, case when n%5=0 then '90000000-0000-4000-a000-000000000001' end::uuid,
  date '2026-01-01'+n, date '2026-02-01'+n, case when n%13>0 then 1000+public.caso('ci'||n,3000000)/100.0 end, public.caso('cc'||n,2600000)/100.0 from generate_series(1,240) n;
insert into public.order_installments select public.uid('commessa',1+public.caso('ri'||n,240)), n%3>0, public.caso('ra'||n,3)*100 from generate_series(1,200) n;

-- Il conto economico di una commessa, contando quante se ne rifanno.
create function public.scarichi_incerti(p uuid) returns bigint language plpgsql stable as $$ begin perform nextval('public.conta_scarichi'); return public.caso(p::text,4); end $$;
create function public.costo_commessa(p uuid, p_costo numeric) returns numeric language plpgsql volatile as $$ begin perform nextval('public.conta_commesse'); return p_costo; end $$;
create view private.office_order_economics_base as
  select k.id, k.company_id, k.order_code, k.description, k.contratto::numeric(10,2) preventivo_contratto, (k.contratto*0.05)::numeric variazioni_approvate, coalesce(k.contratto,0)::numeric preventivo_totale,
    k.inizio work_start_date, k.fine work_end_date, k.created_at, 'Cliente '||k.order_code cliente_nome, (k.costo*0.5)::numeric costo_acquisti, (k.costo*0.02)::numeric costo_errori, k.costo consuntivo,
    (coalesce(k.contratto,0)-k.costo)::numeric margine, case when k.contratto>0 then round((k.contratto-k.costo)/k.contratto*100,2) end margine_perc, (k.costo*0.3)::numeric costo_manodopera, 0::numeric costo_provvigioni,
    (k.costo*0.1)::numeric costo_diretto, (k.costo*0.08)::numeric costo_materiali_magazzino, public.scarichi_incerti(k.id) movimenti_magazzino_senza_costo, k.percentuale_avanzamento, 0::numeric costo_rimborsi_km,
    0::numeric rimborsi_km_da_approvare, 0::bigint numero_rimborsi_km_da_approvare
  from (select o.id, o.company_id, o.order_code, o.description, o.contratto, o.inizio, o.fine, o.created_at, o.percentuale_avanzamento, public.costo_commessa(o.id,o.costo) costo
    from public.orders o where o.deleted_at is null) k;

-- Diritti: chi vede quali commesse, e di quelle quali cifre.
create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select public.acceso('cliente') $$;
create function private.office_visible_order(p_id uuid) returns boolean language plpgsql stable security definer set search_path to '' as $$ begin
  perform nextval('public.conta_controlli');
  return exists(select 1 from public.orders o where o.id=p_id and (auth.role()='service_role' or public.acceso('super')
    or (o.company_id=public.get_my_company_id() and not public.acceso('solo_mie')) or o.customer_id=auth.uid())); end $$;
create function private.office_company_rights(p_company uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when public.acceso('diritti_vuoti') then null else jsonb_build_object('amounts',not public.acceso('senza_importi'),'payments',true,'costs',not public.acceso('senza_costi'),
    'margins',not public.acceso('senza_margini') and not public.acceso('senza_costi') and not public.acceso('senza_importi'),'personal',true) end $$;
create function public.commercial_document_access(p_company uuid, p_tipo text, p_id uuid, p_azione text) returns boolean language sql stable security definer as $$
  select not public.acceso('regole') or public.caso(p_id::text,3)>0 $$;
create function public.e_solo_campo() returns boolean language sql stable as $$ select public.acceso('solo_campo') $$;

-- La funzione senza parametri che passa da tutte le commesse, e la vista che la legge.
create function private.office_order_economics_projection() returns setof private.office_order_economics_base language sql stable security definer set search_path to '' as $function$
select b.id,b.company_id,b.order_code,b.description,(case when coalesce((r.rights->>'amounts')::boolean,false) then b.preventivo_contratto end)::numeric(10,2) as preventivo_contratto,
  (case when coalesce((r.rights->>'amounts')::boolean,false) then b.variazioni_approvate end)::numeric as variazioni_approvate,(case when coalesce((r.rights->>'amounts')::boolean,false) then b.preventivo_totale end)::numeric as preventivo_totale,
  b.work_start_date,b.work_end_date,b.created_at,b.cliente_nome,(case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_acquisti end)::numeric as costo_acquisti,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_errori end)::numeric as costo_errori,(case when coalesce((r.rights->>'costs')::boolean,false) then b.consuntivo end)::numeric as consuntivo,
  (case when coalesce((r.rights->>'margins')::boolean,false) then b.margine end)::numeric as margine,(case when coalesce((r.rights->>'margins')::boolean,false) then b.margine_perc end)::numeric as margine_perc,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_manodopera end)::numeric as costo_manodopera,(case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_provvigioni end)::numeric as costo_provvigioni,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_diretto end)::numeric as costo_diretto,(case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_materiali_magazzino end)::numeric as costo_materiali_magazzino,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.movimenti_magazzino_senza_costo end)::bigint as movimenti_magazzino_senza_costo,b.percentuale_avanzamento,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.costo_rimborsi_km end)::numeric as costo_rimborsi_km,(case when coalesce((r.rights->>'costs')::boolean,false) then b.rimborsi_km_da_approvare end)::numeric as rimborsi_km_da_approvare,
  (case when coalesce((r.rights->>'costs')::boolean,false) then b.numero_rimborsi_km_da_approvare end)::bigint as numero_rimborsi_km_da_approvare
from (select * from private.office_order_economics_base where not public.e_solo_campo()) b cross join lateral(select private.office_order_rights(b.id) rights offset 0) r
where private.office_visible_order(b.id) and (public.commercial_document_access(b.company_id,'orders',b.id,'view') is true or (coalesce(current_setting('role',true),'none')='service_role' and coalesce(auth.role(),'')='service_role'))
$function$;
create view public.v_ordine_marginalita with (security_barrier=true, security_invoker=true) as select * from private.office_order_economics_projection();

-- Il controllo commerciale davanti alle due letture: chi ha regole sue passa dalla copia che legge coi propri permessi.
create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql stable as $$ select public.acceso('regole') $$;
create function public.commercial_guard_rpc_7001(uuid,integer,text) returns jsonb language plpgsql security definer set search_path to '' as $$ begin return private.commercial_raw_rpc_7001($1,$2,$3); end $$;
create function public.commercial_guard_rpc_7002(uuid) returns table(order_id uuid, importo numeric) language plpgsql security definer set search_path to '' as $$ begin return query select * from private.commercial_raw_rpc_7002($1); end $$;
create function public.cg_get_marginalita_commesse(p_company_id uuid default null, p_anno integer default null, p_status_filter text default null) returns jsonb language plpgsql set search_path to '' as $$ begin
  if private.commercial_rpc_restricted($1,array[$1]) then return private.commercial_rls_rpc_7001($1,$2,$3); else return public.commercial_guard_rpc_7001($1,$2,$3); end if; end $$;
create function public.marginalita_costo_oda(p_order_id uuid) returns table(order_id uuid, importo numeric) language plpgsql set search_path to '' as $$ begin
  if private.commercial_rpc_restricted(null,array[$1]) then return query select * from private.commercial_rls_rpc_7002($1); else return query select * from public.commercial_guard_rpc_7002($1); end if; end $$;
-- Il testo di riserva del controllo commerciale, più vecchio delle copie vere come in produzione.
create table private.commercial_rpc_versions(signature text primary key, original_definition text);
insert into private.commercial_rpc_versions values
  ('cg_get_marginalita_commesse(uuid,integer,text)', E'CREATE OR REPLACE FUNCTION public.cg_get_marginalita_commesse(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT NULL::integer, p_status_filter text DEFAULT NULL::text)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\nbegin return ''{"testo":"vecchio"}''; end\n$function$\n'),
  ('marginalita_costo_oda(uuid)', E'CREATE OR REPLACE FUNCTION public.marginalita_costo_oda(p_order_id uuid)\n RETURNS TABLE(order_id uuid, importo numeric)\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$ select null::uuid, 0::numeric $function$\n'),
  ('altra(uuid)', 'non si tocca');
grant usage on schema auth, private to authenticated, service_role;
grant select on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
-- Chi passa dalla copia coi propri permessi vede solo le righe che le regole di accesso gli concedono.
alter table public.orders enable row level security;
create policy commesse_leggi on public.orders for select to authenticated using (private.office_visible_order(id) and public.commercial_document_access(company_id,'orders',id,'view'));

-- La marginalità senza l'ora di generazione e con le righe in ordine di id: a parità d'importo l'ordine non è garantito
-- nemmeno tra due letture della stessa funzione. L'ordine vero, per importo, si controlla a parte.
create function public.marginalita_normale(j jsonb) returns jsonb language sql immutable as $$
  select jsonb_set(j #- '{meta,generato_il}','{righe}',(select coalesce(jsonb_agg(r order by r->>'id'),'[]') from jsonb_array_elements(j->'righe') r)) $$;
create function public.marginalita_in_ordine(j jsonb) returns boolean language sql immutable as $$
  select coalesce(bool_and(p>=s),true) from (select (r->>'preventivo')::numeric p, lead((r->>'preventivo')::numeric) over(order by n) s from jsonb_array_elements(j->'righe') with ordinality x(r,n)) q where s is not null $$;
