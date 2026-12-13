-- Registro immutabile degli incassi, delle attribuzioni e degli storni.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- Le nuove scritture privilegiate mantengono il limite del ramo storico.
-- Un accesso commerciale ristretto richiede un adattatore che esegua la mutazione sotto RLS.
create function private.fattura_incasso_ambito_legacy(p_company uuid,p_fonti uuid[])
returns void language plpgsql stable security definer set search_path='' as $$
begin
  if to_regprocedure('private.commercial_rpc_assert_legacy(uuid,uuid[])') is not null then
    perform private.commercial_rpc_assert_legacy(p_company,p_fonti);
  elsif to_regclass('private.commercial_rpc_versions') is not null then
    raise exception 'Controllo di accesso commerciale non disponibile' using errcode='42501';
  end if;
end $$;
revoke all on function private.fattura_incasso_ambito_legacy(uuid,uuid[]) from public,anon,authenticated,service_role;

-- Gli importi sono centesimi interi e gli storni sono solo integrali.
create table private.fattura_ledger_eventi (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 fattura_id uuid not null references public.documenti_fiscali(id) on delete restrict,
 sorgente text not null check (length(sorgente) between 1 and 200),
 tipo text not null check (tipo in ('incasso','storno_incasso')),
 importo_centesimi numeric(20,0) not null check (importo_centesimi<>0),
 storna_evento_id uuid references private.fattura_ledger_eventi(id) on delete restrict,
 quote_canoniche jsonb not null,
 registrato_at timestamptz not null default now(),
 unique(company_id,sorgente),
 check ((tipo='incasso' and importo_centesimi>0 and storna_evento_id is null)
  or (tipo='storno_incasso' and importo_centesimi<0 and storna_evento_id is not null))
);
create unique index fattura_ledger_storno_unico on private.fattura_ledger_eventi(storna_evento_id) where storna_evento_id is not null;
create index fattura_ledger_fattura_idx on private.fattura_ledger_eventi(company_id,fattura_id,registrato_at,id);
create table private.fattura_ledger_quote (
 evento_id uuid not null references private.fattura_ledger_eventi(id) on delete restrict,
 ordine_id uuid references public.orders(id) on delete restrict,
 rata_id uuid references public.order_installments(id) on delete restrict,
 importo_centesimi numeric(20,0) not null check(importo_centesimi<>0),
 unique nulls not distinct(evento_id,ordine_id,rata_id),
 check(rata_id is null or ordine_id is not null)
);
alter table private.fattura_ledger_eventi enable row level security;
alter table private.fattura_ledger_quote enable row level security;
revoke all on private.fattura_ledger_eventi,private.fattura_ledger_quote from public,anon,authenticated,service_role;

create or replace function private.fattura_ledger_immutabile() returns trigger
language plpgsql set search_path='' as $$ begin raise exception 'Il registro è immutabile' using errcode='23514'; end $$;
revoke all on function private.fattura_ledger_immutabile() from public,anon,authenticated,service_role;
create trigger fattura_ledger_immutabile before update or delete on private.fattura_ledger_eventi for each row execute function private.fattura_ledger_immutabile();
create trigger fattura_ledger_immutabile before update or delete on private.fattura_ledger_quote for each row execute function private.fattura_ledger_immutabile();

create or replace function private.fattura_ledger_registra(p_company uuid,p_fattura uuid,p_sorgente text,p_importo numeric,p_quote jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare x jsonb; ordine uuid; rata uuid; somma numeric:=0; limite numeric; corrente numeric; righe jsonb:='[]'; vecchio private.fattura_ledger_eventi%rowtype; risultato uuid; n int;
begin
 perform 1 from public.documenti_fiscali d where d.id=p_fattura and d.company_id=p_company and d.deleted_at is null for update;
 if not found then raise exception 'Fattura non disponibile' using errcode='23514'; end if;
 if p_sorgente is null or length(p_sorgente) not between 1 and 200 or p_importo is null or p_importo::text in ('NaN','Infinity','-Infinity') or p_importo<>trunc(p_importo) or p_importo<=0 or p_importo>99999999999999999999
   or jsonb_typeof(p_quote) is distinct from 'array' or jsonb_array_length(p_quote) not between 1 and 201 then raise exception 'Evento non valido' using errcode='22023'; end if;
 for x in select value from jsonb_array_elements(p_quote) order by value->>'ordine_id' nulls last,value->>'rata_id' nulls last loop
  if jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'centesimi') is distinct from 'number'
   or (x->>'centesimi') !~ '^[0-9]{1,20}$' or (x->>'centesimi')::numeric<=0
   or (x->>'ordine_id' is not null and (x->>'ordine_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
   or (x->>'rata_id' is not null and (x->>'rata_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'Quota non valida' using errcode='22023'; end if;
  ordine:=(x->>'ordine_id')::uuid; rata:=(x->>'rata_id')::uuid;
  somma:=somma+(x->>'centesimi')::numeric;
  righe:=righe||jsonb_build_array(jsonb_build_object('ordine_id',ordine,'rata_id',rata,'centesimi',(x->>'centesimi')::numeric));
 end loop;
 if somma<>p_importo then raise exception 'La somma delle quote deve coincidere con il movimento' using errcode='23514'; end if;
 select jsonb_agg(value order by value->>'ordine_id' nulls last,value->>'rata_id' nulls last) into righe from jsonb_array_elements(righe);
 select count(*) into n from (select value->>'ordine_id',value->>'rata_id' from jsonb_array_elements(righe) group by 1,2 having count(*)>1) z;
 if n>0 then raise exception 'Quota duplicata' using errcode='23505'; end if;
 select * into vecchio from private.fattura_ledger_eventi e where e.company_id=p_company and e.sorgente=p_sorgente;
 if found then
  if vecchio.fattura_id=p_fattura and vecchio.tipo='incasso' and vecchio.importo_centesimi=p_importo and vecchio.quote_canoniche=righe then return vecchio.id; end if;
  raise exception 'Sorgente già usata con dati diversi' using errcode='23505';
 end if;

 -- Il movimento deve esistere nella stessa transazione e identificarne la sorgente.
 if p_sorgente !~ '^movimento:[0-9a-fA-F-]{36}$' or not exists (
  select 1 from public.movimenti_cassa_native m where 'movimento:'||m.id::text=p_sorgente
   and m.company_id=p_company and m.documento_id=p_fattura and m.tipo='incasso'
   and m.importo*100=p_importo) then raise exception 'Sorgente non verificabile' using errcode='23514'; end if;
 -- Per più commesse note e differenze fiscali richiedono un riparto esplicito.
 -- Il collegamento certificato a una sola commessa conserva il credito effettivo.
 if not exists(select 1 from public.documenti_fiscali d where d.id=p_fattura and d.company_id=p_company and d.totale_documento>0 and (
   (d.totale_da_pagare=d.totale_documento and public.documento_stornato_totale(d.id)=0)
   or private.fattura_commessa_unica_certa(d.id)
   or (d.ordine_id is null
       and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id)
       and not exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id))
  ))
  or coalesce((select sum(m.importo*100) from public.movimenti_cassa_native m where m.documento_id=p_fattura and m.tipo='incasso'),0)
     <> coalesce((select sum(e.importo_centesimi) from private.fattura_ledger_eventi e where e.fattura_id=p_fattura and e.company_id=p_company),0)+p_importo
  or (select d.importo_pagato is null or d.importo_pagato*100 <> coalesce((select sum(m.importo*100) from public.movimenti_cassa_native m where m.company_id=p_company and m.documento_id=d.id and m.tipo='incasso'),0)
      from public.documenti_fiscali d where d.id=p_fattura) then
   raise exception 'Documento non idoneo o storico da riconciliare' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(righe) loop
  ordine:=(x->>'ordine_id')::uuid; rata:=(x->>'rata_id')::uuid;
  if ordine is not null then
   select case when t.stato='intera' then d.totale_documento*100 when t.stato='quota' then t.importo*100 end into limite
   from public.documenti_fiscali d cross join lateral private.fattura_quota_stato(p_company,p_fattura,ordine) t
   where d.id=p_fattura and exists(select 1 from public.orders o where o.id=ordine and o.company_id=p_company and o.deleted_at is null);
   if limite is null then raise exception 'Commessa non attribuita' using errcode='23514'; end if;
  else
   select d.totale_documento*100-coalesce(sum(q.importo)*100,0) into limite from public.documenti_fiscali d
    left join private.fattura_commessa_quote q on q.fattura_id=d.id and q.company_id=p_company where d.id=p_fattura group by d.totale_documento;
   if not exists(select 1 from private.fattura_commessa_ripartizioni r where r.fattura_id=p_fattura and r.company_id=p_company) and not exists(select 1 from public.documenti_fiscali d where d.id=p_fattura and d.company_id=p_company and d.ordine_id is null and not exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id) and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id)) then raise exception 'Attribuzione incerta' using errcode='23514'; end if;
  end if;
  select coalesce(sum(q.importo_centesimi),0) into corrente from private.fattura_ledger_quote q join private.fattura_ledger_eventi e on e.id=q.evento_id
   where e.company_id=p_company and e.fattura_id=p_fattura and q.ordine_id is not distinct from ordine;
  if corrente+(select sum((v->>'centesimi')::numeric) from jsonb_array_elements(righe) v where (v->>'ordine_id')::uuid is not distinct from ordine)>limite then
   raise exception 'Capacità della commessa superata' using errcode='23514'; end if;
  if rata is not null then
   select i.amount*100 into limite from public.order_installments i where i.id=rata and i.order_id=ordine and i.documento_fiscale_id=p_fattura;
   if limite is null then raise exception 'Rata non disponibile' using errcode='23514'; end if;
   select coalesce(sum(q.importo_centesimi),0) into corrente from private.fattura_ledger_quote q join private.fattura_ledger_eventi e on e.id=q.evento_id where e.fattura_id=p_fattura and q.rata_id=rata;
   if corrente+(x->>'centesimi')::numeric>limite then raise exception 'Capacità della rata superata' using errcode='23514'; end if;
  end if;
 end loop;
 insert into private.fattura_ledger_eventi(company_id,fattura_id,sorgente,tipo,importo_centesimi,quote_canoniche)
 values(p_company,p_fattura,p_sorgente,'incasso',p_importo,righe) returning id into risultato;
 insert into private.fattura_ledger_quote(evento_id,ordine_id,rata_id,importo_centesimi)
 select risultato,(v->>'ordine_id')::uuid,(v->>'rata_id')::uuid,(v->>'centesimi')::numeric from jsonb_array_elements(righe) v;
 return risultato;
end $$;
revoke all on function private.fattura_ledger_registra(uuid,uuid,text,numeric,jsonb) from public,anon,authenticated,service_role;

create or replace function private.fattura_ledger_storna(p_company uuid,p_fattura uuid,p_sorgente text,p_evento uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare originale private.fattura_ledger_eventi%rowtype; vecchio private.fattura_ledger_eventi%rowtype; risultato uuid;
begin
 perform 1 from public.documenti_fiscali d where d.id=p_fattura and d.company_id=p_company and d.deleted_at is null for update;
 if not found then raise exception 'Fattura non disponibile' using errcode='23514'; end if;
 if p_sorgente is null or length(p_sorgente) not between 1 and 200 then raise exception 'Sorgente non valida' using errcode='22023'; end if;
 select * into originale from private.fattura_ledger_eventi e where e.id=p_evento and e.company_id=p_company and e.fattura_id=p_fattura and e.tipo='incasso';
 if not found then raise exception 'Evento originale non disponibile' using errcode='23514'; end if;
 select * into vecchio from private.fattura_ledger_eventi e where e.company_id=p_company and e.sorgente=p_sorgente;
 if found then
  if vecchio.fattura_id=p_fattura and vecchio.tipo='storno_incasso' and vecchio.storna_evento_id=p_evento then return vecchio.id; end if;
  raise exception 'Sorgente già usata con dati diversi' using errcode='23505';
 end if;
 insert into private.fattura_ledger_eventi(company_id,fattura_id,sorgente,tipo,importo_centesimi,storna_evento_id,quote_canoniche)
 values(p_company,p_fattura,p_sorgente,'storno_incasso',-originale.importo_centesimi,p_evento,originale.quote_canoniche) returning id into risultato;
 insert into private.fattura_ledger_quote(evento_id,ordine_id,rata_id,importo_centesimi)
 select risultato,q.ordine_id,q.rata_id,-q.importo_centesimi from private.fattura_ledger_quote q where q.evento_id=p_evento;
 return risultato;
end $$;
revoke all on function private.fattura_ledger_storna(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;


create table private.fattura_incasso_comandi(company_id uuid not null,chiave uuid not null,utente_id uuid not null,documento_id uuid not null,payload jsonb not null,movimento_id uuid not null,event_id uuid not null,primary key(company_id,chiave));
revoke all on private.fattura_incasso_comandi from public,anon,authenticated,service_role;
alter table private.fattura_incasso_comandi enable row level security;
-- Una richiesta dichiarata non registrata viene sigillata: un invio ritardato non può crearla dopo il recupero.
create table private.fattura_incasso_chiavi_annullate(company_id uuid not null,chiave uuid not null,utente_id uuid not null,documento_id uuid not null,primary key(company_id,chiave));
alter table private.fattura_incasso_chiavi_annullate enable row level security;
revoke all on private.fattura_incasso_chiavi_annullate from public,anon,authenticated,service_role;
create or replace function private.fattura_incasso_idempotente_interno(p_company uuid,p_doc uuid,p_key uuid,p_amount numeric,p_metodo text,p_data date,p_ref text,p_note text,p_quote jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare x private.fattura_incasso_comandi%rowtype;payload jsonb;righe jsonb;mov uuid;evento uuid; elem jsonb;
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_key is null or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_data is null or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Richiesta non valida' using errcode='22023';end if;
 select coalesce(jsonb_agg(v order by v->>'ordine_id' nulls last,v->>'rata_id' nulls last),'[]'::jsonb) into righe from jsonb_array_elements(p_quote) v;
 payload:=jsonb_build_object('amount',p_amount,'metodo',p_metodo,'data',p_data,'ref',p_ref,'note',p_note,'quote',righe);
 for elem in select value from jsonb_array_elements(righe) loop
  if elem->>'ordine_id' is not null and not private.office_visible_order((elem->>'ordine_id')::uuid) then raise exception 'Commessa non disponibile' using errcode='42501'; end if;
 end loop;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text||':'||p_key::text,0));
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(p_company,p_doc);
 if exists(select 1 from private.fattura_incasso_chiavi_annullate where company_id=p_company and chiave=p_key) then raise exception 'Richiesta precedente annullata: avvia una nuova richiesta' using errcode='23514';end if;
 select * into x from private.fattura_incasso_comandi where company_id=p_company and chiave=p_key;
 if found then
  if x.utente_id=auth.uid() and x.documento_id=p_doc and x.payload=payload then
   if not exists(select 1 from public.movimenti_cassa_native m where m.id=x.movimento_id and m.company_id=p_company and m.documento_id=p_doc and m.tipo='incasso' and m.importo=p_amount and m.metodo is not distinct from p_metodo and m.data_movimento=p_data and m.riferimento is not distinct from p_ref and m.note is not distinct from p_note)
      or not exists(select 1 from private.fattura_ledger_eventi e where e.id=x.event_id and e.company_id=p_company and e.fattura_id=p_doc and e.tipo='incasso' and e.sorgente='movimento:'||x.movimento_id::text and e.importo_centesimi=p_amount*100 and e.quote_canoniche=(select jsonb_agg(jsonb_build_object('ordine_id',(v->>'ordine_id')::uuid,'rata_id',(v->>'rata_id')::uuid,'centesimi',(v->>'centesimi')::numeric) order by v->>'ordine_id' nulls last,v->>'rata_id' nulls last) from jsonb_array_elements(righe) v) and not exists(select 1 from private.fattura_ledger_eventi r where r.storna_evento_id=e.id and r.company_id=p_company and r.fattura_id=p_doc))
      or not exists(select 1 from public.documenti_fiscali d where d.id=p_doc and d.company_id=p_company and d.deleted_at is null and d.stato not in ('bozza','annullata','stornata')) then
    raise exception 'Incasso già stornato o non disponibile: avvia una nuova richiesta';
   end if;
   return x.movimento_id;
  end if;
  raise exception 'Chiave già usata con dati diversi' using errcode='23505';
 end if;
 -- La vecchia RPC effettua i controlli ed esegue scadenze, prima nota, movimento.
 perform private.fattura_incasso_ambito_legacy(p_company,array[p_doc]);
 perform private.fattura_incasso_recupera_storico(p_company,p_doc);
 mov:=private.registra_incasso_base_interna(p_company,p_doc,p_amount,p_metodo,p_data,p_ref,p_note);
 evento:=private.fattura_ledger_registra(p_company,p_doc,'movimento:'||mov::text,p_amount*100,righe);
 insert into private.fattura_incasso_comandi values(p_company,p_key,auth.uid(),p_doc,payload,mov,evento);
 return mov;
end $$;
revoke all on function private.fattura_incasso_idempotente_interno(uuid,uuid,uuid,numeric,text,date,text,text,jsonb) from public,anon,authenticated,service_role;

create table private.fattura_incasso_scadenze(id uuid primary key default gen_random_uuid(), company_id uuid not null,doc uuid not null,scadenza uuid not null,pn uuid not null,importo numeric not null check(importo>0),data date not null, importo_scadenza numeric not null, scadenza_il date not null, unique(scadenza,pn));
create table private.fattura_incasso_scadenze_storni(quota uuid primary key references private.fattura_incasso_scadenze(id));
create table private.fattura_incasso_copertura(company_id uuid not null,doc uuid not null,pn uuid primary key,totale numeric not null check(totale>0),senza_scadenza numeric not null check(senza_scadenza>=0 and senza_scadenza<=totale));
alter table private.fattura_incasso_copertura enable row level security;
revoke all on private.fattura_incasso_copertura from public,anon,authenticated,service_role;
create table private.fattura_incasso_movimenti(company_id uuid not null,doc uuid not null,pn uuid primary key,movimento uuid not null unique);
alter table private.fattura_incasso_movimenti enable row level security;
revoke all on private.fattura_incasso_movimenti from public,anon,authenticated,service_role;
create function private.fattura_incasso_cattura_movimento() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.movimento_id is not null and exists(select 1 from private.fattura_incasso_copertura q where q.pn=new.id and q.doc=new.documento_fiscale_id and q.company_id=new.company_id) then
  if not exists(select 1 from public.movimenti_cassa_native m where m.id=new.movimento_id and m.company_id=new.company_id and m.documento_id=new.documento_fiscale_id and m.tipo='incasso') then raise exception 'Fonte movimento non verificabile';end if;
  if exists(select 1 from private.fattura_incasso_movimenti x where x.pn=new.id and (x.company_id<>new.company_id or x.doc<>new.documento_fiscale_id or x.movimento<>new.movimento_id)) then raise exception 'Fonte incasso modificata';end if;
  insert into private.fattura_incasso_movimenti(company_id,doc,pn,movimento) values(new.company_id,new.documento_fiscale_id,new.id,new.movimento_id) on conflict(pn) do nothing;
 end if;
 return new;
end$$;
revoke all on function private.fattura_incasso_cattura_movimento() from public,anon,authenticated,service_role;
create trigger fattura_incasso_cattura after update of movimento_id on public.prima_nota_entries for each row execute function private.fattura_incasso_cattura_movimento();
alter table private.fattura_incasso_scadenze enable row level security;
alter table private.fattura_incasso_scadenze_storni enable row level security;
revoke all on private.fattura_incasso_scadenze,private.fattura_incasso_scadenze_storni from public,anon,authenticated,service_role;
-- Ricostruisce solo importi storici con una destinazione unica e una fonte
-- contabile verificabile. Nessuna attribuzione si basa sull'ordine delle rate.
create function private.fattura_incasso_recupera_storico(p_company uuid,p_doc uuid)
returns void language plpgsql security definer set search_path='' as $$
declare d public.documenti_fiscali; manca uuid[]; m record; s record; evento uuid; assegnato numeric; n_scadenze integer;
begin
 select * into d from public.documenti_fiscali where id=p_doc and company_id=p_company and deleted_at is null for update;
 if not found then raise exception 'Fattura non disponibile' using errcode='23514';end if;
 select array_agg(mv.id order by mv.id) into manca
 from public.movimenti_cassa_native mv
 where mv.company_id=p_company and mv.documento_id=p_doc and mv.tipo='incasso'
   and not exists(select 1 from private.fattura_ledger_eventi e
     where e.company_id=p_company and e.sorgente='movimento:'||mv.id::text);
 if manca is null then return;end if;

 if d.tipo='nota_credito' or d.totale_documento is null or d.totale_documento<=0
    or d.importo_pagato is distinct from (select sum(mv.importo) from public.movimenti_cassa_native mv
        where mv.company_id=p_company and mv.documento_id=p_doc and mv.tipo='incasso')
    or exists(select 1 from private.fattura_commessa_ripartizioni r where r.company_id=p_company and r.fattura_id=p_doc)
    or (d.ordine_id is null and exists(select 1 from public.fattura_ordine r where r.company_id=p_company and r.fattura_id=p_doc))
    or (d.ordine_id is not null and (select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from 'intera') then
  raise exception 'Documento non idoneo o storico da riconciliare' using errcode='23514';
 end if;

 perform 1 from public.movimenti_cassa_native where id=any(manca) order by id for update nowait;
 perform 1 from public.scadenze where company_id=p_company and notes like '%[DOC:'||p_doc::text||']%'
   and status<>'annullata' order by id for update nowait;
 get diagnostics n_scadenze=row_count;
 perform 1 from public.prima_nota_entries where movimento_id=any(manca) order by id for update nowait;

 -- L'eventuale parte già registrata nel ledger resta ferma. Un pagamento
 -- residuo su una scadenza deve puntare alla prima nota storica che lo copre.
 for s in
  select z.*,coalesce(z.paid_amount,0)-coalesce((
     select sum(q.importo) from private.fattura_incasso_scadenze q
     where q.company_id=p_company and q.doc=p_doc and q.scadenza=z.id
       and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)
    ),0) as saldo_storico
  from public.scadenze z where z.company_id=p_company and z.notes like '%[DOC:'||p_doc::text||']%' and z.status<>'annullata'
 loop
  if s.saldo_storico::text in ('NaN','Infinity','-Infinity') or s.saldo_storico<0 then
   raise exception 'Storico scadenze non riconciliato' using errcode='23514';
  end if;
  if s.saldo_storico=0 then continue;end if;
  if s.due_date is null or s.amount is null or s.amount<coalesce(s.paid_amount,0)
     or not exists(select 1 from public.prima_nota_entries p where p.id=s.prima_nota_entry_id and p.company_id=p_company
       and p.documento_fiscale_id=p_doc and (p.movimento_id=any(manca) or exists(
        select 1 from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_doc
          and q.scadenza=s.id and q.pn=p.id
          and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)))) then
   raise exception 'Storico scadenze non riconciliato' using errcode='23514';
  end if;
  if n_scadenze=1 and not exists(select 1 from public.scadenze z where z.company_id=p_company
      and z.notes like '%[DOC:'||p_doc::text||']%' and z.status='annullata' and coalesce(z.paid_amount,0)>0) then
   -- Una sola scadenza documentale copre l'intero saldo: la prima nota
   -- puntata dalla scadenza ne certifica l'origine anche dopo più acconti.
   insert into private.fattura_incasso_scadenze(company_id,doc,scadenza,pn,importo,data,importo_scadenza,scadenza_il)
   select p_company,p_doc,s.id,p.id,p.amount,p.entry_date,s.amount,s.due_date
   from public.prima_nota_entries p where p.movimento_id=any(manca) and not exists(
     select 1 from private.fattura_incasso_scadenze q where q.scadenza=s.id and q.pn=p.id);
   if coalesce(s.paid_amount,0) is distinct from (select sum(q.importo) from private.fattura_incasso_scadenze q
     where q.company_id=p_company and q.doc=p_doc and q.scadenza=s.id
       and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)) then
    raise exception 'Storico scadenze non riconciliato' using errcode='23514';
   end if;
  else
   if not exists(select 1 from public.prima_nota_entries p where p.id=s.prima_nota_entry_id and p.movimento_id=any(manca)) then
    raise exception 'Storico scadenze non riconciliato' using errcode='23514';
   end if;
   insert into private.fattura_incasso_scadenze(company_id,doc,scadenza,pn,importo,data,importo_scadenza,scadenza_il)
   select p_company,p_doc,s.id,p.id,s.saldo_storico,p.entry_date,s.amount,s.due_date
   from public.prima_nota_entries p where p.id=s.prima_nota_entry_id;
  end if;
 end loop;

 for m in
  select mv.id,mv.importo,mv.data_movimento,mv.created_at,p.id as pn,p.company_id as pn_company,p.documento_fiscale_id as pn_doc,
         p.amount,p.direction,p.entry_date,p.order_id
  from public.movimenti_cassa_native mv left join public.prima_nota_entries p on p.movimento_id=mv.id
  where mv.id=any(manca) order by mv.id
 loop
  if m.pn is null or m.pn_company is distinct from p_company or m.pn_doc is distinct from p_doc
    or m.direction is distinct from 'entrata' or m.entry_date is distinct from m.data_movimento
    or m.amount is distinct from m.importo or m.importo is null or m.importo::text in ('NaN','Infinity','-Infinity')
    or m.importo<=0 or m.importo<>round(m.importo,2)
    or (m.order_id is not null and m.order_id is distinct from d.ordine_id)
    or (select count(*) from public.prima_nota_entries p where p.movimento_id=m.id)<>1
    or exists(select 1 from public.prima_nota_entries rev where rev.reversal_of=m.pn and not exists(
      select 1 from public.unita_movimenti um join public.prima_nota_entries pn on pn.id=um.prima_nota_id
      where um.company_id=p_company and um.prima_nota_id=m.pn and um.stornato_at is not null
        and um.storno_prima_nota_id=rev.id and um.id=pn.unita_movimento_id and rev.company_id=p_company
        and rev.auto_source='unita_storno' and rev.direction='uscita' and rev.amount=m.amount)) then
   raise exception 'Fonte storica di incasso non verificabile' using errcode='23514';
  end if;
  -- Con la prima nota priva di commessa, un'attribuzione positiva richiede
  -- una traccia prodotta dal server prima del movimento, senza modifiche successive.
  if m.order_id is null and (
   exists(select 1 from public.fattura_ordine fo where fo.company_id=p_company and fo.fattura_id=p_doc
     and fo.ordine_id=d.ordine_id and (fo.created_at>=coalesce(m.created_at,'-infinity'::timestamptz)
       or (fo.created_at at time zone 'Europe/Rome')::date>m.data_movimento))
   or exists(select 1 from public.documenti_fiscali_storico a where a.company_id=p_company and a.documento_id=p_doc
     and a.operazione='update' and a.esito='applicata' and a.campi @> array['ordine_id']
     and (a.avvenuto_il>=coalesce(m.created_at,'-infinity'::timestamptz)
       or (a.avvenuto_il at time zone 'Europe/Rome')::date>m.data_movimento))
   or (d.ordine_id is not null and not exists(
     select 1 from public.user_action_log a where a.company_id=p_company and a.tabella='documenti_fiscali'
       and a.record_id=p_doc::text and a.azione='insert' and a.order_id=d.ordine_id
       and a.created_at<m.created_at and (a.created_at at time zone 'Europe/Rome')::date<=m.data_movimento
     union all
     select 1 from public.documenti_fiscali_storico a where a.company_id=p_company and a.documento_id=p_doc
       and a.operazione='update' and a.esito='applicata' and a.campi @> array['ordine_id']
       and a.differenze->'ordine_id'->>'dopo'=d.ordine_id::text and a.avvenuto_il<m.created_at
       and (a.avvenuto_il at time zone 'Europe/Rome')::date<=m.data_movimento
   ))) then
   raise exception 'Commessa storica da verificare: collegamento non dimostrato al momento dell’incasso' using errcode='23514';
  end if;
  select coalesce(sum(q.importo),0) into assegnato from private.fattura_incasso_scadenze q
  where q.company_id=p_company and q.doc=p_doc and q.pn=m.pn
    and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id);
  if assegnato is distinct from (case when n_scadenze>0 then m.importo else 0 end) then
   raise exception 'Storico scadenze non riconciliato' using errcode='23514';
  end if;
  if not exists(select 1 from private.fattura_incasso_copertura x where x.pn=m.pn and x.company_id=p_company and x.doc=p_doc
      and x.totale=m.importo and x.senza_scadenza=m.importo-assegnato) then
   insert into private.fattura_incasso_copertura values(p_company,p_doc,m.pn,m.importo,m.importo-assegnato);
  end if;
  if not exists(select 1 from private.fattura_incasso_movimenti x where x.pn=m.pn and x.company_id=p_company and x.doc=p_doc and x.movimento=m.id) then
   insert into private.fattura_incasso_movimenti values(p_company,p_doc,m.pn,m.id);
  end if;
  insert into private.fattura_ledger_eventi(company_id,fattura_id,sorgente,tipo,importo_centesimi,quote_canoniche)
  values(p_company,p_doc,'movimento:'||m.id::text,'incasso',m.importo*100,
    jsonb_build_array(jsonb_build_object('ordine_id',d.ordine_id,'rata_id',null,'centesimi',m.importo*100))) returning id into evento;
  insert into private.fattura_ledger_quote(evento_id,ordine_id,rata_id,importo_centesimi)
  values(evento,d.ordine_id,null,m.importo*100);
 end loop;
end$$;
revoke all on function private.fattura_incasso_recupera_storico(uuid,uuid) from public,anon,authenticated,service_role;

do $patch$
declare d text;
begin
 d:=pg_get_functiondef('public.scadenze_documento_incassa(uuid,uuid,numeric,date,uuid)'::regprocedure);
 if position('v_resto := v_resto - v_taglio;' in d)=0 then raise exception 'Helper incasso cambiato'; end if;
 d:=replace(d,'select id, amount, coalesce(paid_amount, 0) as pagato', 'select id, amount, due_date, coalesce(paid_amount, 0) as pagato');
 d:=replace(d,'    v_resto := v_resto - v_taglio;', $insert$    insert into private.fattura_incasso_scadenze(company_id,doc,scadenza,pn,importo,data,importo_scadenza,scadenza_il) values(p_company,p_documento,s.id,p_pn,v_taglio,p_data,s.amount,s.due_date);
    v_resto := v_resto - v_taglio;$insert$);
 if position(E'  end loop;\nend;' in d)=0 then raise exception 'Helper copertura cambiato';end if;
 d:=replace(d,E'  end loop;\nend;', $insert$  end loop;
  if v_resto>0.005 and exists(select 1 from public.scadenze z where z.company_id=p_company and z.notes like '%[DOC:'||p_documento::text||']%' and z.status<>'annullata') then
    raise exception 'Le scadenze disponibili non coprono l’incasso: verifica il piano rate' using errcode='23514';
  end if;
  insert into private.fattura_incasso_copertura(company_id,doc,pn,totale,senza_scadenza) values(p_company,p_documento,p_pn,p_importo,greatest(v_resto,0));
end;$insert$);
 execute d;
end $patch$;
create or replace function public.scadenze_documento_storna(p_company uuid,p_documento uuid,p_importo numeric,p_movimento uuid default null,p_pn uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare s record; v_pn uuid; v_qty numeric; v_senza numeric; v_totale numeric; v_left numeric; v_next uuid; v_date date;
 v_scadenza_nota uuid; v_credito_nota numeric;
begin
 if p_pn is not null then
  if p_movimento is not null then raise exception 'Fonte storno ambigua';end if;
  v_pn:=p_pn;
 else
  select pn into strict v_pn from private.fattura_incasso_movimenti where company_id=p_company and doc=p_documento and movimento=p_movimento;
  if exists(select 1 from public.prima_nota_entries pn where pn.id=v_pn and pn.company_id=p_company and pn.movimento_id is distinct from p_movimento and (pn.movimento_id is not null or not exists(select 1 from public.prima_nota_entries rev join public.unita_movimenti um on um.id=pn.unita_movimento_id and um.prima_nota_id=pn.id and um.company_id=pn.company_id and um.stornato_at is not null and um.storno_prima_nota_id=rev.id where rev.reversal_of=pn.id and rev.company_id=pn.company_id and rev.amount=pn.amount and rev.auto_source='unita_storno' and ((pn.direction='entrata' and rev.direction='uscita') or (pn.direction='uscita' and rev.direction='entrata'))))) then raise exception 'Storno contabile non verificabile';end if;
 end if;
 perform 1 from public.scadenze where company_id=p_company and notes like '%[DOC:'||p_documento::text||']%' and status<>'annullata' order by id for update;
 -- Una nota valida può ricalcolare l'importo della scadenza automatica unica.
 -- ID, data, fonti degli incassi e totale versato devono ancora coincidere.
 select z.id,coalesce(d.totale_da_pagare,d.totale_documento,0)-n.stornato into v_scadenza_nota,v_credito_nota
 from public.documenti_fiscali d
 join public.scadenze z on z.company_id=d.company_id and z.notes like '%[DOC:'||d.id::text||']%'
 cross join lateral (select public.documento_stornato_totale(d.id) stornato) n
 where d.company_id=p_company and d.id=p_documento and d.deleted_at is null and n.stornato>0
   and z.status<>'annullata' and z.rata_numero is null
   and z.is_auto_generated is true and z.auto_source='documento_fiscale'
   and not exists(select 1 from public.scadenze altra where altra.company_id=p_company and altra.id<>z.id
        and altra.notes like '%[DOC:'||p_documento::text||']%' and altra.status<>'annullata');
 if exists (
  select 1 from private.fattura_incasso_scadenze q
  where q.company_id=p_company and q.doc=p_documento
   and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)
   and (not exists (
    select 1 from public.scadenze z
    where z.id=q.scadenza and z.company_id=p_company and z.notes like '%[DOC:'||p_documento::text||']%'
     and z.status<>'annullata' and z.due_date=q.scadenza_il
     and (z.amount=q.importo_scadenza
       or (z.id=v_scadenza_nota and z.amount=greatest(v_credito_nota,coalesce(z.paid_amount,0))))
   ) or not exists (
    select 1 from public.prima_nota_entries pn
    where pn.id=q.pn and pn.company_id=p_company and pn.documento_fiscale_id=p_documento
   ))
 ) then raise exception 'Fonte scadenza non verificabile';end if;
 if exists(select 1 from public.scadenze sc where sc.company_id=p_company and sc.notes like '%[DOC:'||p_documento::text||']%' and sc.status<>'annullata' and coalesce(sc.paid_amount,0) is distinct from coalesce((select sum(q.importo) from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_documento and q.scadenza=sc.id and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)),0)) then raise exception 'Storico scadenze non riconciliato';end if;
 select coalesce(sum(q.importo),0) into v_qty from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_documento and q.pn=v_pn and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id);
 select totale,senza_scadenza into strict v_totale,v_senza from private.fattura_incasso_copertura where company_id=p_company and doc=p_documento and pn=v_pn;
 if v_totale is distinct from p_importo or v_qty+v_senza is distinct from p_importo then raise exception 'Attribuzione incasso non verificabile';end if;
 for s in select q.* from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_documento and q.pn=v_pn and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id) order by q.scadenza loop
  insert into private.fattura_incasso_scadenze_storni values(s.id);
  select coalesce(sum(q.importo),0),max(q.data) into v_left,v_date from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_documento and q.scadenza=s.scadenza and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id);
  select q.pn into v_next from private.fattura_incasso_scadenze q where q.company_id=p_company and q.doc=p_documento and q.scadenza=s.scadenza and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id) order by q.data,q.id limit 1;
  update public.scadenze
  set paid_amount=v_left,
      status=case when v_left<=0 then 'da_pagare'
       when v_left >= (case when id=v_scadenza_nota then v_credito_nota else amount end)-0.01 then 'pagata'
       else 'parziale' end,
      paid_date=v_date,prima_nota_entry_id=v_next,updated_at=now()
  where id=s.scadenza and company_id=p_company;
  if not found then raise exception 'Scadenza non disponibile';end if;
 end loop;
end$$;
revoke all on function public.scadenze_documento_incassa(uuid,uuid,numeric,date,uuid) from public,anon,authenticated,service_role;
revoke all on function public.scadenze_documento_storna(uuid,uuid,numeric,uuid,uuid) from public,anon,authenticated,service_role;
-- Conserva il corpo nativo privilegiato senza spostare il dispatcher commerciale.
-- Le firme senza richiesta vengono chiuse al termine della migrazione.
do $nuclei_originali$
declare sorgente record; origine regprocedure; intestazione text; definizione text;
begin
  for sorgente in select * from (values
    ('public.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text)'::regprocedure,'registra_incasso_base_interna'),
    ('public.storna_incasso_atomico(uuid,uuid)'::regprocedure,'storna_incasso_base_interna'),
    ('public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text)'::regprocedure,'registra_effetto'),
    ('public.effetto_segna_esito(uuid,text,date,uuid,uuid)'::regprocedure,'effetto_segna_esito')
  ) v(rpc,nome) loop
    select ramo.funzione into strict origine from private.fattura_rpc_implementazioni(sorgente.rpc) ramo where not ramo.ristretta;
    select format('FUNCTION %I.%I(',n.nspname,p.proname) into strict intestazione
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=origine;
    definizione := pg_get_functiondef(origine);
    if strpos(definizione,intestazione)=0 then raise exception 'Firma nucleo diversa dal previsto: %',origine; end if;
    execute replace(definizione,intestazione,format('FUNCTION private.%I(',sorgente.nome));
    execute format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',
      sorgente.nome,pg_get_function_identity_arguments(origine));
  end loop;
end $nuclei_originali$;
-- Il dispatcher non è l'unico ingresso API: anche la guardia pubblica
-- aveva EXECUTE per i client. Chiudere entrambe le vecchie diramazioni.
do $sigilla_ingressi$
declare rpc regprocedure; ramo record;
begin
  foreach rpc in array array[
    'public.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text)'::regprocedure,
    'public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text)'::regprocedure,
    'public.effetto_segna_esito(uuid,text,date,uuid,uuid)'::regprocedure,
    'public.banca_registra_divisa(uuid,uuid,jsonb,jsonb)'::regprocedure
  ] loop
    for ramo in select * from private.fattura_rpc_implementazioni(rpc) loop
      if ramo.ristretta then
        execute format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',ramo.funzione);
      elsif ramo.guardia is not null then
        execute format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',ramo.guardia);
      end if;
    end loop;
  end loop;
end $sigilla_ingressi$;
do $lockpatch$
declare d text; needle text := $n$  SELECT importo, documento_id INTO v_importo, v_documento_id
    FROM movimenti_cassa_native$n$; inject text := $i$  -- Acquisizioni non bloccanti: se un altro percorso possiede già uno dei
  -- record necessari, si annulla senza modifiche e si richiede un nuovo tentativo.
  IF NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,2810)) THEN
    RAISE EXCEPTION 'Operazione in corso, riprova.' USING ERRCODE = '55P03';
  END IF;
  -- Un effetto pagato conserva il riferimento alla prima nota: non eliminarla
  -- finché non esiste uno storno atomico che aggiorni anche l'effetto.
  IF EXISTS (SELECT 1 FROM public.effetti_pagamento e
    JOIN public.prima_nota_entries pn ON pn.id=e.prima_nota_entry_id AND pn.company_id=e.company_id
    WHERE e.company_id=p_company_id AND e.stato='pagato' AND pn.movimento_id=p_movimento_id) THEN
    RAISE EXCEPTION 'Incasso collegato a un effetto: storno non disponibile' USING ERRCODE='23514';
  END IF;
  SELECT documento_id INTO v_documento_id FROM public.movimenti_cassa_native WHERE id=p_movimento_id AND company_id=p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Movimento non trovato o accesso negato'; END IF;
  BEGIN
    PERFORM 1 FROM public.documenti_fiscali WHERE id=v_documento_id AND company_id=p_company_id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.movimenti_cassa_native WHERE id=p_movimento_id AND company_id=p_company_id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.bank_transactions t WHERE t.company_id=p_company_id AND EXISTS (SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company_id AND r.movimento_id=p_movimento_id AND r.transaction_id=t.id AND r.unmatched_at IS NULL) ORDER BY t.id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.bank_reconciliations WHERE company_id=p_company_id AND movimento_id=p_movimento_id AND unmatched_at IS NULL ORDER BY id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.scadenze WHERE company_id=p_company_id AND notes LIKE '%[DOC:'||v_documento_id::text||']%' AND status<>'annullata' ORDER BY id FOR UPDATE NOWAIT;
    PERFORM 1 FROM public.prima_nota_entries WHERE company_id=p_company_id AND documento_fiscale_id=v_documento_id ORDER BY id FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'Operazione in corso, riprova.' USING ERRCODE = '55P03';
  END;

  SELECT importo, documento_id INTO v_importo, v_documento_id
    FROM movimenti_cassa_native$i$;
 fonte_saldo text := 'SELECT totale_da_pagare, importo_pagato, sdi_stato, sdi_id_trasmissione';
 saldo_netto text := $s$SELECT coalesce(totale_da_pagare,totale_documento,0)
        - public.documento_stornato_totale(v_documento_id), importo_pagato, sdi_stato, sdi_id_trasmissione$s$;
 condizione_saldo text := $s$WHEN v_nuovo_pagato >= v_totale THEN 'pagata'$s$;
 stato_netto text := $s$WHEN v_nuovo_pagato = 0 AND v_totale <= 0.01 AND public.documento_stornato_totale(v_documento_id)>0 THEN 'stornata'
        WHEN v_nuovo_pagato >= v_totale THEN 'pagata'$s$;
begin
 d:=pg_get_functiondef('private.storna_incasso_base_interna(uuid,uuid)'::regprocedure);
 if position(needle in d)=0 or position(fonte_saldo in d)=0 or position(condizione_saldo in d)=0 then
  raise exception 'RPC storno diversa dal previsto';
 end if;
 d:=replace(d,needle,inject);
 d:=replace(d,fonte_saldo,saldo_netto);
 execute replace(d,condizione_saldo,stato_netto);
end $lockpatch$;
do $triggerpatch$
declare d text; source text := $src$    DELETE FROM public.prima_nota_entries
    WHERE documento_fiscale_id = NEW.id
      AND is_auto = true AND auto_source = 'documento_fiscale'
    RETURNING amount, id INTO v_pn_amount, v_pn_id;

    IF v_pn_amount IS NOT NULL THEN
      PERFORM public.scadenze_documento_storna(NEW.company_id, NEW.id, v_pn_amount, NULL, v_pn_id);$src$;
 replacement text := $rep$    IF (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=NEW.company_id AND documento_fiscale_id=NEW.id AND is_auto=true AND auto_source='documento_fiscale') > 1 THEN
      RAISE EXCEPTION 'Registrazioni automatiche duplicate: verifica la prima nota';
    END IF;
    SELECT amount, id INTO v_pn_amount, v_pn_id FROM public.prima_nota_entries
    WHERE company_id = NEW.company_id AND documento_fiscale_id = NEW.id
      AND is_auto = true AND auto_source = 'documento_fiscale'
    FOR UPDATE;

    IF v_pn_amount IS NOT NULL THEN
      PERFORM public.scadenze_documento_storna(NEW.company_id, NEW.id, v_pn_amount, NULL, v_pn_id);
      DELETE FROM public.prima_nota_entries WHERE id = v_pn_id AND company_id = NEW.company_id;$rep$;
begin
 d:=pg_get_functiondef('public.sync_scadenza_da_documento_fiscale()'::regprocedure);
 if (length(d)-length(replace(d,source,'')))/length(source) <> 2 then raise exception 'Trigger scadenze diverso dal previsto';end if;
 execute replace(d,source,replacement);
end $triggerpatch$;
create function private.fattura_verifica_commesse_accesso(p_company uuid,p_doc uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is not null and public.user_can_access_company(p_company) is not true then
   raise exception 'Accesso negato' using errcode='42501';
 end if;
 if auth.uid() is not null and exists(
  select 1 from (
   select d.ordine_id from public.documenti_fiscali d where d.company_id=p_company and d.id=p_doc and d.ordine_id is not null
   union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_doc and f.ordine_id is not null
   union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_doc and q.ordine_id is not null
  ) collegamenti where not private.office_visible_order(collegamenti.ordine_id)
   or not private.fattura_commessa_commerciale_visibile(p_company,collegamenti.ordine_id) or not (coalesce((private.office_order_rights(collegamenti.ordine_id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
 ) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.fattura_nc_native_verifica(p_company,p_doc);
end$$;
revoke all on function private.fattura_verifica_commesse_accesso(uuid,uuid) from public,anon;
grant execute on function private.fattura_verifica_commesse_accesso(uuid,uuid) to authenticated,service_role;
create function private.registra_incasso_atomico(p_company_id uuid,p_documento_id uuid,p_importo numeric,p_metodo text,p_data_movimento date,p_riferimento text default null,p_note text default null,p_rata uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare o uuid;stato text;mov uuid;
begin
 select d.ordine_id into o from public.documenti_fiscali d where d.id=p_documento_id and d.company_id=p_company_id and d.deleted_at is null;
 if auth.uid() is not null and (public.get_my_company_id() is distinct from p_company_id or not public.puo_incassare_fatture(p_company_id)) then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(p_company_id,p_documento_id);
 perform private.fattura_incasso_ambito_legacy(p_company_id,array[p_documento_id,o]);
 perform private.fattura_incasso_recupera_storico(p_company_id,p_documento_id);
 if p_rata is not null and (o is null or not exists(select 1 from public.order_installments i
    where i.id=p_rata and i.order_id=o and i.documento_fiscale_id=p_documento_id and i.is_paid)) then
  raise exception 'Rata di origine dell’incasso non verificabile' using errcode='23514';
 end if;
 if o is null then
  if not exists(select 1 from public.documenti_fiscali d where d.id=p_documento_id and d.company_id=p_company_id and d.deleted_at is null and d.ordine_id is null and not exists(select 1 from public.fattura_ordine f where f.company_id=p_company_id and f.fattura_id=d.id) and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company_id and q.fattura_id=d.id)) then raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';end if;
  mov:=private.registra_incasso_base_interna(p_company_id,p_documento_id,p_importo,p_metodo,p_data_movimento,p_riferimento,p_note);
  perform private.fattura_ledger_registra(p_company_id,p_documento_id,'movimento:'||mov::text,p_importo*100,jsonb_build_array(jsonb_build_object('ordine_id',null,'centesimi',trunc(p_importo*100))));
  return mov;
 end if;
 if auth.uid() is not null and (not private.office_visible_order(o) or not (coalesce((private.office_order_rights(o)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company_id,'fattura'),false))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 select s.stato into stato from private.fattura_quota_stato(p_company_id,p_documento_id,o) s;
 -- Il collegamento di una rata consolida già una quota intera. Il chiamante
 -- interno può riusarla solo se la destinazione rimane univoca.
 if stato is distinct from 'intera' and not (stato is not distinct from 'quota'
    and private.fattura_commessa_unica_certa(p_documento_id)) then
  raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';
 end if;
 mov:=private.registra_incasso_base_interna(p_company_id,p_documento_id,p_importo,p_metodo,p_data_movimento,p_riferimento,p_note);
 perform private.fattura_ledger_registra(p_company_id,p_documento_id,'movimento:'||mov::text,p_importo*100,jsonb_build_array(jsonb_build_object('ordine_id',o,'rata_id',p_rata,'centesimi',trunc(p_importo*100))));
 return mov;
end$$;
revoke all on function private.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text,uuid) from public,anon;
grant execute on function private.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text,uuid) to authenticated,service_role;
create function public.registra_incasso_quote_commesse(p_company uuid,p_doc uuid,p_key uuid,p_amount numeric,p_metodo text,p_data date,p_ref text,p_note text,p_quote jsonb) returns uuid language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(p_company,p_doc);
 if jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Quote non valide';end if;
 if exists(select 1 from jsonb_array_elements(p_quote) q where q->>'ordine_id' is not null and (not private.office_visible_order((q->>'ordine_id')::uuid) or not (coalesce((private.office_order_rights((q->>'ordine_id')::uuid)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 return private.fattura_incasso_idempotente_interno(p_company,p_doc,p_key,p_amount,p_metodo,p_data,p_ref,p_note,p_quote);
end$$;
revoke all on function public.registra_incasso_quote_commesse(uuid,uuid,uuid,numeric,text,date,text,text,jsonb) from public,anon,service_role;
grant execute on function public.registra_incasso_quote_commesse(uuid,uuid,uuid,numeric,text,date,text,text,jsonb) to authenticated;
-- Incassi senza scelta di quote: il chiamante fornisce sempre una chiave ripetibile.
create function public.registra_incasso_singolo_idempotente(p_company uuid,p_doc uuid,p_key uuid,p_amount numeric,p_metodo text,p_data date,p_ref text,p_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare o uuid; stato text;
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(p_company,p_doc);
 select d.ordine_id into o from public.documenti_fiscali d where d.id=p_doc and d.company_id=p_company and d.deleted_at is null;
 if not found then raise exception 'Documento non disponibile';end if;
 if exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_doc) then raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';end if;
 if o is null then
  if exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_doc) then raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';end if;
 else
  if not private.office_visible_order(o) or not (coalesce((private.office_order_rights(o)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false)) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
  select s.stato into stato from private.fattura_quota_stato(p_company,p_doc,o) s;
  if stato is distinct from 'intera' then raise exception 'Seleziona le quote di incasso per commessa' using errcode='23514';end if;
 end if;
 return private.fattura_incasso_idempotente_interno(p_company,p_doc,p_key,p_amount,p_metodo,p_data,p_ref,p_note,jsonb_build_array(jsonb_build_object('ordine_id',o,'centesimi',trunc(p_amount*100))));
end$$;
revoke all on function public.registra_incasso_singolo_idempotente(uuid,uuid,uuid,numeric,text,date,text,text) from public,anon,service_role;
grant execute on function public.registra_incasso_singolo_idempotente(uuid,uuid,uuid,numeric,text,date,text,text) to authenticated;
create function public.recupera_incasso_pendente(p_company uuid,p_doc uuid,p_key uuid) returns text language plpgsql security definer set search_path='' as $$
declare x private.fattura_incasso_comandi%rowtype;
begin
 if p_key is null or auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text||':'||p_key::text,0));
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(p_company,p_doc);
 select * into x from private.fattura_incasso_comandi where company_id=p_company and chiave=p_key;
 if found then
  if x.utente_id<>auth.uid() or x.documento_id<>p_doc then raise exception 'Richiesta non disponibile' using errcode='42501';end if;
  if not exists(select 1 from public.movimenti_cassa_native m join private.fattura_ledger_eventi e on e.id=x.event_id and e.company_id=m.company_id and e.fattura_id=m.documento_id and e.tipo='incasso' and e.sorgente='movimento:'||m.id::text and e.importo_centesimi=m.importo*100 where m.id=x.movimento_id and m.company_id=p_company and m.documento_id=p_doc and m.tipo='incasso' and m.importo=(x.payload->>'amount')::numeric and m.metodo is not distinct from x.payload->>'metodo' and m.data_movimento=(x.payload->>'data')::date and m.riferimento is not distinct from x.payload->>'ref' and m.note is not distinct from x.payload->>'note' and e.quote_canoniche=(select jsonb_agg(jsonb_build_object('ordine_id',(v->>'ordine_id')::uuid,'rata_id',(v->>'rata_id')::uuid,'centesimi',(v->>'centesimi')::numeric) order by v->>'ordine_id' nulls last,v->>'rata_id' nulls last) from jsonb_array_elements(x.payload->'quote') v) and not exists(select 1 from private.fattura_ledger_eventi r where r.storna_evento_id=e.id and r.company_id=p_company)) then raise exception 'Incasso precedente da verificare';end if;
  return 'registrato';
 end if;
 if exists(select 1 from private.fattura_incasso_chiavi_annullate where company_id=p_company and chiave=p_key and (utente_id<>auth.uid() or documento_id<>p_doc)) then raise exception 'Richiesta non disponibile' using errcode='42501';end if;
 insert into private.fattura_incasso_chiavi_annullate values(p_company,p_key,auth.uid(),p_doc) on conflict do nothing;
 return 'non_registrato';
end$$;
revoke all on function public.recupera_incasso_pendente(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.recupera_incasso_pendente(uuid,uuid,uuid) to authenticated;
-- I percorsi storici con una chiave esplicita la propagano all’incasso.
do $callerpatch$
declare d text; old text; nuovo text; ramo record;
begin
 d:=pg_get_functiondef('public.chiudi_effetto(uuid,text,date,uuid,uuid,uuid)'::regprocedure);
 old:='public.registra_incasso_atomico(v_e.company_id, v_e.documento_id, v_e.importo, v_metodo, p_data, v_rif, v_e.note)';
 nuovo:='public.registra_incasso_singolo_idempotente(v_e.company_id, v_e.documento_id, p_richiesta, v_e.importo, v_metodo, p_data, v_rif, v_e.note)';
 if position(old in d)=0 then raise exception 'Percorso effetto cambiato';end if;
 execute replace(d,old,nuovo);
 old:=$str$public.registra_incasso_atomico(p_company,p_documento,p_lordo,'bonifico',p_data,btrim(p_riferimento),'Bonifico parlante: lordo cliente distinto dal netto bancario.')$str$;
 nuovo:=$str$public.registra_incasso_singolo_idempotente(p_company,p_documento,p_richiesta,p_lordo,'bonifico',p_data,btrim(p_riferimento),'Bonifico parlante: lordo cliente distinto dal netto bancario.')$str$;
 for ramo in select * from private.fattura_rpc_implementazioni('public.registra_bonifico_parlante(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean)'::regprocedure) loop
  d:=pg_get_functiondef(ramo.funzione);
  if position(old in d)=0 then raise exception 'Percorso bonifico cambiato: %',ramo.funzione;end if;
  execute replace(d,old,nuovo);
 end loop;
end$callerpatch$;
create function private.storna_incasso_ledger(p_company_id uuid,p_movimento_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare doc uuid;ev uuid;gia_stornato boolean:=false;
begin
 if auth.uid() is not null and (public.get_my_company_id() is distinct from p_company_id or not public.puo_incassare_fatture(p_company_id)) then raise exception 'Accesso negato' using errcode='42501';end if;
 -- Leggere il movimento dopo aver serializzato gli storni: un retry concorrente
 -- deve trovare lo storno già registrato anche se il primo ha rimosso il movimento.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company_id::text,2810));
 select m.documento_id into doc from public.movimenti_cassa_native m where m.company_id=p_company_id and m.id=p_movimento_id and m.tipo='incasso';
 if doc is null then
  select e.fattura_id,e.id into doc,ev from private.fattura_ledger_eventi e
   where e.company_id=p_company_id and e.sorgente='movimento:'||p_movimento_id::text and e.tipo='incasso'
     and exists(select 1 from private.fattura_ledger_eventi r where r.company_id=p_company_id and r.fattura_id=e.fattura_id and r.tipo='storno_incasso' and r.storna_evento_id=e.id);
  if ev is null then raise exception 'Movimento non disponibile';end if;
  gia_stornato:=true;
 else
  select id into ev from private.fattura_ledger_eventi where company_id=p_company_id and fattura_id=doc and sorgente='movimento:'||p_movimento_id::text and tipo='incasso';
 end if;
 perform private.fattura_verifica_commesse_accesso(p_company_id,doc);
 if auth.uid() is not null and exists(select 1 from private.fattura_ledger_quote q where q.evento_id=ev and q.ordine_id is not null and (not private.office_visible_order(q.ordine_id) or not (coalesce((private.office_order_rights(q.ordine_id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company_id,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.fattura_incasso_ambito_legacy(p_company_id,array[doc,p_movimento_id]);
 if gia_stornato then return;end if;
 if ev is null then
  perform 1 from public.documenti_fiscali where id=doc and company_id=p_company_id for update nowait;
  perform private.fattura_incasso_recupera_storico(p_company_id,doc);
  select id into strict ev from private.fattura_ledger_eventi where company_id=p_company_id and fattura_id=doc and sorgente='movimento:'||p_movimento_id::text and tipo='incasso';
 end if;
 if exists(select 1 from public.effetti_pagamento e join public.prima_nota_entries pn on pn.id=e.prima_nota_entry_id
            where e.company_id=p_company_id and e.stato='pagato' and pn.company_id=p_company_id and pn.movimento_id=p_movimento_id) then
  raise exception 'Storna questo incasso dall''elenco degli effetti' using errcode='23514';
 end if;
 perform private.storna_incasso_base_interna(p_company_id,p_movimento_id);
 perform private.fattura_ledger_storna(p_company_id,doc,'storno:movimento:'||p_movimento_id::text,ev);
end$$;
revoke all on function private.storna_incasso_ledger(uuid,uuid) from public,anon,authenticated,service_role;
-- Il percorso storico autorizzato può stornare solo con il ledger. Il ramo
-- ristretto non acquisisce i privilegi necessari per scrivere il ledger.
do $delega_storno$
declare ramo record; nome text; corpo text;
begin
  for ramo in select * from private.fattura_rpc_implementazioni('public.storna_incasso_atomico(uuid,uuid)'::regprocedure) loop
    select format('%I.%I',n.nspname,p.proname) into strict nome
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=ramo.funzione;
    corpo := case when ramo.ristretta then
      $s$begin raise exception 'Lo storno richiede accesso alle fonti contabili e commerciali' using errcode='42501';end$s$
    else
      $s$begin perform private.storna_incasso_ledger(p_company_id,p_movimento_id);end$s$
    end;
    execute format('CREATE OR REPLACE FUNCTION %s(%s) RETURNS void LANGUAGE plpgsql SECURITY %s SET search_path=%L AS %L',
      nome,pg_get_function_arguments(ramo.funzione),case when ramo.ristretta then 'INVOKER' else 'DEFINER' end,'',corpo);
  end loop;
end $delega_storno$;
create function private.fattura_incassi_quota_dati(p_company uuid,p_doc uuid,p_order uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare tot numeric;reale numeric;
begin
 if not exists(select 1 from public.orders where id=p_order and company_id=p_company and deleted_at is null) or not exists(select 1 from private.fattura_quota_stato(p_company,p_doc,p_order) where stato in ('intera','quota')) then raise exception 'Documento non disponibile';end if;
 select coalesce(sum(e.importo_centesimi),0) into tot from private.fattura_ledger_eventi e where e.company_id=p_company and e.fattura_id=p_doc;
 select coalesce(sum(m.importo*100),0) into reale from public.movimenti_cassa_native m where m.company_id=p_company and m.documento_id=p_doc and m.tipo='incasso';
 if tot is distinct from reale or not exists(select 1 from public.documenti_fiscali d where d.id=p_doc and d.company_id=p_company and d.deleted_at is null and d.importo_pagato is not null and d.importo_pagato*100=reale) or exists(select 1 from public.movimenti_cassa_native m where m.company_id=p_company and m.documento_id=p_doc and m.tipo='incasso' and not exists(select 1 from private.fattura_ledger_eventi e where e.company_id=p_company and e.fattura_id=p_doc and e.sorgente='movimento:'||m.id::text and e.tipo='incasso' and e.importo_centesimi=m.importo*100)) then return jsonb_build_object('da_verificare',true,'importo',null);end if;
 return jsonb_build_object('da_verificare',false,'importo',coalesce((select sum(q.importo_centesimi)/100 from private.fattura_ledger_quote q join private.fattura_ledger_eventi e on e.id=q.evento_id where e.company_id=p_company and e.fattura_id=p_doc and q.ordine_id=p_order),0));
end$$;
revoke all on function private.fattura_incassi_quota_dati(uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function public.quote_incasso_commesse_disponibili(p_company uuid,p_doc uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.documenti_fiscali; n integer;somma numeric; result jsonb;
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or public.puo_incassare_fatture(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 select * into d from public.documenti_fiscali where id=p_doc and company_id=p_company and deleted_at is null;
 if d.id is null then raise exception 'Fattura non disponibile';end if;
 perform private.fattura_verifica_commesse_accesso(p_company,p_doc);
 select count(*),coalesce(sum(importo),0) into n,somma from private.fattura_commessa_quote where company_id=p_company and fattura_id=p_doc;
 if n=0 then
  if d.ordine_id is null and not exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_doc) then return jsonb_build_object('richiede_quote',false);end if;
  if d.ordine_id is not null and (not private.office_visible_order(d.ordine_id) or not (coalesce((private.office_order_rights(d.ordine_id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
  if d.ordine_id is null or (select count(distinct x.ordine_id) from (select d.ordine_id as ordine_id union all select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_doc) x)>1 or (select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from 'intera' then return jsonb_build_object('richiede_quote',true,'da_verificare',true,'quote','[]'::jsonb);end if;
  return jsonb_build_object('richiede_quote',false);
 end if;
 if somma<>d.totale_documento or d.totale_documento is distinct from d.totale_da_pagare then return jsonb_build_object('richiede_quote',true,'da_verificare',true,'quote','[]'::jsonb);end if;
 if exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_doc and (not private.office_visible_order(q.ordine_id) or not (coalesce((private.office_order_rights(q.ordine_id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 if exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_doc and (public.fattura_incassi_quota_commessa(p_company,p_doc,q.ordine_id)->>'da_verificare')::boolean is true) then return jsonb_build_object('richiede_quote',true,'da_verificare',true,'quote','[]'::jsonb);end if;
 select jsonb_agg(jsonb_build_object('ordine_id',q.ordine_id,'nome',coalesce(nullif(o.order_code,''),o.description),'totale',q.importo,'incassato',(public.fattura_incassi_quota_commessa(p_company,p_doc,q.ordine_id)->>'importo')::numeric) order by o.order_code,o.id) into result from private.fattura_commessa_quote q join public.orders o on o.id=q.ordine_id and o.company_id=p_company and o.deleted_at is null where q.company_id=p_company and q.fattura_id=p_doc;
 if jsonb_array_length(coalesce(result,'[]'::jsonb))<>n then return jsonb_build_object('richiede_quote',true,'da_verificare',true,'quote','[]'::jsonb);end if;
 return jsonb_build_object('richiede_quote',true,'da_verificare',false,'quote',result);
end$$;
revoke all on function public.quote_incasso_commesse_disponibili(uuid,uuid) from public,anon,service_role;
grant execute on function public.quote_incasso_commesse_disponibili(uuid,uuid) to authenticated;
create function public.fattura_incassi_quota_commessa(p_company uuid,p_doc uuid,p_order uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.user_can_access_company(p_company) is not true or not private.office_visible_order(p_order) or not (coalesce((private.office_order_rights(p_order)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false)) then raise exception 'Accesso negato' using errcode='42501';end if;
 if not private.fattura_commessa_commerciale_visibile(p_company,p_order) then
  raise exception 'Commessa non disponibile' using errcode='42501';
 end if;
 return private.fattura_incassi_quota_dati(p_company,p_doc,p_order);
end$$;
revoke all on function public.fattura_incassi_quota_commessa(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.fattura_incassi_quota_commessa(uuid,uuid,uuid) to authenticated;
create function private.fattura_incasso_da_ledger(p_company uuid,p_doc uuid,p_order uuid,p_credito numeric,p_pagato numeric,p_bucket bigint,p_riparto numeric) returns numeric language plpgsql stable security definer set search_path='' as $$
declare j jsonb;
begin
 if p_bucket<=1 then return p_riparto;end if;
 -- Il saldo complessivo non prova l'identità di incassi storici potenzialmente duplicati.
 j:=private.fattura_incassi_quota_dati(p_company,p_doc,p_order);
 if coalesce((j->>'da_verificare')::boolean,true) then raise exception 'Incasso su più commesse: attribuzione da verificare';end if;
 return (j->>'importo')::numeric;
end$$;
revoke all on function private.fattura_incasso_da_ledger(uuid,uuid,uuid,numeric,numeric,bigint,numeric) from public,anon,authenticated,service_role;
-- Le letture puntuali verificano solo i documenti o le commesse richieste.
-- Le proiezioni aziendali continuano a segnalare ogni dato ambiguo.
do $leggi$
declare d text; ramo record;
  riparto text := $n$private.fattura_incasso_verificabile(d.credito,least(d.credito,greatest(0,coalesce(d.importo_pagato,0))),l.bucket_positivi,$n$;
  firma text := 'FUNCTION private.fattura_crediti_per_commessa(p_company uuid, p_ordine uuid)';
  ordine_da_verificare text := '(p_ordine is null or o.id=p_ordine)';
  filtro_fattura text := $n$(p_ordine is null or d.ordine_id=p_ordine
        or exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id and f.ordine_id=p_ordine)
        or exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id and q.ordine_id=p_ordine))$n$;
  filtro_importata text := '(p_ordine is null or i.order_id=p_ordine)';
  sorgente_finanza text := 'from public.commessa_documenti_credito(p_company_id) c';
  sorgente_piano text := 'from private.fattura_crediti_per_commessa(p_company,null) c join documento d on d.id=c.documento_id';
begin
 d:=pg_get_functiondef('private.fattura_crediti_per_commessa(uuid,uuid)'::regprocedure);
 if position(riparto in d)=0 or position(firma in d)=0 or position(ordine_da_verificare in d)=0
  or position(filtro_fattura in d)=0 or position(filtro_importata in d)=0 then
  raise exception 'Lettura crediti diversa dal previsto';
 end if;
 d:=replace(d,firma,'FUNCTION private.fattura_crediti_per_commessa_scope(p_company uuid, p_ordini uuid[], p_documento uuid)');
 d:=replace(d,ordine_da_verificare,'(p_ordini is null or o.id=any(p_ordini)) and (p_documento is null or d.id=p_documento)');
 d:=replace(d,filtro_fattura,$s$(p_documento is null or d.id=p_documento) and (p_ordini is null or d.ordine_id=any(p_ordini)
        or exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id and f.ordine_id=any(p_ordini))
        or exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id and q.ordine_id=any(p_ordini)))$s$);
 d:=replace(d,filtro_importata,'p_documento is null and (p_ordini is null or i.order_id=any(p_ordini))');
 d:=replace(d,riparto,'private.fattura_incasso_da_ledger(p_company,d.id,l.ordine_id,d.credito,least(d.credito,greatest(0,coalesce(d.importo_pagato,0))),l.bucket_positivi,');
 execute d;
 for ramo in select * from private.fattura_rpc_implementazioni('public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure) loop
  d:=pg_get_functiondef(ramo.funzione);
  if position(sorgente_finanza in d)=0 then raise exception 'Proiezione importi finanziari diversa dal previsto: %',ramo.funzione;end if;
  execute replace(d,sorgente_finanza,'from private.fattura_crediti_per_commessa_scope(p_company_id,coalesce(p_ids,''{}''::uuid[]),null) c');
 end loop;
 d:=pg_get_functiondef('private.fattura_quote_finanziarie(uuid,uuid)'::regprocedure);
 if position(sorgente_piano in d)=0 then raise exception 'Proiezione del piano non riconosciuta';end if;
 execute replace(d,sorgente_piano,'from private.fattura_crediti_per_commessa_scope(p_company,null,p_fattura) c join documento d on d.id=c.documento_id');
end $leggi$;
revoke all on function private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid) from public,anon,authenticated,service_role;
create or replace function private.fattura_crediti_per_commessa(p_company uuid,p_ordine uuid)
returns table(order_id uuid,documento_id uuid,invoice_id uuid,numero text,da_pagare_originale numeric,
  credito_lordo numeric,pagato_lordo numeric,pagato_il date,scadenza date)
language sql stable security definer set search_path='' as $$
 select * from private.fattura_crediti_per_commessa_scope(p_company,
   case when p_ordine is not null then array[p_ordine] end,null);
$$;
-- Anche l'incasso dell'unità immobiliare può creare un movimento direttamente.
-- La stessa sorgente rende idempotenti il ramo ricorsivo e quello ordinario.
do $unita$
declare d text;
  a text := $a$    update public.prima_nota_entries set documento_fiscale_id=d.id,movimento_id=nuovo,is_auto=true where id=pn.id;$a$;
  b text := $b$  update public.prima_nota_entries set movimento_id=nuovo where id=pn.id;$b$;
  c text := $c$  update public.prima_nota_entries set documento_fiscale_id=d.id,is_auto=true where id=pn.id;$c$;
  azione text := $c$
  perform private.fattura_ledger_registra(d.company_id,d.id,'movimento:'||nuovo::text,pn.amount*100,
    jsonb_build_array(jsonb_build_object('ordine_id',pn.order_id,'centesimi',trunc(pn.amount*100))));$c$;
begin
  d:=pg_get_functiondef('public.generale_unita_incasso_collega_documento(uuid)'::regprocedure);
  if position(a in d)=0 or position(b in d)=0 or position(c in d)=0 then raise exception 'Percorso incasso unità diverso dal previsto';end if;
  d:=replace(d,a,a||azione);
  d:=replace(d,b,b||azione);
  d:=replace(d,c,$c$  perform private.fattura_incasso_recupera_storico(d.company_id,d.id);
$c$||c);
  execute d;
end $unita$;

-- L'unità conserva la prima nota originale e registra l'uscita di storno.
-- La ricostruzione deve avvenire mentre il movimento è ancora agganciato.
do $unita_storno$
declare funzione regprocedure; d text;
  sorgente text := '    update public.prima_nota_entries set movimento_id=null where id=pn.id;';
begin
 for funzione in
   select ramo.funzione from private.fattura_rpc_implementazioni('public.generale_unita_movimento_elimina(uuid)'::regprocedure) ramo
   union all select 'public.generale_unita_storno_da_prima_nota()'::regprocedure
 loop
  d:=pg_get_functiondef(funzione);
  if position(sorgente in d)=0 then raise exception 'Storno unità diverso dal previsto: %',funzione;end if;
  execute replace(d,sorgente,
    '    perform private.fattura_incasso_recupera_storico(pn.company_id,pn.documento_fiscale_id);'||chr(10)||sorgente);
 end loop;
end $unita_storno$;

-- Riconciliazione bancaria con quote esplicite e richiesta idempotente.
create function private.fattura_importata_verifica_commesse(p_company uuid,p_invoice uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is not null and public.user_can_access_company(p_company) is not true then
   raise exception 'Accesso negato' using errcode='42501';
 end if;
 if exists(select 1 from public.invoices i where i.company_id=p_company and i.id=p_invoice
   and not private.fattura_riga_commerciale_visibile(p_company,to_jsonb(i))) then
  raise exception 'Fattura non disponibile' using errcode='42501';
 end if;
 if auth.uid() is not null and exists(select 1 from (
  select i.order_id from public.invoices i where i.company_id=p_company and i.id=p_invoice and i.order_id is not null
  union select r.order_id from public.order_installments r join public.orders o on o.id=r.order_id and o.company_id=p_company where r.invoice_id=p_invoice and r.order_id is not null
 ) collegamenti where not private.office_visible_order(collegamenti.order_id)
   or not private.fattura_commessa_commerciale_visibile(p_company,collegamenti.order_id) or not (coalesce((private.office_order_rights(collegamenti.order_id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.fattura_nc_importate_importo(p_company,p_invoice);
end$$;
revoke all on function private.fattura_importata_verifica_commesse(uuid,uuid) from public,anon;
grant execute on function private.fattura_importata_verifica_commesse(uuid,uuid) to authenticated,service_role;
create function private.banca_uscita_verifica_commesse(p_company uuid,p_tipo text,p_id uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is not null and public.user_can_access_company(p_company) is not true then
   raise exception 'Accesso negato' using errcode='42501';
 end if;
 if auth.uid() is not null and exists(
  with fonte as (
   select f.id as fattura,f.company_cost_id as costo,null::uuid as scadenza from public.fatture_ricevute f where p_tipo in ('ricevuta','prova_ricevuta') and f.company_id=p_company and f.id=p_id
   union all select r.fattura_ricevuta_id,r.company_cost_id,null::uuid from public.rate_fornitori r where p_tipo='rata_fornitore' and r.company_id=p_company and r.id=p_id
   union all select s.fattura_ricevuta_id,s.cost_id,s.id from public.scadenze s where p_tipo='scadenza' and s.company_id=p_company and s.id=p_id
   union all select null::uuid,cc.id,null::uuid from public.company_costs cc where p_tipo='costo' and cc.company_id=p_company and cc.id=p_id
  ), fatture as (
   select f.* from public.fatture_ricevute f join fonte x on x.fattura=f.id where f.company_id=p_company
  ), costi as (
   select cc.* from public.company_costs cc where cc.company_id=p_company and (cc.id in (select costo from fonte) or cc.id in (select company_cost_id from fatture) or cc.id in (select r.company_cost_id from public.rate_fornitori r join fatture f on f.id=r.fattura_ricevuta_id where r.company_id=p_company))
  ), ordini as (
   select f.protocollo_commessa_id as ordine from fatture f where f.protocollo_commessa_id is not null
   union select f.order_id_suggerito from fatture f where f.order_id_suggerito is not null
   union select c.order_id from costi c where c.order_id is not null
   union select nullif(a->>'order_id','')::uuid from costi c cross join lateral jsonb_array_elements(case when jsonb_typeof(c.allocations)='array' then c.allocations else '[]'::jsonb end) a where nullif(a->>'order_id','') is not null
   union select po.order_id from public.purchase_orders po where po.company_id=p_company and po.order_id is not null and (po.id in (select purchase_order_id from fatture) or po.id in (select purchase_order_id from costi))
   union select po.order_id from public.fattura_ricevuta_ordini ro join fatture f on f.id=ro.fattura_id join public.purchase_orders po on po.id=ro.purchase_order_id and po.company_id=p_company where ro.company_id=p_company and po.order_id is not null
   union select s.order_id from public.scadenze s join fonte x on x.scadenza=s.id where s.company_id=p_company and s.order_id is not null
   union select d.ordine_id from public.documenti_fiscali d join fatture f on f.id=d.fattura_ricevuta_id where d.company_id=p_company and d.ordine_id is not null
   union select fo.ordine_id from public.documenti_fiscali d join fatture f on f.id=d.fattura_ricevuta_id join public.fattura_ordine fo on fo.fattura_id=d.id and fo.company_id=p_company where d.company_id=p_company and fo.ordine_id is not null
   union select fq.ordine_id from public.documenti_fiscali d join fatture f on f.id=d.fattura_ricevuta_id join private.fattura_commessa_quote fq on fq.fattura_id=d.id and fq.company_id=p_company where d.company_id=p_company and fq.ordine_id is not null
  ) select 1 from ordini where not private.office_visible_order(ordine)
   or not private.fattura_commessa_commerciale_visibile(p_company,ordine) or not (coalesce((private.office_order_rights(ordine)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
 ) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
end$$;
revoke all on function private.banca_uscita_verifica_commesse(uuid,text,uuid) from public,anon;
grant execute on function private.banca_uscita_verifica_commesse(uuid,text,uuid) to authenticated,service_role;
create table private.operazioni_quote_annullate(company_id uuid not null,tipo text not null,chiave uuid not null,utente uuid not null,sorgente uuid not null,primary key(company_id,tipo,chiave));
alter table private.operazioni_quote_annullate enable row level security;
revoke all on private.operazioni_quote_annullate from public,anon,authenticated,service_role;
create table private.fattura_banca_comandi(company_id uuid not null,chiave uuid not null,utente uuid not null,transazione uuid not null,payload jsonb not null,esito jsonb not null,riconciliazioni uuid[] not null,primary key(company_id,chiave));
alter table private.fattura_banca_comandi enable row level security;
revoke all on private.fattura_banca_comandi from public,anon,authenticated,service_role;
do $patch$
declare d text; ramo record;
 sel text := $s$    SELECT x.tipo, x.id, x.importo
      FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric)
     ORDER BY x.tipo, x.id$s$;
 sel2 text := $s$    SELECT x.tipo, x.id, x.importo, x.quote, x.richiesta
      FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric, quote jsonb, richiesta uuid)
     ORDER BY x.tipo, x.id$s$;
 old text := $s$      v_mov := public.registra_incasso_atomico(
        v_company, d.id, r.importo, 'bonifico', v_data,
        left(coalesce(nullif(btrim(t.description), ''), 'Bonifico'), 140),
        '[BANCA:' || t.id::text || ']');$s$;
 repl text := $s$      if r.quote is not null then
       if r.richiesta is null then raise exception 'Identificativo richiesta quote obbligatorio' using errcode='22023';end if;
       v_mov:=public.registra_incasso_quote_commesse(v_company,d.id,r.richiesta,r.importo,'bonifico',v_data,
         left(coalesce(nullif(btrim(t.description),''),'Bonifico'),140),'[BANCA:'||t.id::text||']',r.quote);
      else
       v_mov := public.registra_incasso_atomico(v_company,d.id,r.importo,'bonifico',v_data,
        left(coalesce(nullif(btrim(t.description), ''), 'Bonifico'), 140),'[BANCA:' || t.id::text || ']');
      end if;$s$;
 old_scad text := $s$      SELECT id INTO v_scad FROM public.scadenze
       WHERE company_id = v_company AND notes LIKE '%[DOC:' || d.id::text || ']%' AND status <> 'annullata'
       LIMIT 1;$s$;
 real_scad text := $s$      SELECT CASE WHEN count(DISTINCT q.scadenza) = 1 THEN (array_agg(DISTINCT q.scadenza))[1] ELSE NULL END
        INTO v_scad
        FROM private.fattura_incasso_movimenti p
        JOIN private.fattura_incasso_scadenze q ON q.pn = p.pn
       WHERE p.movimento = v_mov;$s$;
 old_insert text := $s$        company_id, transaction_id, scadenza_id, movimento_id, matched_amount,
        match_type, matched_at, matched_by, notes, ripartita)
      VALUES (v_company, t.id, v_scad, v_mov, r.importo, 'manual', now(), auth.uid(),$s$;
 real_insert text := $s$        company_id, transaction_id, documento_id, scadenza_id, movimento_id, matched_amount,
        match_type, matched_at, matched_by, notes, ripartita)
      VALUES (v_company, t.id, d.id, v_scad, v_mov, r.importo, 'manual', now(), auth.uid(),$s$;
 old_tipo text := $s$    IF r.tipo = 'documento' THEN$s$;
 real_tipo text := $s$    IF r.tipo IN ('documento','prova_fattura') AND EXISTS (SELECT 1 FROM public.documenti_fiscali f WHERE f.company_id=v_company AND f.id=r.id) THEN
      PERFORM private.fattura_verifica_commesse_accesso(v_company,r.id);
    END IF;
    IF r.tipo IN ('invoice','prova_fattura') AND EXISTS (SELECT 1 FROM public.invoices f WHERE f.company_id=v_company AND f.id=r.id) THEN
      PERFORM private.fattura_importata_verifica_commesse(v_company,r.id);
    END IF;
    IF r.tipo IN ('prova_ricevuta','rata_fornitore','ricevuta','scadenza') THEN
      PERFORM private.banca_uscita_verifica_commesse(v_company,r.tipo,r.id);
    END IF;
    IF r.tipo = 'documento' THEN$s$;
begin
 for ramo in select * from private.fattura_rpc_implementazioni('public.riconcilia_movimento_su_documenti(uuid,jsonb,text)'::regprocedure) loop
  d:=pg_get_functiondef(ramo.funzione);
  if position(sel in d)=0 or position(old in d)=0 or position(old_scad in d)=0 or position(old_insert in d)=0 or position(old_tipo in d)=0 then
   raise exception 'Riconciliazione banca diversa: %',ramo.funzione;
  end if;
  execute replace(replace(replace(replace(replace(d,sel,sel2),old,repl),old_scad,real_scad),old_insert,real_insert),old_tipo,real_tipo);
 end loop;
end $patch$;
create function public.riconcilia_banca_quote_commesse(p_transazione uuid,p_righe jsonb,p_nota text,p_richiesta uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c uuid;vecchio private.fattura_banca_comandi%rowtype;payload jsonb;righe jsonb;esito jsonb;prima uuid[];create_ids uuid[];
begin
 select company_id into c from public.bank_transactions where id=p_transazione;
 perform public.richiedi_riconciliazione_banca(c);
 if auth.uid() is null or c is null or public.user_can_access_company(c) is not true or public.utente_sola_lettura(c) then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_richiesta is null or jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) not between 1 and 100 then raise exception 'Richiesta non valida' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_righe) r where r->>'tipo' is distinct from 'documento') then raise exception 'Tipo di riconciliazione non disponibile per le quote' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_righe) row cross join lateral jsonb_array_elements(coalesce(row->'quote','[]'::jsonb)) q where q->>'ordine_id' is not null and (not private.office_visible_order((q->>'ordine_id')::uuid) or not (coalesce((private.office_order_rights((q->>'ordine_id')::uuid)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(c,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 payload:=jsonb_build_object('righe',p_righe,'nota',p_nota);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('banca-quote:'||c::text||':'||p_richiesta::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c::text,2810));
 perform 1 from public.bank_transactions where id=p_transazione and company_id=c for update;
 perform public.richiedi_riconciliazione_banca(c);
 if auth.uid() is null or public.user_can_access_company(c) is not true or public.utente_sola_lettura(c) then raise exception 'Accesso negato' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(p_righe) row cross join lateral jsonb_array_elements(coalesce(row->'quote','[]'::jsonb)) q where q->>'ordine_id' is not null and (not private.office_visible_order((q->>'ordine_id')::uuid) or not (coalesce((private.office_order_rights((q->>'ordine_id')::uuid)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(c,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(c,(row->>'id')::uuid) from jsonb_array_elements(p_righe) row where row->>'tipo'='documento';
 if exists(select 1 from private.operazioni_quote_annullate where company_id=c and tipo='banca' and chiave=p_richiesta) then raise exception 'Richiesta precedente annullata: avvia una nuova richiesta' using errcode='23514';end if;
 select * into vecchio from private.fattura_banca_comandi where company_id=c and chiave=p_richiesta;
 if found then
  if vecchio.utente=auth.uid() and vecchio.transazione=p_transazione and vecchio.payload=payload then
   if cardinality(vecchio.riconciliazioni)=0 or exists(select 1 from unnest(vecchio.riconciliazioni) id where not exists(select 1 from public.bank_reconciliations r where r.id=id and r.company_id=c and r.transaction_id=p_transazione and r.unmatched_at is null)) then raise exception 'Riconciliazione già annullata: avvia una nuova richiesta';end if;
   return vecchio.esito;
  end if;
  raise exception 'Richiesta già usata con dati diversi' using errcode='23505';
 end if;
 select coalesce(array_agg(id),'{}'::uuid[]) into prima from public.bank_reconciliations where transaction_id=p_transazione and company_id=c;
 select jsonb_agg(value||jsonb_build_object('richiesta',md5(p_richiesta::text||':'||(value->>'tipo')||':'||(value->>'id'))::uuid) order by ord) into righe from jsonb_array_elements(p_righe) with ordinality as x(value,ord);
 esito:=public.riconcilia_movimento_su_documenti(p_transazione,righe,p_nota);
 select coalesce(array_agg(id),'{}'::uuid[]) into create_ids from public.bank_reconciliations where transaction_id=p_transazione and company_id=c and not (id=any(prima));
 if cardinality(create_ids)<>jsonb_array_length(p_righe) then raise exception 'Riconciliazioni incomplete';end if;
 insert into private.fattura_banca_comandi values(c,p_richiesta,auth.uid(),p_transazione,payload,esito,create_ids);
 return esito;
end$$;
revoke all on function public.riconcilia_banca_quote_commesse(uuid,jsonb,text,uuid) from public,anon,service_role;
grant execute on function public.riconcilia_banca_quote_commesse(uuid,jsonb,text,uuid) to authenticated;

-- Incassi di effetti con quote esplicite e annullamento atomico.
create table private.effetto_registrazione_comandi (
  company_id uuid not null, chiave uuid not null, utente uuid not null,
  fonte_tipo text not null, fonte_id uuid not null, payload jsonb, risultato jsonb,
  primary key(company_id,chiave), check ((payload is null) = (risultato is null))
);
alter table private.effetto_registrazione_comandi enable row level security;
revoke all on private.effetto_registrazione_comandi from public,anon,authenticated,service_role;


create function private.effetto_registrazione_blocca(p_fonte_tipo text,p_fonte_id uuid,p_richiesta uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_company uuid;
begin
  if p_fonte_tipo='scadenza' then select company_id into v_company from public.scadenze where id=p_fonte_id;
  elsif p_fonte_tipo='costo' then select company_id into v_company from public.company_costs where id=p_fonte_id;
  elsif p_fonte_tipo='documento' then select company_id into v_company from public.documenti_fiscali where id=p_fonte_id; end if;
  if v_company is null or p_richiesta is null then raise exception 'Fonte o richiesta non disponibili' using errcode='42501';end if;
  perform public.effetti_autorizza(v_company,p_fonte_tipo='documento');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('effetto-registra:'||v_company||':'||p_richiesta,0));
  perform public.effetti_autorizza(v_company,p_fonte_tipo='documento');
  perform private.fattura_incasso_ambito_legacy(v_company,array[p_fonte_id]);
  if p_fonte_tipo='documento' then perform private.fattura_verifica_commesse_accesso(v_company,p_fonte_id);end if;
  if p_fonte_tipo in ('costo','scadenza') then perform private.banca_uscita_verifica_commesse(v_company,p_fonte_tipo,p_fonte_id);end if;
  if p_fonte_tipo='costo' then perform public.spesa_pagamento_autorizza(v_company);end if;
  return v_company;
end $$;
revoke all on function private.effetto_registrazione_blocca(text,uuid,uuid) from public,anon,authenticated,service_role;

create function public.registra_effetto(p_fonte_tipo text,p_fonte_id uuid,p_rata_fornitore_id uuid,p_tipo text,p_direzione text,
  p_numero text,p_banca text,p_importo numeric,p_data_emissione date,p_data_scadenza date,p_note text,p_richiesta uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_company uuid;
  v_utente uuid := coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid);
  v_payload jsonb := jsonb_build_array(p_rata_fornitore_id,p_tipo,p_direzione,p_numero,p_banca,p_importo,p_data_emissione,p_data_scadenza,p_note);
  v_precedente private.effetto_registrazione_comandi%rowtype;
  v_esito jsonb;
begin
  v_company:=private.effetto_registrazione_blocca(p_fonte_tipo,p_fonte_id,p_richiesta);
  select * into v_precedente from private.effetto_registrazione_comandi where company_id=v_company and chiave=p_richiesta;
  if found then
    if v_precedente.utente<>v_utente or v_precedente.fonte_tipo<>p_fonte_tipo or v_precedente.fonte_id<>p_fonte_id then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    if v_precedente.payload is null then raise exception 'Richiesta precedente chiusa senza registrazione' using errcode='23514';end if;
    if v_precedente.payload<>v_payload then raise exception 'Richiesta già usata con dati diversi' using errcode='23505';end if;
    return v_precedente.risultato;
  end if;
  v_esito:=private.registra_effetto(p_fonte_tipo,p_fonte_id,p_rata_fornitore_id,p_tipo,p_direzione,p_numero,p_banca,p_importo,p_data_emissione,p_data_scadenza,p_note);
  insert into private.effetto_registrazione_comandi values(v_company,p_richiesta,v_utente,p_fonte_tipo,p_fonte_id,v_payload,v_esito);
  return v_esito;
end $$;
create function public.recupera_registrazione_effetto(p_fonte_tipo text,p_fonte_id uuid,p_richiesta uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_company uuid;
  v_utente uuid := coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid);
  v_precedente private.effetto_registrazione_comandi%rowtype;
begin
  v_company:=private.effetto_registrazione_blocca(p_fonte_tipo,p_fonte_id,p_richiesta);
  select * into v_precedente from private.effetto_registrazione_comandi where company_id=v_company and chiave=p_richiesta;
  if found then
    if v_precedente.utente<>v_utente or v_precedente.fonte_tipo<>p_fonte_tipo or v_precedente.fonte_id<>p_fonte_id then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    return case when v_precedente.risultato is null then 'non_registrato' else 'registrato' end;
  end if;
  insert into private.effetto_registrazione_comandi values(v_company,p_richiesta,v_utente,p_fonte_tipo,p_fonte_id,null,null);
  return 'non_registrato';
end $$;
create or replace function public.registra_effetto(p_fonte_tipo text,p_fonte_id uuid,p_rata_fornitore_id uuid,p_tipo text,p_direzione text,
  p_numero text,p_banca text,p_importo numeric,p_data_emissione date,p_data_scadenza date,p_note text)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Ricarica la pagina: la registrazione dell''effetto richiede una chiave' using errcode='22023';
end $$;
revoke all on function public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text),
  public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text,uuid),
  public.recupera_registrazione_effetto(text,uuid,uuid) from public,anon;
grant execute on function public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text),
  public.registra_effetto(text,uuid,uuid,text,text,text,text,numeric,date,date,text,uuid),
  public.recupera_registrazione_effetto(text,uuid,uuid) to authenticated,service_role;

create table private.effetto_chiusura_comandi (
 company_id uuid not null, chiave uuid not null, utente uuid not null, effetto uuid not null,
 payload jsonb not null, risultato jsonb not null, primary key(company_id,chiave)
);
alter table private.effetto_chiusura_comandi enable row level security;
revoke all on private.effetto_chiusura_comandi from public,anon,authenticated,service_role;

create or replace function public.effetto_segna_esito(p_effetto uuid,p_esito text,p_data date,p_richiesta uuid,p_pn_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Ricarica la pagina e registra l''esito dalla scheda dell''effetto' using errcode='22023';
end $$;
revoke all on function public.effetto_segna_esito(uuid,text,date,uuid,uuid) from public,anon;
grant execute on function public.effetto_segna_esito(uuid,text,date,uuid,uuid) to authenticated,service_role;

-- Anche la chiusura senza ripartizione deve riconoscere una risposta persa e un esito cambiato.
create function private.effetto_chiusura_prepara(p_effetto uuid,p_richiesta uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_company uuid;
  v_effetto public.effetti_pagamento%rowtype;
  v_precedente private.effetto_chiusura_comandi%rowtype;
  v_utente uuid := coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid);
begin
  select company_id into v_company from public.effetti_pagamento where id=p_effetto;
  if v_company is null or p_richiesta is null then raise exception 'Effetto o richiesta non disponibili' using errcode='42501'; end if;
  perform public.effetti_autorizza(v_company,false);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('effetto-quote:'||v_company||':'||p_richiesta,0));
  v_effetto := public.effetto_blocca(p_effetto);
  perform private.fattura_incasso_ambito_legacy(v_company,array[p_effetto,v_effetto.documento_id,v_effetto.company_cost_id,v_effetto.scadenza_id]);
  if v_effetto.company_cost_id is not null then
    perform private.banca_uscita_verifica_commesse(v_company,'costo',v_effetto.company_cost_id);
  elsif v_effetto.scadenza_id is not null then
    perform private.banca_uscita_verifica_commesse(v_company,'scadenza',v_effetto.scadenza_id);
  end if;
  if p_payload->>'esito'='pagato' and v_effetto.documento_id is not null then
    perform public.effetti_autorizza(v_company,true);
    perform private.fattura_verifica_commesse_accesso(v_company,v_effetto.documento_id);
  end if;
  select * into v_precedente from private.effetto_chiusura_comandi where company_id=v_company and chiave=p_richiesta;
  if found then
    if v_precedente.utente<>v_utente or v_precedente.effetto<>p_effetto then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    if v_precedente.payload->>'esito'='pagato' and v_effetto.documento_id is not null then
      perform public.effetti_autorizza(v_company,true);
      perform private.fattura_verifica_commesse_accesso(v_company,v_effetto.documento_id);
    end if;
    if p_payload is null then return to_jsonb('registrato'::text); end if;
    if v_precedente.payload<>p_payload then raise exception 'Richiesta già usata con dati diversi' using errcode='23505'; end if;
    if v_effetto.stato is distinct from v_precedente.risultato->>'stato'
       or v_effetto.richiesta_chiusura is distinct from p_richiesta
       or v_effetto.prima_nota_entry_id is distinct from (v_precedente.risultato->>'prima_nota_entry_id')::uuid
       or (v_effetto.stato='pagato' and not exists(select 1 from public.prima_nota_entries pn
            where pn.id=v_effetto.prima_nota_entry_id and pn.company_id=v_company
              and not exists(select 1 from public.prima_nota_entries rev where rev.company_id=v_company and rev.reversal_of=pn.id))) then
      raise exception 'Effetto già stornato o esito modificato: aggiorna l''elenco degli effetti' using errcode='23514';
    end if;
    return v_precedente.risultato || jsonb_build_object('gia_chiuso',true);
  end if;
  if exists(select 1 from private.operazioni_quote_annullate where company_id=v_company and tipo='effetto' and chiave=p_richiesta) then
    if not exists(select 1 from private.operazioni_quote_annullate where company_id=v_company and tipo='effetto' and chiave=p_richiesta and utente=v_utente and sorgente=p_effetto) then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    if p_payload is null then return to_jsonb('non_registrato'::text); end if;
    raise exception 'Richiesta precedente chiusa senza registrazione' using errcode='23514';
  end if;
  if p_payload is null then
    insert into private.operazioni_quote_annullate values(v_company,'effetto',p_richiesta,v_utente,p_effetto);
    return to_jsonb('non_registrato'::text);
  end if;
  return null;
end $$;

create function private.effetto_chiusura_concludi(p_effetto uuid,p_esito text,p_data date,p_richiesta uuid,p_pn uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_effetto public.effetti_pagamento%rowtype;
  v_utente uuid := coalesce(auth.uid(),'00000000-0000-0000-0000-000000000000'::uuid);
  v_esito jsonb := jsonb_build_object('stato',p_esito,'prima_nota_entry_id',p_pn,'gia_chiuso',false);
begin
  v_effetto := public.effetto_blocca(p_effetto);
  perform private.fattura_incasso_ambito_legacy(v_effetto.company_id,array[p_effetto,v_effetto.documento_id,v_effetto.company_cost_id,v_effetto.scadenza_id]);
  if p_esito='pagato' and v_effetto.documento_id is not null then
    perform public.effetti_autorizza(v_effetto.company_id,true);
    perform private.fattura_verifica_commesse_accesso(v_effetto.company_id,v_effetto.documento_id);
    if not exists(select 1 from private.fattura_incasso_comandi r join public.prima_nota_entries pn on pn.movimento_id=r.movimento_id and pn.company_id=r.company_id
         where r.company_id=v_effetto.company_id and r.chiave=p_richiesta and r.utente_id=auth.uid()
           and r.documento_id=v_effetto.documento_id and pn.id=p_pn) then
      raise exception 'Pagamento non verificabile per questo effetto' using errcode='23514';
    end if;
  end if;
  perform private.effetto_segna_esito(p_effetto,p_esito,p_data,p_richiesta,p_pn);
  insert into private.effetto_chiusura_comandi values(v_effetto.company_id,p_richiesta,v_utente,p_effetto,p_payload,v_esito);
  return v_esito;
end $$;
revoke all on function private.effetto_chiusura_prepara(uuid,uuid,jsonb),
  private.effetto_chiusura_concludi(uuid,text,date,uuid,uuid,jsonb) from public,anon;
grant execute on function private.effetto_chiusura_prepara(uuid,uuid,jsonb),
  private.effetto_chiusura_concludi(uuid,text,date,uuid,uuid,jsonb) to authenticated,service_role;

create function public.recupera_chiusura_effetto(p_effetto uuid,p_richiesta uuid)
returns text language sql security invoker set search_path='' as $$
  select private.effetto_chiusura_prepara(p_effetto,p_richiesta,null)#>>'{}';
$$;
revoke all on function public.recupera_chiusura_effetto(uuid,uuid) from public,anon;
grant execute on function public.recupera_chiusura_effetto(uuid,uuid) to authenticated,service_role;

-- Il percorso precedente rimane INVOKER per le autorizzazioni di scadenze e costi.
do $effetto_legacy$
declare v_def text;
  v_inizio text := $s$  v_e := public.effetto_blocca(p_effetto);

  if v_e.stato <> 'in_attesa' then
    if v_e.richiesta_chiusura = p_richiesta then
      return jsonb_build_object('stato', v_e.stato, 'prima_nota_entry_id', v_e.prima_nota_entry_id, 'gia_chiuso', true);
    end if;
    raise exception 'L''effetto è già chiuso (%)', v_e.stato;
  end if;$s$;
  v_pagato text := $s$    perform public.effetto_segna_esito(p_effetto, 'pagato', p_data, p_richiesta, v_pn);
    return jsonb_build_object('stato', 'pagato', 'prima_nota_entry_id', v_pn, 'gia_chiuso', false);$s$;
  v_altro text := $s$  perform public.effetto_segna_esito(p_effetto, p_esito, coalesce(p_data, current_date), p_richiesta, null);
  return jsonb_build_object('stato', p_esito, 'prima_nota_entry_id', null, 'gia_chiuso', false);$s$;
begin
  v_def := pg_get_functiondef('public.chiudi_effetto(uuid,text,date,uuid,uuid,uuid)'::regprocedure);
  if position(v_inizio in v_def)=0 or position(v_pagato in v_def)=0 or position(v_altro in v_def)=0 then
    raise exception 'Chiusura effetto precedente diversa dal previsto';
  end if;
  v_def := replace(v_def,'  v_metodo text; v_rif text; v_nome text;',
    '  v_metodo text; v_rif text; v_nome text; v_payload jsonb; v_precedente jsonb;');
  v_def := replace(v_def,v_inizio,$s$  v_payload := jsonb_build_object('effetto',p_effetto,'esito',p_esito,'data',p_data,'conto_banca',p_conto_banca,'conto_liquidita',p_conto_liquidita);
  v_precedente := private.effetto_chiusura_prepara(p_effetto,p_richiesta,v_payload);
  if v_precedente is not null then return v_precedente; end if;
  v_e := public.effetto_blocca(p_effetto);
  if v_e.stato <> 'in_attesa' then raise exception 'L''effetto è già chiuso (%)',v_e.stato; end if;$s$);
  v_def := replace(v_def,v_pagato,$s$    return private.effetto_chiusura_concludi(p_effetto,'pagato',p_data,p_richiesta,v_pn,v_payload);$s$);
  v_def := replace(v_def,v_altro,$s$  return private.effetto_chiusura_concludi(p_effetto,p_esito,coalesce(p_data,current_date),p_richiesta,null,v_payload);$s$);
  execute v_def;
end $effetto_legacy$;

create function public.chiudi_effetto_quote_commesse(p_effetto uuid,p_data date,p_richiesta uuid,p_quote jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.effetti_pagamento; c uuid; payload jsonb; mov uuid; pn uuid; rif text; nome text; risultato jsonb;
begin
 select company_id into c from public.effetti_pagamento where id=p_effetto;
 perform public.effetti_autorizza(c,true);
 if auth.uid() is null or p_richiesta is null or p_data is null or p_data>current_date or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Richiesta non valida' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_quote) q where q->>'ordine_id' is not null and (not private.office_visible_order((q->>'ordine_id')::uuid) or not (coalesce((private.office_order_rights((q->>'ordine_id')::uuid)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(c,'fattura'),false)))) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 payload:=jsonb_build_object('effetto',p_effetto,'esito','pagato','data',p_data,'quote',p_quote);
 risultato:=private.effetto_chiusura_prepara(p_effetto,p_richiesta,payload);
 if risultato is not null then return risultato;end if;
 e:=public.effetto_blocca(p_effetto);
 if e.stato<>'in_attesa' or e.documento_id is null or e.scadenza_id is not null or e.company_cost_id is not null or e.rata_fornitore_id is not null then raise exception 'Effetto non disponibile per questo incasso';end if;
 nome:=case e.tipo when 'assegno' then 'Assegno' when 'riba' then 'Ri.Ba.' else 'RID' end;
 rif:=nome||coalesce(' n. '||e.numero,'')||coalesce(' – '||e.banca,'');
 mov:=public.registra_incasso_quote_commesse(c,e.documento_id,p_richiesta,e.importo,e.tipo,p_data,rif,e.note,p_quote);
 select id into strict pn from public.prima_nota_entries where company_id=c and movimento_id=mov;
 return private.effetto_chiusura_concludi(p_effetto,'pagato',p_data,p_richiesta,pn,payload);
end$$;
revoke all on function public.chiudi_effetto_quote_commesse(uuid,date,uuid,jsonb) from public,anon,service_role;
grant execute on function public.chiudi_effetto_quote_commesse(uuid,date,uuid,jsonb) to authenticated;
create table private.fattura_effetto_storni (
 company_id uuid not null, chiave uuid not null, utente uuid not null, effetto uuid not null,
 movimento uuid not null, prima_nota uuid not null, primary key(company_id,chiave), unique(company_id,effetto)
);
alter table private.fattura_effetto_storni enable row level security;
revoke all on private.fattura_effetto_storni from public,anon,authenticated,service_role;
create function public.storna_effetto_incasso(p_effetto uuid,p_richiesta uuid)
returns void language plpgsql security definer set search_path='' as $$
declare c uuid;e public.effetti_pagamento;v private.fattura_effetto_storni%rowtype;mov uuid;pn uuid;
begin
 select company_id into c from public.effetti_pagamento where id=p_effetto;
 perform public.effetti_autorizza(c,true);
 if auth.uid() is null or p_richiesta is null then raise exception 'Richiesta non valida' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('effetto-storno:'||c::text||':'||p_richiesta::text,0));
 e:=public.effetto_blocca(p_effetto);
 perform public.effetti_autorizza(c,true);
 if e.documento_id is not null then perform private.fattura_verifica_commesse_accesso(c,e.documento_id);end if;
 select * into v from private.fattura_effetto_storni where company_id=c and chiave=p_richiesta;
 if found then
  if v.utente<>auth.uid() or v.effetto<>p_effetto then raise exception 'Richiesta già usata con dati diversi' using errcode='23505';end if;
  if e.stato<>'annullato' or e.prima_nota_entry_id is not null or exists(select 1 from public.movimenti_cassa_native where company_id=c and id=v.movimento)
    or exists(select 1 from public.prima_nota_entries where company_id=c and id=v.prima_nota)
    or not exists(select 1 from private.fattura_ledger_eventi le join private.fattura_ledger_eventi rev on rev.storna_evento_id=le.id and rev.company_id=le.company_id and rev.fattura_id=le.fattura_id and rev.tipo='storno_incasso' where le.company_id=c and le.fattura_id=e.documento_id and le.sorgente='movimento:'||v.movimento::text and le.tipo='incasso') then raise exception 'Storno non verificabile';end if;
  return;
 end if;
 if e.stato<>'pagato' or e.documento_id is null or e.scadenza_id is not null or e.company_cost_id is not null or e.rata_fornitore_id is not null then raise exception 'Effetto non disponibile per lo storno';end if;
 pn:=e.prima_nota_entry_id;
 select movimento_id into strict mov from public.prima_nota_entries where id=pn and company_id=c and documento_fiscale_id=e.documento_id and movimento_id is not null;
 if exists(select 1 from public.effetti_pagamento where company_id=c and id<>e.id and prima_nota_entry_id=pn) then raise exception 'Prima nota associata a più effetti';end if;
 update public.effetti_pagamento set stato='annullato',prima_nota_entry_id=null,chiuso_da=auth.uid(),chiuso_il=now(),updated_at=now() where id=e.id and company_id=c;
 perform public.storna_incasso_atomico(c,mov);
 insert into private.fattura_effetto_storni values(c,p_richiesta,auth.uid(),e.id,mov,pn);
end$$;
revoke all on function public.storna_effetto_incasso(uuid,uuid) from public,anon,service_role;
grant execute on function public.storna_effetto_incasso(uuid,uuid) to authenticated;

-- Una riconciliazione può coprire più rate: il singolo scadenza_id non basta.
create function public.banca_rate_incasso(p_company uuid,p_riconciliazione uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rec public.bank_reconciliations; v_doc uuid; v_importo numeric; v_senza numeric; righe jsonb;
begin
 if auth.uid() is null or public.utente_bloccato() or public.user_can_access_company(p_company) is not true or not (coalesce(public.has_permission_for_company(auth.uid(),'can_view_tesoreria',p_company),false) or coalesce(public.user_can_read_accountant_company(p_company),false)) then raise exception 'Accesso negato' using errcode='42501';end if;
 select * into rec from public.bank_reconciliations where id=p_riconciliazione and company_id=p_company and unmatched_at is null;
 if rec.id is null or rec.movimento_id is null then raise exception 'Riconciliazione non disponibile';end if;
 select documento_id,importo into v_doc,v_importo from public.movimenti_cassa_native where company_id=p_company and id=rec.movimento_id and tipo='incasso';
 if v_doc is null then return jsonb_build_object('verificabile',false,'rate','[]'::jsonb);end if;
 perform private.fattura_verifica_commesse_accesso(p_company,v_doc);
 if (rec.documento_id is not null and rec.documento_id<>v_doc)
    or (rec.match_type is distinct from 'bonifico_parlante' and rec.matched_amount is distinct from v_importo)
    or (rec.match_type='bonifico_parlante' and not exists(select 1 from public.ritenute_bonifici rb where rb.company_id=p_company and rb.documento_id=v_doc and rb.movimento_id=rec.movimento_id and rb.stato<>'stornata' and rb.lordo=v_importo and rb.netto=rec.matched_amount))
    or not exists(select 1 from private.fattura_ledger_eventi le where le.company_id=p_company and le.fattura_id=v_doc and le.sorgente='movimento:'||rec.movimento_id::text and le.tipo='incasso' and le.importo_centesimi=v_importo*100 and not exists(select 1 from private.fattura_ledger_eventi rev where rev.company_id=p_company and rev.storna_evento_id=le.id))
    or not exists(select 1 from private.fattura_incasso_movimenti m where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id)
    or (select count(*) from private.fattura_incasso_movimenti m join private.fattura_incasso_copertura c on c.pn=m.pn and c.company_id=p_company and c.doc=v_doc where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id and c.totale=v_importo) <> 1
    or (select coalesce(sum(q.importo),0) from private.fattura_incasso_movimenti m join private.fattura_incasso_scadenze q on q.pn=m.pn and q.company_id=p_company and q.doc=v_doc where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id)) + (select c.senza_scadenza from private.fattura_incasso_movimenti m join private.fattura_incasso_copertura c on c.pn=m.pn and c.company_id=p_company and c.doc=v_doc where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id limit 1) is distinct from v_importo
    or exists(select 1 from private.fattura_incasso_movimenti m join private.fattura_incasso_scadenze q on q.pn=m.pn and q.company_id=p_company and q.doc=v_doc where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id) and not exists(select 1 from public.scadenze s where s.id=q.scadenza and s.company_id=p_company and s.status<>'annullata' and s.notes like '%[DOC:'||v_doc::text||']%' and s.amount=q.importo_scadenza and s.due_date=q.scadenza_il)) then
  return jsonb_build_object('verificabile',false,'rate','[]'::jsonb);
 end if;
 select jsonb_agg(jsonb_build_object('id',s.id,'data_scadenza',s.due_date,'importo',q.importo) order by s.due_date,s.id) into righe
 from private.fattura_incasso_movimenti m join private.fattura_incasso_scadenze q on q.pn=m.pn and q.company_id=p_company and q.doc=v_doc
 join public.scadenze s on s.id=q.scadenza and s.company_id=p_company
 where m.company_id=p_company and m.movimento=rec.movimento_id and not exists(select 1 from private.fattura_incasso_scadenze_storni x where x.quota=q.id);
 select c.senza_scadenza into v_senza from private.fattura_incasso_movimenti m join private.fattura_incasso_copertura c on c.pn=m.pn and c.company_id=p_company and c.doc=v_doc where m.company_id=p_company and m.doc=v_doc and m.movimento=rec.movimento_id;
 return jsonb_build_object('verificabile',true,'rate',coalesce(righe,'[]'::jsonb),'senza_scadenza',v_senza);
end$$;
revoke all on function public.banca_rate_incasso(uuid,uuid) from public,anon,service_role;
grant execute on function public.banca_rate_incasso(uuid,uuid) to authenticated;

-- Bonifico parlante: quote esplicite, contabile fiscale e collegamento bancario atomici.
CREATE OR REPLACE FUNCTION private.fiscale_parlante_quote_interno(p_company uuid, p_documento uuid, p_lordo numeric, p_ritenuta numeric, p_commissioni numeric, p_netto numeric, p_data date, p_banca text, p_riferimento text, p_richiesta uuid, p_confermato boolean, p_quote jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.ritenute_bonifici; d public.documenti_fiscali; v_mov uuid; v_id uuid; v_aliquota numeric; v_prev numeric; v_count integer;
begin
 perform public.fiscalita_verifica_scrittura(p_company);
 perform private.fattura_verifica_commesse_accesso(p_company,p_documento);
 if p_data is null or p_data<'2015-01-01' or p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'Data accredito non supportata'; end if;
 if p_confermato is distinct from true or p_richiesta is null then raise exception 'Conferma contabile e identificativo richiesta obbligatori'; end if;
 if p_lordo is null or p_ritenuta is null or p_commissioni is null or p_netto is null
 or p_lordo::text in('NaN','Infinity','-Infinity') or p_ritenuta::text in('NaN','Infinity','-Infinity') or p_commissioni::text in('NaN','Infinity','-Infinity') or p_netto::text in('NaN','Infinity','-Infinity')
 or p_lordo<=0 or p_lordo>1000000000 or p_ritenuta<=0 or p_commissioni<0 or p_netto<=0
 or p_lordo<>round(p_lordo,2) or p_ritenuta<>round(p_ritenuta,2) or p_commissioni<>round(p_commissioni,2) or p_netto<>round(p_netto,2)
 or p_lordo<>p_ritenuta+p_commissioni+p_netto then raise exception 'Importi non validi: lordo = netto + ritenuta + commissioni'; end if;
 if length(btrim(coalesce(p_banca,''))) not between 2 and 160 or length(btrim(coalesce(p_riferimento,''))) not between 5 and 200 then raise exception 'Banca e TRN/CRO obbligatori'; end if;
 -- Same lock namespace/order as period closure, followed by the invoice lock.
 perform private.bonifico_periodo_aperto(p_company,p_data);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('bonifico:'||p_company||':'||p_richiesta,0));
 select * into r from public.ritenute_bonifici where company_id=p_company and richiesta_id=p_richiesta;
 if found then
  if (r.documento_id,r.lordo,r.ritenuta,r.commissioni,r.netto,r.data_accredito,r.banca,r.riferimento)
   is distinct from (p_documento,p_lordo,p_ritenuta,p_commissioni,p_netto,p_data,btrim(p_banca),btrim(p_riferimento)) or r.stato='stornata' then raise exception 'Richiesta già usata con dati diversi o stornata'; end if;
  return r.id;
 end if;
 select * into d from public.documenti_fiscali where company_id=p_company and id=p_documento for update;
 if d.id is null or d.deleted_at is not null or d.tipo not in('fattura','fattura_pa') or d.stato in('bozza','annullata','stornata','in_invio') then raise exception 'Fattura non incassabile'; end if;
 if exists(select 1 from public.ritenute_bonifici where company_id=p_company and lower(banca)=lower(btrim(p_banca)) and upper(riferimento)=upper(btrim(p_riferimento)) and stato<>'stornata') then raise exception 'Contabile già registrata: nessun doppio incasso'; end if;
 v_aliquota:=case when p_data<'2024-03-01' then 8 else 11 end;
 v_prev:=round(p_lordo/1.22*v_aliquota/100,2);
 v_mov:=public.registra_incasso_quote_commesse(p_company,p_documento,p_richiesta,p_lordo,'bonifico',p_data,btrim(p_riferimento),'Bonifico parlante: lordo cliente distinto dal netto bancario.',p_quote);
 insert into public.ritenute_bonifici(company_id,documento_id,movimento_id,richiesta_id,numero_fattura,lordo,ritenuta,commissioni,netto,aliquota_prevista,ritenuta_prevista,data_accredito,banca,riferimento,attore)
 values(p_company,p_documento,v_mov,p_richiesta,coalesce(d.numero,''),p_lordo,p_ritenuta,p_commissioni,p_netto,v_aliquota,v_prev,p_data,btrim(p_banca),btrim(p_riferimento),auth.uid()) returning id into v_id;
 update public.movimenti_cassa_native set importo_netto_banca=p_netto where id=v_mov and company_id=p_company;
 update public.prima_nota_entries set amount=p_netto,notes=concat_ws(E'\n',notes,'Ritenuta subita EUR '||p_ritenuta||'; commissioni EUR '||p_commissioni||'; lordo saldato EUR '||p_lordo)
 where movimento_id=v_mov and company_id=p_company;
 get diagnostics v_count = row_count;
 if v_count<>1 then raise exception 'Prima nota non univoca: operazione annullata'; end if;
 insert into public.fiscalita_storico(company_id,tabella,record_id,azione,dopo,attore)
 select p_company,'ritenute_bonifici',v_id::text,'INSERT',to_jsonb(b),auth.uid() from public.ritenute_bonifici b where id=v_id;
 return v_id;
end $function$;

CREATE OR REPLACE FUNCTION private.banca_parlante_quote_interno(p_transaction_id uuid, p_documento_id uuid, p_quote jsonb, p_lordo numeric, p_ritenuta numeric, p_commissioni numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t record; d record;
  v_residuo numeric; v_ritenuta numeric; v_commissioni numeric;
  v_banca text; v_rif text; v_richiesta uuid; v_rit uuid; v_mov uuid; v_scad uuid;
BEGIN
 PERFORM public.richiedi_riconciliazione_banca((SELECT company_id FROM public.bank_transactions WHERE id=p_transaction_id));
  select bt.id, bt.company_id, bt.amount, bt.transaction_type, bt.booking_date, bt.description, bt.reference,
         bt.linked_invoice_id, bt.linked_installment_id, bt.linked_scadenza_id, bt.linked_cost_id,
         coalesce(nullif(btrim(ba.display_name), ''), nullif(btrim(ba.account_name), ''), 'Banca') as banca
    into t
    from public.bank_transactions bt
    left join public.bank_accounts ba on ba.id = bt.account_id
   where bt.id = p_transaction_id
   for update of bt;
  if not found then raise exception 'Movimento bancario non trovato' using errcode = 'P0002'; end if;
  if auth.uid() is not null and (public.user_can_access_company(t.company_id) is not true
                                 or not public.puo_incassare_fatture(t.company_id)) then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if t.transaction_type <> 'credit' or t.amount <= 0 then
    raise exception 'Un bonifico parlante è un accredito.' using errcode = '22023';
  end if;
  if t.linked_invoice_id is not null or t.linked_installment_id is not null
     or t.linked_scadenza_id is not null or t.linked_cost_id is not null
     or exists (select 1 from public.bank_reconciliations r where r.transaction_id = t.id and r.unmatched_at is null) then
    raise exception 'Questo movimento bancario è già abbinato.' using errcode = '23505';
  end if;

  select id, company_id, numero, stato, totale_da_pagare, importo_pagato into d
    from public.documenti_fiscali where id = p_documento_id and deleted_at is null;
  if not found or d.company_id <> t.company_id then raise exception 'Fattura non trovata' using errcode = 'P0002'; end if;

  v_residuo := round(coalesce(d.totale_da_pagare, 0) - coalesce(d.importo_pagato, 0)
                     - public.documento_stornato_totale(d.id), 2);
  if v_residuo <= 0 then raise exception 'La fattura n. % è già pagata.', d.numero using errcode = '22023'; end if;
  if p_lordo is null or p_lordo::text in ('NaN','Infinity','-Infinity') or p_lordo<=0 or p_lordo<>round(p_lordo,2) or p_lordo>v_residuo then raise exception 'Lordo non valido rispetto al residuo' using errcode='22023';end if;
  v_residuo:=p_lordo;
  v_ritenuta := p_ritenuta;
  v_commissioni := p_commissioni;
  if v_ritenuta is null or v_commissioni is null or v_ritenuta::text in ('NaN','Infinity','-Infinity') or v_commissioni::text in ('NaN','Infinity','-Infinity') or v_ritenuta<=0 or v_commissioni<0 or v_ritenuta<>round(v_ritenuta,2) or v_commissioni<>round(v_commissioni,2) or round(t.amount+v_ritenuta+v_commissioni,2)<>v_residuo then
    raise exception 'Gli importi confermati non corrispondono al lordo della fattura' using errcode='22023';
  end if;

  v_banca := left(t.banca, 160);
  v_rif := left(coalesce(nullif(btrim(t.reference), ''), nullif(btrim(t.description), ''), 'Movimento ' || t.id::text), 200);
  if length(v_rif) < 5 then v_rif := 'Movimento ' || t.id::text; end if;
  v_richiesta := md5('bonifico-parlante:' || t.id::text || ':' ||
                    (select count(*) from public.bank_reconciliations r where r.transaction_id = t.id)::text)::uuid;

  v_rit := private.fiscale_parlante_quote_interno(t.company_id, d.id, v_residuo, v_ritenuta, v_commissioni, t.amount,
                                             t.booking_date, v_banca, v_rif, v_richiesta, true, p_quote);
  select movimento_id into v_mov from public.ritenute_bonifici where id = v_rit;

  update public.prima_nota_entries set bank_transaction_id = t.id where movimento_id = v_mov;
  select case when count(distinct q.scadenza)=1 then (array_agg(distinct q.scadenza))[1] else null end into v_scad from private.fattura_incasso_movimenti p join private.fattura_incasso_scadenze q on q.pn=p.pn where p.company_id=t.company_id and p.movimento=v_mov;
  update public.bank_transactions
     set linked_scadenza_id = v_scad, reconciliation_status = 'reconciled', reconciled_at = now()
   where id = t.id;
  if not exists (select 1 from public.bank_reconciliations r where r.transaction_id = t.id and r.unmatched_at is null) then
    insert into public.bank_reconciliations (company_id, transaction_id, documento_id, scadenza_id, movimento_id, matched_amount,
                                             match_type, matched_at, matched_by, notes)
    values (d.company_id, t.id, d.id, v_scad, v_mov, t.amount, 'bonifico_parlante', now(), auth.uid(),
            'Fattura n. ' || d.numero || ' · lordo ' || v_residuo || ' · ritenuta ' || v_ritenuta);
  end if;
  return v_mov;
end $function$;
revoke all on function private.fiscale_parlante_quote_interno(uuid,uuid,numeric,numeric,numeric,numeric,date,text,text,uuid,boolean,jsonb) from public,anon,authenticated,service_role;
revoke all on function private.banca_parlante_quote_interno(uuid,uuid,jsonb,numeric,numeric,numeric) from public,anon,authenticated,service_role;
create table private.fattura_parlante_comandi(company_id uuid not null,chiave uuid not null,utente uuid not null,transazione uuid not null,documento uuid not null,quote jsonb not null,movimento uuid not null,riconciliazione uuid not null,primary key(company_id,chiave));
alter table private.fattura_parlante_comandi enable row level security;
revoke all on private.fattura_parlante_comandi from public,anon,authenticated,service_role;
create function public.riconcilia_bonifico_parlante_quote(p_transazione uuid,p_documento uuid,p_richiesta uuid,p_quote jsonb,p_lordo numeric,p_ritenuta numeric,p_commissioni numeric,p_confermato boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare c uuid; v private.fattura_parlante_comandi%rowtype;mov uuid;rec uuid;
begin
 select company_id into c from public.bank_transactions where id=p_transazione;
 perform public.richiedi_riconciliazione_banca(c);
 perform public.fiscalita_verifica_scrittura(c);
 if auth.uid() is null or public.user_can_access_company(c) is not true or not public.puo_incassare_fatture(c) or p_richiesta is null or p_confermato is distinct from true or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Accesso negato' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('parlante-quote:'||c::text||':'||p_richiesta::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c::text,2810));
 perform 1 from public.bank_transactions where company_id=c and id=p_transazione for update;
 perform public.richiedi_riconciliazione_banca(c);
 perform public.fiscalita_verifica_scrittura(c);
 if auth.uid() is null or public.user_can_access_company(c) is not true or not public.puo_incassare_fatture(c) then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(c,p_documento);
 if exists(select 1 from private.operazioni_quote_annullate where company_id=c and tipo='parlante' and chiave=p_richiesta) then raise exception 'Richiesta precedente annullata: avvia una nuova richiesta' using errcode='23514';end if;
 select * into v from private.fattura_parlante_comandi where company_id=c and chiave=p_richiesta;
 if found then
  if v.utente<>auth.uid() or v.transazione<>p_transazione or v.documento<>p_documento or v.quote<>jsonb_build_object('quote',p_quote,'lordo',p_lordo,'ritenuta',p_ritenuta,'commissioni',p_commissioni) then raise exception 'Richiesta già usata con dati diversi' using errcode='23505';end if;
  if not exists(select 1 from public.bank_reconciliations r where r.id=v.riconciliazione and r.transaction_id=p_transazione and r.movimento_id=v.movimento and r.unmatched_at is null) or not exists(select 1 from public.ritenute_bonifici r where r.company_id=c and r.movimento_id=v.movimento and r.stato<>'stornata') then raise exception 'Riconciliazione già annullata: avvia una nuova richiesta';end if;
  return v.movimento;
 end if;
 mov:=private.banca_parlante_quote_interno(p_transazione,p_documento,p_quote,p_lordo,p_ritenuta,p_commissioni);
 select id into strict rec from public.bank_reconciliations where company_id=c and transaction_id=p_transazione and movimento_id=mov and unmatched_at is null;
 insert into private.fattura_parlante_comandi values(c,p_richiesta,auth.uid(),p_transazione,p_documento,jsonb_build_object('quote',p_quote,'lordo',p_lordo,'ritenuta',p_ritenuta,'commissioni',p_commissioni),mov,rec);
 return mov;
end$$;
revoke all on function public.riconcilia_bonifico_parlante_quote(uuid,uuid,uuid,jsonb,numeric,numeric,numeric,boolean) from public,anon,service_role;
grant execute on function public.riconcilia_bonifico_parlante_quote(uuid,uuid,uuid,jsonb,numeric,numeric,numeric,boolean) to authenticated;
create function public.recupera_operazione_quote_pendente(p_tipo text,p_sorgente uuid,p_documento uuid,p_chiave uuid) returns text language plpgsql security definer set search_path='' as $$
declare c uuid; v_banca private.fattura_banca_comandi%rowtype; v_parlante private.fattura_parlante_comandi%rowtype; e public.effetti_pagamento%rowtype; prefix text;
begin
 if auth.uid() is null or p_chiave is null or p_tipo is null or p_tipo not in ('banca','parlante','effetto') then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_tipo='effetto' then
  select * into e from public.effetti_pagamento where id=p_sorgente;
  if not found or p_documento is null or e.documento_id is distinct from p_documento then raise exception 'Documento non disponibile' using errcode='42501';end if;
  perform public.effetti_autorizza(e.company_id,false);
  perform private.fattura_verifica_commesse_accesso(e.company_id,p_documento);
  return public.recupera_chiusura_effetto(p_sorgente,p_chiave);
 end if;
 select company_id into c from public.bank_transactions where id=p_sorgente;
 perform public.richiedi_riconciliazione_banca(c);
 if p_tipo='parlante' then perform public.fiscalita_verifica_scrittura(c);end if;
 if c is null or public.user_can_access_company(c) is not true or public.utente_sola_lettura(c) or public.puo_incassare_fatture(c) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 prefix:=case p_tipo when 'banca' then 'banca-quote:' else 'parlante-quote:' end;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(prefix||c::text||':'||p_chiave::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c::text,2810));
 perform 1 from public.bank_transactions where id=p_sorgente and company_id=c for update;
 perform public.richiedi_riconciliazione_banca(c);
 if p_tipo='parlante' then perform public.fiscalita_verifica_scrittura(c);end if;
 if public.user_can_access_company(c) is not true or public.utente_sola_lettura(c) or public.puo_incassare_fatture(c) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 perform private.fattura_verifica_commesse_accesso(c,p_documento);
 if p_tipo='banca' then
  select * into v_banca from private.fattura_banca_comandi where company_id=c and chiave=p_chiave;
  if found then
   if v_banca.utente<>auth.uid() or v_banca.transazione<>p_sorgente or not exists(select 1 from jsonb_array_elements(v_banca.payload->'righe') r where r->>'tipo'='documento' and (r->>'id')::uuid=p_documento) then raise exception 'Richiesta non disponibile' using errcode='42501';end if;
   perform private.fattura_verifica_commesse_accesso(c,(r->>'id')::uuid) from jsonb_array_elements(v_banca.payload->'righe') r where r->>'tipo'='documento';
   if cardinality(v_banca.riconciliazioni)=0 or exists(select 1 from unnest(v_banca.riconciliazioni) id where not exists(select 1 from public.bank_reconciliations r where r.id=id and r.company_id=c and r.transaction_id=p_sorgente and r.unmatched_at is null)) then raise exception 'Riconciliazione precedente da verificare';end if;
   return 'registrato';
  end if;
 elsif p_tipo='parlante' then
  select * into v_parlante from private.fattura_parlante_comandi where company_id=c and chiave=p_chiave;
  if found then
   if v_parlante.utente<>auth.uid() or v_parlante.transazione<>p_sorgente or v_parlante.documento<>p_documento then raise exception 'Richiesta non disponibile' using errcode='42501';end if;
   if not exists(select 1 from public.bank_reconciliations r where r.id=v_parlante.riconciliazione and r.transaction_id=p_sorgente and r.movimento_id=v_parlante.movimento and r.unmatched_at is null) or not exists(select 1 from public.ritenute_bonifici r where r.company_id=c and r.movimento_id=v_parlante.movimento and r.stato<>'stornata') then raise exception 'Riconciliazione precedente da verificare';end if;
   return 'registrato';
  end if;
 end if;
 if exists(select 1 from private.operazioni_quote_annullate where company_id=c and tipo=p_tipo and chiave=p_chiave and (utente<>auth.uid() or sorgente<>p_sorgente)) then raise exception 'Richiesta non disponibile' using errcode='42501';end if;
 insert into private.operazioni_quote_annullate values(c,p_tipo,p_chiave,auth.uid(),p_sorgente) on conflict do nothing;
 return 'non_registrato';
end$$;
revoke all on function public.recupera_operazione_quote_pendente(text,uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.recupera_operazione_quote_pendente(text,uuid,uuid,uuid) to authenticated;


-- Tesoreria: le commesse di un incasso provengono dalle quote effettive del movimento.
do $bank_jobs$
declare d text;
 old text := $s$  FOR job IN SELECT x FROM (SELECT doc.ordine_id x UNION SELECT inv.order_id UNION SELECT s.order_id UNION SELECT c.order_id UNION SELECT pn.order_id UNION SELECT (r.payment_source->>'order_id')::uuid UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) q WHERE x IS NOT NULL LOOP$s$;
 new text := $s$  FOR job IN SELECT x FROM (
    SELECT lq.ordine_id AS x FROM private.fattura_ledger_eventi le JOIN private.fattura_ledger_quote lq ON lq.evento_id=le.id
     WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso'
       AND NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi rev WHERE rev.company_id=p_company AND rev.storna_evento_id=le.id)
    UNION
    SELECT legacy.x FROM (SELECT doc.ordine_id x UNION SELECT inv.order_id UNION SELECT s.order_id UNION SELECT c.order_id UNION SELECT pn.order_id UNION SELECT (r.payment_source->>'order_id')::uuid UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) legacy
     WHERE NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi le WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso')
       AND (v_doc IS NULL OR (NOT EXISTS(SELECT 1 FROM private.fattura_commessa_ripartizioni fr WHERE fr.company_id=p_company AND fr.fattura_id=v_doc)
         AND (SELECT count(DISTINCT id) FROM (SELECT doc.ordine_id AS id UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) linked WHERE id IS NOT NULL)<=1))
  ) q WHERE x IS NOT NULL LOOP$s$;
begin
 d:=pg_get_functiondef('private.bank_movimento_links(uuid,uuid)'::regprocedure);
 if position(old in d)=0 then raise exception 'Lettura movimenti banca diversa dal previsto';end if;
 execute replace(d,old,new);
end $bank_jobs$;

-- La ricevuta del gruppo è nella stessa transazione delle quote e del collegamento bancario.
create table private.prima_nota_divisa_comandi (
  company_id uuid not null,
  chiave uuid not null,
  utente uuid not null,
  transazione uuid,
  payload jsonb,
  esito jsonb,
  primary key (company_id, chiave),
  check ((payload is null) = (esito is null))
);
alter table private.prima_nota_divisa_comandi enable row level security;
revoke all on private.prima_nota_divisa_comandi from public, anon, authenticated, service_role;
grant select, insert on private.prima_nota_divisa_comandi to authenticated;
create policy prima_nota_divisa_comandi_utente on private.prima_nota_divisa_comandi
  for all to authenticated using (utente = (select auth.uid()))
  with check (utente = (select auth.uid()));

alter function public.prima_nota_registra_divisa(uuid,jsonb,jsonb) set schema private;
alter function private.prima_nota_registra_divisa(uuid,jsonb,jsonb) rename to prima_nota_divisa_scrivi;
revoke all on function private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb) from public, anon, service_role;
grant execute on function private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb) to authenticated;

create function private.prima_nota_divisa_autorizza(p_company uuid,p_tx uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or p_company is null or public.utente_bloccato() or public.utente_sola_lettura(p_company)
     or not coalesce(public.user_can_write_accountant_company(p_company)
       or public.has_role(auth.uid(),'super_admin'::public.app_role)
       or (p_company = public.get_my_company_id() and (public.e_amministratore_di(p_company)
         or public.has_permission(auth.uid(),'can_view_prima_nota'))),false) then
    raise exception 'Non hai il permesso di registrare movimenti per questa azienda' using errcode='42501';
  end if;
  if p_tx is not null then
    perform private.fattura_incasso_ambito_legacy(p_company,array[p_tx]);
    perform private.bank_operativa_access(p_company,true);
    if public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) is not true then
      raise exception 'Non hai accesso al registro pagamenti' using errcode='42501';
    end if;
  end if;
end $$;

-- Il percorso bancario scrive con i privilegi della guardia storica:
-- ricontrollare le fonti effettive prima di creare o restituire il gruppo.
create function private.prima_nota_divisa_verifica_fonti(p_company uuid,p_quote jsonb)
returns void language plpgsql stable security invoker set search_path='' as $$
declare q jsonb; tipo text; id uuid; ordine uuid;
begin
  for q in select * from jsonb_array_elements(p_quote) loop
    tipo := q->>'tipo';
    id := nullif(q->>'id','')::uuid;
    if tipo='documento' then
      perform private.fattura_verifica_commesse_accesso(p_company,id);
    elsif tipo='invoice' then
      perform private.fattura_importata_verifica_commesse(p_company,id);
    elsif tipo in ('fattura_ricevuta','nota_credito','costo') then
      perform private.banca_uscita_verifica_commesse(p_company,case when tipo='costo' then tipo else 'ricevuta' end,id);
      if tipo='nota_credito' then
        perform private.banca_uscita_verifica_commesse(p_company,'ricevuta',nullif(q->>'fattura_id','')::uuid);
      end if;
    elsif tipo='libera' then
      ordine := nullif(q->>'order_id','')::uuid;
      if ordine is not null and (not private.office_visible_order(ordine)
        or not private.fattura_commessa_commerciale_visibile(p_company,ordine)) then
        raise exception 'Commessa non disponibile' using errcode='42501';
      end if;
    end if;
  end loop;
end $$;
revoke all on function private.prima_nota_divisa_verifica_fonti(uuid,jsonb) from public,anon,authenticated,service_role;

create function private.prima_nota_divisa_esegui(p_company uuid,p_tx uuid,p_testata jsonb,p_quote jsonb,p_richiesta uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_esito jsonb;
  v_payload jsonb := jsonb_build_object('testata',p_testata,'quote',p_quote);
  v_precedente private.prima_nota_divisa_comandi%rowtype;
  v_tx public.bank_transactions%rowtype;
  v_residuo numeric;
  v_ids uuid[];
begin
  perform private.prima_nota_divisa_autorizza(p_company,p_tx);
  if p_richiesta is null or jsonb_typeof(p_testata) is distinct from 'object'
     or jsonb_typeof(p_quote) is distinct from 'array' then
    raise exception 'Richiesta o quote del movimento diviso mancanti' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('prima-nota-divisa:'||p_company||':'||p_richiesta,0));
  perform private.prima_nota_divisa_autorizza(p_company,p_tx);
  if p_tx is not null then perform private.prima_nota_divisa_verifica_fonti(p_company,p_quote); end if;
  select * into v_precedente from private.prima_nota_divisa_comandi
    where company_id=p_company and chiave=p_richiesta;
  if found then
    if v_precedente.utente<>auth.uid() or v_precedente.transazione is distinct from p_tx then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    if v_precedente.payload is null then
      raise exception 'Richiesta precedente chiusa senza registrazione' using errcode='23514';
    end if;
    if v_precedente.payload<>v_payload then
      raise exception 'Richiesta già usata con dati diversi' using errcode='23505';
    end if;
    return v_precedente.esito || jsonb_build_object('gia_registrato',true);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,2810));
  if p_tx is not null then
    select * into v_tx from public.bank_transactions where id=p_tx and company_id=p_company for update;
    if not found then raise exception 'Movimento di banca non trovato' using errcode='P0002'; end if;
    select round(abs(v_tx.amount)-coalesce(sum(r.matched_amount),0),2) into v_residuo
      from public.bank_reconciliations r where r.company_id=p_company and r.transaction_id=p_tx and r.unmatched_at is null;
    if round((p_testata->>'importo')::numeric,2) is distinct from v_residuo then
      raise exception 'Le quote devono fare quanto resta del movimento: % €',v_residuo using errcode='22023';
    end if;
    p_testata := p_testata || jsonb_build_object('direction',case when v_tx.transaction_type='credit' then 'entrata' else 'uscita' end,
      'data',coalesce(v_tx.booking_date,current_date),'bank_account_id',v_tx.account_id,'account_label','banca');
  end if;

  v_esito := private.prima_nota_divisa_scrivi(p_company,p_testata,p_quote);
  if p_tx is not null then
    select array_agg((r->>'prima_nota_id')::uuid) into v_ids from jsonb_array_elements(v_esito->'righe') r where r ? 'prima_nota_id';
    perform public.bank_associa_pagamenti(p_company,p_tx,v_ids);
    v_esito := v_esito || jsonb_build_object('transazione',p_tx);
  end if;
  insert into private.prima_nota_divisa_comandi values(p_company,p_richiesta,auth.uid(),p_tx,v_payload,v_esito);
  return v_esito;
end $$;

revoke all on function private.prima_nota_divisa_autorizza(uuid,uuid),
  private.prima_nota_divisa_esegui(uuid,uuid,jsonb,jsonb,uuid) from public, anon, service_role;
grant execute on function private.prima_nota_divisa_autorizza(uuid,uuid),
  private.prima_nota_divisa_esegui(uuid,uuid,jsonb,jsonb,uuid) to authenticated;

create function public.prima_nota_registra_divisa(p_company uuid,p_testata jsonb,p_quote jsonb,p_richiesta uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select private.prima_nota_divisa_esegui(p_company,null,p_testata,p_quote,p_richiesta);
$$;
create function public.banca_registra_divisa(p_company uuid,p_tx uuid,p_testata jsonb,p_quote jsonb,p_richiesta uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_tx is null then raise exception 'Movimento di banca mancante' using errcode='22023'; end if;
  return private.prima_nota_divisa_esegui(p_company,p_tx,p_testata,p_quote,p_richiesta);
end $$;
create function public.recupera_prima_nota_divisa(p_company uuid,p_tx uuid,p_richiesta uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_precedente private.prima_nota_divisa_comandi%rowtype;
begin
  perform private.prima_nota_divisa_autorizza(p_company,p_tx);
  if p_richiesta is null then raise exception 'Richiesta mancante' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('prima-nota-divisa:'||p_company||':'||p_richiesta,0));
  perform private.prima_nota_divisa_autorizza(p_company,p_tx);
  if p_tx is not null and not exists(select 1 from public.bank_transactions where id=p_tx and company_id=p_company) then
    raise exception 'Movimento di banca non trovato' using errcode='42501';
  end if;
  select * into v_precedente from private.prima_nota_divisa_comandi where company_id=p_company and chiave=p_richiesta;
  if found then
    if v_precedente.utente<>auth.uid() or v_precedente.transazione is distinct from p_tx then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    if p_tx is not null and v_precedente.esito is not null then
      perform private.prima_nota_divisa_verifica_fonti(p_company,v_precedente.payload->'quote');
    end if;
    return case when v_precedente.esito is null then 'non_registrato' else 'registrato' end;
  end if;
  insert into private.prima_nota_divisa_comandi values(p_company,p_richiesta,auth.uid(),p_tx,null,null);
  return 'non_registrato';
end $$;
revoke all on function public.prima_nota_registra_divisa(uuid,jsonb,jsonb,uuid),
  public.banca_registra_divisa(uuid,uuid,jsonb,jsonb,uuid),
  public.recupera_prima_nota_divisa(uuid,uuid,uuid) from public, anon, service_role;
grant execute on function public.prima_nota_registra_divisa(uuid,jsonb,jsonb,uuid),
  public.banca_registra_divisa(uuid,uuid,jsonb,jsonb,uuid),
  public.recupera_prima_nota_divisa(uuid,uuid,uuid) to authenticated;

create function public.prima_nota_registra_divisa(p_company uuid,p_testata jsonb,p_quote jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Ricarica la pagina: il movimento diviso richiede una chiave di registrazione' using errcode='22023';
end $$;
create or replace function public.banca_registra_divisa(p_company uuid,p_tx uuid,p_testata jsonb,p_quote jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Ricarica la pagina: il movimento diviso richiede una chiave di registrazione' using errcode='22023';
end $$;
revoke all on function public.prima_nota_registra_divisa(uuid,jsonb,jsonb),
  public.banca_registra_divisa(uuid,uuid,jsonb,jsonb) from public, anon, service_role;
grant execute on function public.prima_nota_registra_divisa(uuid,jsonb,jsonb),
  public.banca_registra_divisa(uuid,uuid,jsonb,jsonb) to authenticated;

-- F24 verifica e blocca già il movimento bancario prima di qualsiasi scrittura.
do $divisa_f24$
declare ramo record; v_def text;
begin
  for ramo in select * from private.fattura_rpc_implementazioni('public.tesoreria_f24_registra(uuid,uuid,uuid[],text,text)'::regprocedure) loop
    v_def := pg_get_functiondef(ramo.funzione);
    if position('public.prima_nota_registra_divisa(' in v_def)=0 then
      raise exception 'Percorso F24 diverso dal previsto: %',ramo.funzione;
    end if;
    execute replace(v_def,'public.prima_nota_registra_divisa(','private.prima_nota_divisa_scrivi(');
  end loop;
end $divisa_f24$;

-- Le integrazioni interne hanno già un gruppo, un movimento bancario o un saldo da chiudere.
-- La vecchia RPC ad accesso diretto non ha un'identità ripetibile e non può scrivere.
do $incasso_sorgenti$
declare v_funzione regprocedure; v_def text;
  residuo_rata text := 'coalesce(d.totale_da_pagare, 0) - coalesce(d.importo_pagato, 0)';
  nota_rata text := $n$'[RATA:' || r.id::text || ']'$n$;
begin
  for v_funzione in
    select 'private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)'::regprocedure
    union all
    select ramo.funzione from (values
      ('public.incassa_fattura_da_rata(uuid)'::regprocedure),
      ('public.riconcilia_bonifico_fattura(uuid,uuid,text,integer,uuid)'::regprocedure),
      ('public.riconcilia_movimento_su_documenti(uuid,jsonb,text)'::regprocedure)
    ) sorgenti(rpc) cross join lateral private.fattura_rpc_implementazioni(sorgenti.rpc) ramo
  loop
    v_def := pg_get_functiondef(v_funzione);
    if position('public.registra_incasso_atomico(' in v_def)=0 then
      raise exception 'Percorso incasso diverso dal previsto: %',v_funzione;
    end if;
    if v_funzione in (select ramo.funzione from private.fattura_rpc_implementazioni('public.incassa_fattura_da_rata(uuid)'::regprocedure) ramo) then
      if position(residuo_rata in v_def)=0 or position(nota_rata in v_def)=0 then
        raise exception 'Origine o residuo rata diversi dal previsto: %',v_funzione;
      end if;
      v_def:=replace(v_def,residuo_rata,residuo_rata||' - public.documento_stornato_totale(d.id)');
      v_def:=replace(v_def,nota_rata,nota_rata||', r.id');
    end if;
    execute replace(v_def,'public.registra_incasso_atomico(','private.registra_incasso_atomico(');
  end loop;
end $incasso_sorgenti$;
-- Lo storno dalla rata cerca la quota strutturata dell'incasso effettivo.
do $rata_storno$
declare d text;
  etichetta text := $n$m.note LIKE '%' || v_tag || '%'$n$;
  dichiarazione text := $n$  v_tag text := '[RATA:' || NEW.id::text || ']';$n$||chr(10);
  origine text := $q$exists(select 1 from private.fattura_ledger_eventi e
     join private.fattura_ledger_quote q on q.evento_id=e.id
     where e.company_id=d.company_id and e.fattura_id=d.id and e.tipo='incasso'
       and e.sorgente='movimento:'||m.id::text and q.ordine_id=NEW.order_id and q.rata_id=NEW.id)$q$;
begin
  d:=pg_get_functiondef('public.allinea_fattura_da_rata()'::regprocedure);
  if (length(d)-length(replace(d,etichetta,'')))/length(etichetta)<>2 or position(dichiarazione in d)=0 then
    raise exception 'Origine dello storno dalla rata diversa dal previsto';
  end if;
  execute replace(replace(d,etichetta,origine),dichiarazione,'');
end $rata_storno$;
create or replace function public.registra_incasso_atomico(p_company_id uuid,p_documento_id uuid,p_importo numeric,p_metodo text,p_data_movimento date,
  p_riferimento text default null,p_note text default null)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'Ricarica la pagina: l''incasso richiede una chiave di registrazione' using errcode='22023';
end $$;
revoke all on function public.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text) from public,anon;
grant execute on function public.registra_incasso_atomico(uuid,uuid,numeric,text,date,text,text) to authenticated,service_role;

notify pgrst,'reload schema';
