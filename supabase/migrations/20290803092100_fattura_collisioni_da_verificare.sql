begin;

-- La migrazione è atomica. Se una scrittura lunga impedisce l'installazione
-- dei trigger e il backfill coerente, il rilascio si interrompe senza modifiche.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.invoices, public.documenti_fiscali in share row exclusive mode;

-- Il bucket raggruppa possibili corrispondenze, non è un vincolo fiscale.
create table private.fattura_collisioni_bucket(company_id uuid not null, numero text not null, primary key(company_id,numero));
-- Una versione non può essere riutilizzata se il documento esce dal registro
-- e poi vi rientra, o se una stessa identità viene cancellata e reinserita.
create sequence private.fattura_collisioni_revisioni as bigint no cycle;
create table private.fattura_collisioni_candidati(archivio text not null,id uuid not null,company_id uuid not null,numero text not null,anno integer,tipo text,serie text,stato text,sdi_stato text,cestino boolean not null default false,revisione bigint not null default nextval('private.fattura_collisioni_revisioni'),primary key(archivio,id));
create index fattura_collisioni_numero_idx on private.fattura_collisioni_candidati(company_id,numero);
create index fattura_collisioni_id_idx on private.fattura_collisioni_candidati(company_id,id);
-- Il protocollo vendite storico lega azienda e UUID. L'evidenza deve
-- sopravvivere alle fonti e alle decisioni sulle collisioni documentali.
create table private.fattura_protocollo_fonti_ambigue(company_id uuid not null,id uuid not null,primary key(company_id,id));
revoke all on private.fattura_protocollo_fonti_ambigue from public,anon,authenticated,service_role;

-- Fonte e protocollo condividono il lock per azienda e UUID. L'ordine vale
-- anche per trasferimenti e coppie; questi lock precedono quelli sui numeri.
create function private.fattura_collisioni_blocca_fonti(p_company_a uuid,p_id_a uuid,p_company_b uuid default null,p_id_b uuid default null)
returns void language plpgsql set search_path='' as $$
declare fonte record;
begin
 for fonte in select distinct v.company_id,v.id from (values(p_company_a,p_id_a),(p_company_b,p_id_b)) v(company_id,id)
  where v.company_id is not null and v.id is not null order by v.company_id,v.id loop
  perform pg_advisory_xact_lock(hashtextextended('fattura-fonte:'||fonte.company_id||':'||fonte.id,0));
 end loop;
end$$;
revoke all on function private.fattura_collisioni_blocca_fonti(uuid,uuid,uuid,uuid) from public,anon,authenticated;

-- Invocata con il lock dell'identità già acquisito. Conserva l'evidenza
-- quando un protocollo attivo precede l'ingresso o sopravvive alla fonte.
create function private.fattura_protocollo_memorizza_se_assegnato(p_company uuid,p_id uuid)
returns void language sql set search_path='' as $$
 insert into private.fattura_protocollo_fonti_ambigue(company_id,id)
 select p_company,p_id where exists(
  select 1 from public.iva_protocolli p
  where p.company_id=p_company and p.documento_id=p_id and p.lato='vendite' and p.annullato_il is null
 ) on conflict(company_id,id) do nothing;
$$;
revoke all on function private.fattura_protocollo_memorizza_se_assegnato(uuid,uuid) from public,anon,authenticated,service_role;

create function private.fattura_collisioni_registra_candidato() returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb:=to_jsonb(new);n text;c uuid;y int;t text;ser text;old_id uuid;old_company uuid;old_c uuid;old_n text;bucket record;
begin
 c:=new.company_id;n:=upper(btrim(coalesce(case when tg_table_name='invoices' then j->>'invoice_number' else j->>'numero' end,'')));
 if tg_op='UPDATE' then
  old_id:=old.id;
  old_company:=old.company_id;
 end if;
 -- Le generazioni contabili serializzano per azienda, senza serializzare
 -- fra loro le ordinarie scritture sulle fatture.
 for bucket in select distinct v.company_id from (values(old_company),(c)) v(company_id)
  where v.company_id is not null order by v.company_id loop
  perform pg_advisory_xact_lock_shared(hashtextextended('fattura-contabilita:'||bucket.company_id,0));
 end loop;
 perform private.fattura_collisioni_blocca_fonti(old_company,old_id,c,new.id);
 if (case when tg_table_name='invoices'
  then exists(select 1 from public.documenti_fiscali d where d.company_id=c and d.id=new.id)
  else exists(select 1 from public.invoices i where i.company_id=c and i.id=new.id)
 end) then
  insert into private.fattura_protocollo_fonti_ambigue(company_id,id) values(c,new.id)
  on conflict(company_id,id) do nothing;
 elsif (old_company,old_id) is distinct from (c,new.id) then
  -- Un protocollo preesistente può essere rimasto orfano prima del registro.
  perform private.fattura_protocollo_memorizza_se_assegnato(c,new.id);
 end if;
 if old_id is not null then
  if (old_company,old_id) is distinct from (c,new.id) then
   perform private.fattura_protocollo_memorizza_se_assegnato(old_company,old_id);
  end if;
  select company_id,numero into old_c,old_n from private.fattura_collisioni_candidati where archivio=tg_table_name and id=old_id;
 end if;
 if tg_table_name='invoices' then
  t:=j->>'document_type';y:=extract(year from nullif(j->>'issue_date','')::date)::integer;
 else
  t:=j->>'tipo';ser:=nullif(btrim(j->>'serie'),'');y:=coalesce(nullif(j->>'anno','')::int,extract(year from nullif(j->>'data_emissione','')::date)::integer);
  if t not in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','nota_credito','invoice','credit_note','debit_note','TD01','TD02','TD03','TD04','TD05','TD06','TD07','TD08','TD09','TD24','TD25','autofattura','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue','reverse_charge_interno','TD16','TD17','TD18','TD19','TD20','TD21','TD26','TD27','TD28') then n:=null;end if;
 end if;
 -- Anche una rinumerazione o l'uscita dal registro deve coordinarsi con le
 -- decisioni sulla versione precedente. L'ordine è comune ai due archivi.
 for bucket in select distinct v.company_id,v.numero from (values(old_c,old_n),(c,n)) v(company_id,numero)
  where v.company_id is not null and nullif(v.numero,'') is not null order by v.company_id,v.numero loop
  insert into private.fattura_collisioni_bucket values(bucket.company_id,bucket.numero) on conflict(company_id,numero) do nothing;
  perform 1 from private.fattura_collisioni_bucket b where b.company_id=bucket.company_id and b.numero=bucket.numero for update;
 end loop;
 if old_id is not null and (old_id<>new.id or n is null) then
  delete from private.fattura_collisioni_candidati where archivio=tg_table_name and id=old_id;
 end if;
 if n is null then return new;end if;
 insert into private.fattura_collisioni_candidati(archivio,id,company_id,numero,anno,tipo,serie,stato,sdi_stato,cestino) values(tg_table_name,new.id,c,n,y,t,ser,coalesce(j->>'status',j->>'stato'),j->>'sdi_stato',(j->>'deleted_at') is not null)
 on conflict(archivio,id) do update set company_id=excluded.company_id,numero=excluded.numero,anno=excluded.anno,tipo=excluded.tipo,serie=excluded.serie,stato=excluded.stato,sdi_stato=excluded.sdi_stato,cestino=excluded.cestino,revisione=excluded.revisione;
 return new;
end$$;
revoke all on function private.fattura_collisioni_registra_candidato() from public,anon,authenticated;
-- I candidati derivano dalle righe persistite, anche negli import con UPSERT.
create trigger fattura_collisioni_invoice after insert or update on public.invoices for each row execute function private.fattura_collisioni_registra_candidato();
create trigger fattura_collisioni_nativo after insert or update on public.documenti_fiscali for each row execute function private.fattura_collisioni_registra_candidato();
-- La cancellazione fisica non deve lasciare una segnalazione riferita a una
-- riga inesistente. Il bucket resta come coordinamento innocuo per richieste future.
create function private.fattura_collisioni_cancella_candidato() returns trigger language plpgsql security definer set search_path='' as $$
declare c uuid;n text;
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('fattura-contabilita:'||old.company_id,0));
 perform private.fattura_collisioni_blocca_fonti(old.company_id,old.id);
 perform private.fattura_protocollo_memorizza_se_assegnato(old.company_id,old.id);
 select company_id,numero into c,n from private.fattura_collisioni_candidati where archivio=tg_table_name and id=old.id;
 if found then
  perform 1 from private.fattura_collisioni_bucket where company_id=c and numero=n for update;
  delete from private.fattura_collisioni_candidati where archivio=tg_table_name and id=old.id;
 end if;
 return old;
end$$;
revoke all on function private.fattura_collisioni_cancella_candidato() from public,anon,authenticated;
create trigger fattura_collisioni_delete_invoice after delete on public.invoices for each row execute function private.fattura_collisioni_cancella_candidato();
create trigger fattura_collisioni_delete_nativo after delete on public.documenti_fiscali for each row execute function private.fattura_collisioni_cancella_candidato();
create view private.fattura_collisioni_segnalazioni as
with x as not materialized (
 select *, case when tipo in ('credit_note','nota_credito','TD04','TD08') then 'credito'
  when tipo in ('invoice','fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25') then 'vendita' end categoria
 from private.fattura_collisioni_candidati
 where not cestino
  and coalesce(stato,'') not in ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','rifiutata','in_invio','errore')
  and upper(btrim(coalesce(sdi_stato,'')))<>'NS'
)
select a.archivio archivio_a,a.id id_a,b.archivio archivio_b,b.id id_b,a.company_id,a.numero,
 'da_verificare'::text stato
from x a join x b on a.company_id=b.company_id and a.numero=b.numero
 and (a.archivio,a.id)<(b.archivio,b.id)
where a.numero<>'' and a.id<>b.id
 and (a.anno is null or b.anno is null or a.anno=b.anno)
 and (a.categoria is null or b.categoria is null or a.categoria=b.categoria)
 and (a.serie is null or b.serie is null or a.serie=b.serie)
union all
-- Lo stesso UUID tra fonti diverse può avere un numero assente o riscritto.
select a.archivio,a.id,b.archivio,b.id,a.company_id,a.numero,'da_verificare'::text
from x a join x b on a.company_id=b.company_id and a.id=b.id and a.archivio<b.archivio;

-- Le letture possono proseguire durante il backfill. Le scritture sulle
-- sorgenti attendono anche se si esegue il popolamento dopo l'installazione
-- dei trigger: una cancellazione o rinumerazione non lascia copie obsolete.
do $$
begin
 lock table public.invoices, public.documenti_fiscali in share row exclusive mode;
 insert into private.fattura_protocollo_fonti_ambigue(company_id,id)
 select i.company_id,i.id from public.invoices i join public.documenti_fiscali d on d.company_id=i.company_id and d.id=i.id
 on conflict(company_id,id) do nothing;
 insert into private.fattura_collisioni_candidati(archivio,id,company_id,numero,anno,tipo,serie,stato,sdi_stato,cestino)
 select 'invoices',i.id,i.company_id,upper(btrim(coalesce(i.invoice_number,''))),extract(year from i.issue_date)::integer,i.document_type,null,i.status,null,i.deleted_at is not null
 from public.invoices i on conflict(archivio,id) do nothing;
 insert into private.fattura_collisioni_candidati(archivio,id,company_id,numero,anno,tipo,serie,stato,sdi_stato,cestino)
 select 'documenti_fiscali',d.id,d.company_id,upper(btrim(d.numero)),coalesce(d.anno,extract(year from d.data_emissione)::integer),d.tipo,nullif(btrim(d.serie),''),d.stato,d.sdi_stato,d.deleted_at is not null
 from public.documenti_fiscali d where d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','nota_credito','invoice','credit_note','debit_note','TD01','TD02','TD03','TD04','TD05','TD06','TD07','TD08','TD09','TD24','TD25','autofattura','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue','reverse_charge_interno','TD16','TD17','TD18','TD19','TD20','TD21','TD26','TD27','TD28') on conflict(archivio,id) do nothing;
 insert into private.fattura_collisioni_bucket select distinct company_id,numero from private.fattura_collisioni_candidati where numero<>'' on conflict(company_id,numero) do nothing;
 if (select count(*) from private.fattura_collisioni_candidati where archivio='invoices') <> (select count(*) from public.invoices)
  or exists(select 1 from private.fattura_collisioni_candidati c
   where c.archivio='documenti_fiscali' and not exists(select 1 from public.documenti_fiscali d where d.id=c.id and d.company_id=c.company_id))
  or exists(select 1 from private.fattura_collisioni_candidati c
   where c.numero<>'' and not exists(select 1 from private.fattura_collisioni_bucket b where (b.company_id,b.numero)=(c.company_id,c.numero))) then
  raise exception 'Backfill del registro collisioni incompleto' using errcode='55000';
 end if;
end$$;

-- Lo storico delle conferme è append-only e riferito alle versioni verificate.
create table private.fattura_collisioni_decisioni(id bigint generated always as identity primary key, company_id uuid not null, archivio_a text not null,id_a uuid not null,archivio_b text not null,id_b uuid not null,versione_a bigint not null,versione_b bigint not null,decisione text not null check(decisione='distinti'),actor uuid not null,deciso_at timestamptz not null default clock_timestamp(),
 constraint fattura_collisioni_decisione_versioni_key unique(company_id,archivio_a,id_a,archivio_b,id_b,versione_a,versione_b));
revoke all on private.fattura_collisioni_bucket,private.fattura_collisioni_candidati,private.fattura_collisioni_segnalazioni,private.fattura_collisioni_decisioni from public,anon,authenticated;

create function private.fattura_collisioni_verifica_riepilogo(p_company uuid,p_numero text default null) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_read_accountant_company(p_company) is true) then raise exception 'Accesso negato' using errcode='42501';end if;
 if exists(select 1 from private.fattura_collisioni_segnalazioni s join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a) join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
 where s.company_id=p_company and (p_numero is null or s.numero=p_numero) and not exists(select 1 from private.fattura_collisioni_decisioni d where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b) and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti')) then raise exception 'Documenti potenzialmente sovrapposti: riepilogo da verificare' using errcode='P0001';end if;
end$$;
-- Le RPC sulle collisioni non devono rivelare i metadati di fatture che la
-- policy commerciale nasconde. Le autorizzazioni di modulo/azienda sono
-- controllate dall'ingresso pubblico, questo helper limita il singolo record.
create function private.fattura_collisioni_candidato_visibile(p_company uuid,p_archivio text,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case
  when p_archivio='documenti_fiscali' then exists(select 1 from public.documenti_fiscali d where d.id=p_id and d.company_id=p_company and d.deleted_at is null)
  when p_archivio='invoices' then exists(select 1 from public.invoices i where i.id=p_id and i.company_id=p_company and i.deleted_at is null and public.commercial_ancestor_access(i.company_id,to_jsonb(i)) is true)
  else false end
$$;
revoke all on function private.fattura_collisioni_candidato_visibile(uuid,text,uuid) from public,anon,authenticated;

create function public.fattura_collisioni_conferma_distinti(p_company uuid,p_archivio_a text,p_id_a uuid,p_archivio_b text,p_id_b uuid,p_versione_a bigint,p_versione_b bigint) returns void language plpgsql security definer set search_path='' as $$
declare s record;a bigint;b bigint;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_write_accountant_company(p_company) is true) then raise exception 'Accesso negato' using errcode='42501';end if;
 if private.fattura_collisioni_candidato_visibile(p_company,p_archivio_a,p_id_a) is not true or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_b,p_id_b) is not true then raise exception 'Documenti non disponibili con i permessi correnti' using errcode='42501';end if;
 select * into s from private.fattura_collisioni_segnalazioni where company_id=p_company and (archivio_a,id_a,archivio_b,id_b)=(p_archivio_a,p_id_a,p_archivio_b,p_id_b);
 if not found then raise exception 'Segnalazione non disponibile';end if;
 perform private.fattura_collisioni_blocca_fonti(p_company,p_id_a,p_company,p_id_b);
 perform 1 from private.fattura_collisioni_bucket k where k.company_id=p_company and k.numero in (
  select c.numero from private.fattura_collisioni_candidati c where c.company_id=p_company
   and (c.archivio,c.id) in ((p_archivio_a,p_id_a),(p_archivio_b,p_id_b)))
 order by k.company_id,k.numero for update;
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_write_accountant_company(p_company) is true)
  or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_a,p_id_a) is not true or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_b,p_id_b) is not true then raise exception 'Documenti non disponibili con i permessi correnti' using errcode='42501';end if;
 if not exists(select 1 from private.fattura_collisioni_segnalazioni v where v.company_id=p_company and (v.archivio_a,v.id_a,v.archivio_b,v.id_b)=(p_archivio_a,p_id_a,p_archivio_b,p_id_b)) then raise exception 'Segnalazione cambiata: ricarica';end if;
 select revisione into a from private.fattura_collisioni_candidati where archivio=p_archivio_a and id=p_id_a and company_id=p_company;
 select revisione into b from private.fattura_collisioni_candidati where archivio=p_archivio_b and id=p_id_b and company_id=p_company;
 if a is null or b is null then raise exception 'Documenti non disponibili';end if;
 if a is distinct from p_versione_a or b is distinct from p_versione_b then raise exception 'Documenti cambiati: ricarica prima di confermare' using errcode='PT409';end if;
 insert into private.fattura_collisioni_decisioni(company_id,archivio_a,id_a,archivio_b,id_b,versione_a,versione_b,decisione,actor)
 values(p_company,p_archivio_a,p_id_a,p_archivio_b,p_id_b,a,b,'distinti',auth.uid())
 on conflict on constraint fattura_collisioni_decisione_versioni_key do nothing;
end$$;
revoke all on function private.fattura_collisioni_verifica_riepilogo(uuid,text),public.fattura_collisioni_conferma_distinti(uuid,text,uuid,text,uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function public.fattura_collisioni_conferma_distinti(uuid,text,uuid,text,uuid,bigint,bigint) to authenticated;

-- Espone soltanto candidati della singola azienda autorizzata; una segnalazione
-- non dichiara che i documenti siano duplicati.
create or replace function public.fattura_collisioni_da_verificare(p_company uuid)
returns table(numero text,archivio_a text,id_a uuid,anno_a integer,tipo_a text,serie_a text,versione_a bigint,
 archivio_b text,id_b uuid,anno_b integer,tipo_b text,serie_b text,versione_b bigint,numero_a text,numero_b text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
   or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true)
     or public.user_can_read_accountant_company(p_company) is true) then
  raise exception 'Azienda non autorizzata' using errcode='42501';end if;
 return query select s.numero,s.archivio_a,s.id_a,a.anno,a.tipo,a.serie,a.revisione,
   s.archivio_b,s.id_b,b.anno,b.tipo,b.serie,b.revisione,a.numero,b.numero
 from private.fattura_collisioni_segnalazioni s
 join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a)
 join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
 where s.company_id=p_company
  and private.fattura_collisioni_candidato_visibile(p_company,s.archivio_a,s.id_a) is true
  and private.fattura_collisioni_candidato_visibile(p_company,s.archivio_b,s.id_b) is true
  and not exists(select 1 from private.fattura_collisioni_decisioni d
  where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b)
    and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti');
end$$;
revoke all on function public.fattura_collisioni_da_verificare(uuid) from public,anon;
grant execute on function public.fattura_collisioni_da_verificare(uuid) to authenticated;

-- La proiezione resta privata: i due ingressi pubblici applicano le guardie.
create function private.fattura_registro_vendite_righe(p_company uuid)
returns table(origine text,id uuid,dati jsonb) language sql stable security invoker set search_path='' as $$
 select 'nativa'::text origine,d.id,jsonb_build_object('id',d.id,'numero',d.numero,'data_emissione',d.data_emissione,'data_scadenza',d.data_scadenza,'tipo',d.tipo,'stato',d.stato,'sdi_stato',d.sdi_stato,'anagrafica_id',d.anagrafica_id,'cliente_snapshot',d.cliente_snapshot,'imponibile_totale',d.imponibile_totale,'iva_totale',d.iva_totale,'totale_documento',d.totale_documento,'importo_pagato',d.importo_pagato) dati
 from public.documenti_fiscali d where d.company_id=p_company and d.deleted_at is null
 union all
 select 'importata'::text,i.id,jsonb_build_object('id',i.id,'invoice_number',i.invoice_number,'issue_date',i.issue_date,'document_type',i.document_type,'status',i.status,'client_company_name',i.client_company_name,'client_vat_number',i.client_vat_number,'client_fiscal_code',i.client_fiscal_code,'subtotal',i.subtotal,'tax_amount',i.tax_amount,'total',i.total,'paid_amount',i.paid_amount)
 from public.invoices i where i.company_id=p_company and i.deleted_at is null and i.external_provider is not null
$$;
revoke all on function private.fattura_registro_vendite_righe(uuid) from public,anon,authenticated;

-- Compatibilità per le vecchie letture documentali a pagine. Ogni singola
-- chiamata è coerente; i totali usano invece lo snapshot completo sotto.
create or replace function public.fattura_registro_vendite_protetto(p_company uuid,p_offset integer,p_limit integer)
returns table(origine text,dati jsonb) language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_read_accountant_company(p_company) is true) or not exists(select 1 from public.companies c where c.id=p_company) then raise exception 'Azienda non autorizzata' using errcode='42501';end if;
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 1000 then raise exception 'Pagina non valida' using errcode='22023';end if;
 perform public.fattura_iva_verifica_azienda(p_company);
 perform private.fattura_collisioni_verifica_riepilogo(p_company,null);
 return query select v.origine,v.dati from private.fattura_registro_vendite_righe(p_company) v order by v.origine,v.id limit p_limit offset p_offset;
end$$;
revoke all on function public.fattura_registro_vendite_protetto(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.fattura_registro_vendite_protetto(uuid,integer,integer) to authenticated;

-- Un solo JSON evita sia il limite righe REST sia la combinazione di pagine
-- provenienti da snapshot diversi. STABLE conserva lo stesso snapshot per
-- autorizzazioni, verifica delle collisioni e lettura delle due fonti.
create function public.fattura_registro_vendite_snapshot(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare righe jsonb;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_read_accountant_company(p_company) is true) or not exists(select 1 from public.companies c where c.id=p_company) then raise exception 'Azienda non autorizzata' using errcode='42501';end if;
 perform public.fattura_iva_verifica_azienda(p_company);
 perform private.fattura_collisioni_verifica_riepilogo(p_company,null);
 select coalesce(jsonb_agg(jsonb_build_object('origine',v.origine,'dati',v.dati) order by v.origine,v.id),'[]'::jsonb)
 into righe from private.fattura_registro_vendite_righe(p_company) v;
 return righe;
end$$;
revoke all on function public.fattura_registro_vendite_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.fattura_registro_vendite_snapshot(uuid) to authenticated;

-- Guardie interne per la lettura atomica della singola commessa.
-- Non esporre candidati, importi o identità di altre commesse al chiamante.
create or replace function private.fattura_collisioni_riguarda_commessa(p_company uuid,p_order uuid,p_archivio text,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case
  when p_archivio='invoices' then exists(select 1 from public.invoices i
   where i.id=p_id and i.company_id=p_company and (i.order_id=p_order
    or exists(select from public.invoices f where f.company_id=p_company and f.id=i.credited_invoice_id
     and f.order_id=p_order and f.deleted_at is null)))
  when p_archivio='documenti_fiscali' then exists(select 1 from public.documenti_fiscali d
   where d.id=p_id and d.company_id=p_company and (d.ordine_id=p_order
    or exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id and f.ordine_id=p_order)
    or exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id and q.ordine_id=p_order)))
  else false end
$$;
revoke all on function private.fattura_collisioni_riguarda_commessa(uuid,uuid,text,uuid) from public,anon,authenticated;

create or replace function private.fattura_collisioni_verifica_commessa(p_company uuid,p_order uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 -- Il controllo dell'ordine avviene anche quando non esistono fatture.
 perform 1 from public.fattura_quote_per_commessa(p_company,p_order) limit 1;
 if exists(select 1 from private.fattura_collisioni_segnalazioni s
  join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a)
  join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
  where s.company_id=p_company
   and (private.fattura_collisioni_riguarda_commessa(p_company,p_order,s.archivio_a,s.id_a)
     or private.fattura_collisioni_riguarda_commessa(p_company,p_order,s.archivio_b,s.id_b))
   and not exists(select 1 from private.fattura_collisioni_decisioni d where d.company_id=s.company_id
    and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b)
    and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti')) then
  raise exception 'Documenti potenzialmente sovrapposti nella commessa: riepilogo da verificare' using errcode='P0001';
 end if;
end$$;
revoke all on function private.fattura_collisioni_verifica_commessa(uuid,uuid) from public,anon,authenticated;

-- La scheda commessa verifica le fonti e legge le righe nello stesso snapshot.
create function private.fattura_verifica_fonti_commessa(p_company uuid,p_order uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 -- La commessa sana non deve dipendere da collisioni o fatture riservate di
 -- altre commesse dell'azienda. I controlli delle fonti importate sono gli
 -- stessi del registro, limitati ai documenti effettivamente richiesti.
 if exists(select 1 from public.invoices i where i.company_id=p_company and i.deleted_at is null
   and (i.order_id=p_order or exists(select 1 from public.invoices f where f.company_id=p_company and f.order_id=p_order and f.deleted_at is null and f.id=i.credited_invoice_id))
   and public.commercial_ancestor_access(i.company_id,to_jsonb(i)) is not true)
  or exists(select 1 from public.invoice_lines l join public.invoices i on i.id=l.invoice_id where i.company_id=p_company and i.deleted_at is null
   and (i.order_id=p_order or exists(select 1 from public.invoices f where f.company_id=p_company and f.order_id=p_order and f.deleted_at is null and f.id=i.credited_invoice_id))
   and public.commercial_ancestor_access(null::uuid,to_jsonb(l)) is not true) then
  raise exception 'Fatture della commessa non disponibili con i permessi correnti' using errcode='42501';
 end if;
end$$;
revoke all on function private.fattura_verifica_fonti_commessa(uuid,uuid) from public,anon,authenticated;

create or replace function public.fattura_documenti_commessa_protetti(p_company uuid,p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare attribuzioni jsonb;native jsonb;importate jsonb;incassi jsonb;incerte boolean;accesso_fatturazione boolean;
begin
 -- La guardia verifica sempre i diritti sulla commessa, anche se non ha righe.
 perform private.fattura_collisioni_verifica_commessa(p_company,p_order);
 -- I dati delle invoice importate richiedono anche i permessi di fatturazione;
 -- evitare di aggirare la visibilità storica usando SECURITY DEFINER.
 accesso_fatturazione:=coalesce((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true)
    or public.user_can_read_accountant_company(p_company) is true,false);
 -- Chi vede gli importi della commessa conserva l'accesso storico alle native,
 -- senza acquisire il permesso di leggere l'archivio delle fatture importate.
 if accesso_fatturazione then perform private.fattura_verifica_fonti_commessa(p_company,p_order);end if;
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb),coalesce(bool_or(q.stato='da_verificare'),false)
 into attribuzioni,incerte from public.fattura_quote_per_commessa(p_company,p_order) q;
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',d.id,'numero',d.numero,'data_emissione',d.data_emissione,'data_scadenza',d.data_scadenza,'pagato_at',d.pagato_at,'stato',d.stato,'sdi_stato',d.sdi_stato,'tipo',d.tipo,
  'totale_da_pagare',d.totale_da_pagare,'totale_documento',d.totale_documento,'importo_pagato',d.importo_pagato,
  'cliente_snapshot',d.cliente_snapshot,'imponibile_totale',d.imponibile_totale,'iva_totale',d.iva_totale,
  'scadenze_pagamento',d.scadenze_pagamento,'stornato',public.documento_stornato_totale(d.id)) order by d.id),'[]'::jsonb)
 into native from public.documenti_fiscali d
 where d.company_id=p_company and d.deleted_at is null and exists(
  select 1 from public.fattura_quote_per_commessa(p_company,p_order) q where q.fattura_id=d.id);
 if accesso_fatturazione then
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',e.id,'numero',e.numero,'data_emissione',e.data_emissione,'data_scadenza',i.due_date,'pagato_at',i.payment_date,'stato',e.stato,'tipo',e.tipo,
  'totale_da_pagare',case when i.total is not null then e.totale_da_pagare end,'totale_documento',i.total,'importo_pagato',i.paid_amount,
  'stornato',e.stornato,'origine',e.origine,'cliente_snapshot',e.cliente_snapshot,
  'imponibile_totale',i.subtotal,'iva_totale',i.tax_amount) order by e.id),'[]'::jsonb)
 into importate from public.documenti_fiscali_elenco_operativo e join public.invoices i on i.id=e.id and i.company_id=e.company_id
 where e.company_id=p_company and e.origine='importata' and e.ordine_id=p_order and e.deleted_at is null;
 else importate:='[]'::jsonb;end if;
 if incerte or not accesso_fatturazione then incassi:='[]'::jsonb;
 else
  select coalesce(jsonb_agg(jsonb_build_object('fattura_id',d.documento_id,'credito_quota',d.credito_lordo,'incassato_quota',d.pagato_lordo)),'[]'::jsonb)
  into incassi from private.fattura_crediti_per_commessa(p_company,p_order) d where d.documento_id is not null;
 end if;
 return jsonb_build_object('attribuzioni',attribuzioni,'native',native,'importate',importate,'incassi',incassi,'ambito',case when accesso_fatturazione then 'completo' else 'native' end);
end$$;
revoke all on function public.fattura_documenti_commessa_protetti(uuid,uuid) from public,anon;
grant execute on function public.fattura_documenti_commessa_protetti(uuid,uuid) to authenticated;

-- Cruscotto finanziario: il controllo è invocato solo dopo le autorizzazioni
-- originali della funzione. Il helper privato non è eseguibile dal client.
create function private.fattura_collisioni_verifica_finanza(p_company uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select 1 from private.fattura_collisioni_segnalazioni s join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a) join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
 where s.company_id=p_company and not exists(select 1 from private.fattura_collisioni_decisioni d where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b) and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti')) then raise exception 'Documenti potenzialmente sovrapposti: riepilogo da verificare' using errcode='P0001';end if;
end$$;
revoke all on function private.fattura_collisioni_verifica_finanza(uuid) from public,anon,authenticated;
-- Una proposta di riconciliazione non decide che i documenti siano identici:
-- non sposta incassi/collegamenti, non nasconde righe e non sblocca i totali.
create table private.fattura_collisioni_proposte_stesso(
 id bigint generated always as identity primary key, company_id uuid not null,
 archivio_a text not null,id_a uuid not null,versione_a bigint not null,
 archivio_b text not null,id_b uuid not null,versione_b bigint not null,
 archivio_canonico text not null,id_canonico uuid not null, motivazione text not null,
 actor uuid not null,creato_at timestamptz not null default clock_timestamp(),
 unique(company_id,archivio_a,id_a,versione_a,archivio_b,id_b,versione_b,archivio_canonico,id_canonico)
);
revoke all on private.fattura_collisioni_proposte_stesso from public,anon,authenticated;
create function public.fattura_collisioni_proponi_stesso(p_company uuid,p_archivio_a text,p_id_a uuid,p_archivio_b text,p_id_b uuid,p_versione_a bigint,p_versione_b bigint,p_archivio_canonico text,p_id_canonico uuid,p_motivazione text)
returns void language plpgsql security definer set search_path='' as $$
declare s record; a bigint; b bigint;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_write_accountant_company(p_company) is true) then raise exception 'Accesso negato' using errcode='42501';end if;
 if (p_archivio_canonico,p_id_canonico) is distinct from (p_archivio_a,p_id_a) and (p_archivio_canonico,p_id_canonico) is distinct from (p_archivio_b,p_id_b) then raise exception 'Documento principale non valido';end if;
 if length(btrim(coalesce(p_motivazione,''))) not between 10 and 1000 then raise exception 'Descrivi gli elementi verificati (da 10 a 1000 caratteri)';end if;
 if private.fattura_collisioni_candidato_visibile(p_company,p_archivio_a,p_id_a) is not true or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_b,p_id_b) is not true then raise exception 'Documenti non disponibili con i permessi correnti' using errcode='42501';end if;
 select * into s from private.fattura_collisioni_segnalazioni where company_id=p_company and (archivio_a,id_a,archivio_b,id_b)=(p_archivio_a,p_id_a,p_archivio_b,p_id_b);
 if not found then raise exception 'Segnalazione non disponibile';end if;
 perform private.fattura_collisioni_blocca_fonti(p_company,p_id_a,p_company,p_id_b);
 perform 1 from private.fattura_collisioni_bucket k where k.company_id=p_company and k.numero in (
  select c.numero from private.fattura_collisioni_candidati c where c.company_id=p_company
   and (c.archivio,c.id) in ((p_archivio_a,p_id_a),(p_archivio_b,p_id_b)))
 order by k.company_id,k.numero for update;
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_write_accountant_company(p_company) is true) or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_a,p_id_a) is not true or private.fattura_collisioni_candidato_visibile(p_company,p_archivio_b,p_id_b) is not true then raise exception 'Documenti non disponibili con i permessi correnti' using errcode='42501';end if;
 if not exists(select 1 from private.fattura_collisioni_segnalazioni v where v.company_id=p_company and (v.archivio_a,v.id_a,v.archivio_b,v.id_b)=(p_archivio_a,p_id_a,p_archivio_b,p_id_b)) then raise exception 'Segnalazione cambiata: ricarica';end if;
 select revisione into a from private.fattura_collisioni_candidati where archivio=p_archivio_a and id=p_id_a and company_id=p_company;
 select revisione into b from private.fattura_collisioni_candidati where archivio=p_archivio_b and id=p_id_b and company_id=p_company;
 if a is null or b is null or a is distinct from p_versione_a or b is distinct from p_versione_b then raise exception 'Documenti cambiati: ricarica prima di proporre' using errcode='PT409';end if;
 if exists(select 1 from private.fattura_collisioni_decisioni d where d.company_id=p_company and (d.archivio_a,d.id_a,d.archivio_b,d.id_b,d.versione_a,d.versione_b)=(p_archivio_a,p_id_a,p_archivio_b,p_id_b,a,b) and d.decisione='distinti') then raise exception 'Documenti già confermati distinti: ricarica';end if;
 insert into private.fattura_collisioni_proposte_stesso(company_id,archivio_a,id_a,versione_a,archivio_b,id_b,versione_b,archivio_canonico,id_canonico,motivazione,actor)
 values(p_company,p_archivio_a,p_id_a,a,p_archivio_b,p_id_b,b,p_archivio_canonico,p_id_canonico,btrim(p_motivazione),auth.uid()) on conflict do nothing;
end$$;
revoke all on function public.fattura_collisioni_proponi_stesso(uuid,text,uuid,text,uuid,bigint,bigint,text,uuid,text) from public,anon;
grant execute on function public.fattura_collisioni_proponi_stesso(uuid,text,uuid,text,uuid,bigint,bigint,text,uuid,text) to authenticated;

-- Una nativa non emessa non può nascondere la fattura importata emessa.
-- La definizione storica è la base per le proiezioni separate più sotto.
-- Il riepilogo dalle righe serve solo se manca quello importato e il lettore
-- richiede la colonna. La sottoquery scalare conserva aggregazione e RLS.
do $$
declare
 definizione text := pg_get_viewdef('public.fatture_vendite_iva'::regclass, true);
 old_filter text := $a$d.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text])$a$;
 new_filter text := $b$d.stato <> ALL (ARRAY['bozza'::text, 'annullata'::text, 'rifiutata'::text, 'in_invio'::text]) AND upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'$b$;
 inizio_riepilogo text := 'LEFT JOIN LATERAL (';
 fine_riepilogo text := ') rl ON true';
 riferimento_riepilogo text := 'ELSE rl.riepilogo';
 da integer := position(inizio_riepilogo in definizione);
 a integer := position(fine_riepilogo in definizione);
 riepilogo text;
begin
 if length(definizione)-length(replace(definizione,old_filter,''))<>length(old_filter)
    or position(riferimento_riepilogo in definizione) = 0
    or da = 0 or a <= da + length(inizio_riepilogo) then
  raise exception 'Definizione vista IVA inattesa: migrazione da verificare';
 end if;
 riepilogo := substr(definizione, da + length(inizio_riepilogo), a - da - length(inizio_riepilogo));
 definizione := overlay(definizione placing '' from da for a + length(fine_riepilogo) - da);
 definizione := replace(definizione, riferimento_riepilogo, 'ELSE (' || riepilogo || ')');
 execute 'create or replace view public.fatture_vendite_iva with (security_invoker = true) as '
   || replace(definizione, old_filter, new_filter);
end$$;

-- Registro IVA: la guardia è un comando esplicito, non un filtro per riga,
-- così viene valutata anche se il periodo non contiene documenti visibili.
-- La lettura resta SECURITY INVOKER e rispetta la RLS storica della vista.
create function private.fattura_collisioni_verifica_periodo(p_company uuid,p_dal date,p_al date) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select 1 from private.fattura_collisioni_segnalazioni s
  join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a)
  join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
  left join public.invoices ai on s.archivio_a='invoices' and ai.id=s.id_a and ai.company_id=p_company
  left join public.documenti_fiscali ad on s.archivio_a='documenti_fiscali' and ad.id=s.id_a and ad.company_id=p_company
  left join public.invoices bi on s.archivio_b='invoices' and bi.id=s.id_b and bi.company_id=p_company
  left join public.documenti_fiscali bd on s.archivio_b='documenti_fiscali' and bd.id=s.id_b and bd.company_id=p_company
  where s.company_id=p_company and (coalesce(ai.issue_date,ad.data_emissione) is null or coalesce(bi.issue_date,bd.data_emissione) is null or coalesce(ai.issue_date,ad.data_emissione) between p_dal and p_al or coalesce(bi.issue_date,bd.data_emissione) between p_dal and p_al)
  and not exists(select 1 from private.fattura_collisioni_decisioni d where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b) and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti')) then raise exception 'Documenti potenzialmente sovrapposti: riepilogo da verificare' using errcode='P0001';end if;
end$$;
revoke all on function private.fattura_collisioni_verifica_periodo(uuid,date,date) from public,anon,authenticated;
create function public.fattura_iva_verifica_azienda(p_company uuid,p_dal date default null,p_al date default null) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true and public.puo_gestire_documento_fiscale(p_company,'fattura') is true) or public.user_can_read_accountant_company(p_company) is true) then raise exception 'Accesso negato' using errcode='42501';end if;
 -- Le policy commerciali possono nascondere singole fatture o righe anche a
 -- chi ha il permesso fatture. Non calcolare un registro aziendale parziale;
 -- l'errore non rivela quali o quante righe non sono visibili.
 if (p_dal is null) <> (p_al is null) or (p_dal is not null and p_al<p_dal) then raise exception 'Periodo non valido' using errcode='22023';end if;
 if exists(select 1 from public.invoices i where i.company_id=p_company and i.deleted_at is null and (p_dal is null or i.issue_date between p_dal and p_al) and public.commercial_ancestor_access(i.company_id,to_jsonb(i)) is not true)
    or exists(select 1 from public.invoice_lines l join public.invoices i on i.id=l.invoice_id where i.company_id=p_company and i.deleted_at is null and (p_dal is null or i.issue_date between p_dal and p_al) and public.commercial_ancestor_access(null::uuid,to_jsonb(l)) is not true) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
 if p_dal is null then perform private.fattura_collisioni_verifica_finanza(p_company);else perform private.fattura_collisioni_verifica_periodo(p_company,p_dal,p_al);end if;
end$$;
revoke all on function public.fattura_iva_verifica_azienda(uuid,date,date) from public,anon;
grant execute on function public.fattura_iva_verifica_azienda(uuid,date,date) to authenticated;
-- Il protocollo storico identifica lato+UUID, senza archivio. Due vere
-- vendite con lo stesso UUID non possono ereditare la medesima assegnazione.
create schema if not exists fatture_verifica_accesso;
revoke all on schema fatture_verifica_accesso from public,anon,authenticated,service_role;
create function fatture_verifica_accesso.protocollo_ambiguo(p_company uuid,p_documento uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
  or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true
     and public.puo_gestire_documento_fiscale(p_company,'fattura') is true)
    or public.user_can_read_accountant_company(p_company) is true) then
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 if pg_catalog.row_security_active('public.invoices'::regclass)
    or pg_catalog.row_security_active('public.documenti_fiscali'::regclass) then
  raise exception 'Fonte del protocollo non verificabile' using errcode='42501';
 end if;
 -- Include anche le copie fuori periodo o cestinate: nessuna prova dimostra
 -- a quale archivio fosse stato assegnato un protocollo legacy.
 return exists(select from private.fattura_protocollo_fonti_ambigue a where a.company_id=p_company and a.id=p_documento)
    or (exists(select from public.invoices i where i.company_id=p_company and i.id=p_documento)
    and exists(select from public.documenti_fiscali d where d.company_id=p_company and d.id=p_documento));
end$$;
revoke all on function fatture_verifica_accesso.protocollo_ambiguo(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function fatture_verifica_accesso.protocollo_ambiguo(uuid,uuid) to authenticated;
create function private.fattura_protocollo_ambiguo(p_company uuid,p_documento uuid)
returns boolean language sql stable security invoker set search_path=''
begin atomic
 select fatture_verifica_accesso.protocollo_ambiguo(p_company,p_documento);
end;
revoke all on function private.fattura_protocollo_ambiguo(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.fattura_protocollo_ambiguo(uuid,uuid) to authenticated;
-- La lista per il registro è calcolata una sola volta, non autorizzata
-- nuovamente per ogni riga della proiezione annuale.
create function fatture_verifica_accesso.protocolli_ambigui(p_company uuid)
returns uuid[] language plpgsql stable security definer set search_path='' as $$
begin
 perform fatture_verifica_accesso.protocollo_ambiguo(p_company,null);
 return array(select a.id from private.fattura_protocollo_fonti_ambigue a where a.company_id=p_company
  union select i.id from public.invoices i join public.documenti_fiscali d on d.id=i.id and d.company_id=i.company_id
  where i.company_id=p_company);
end$$;
create function fatture_verifica_accesso.verifica_protocollo(p_company uuid,p_documento uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if fatture_verifica_accesso.protocollo_ambiguo(p_company,p_documento) then
  raise exception 'Protocollo da verificare: UUID presente in due archivi o fonte storica non univoca.' using errcode='22023';
 end if;
 -- Una proiezione senza soppressioni non autorizza a protocollare due copie
 -- ancora da riconciliare. Le decisioni Distinti rimangono la prova richiesta.
 if exists(select from private.fattura_collisioni_segnalazioni s
  join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a)
  join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
  where s.company_id=p_company and (s.id_a=p_documento or s.id_b=p_documento)
   and not exists(select from private.fattura_collisioni_decisioni d
    where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b)
     and d.versione_a=a.revisione and d.versione_b=b.revisione and d.decisione='distinti')) then
  raise exception 'Documenti potenzialmente sovrapposti: verifica la fonte prima di assegnare il protocollo' using errcode='P0001';
 end if;
end$$;
revoke all on function fatture_verifica_accesso.protocolli_ambigui(uuid),
 fatture_verifica_accesso.verifica_protocollo(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function fatture_verifica_accesso.protocolli_ambigui(uuid),
 fatture_verifica_accesso.verifica_protocollo(uuid,uuid) to authenticated;
create function private.fattura_protocolli_ambigui(p_company uuid)
returns uuid[] language sql stable security invoker set search_path=''
begin atomic
 select fatture_verifica_accesso.protocolli_ambigui(p_company);
end;
create function private.fattura_protocollo_verifica(p_company uuid,p_documento uuid)
returns void language sql stable security invoker set search_path=''
begin atomic
 select fatture_verifica_accesso.verifica_protocollo(p_company,p_documento);
end;
revoke all on function private.fattura_protocolli_ambigui(uuid),private.fattura_protocollo_verifica(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.fattura_protocolli_ambigui(uuid),private.fattura_protocollo_verifica(uuid,uuid) to authenticated;
create function private.fattura_protocollo_fonte_univoca(p_company uuid,p_documento uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('fattura-fonte:'||p_company||':'||p_documento,0));
 perform private.fattura_protocollo_verifica(p_company,p_documento);
end$$;
revoke all on function private.fattura_protocollo_fonte_univoca(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.fattura_protocollo_fonte_univoca(uuid,uuid) to authenticated;

create function public.fattura_iva_documenti_protetti(p_company uuid,p_dal date,p_al date,p_solo_senza_importi boolean default false) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare n bigint; risultato jsonb; ambigui uuid[];
begin
 if p_company is null or p_dal is null or p_al is null or p_al<p_dal then raise exception 'Periodo non valido' using errcode='22023';end if;
 perform public.fattura_iva_verifica_azienda(p_company,p_dal,p_al);
 perform private.fattura_registro_verifica_completezza(p_company,p_dal,p_al,p_solo_senza_importi);
 -- Conserva i grant della vista originaria anche per privilegi per colonna.
 perform company_id, deleted_at, data_emissione, origine from public.fatture_vendite_iva where false;
 select count(*) into n from (
  select 1 from public.fatture_vendite_iva d
  where d.company_id=p_company and d.deleted_at is null and d.data_emissione between p_dal and p_al
    and (d.origine <> 'nativa' or not exists(select 1 from public.documenti_fiscali s where s.id=d.id and s.company_id=p_company and upper(btrim(coalesce(s.sdi_stato,'')))='NS'))
  limit 10001
 ) documenti;
 if n>10000 then raise exception 'Troppi documenti per il periodo: restringi le date' using errcode='54000';end if;
 perform id, numero, cliente_snapshot, totale_documento, imponibile_totale, iva_totale
 from public.fatture_vendite_iva where false;
 if p_solo_senza_importi then
  select coalesce(jsonb_agg(jsonb_build_object(
   'data_emissione',d.data_emissione,'numero',d.numero,'cliente_snapshot',d.cliente_snapshot,
   'totale_documento',d.totale_documento
  ) order by d.data_emissione,d.id,d.origine),'[]'::jsonb) into risultato
  from public.fatture_vendite_iva d
  where d.company_id=p_company and d.deleted_at is null and d.data_emissione between p_dal and p_al
    and (d.imponibile_totale is null or d.iva_totale is null)
    and (d.origine <> 'nativa' or not exists(select 1 from public.documenti_fiscali s where s.id=d.id and s.company_id=p_company and upper(btrim(coalesce(s.sdi_stato,'')))='NS'));
  return risultato;
 end if;
 perform tipo, riepilogo_iva, stato, esigibilita_iva from public.fatture_vendite_iva where false;
 ambigui:=private.fattura_protocolli_ambigui(p_company);
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'origine',d.origine,'protocollo_ambiguo',d.id=any(ambigui),'tipo',d.tipo,'numero',d.numero,'data_emissione',d.data_emissione,'cliente_snapshot',d.cliente_snapshot,'imponibile_totale',d.imponibile_totale,'iva_totale',d.iva_totale,'totale_documento',d.totale_documento,'riepilogo_iva',d.riepilogo_iva,'stato',d.stato,'esigibilita_iva',d.esigibilita_iva) order by d.data_emissione,d.id,d.origine),'[]'::jsonb) into risultato
 from public.fatture_vendite_iva d where d.company_id=p_company and d.deleted_at is null and d.data_emissione between p_dal and p_al and (d.origine <> 'nativa' or not exists(select 1 from public.documenti_fiscali s where s.id=d.id and s.company_id=p_company and upper(btrim(coalesce(s.sdi_stato,'')))='NS'));
 return risultato;
end$$;
-- Incorpora la proiezione della vista nel solo registro protetto. L'antijoin
-- storico per numero, data, controparte e importi sopprimerebbe una fattura
-- anche dopo una decisione Distinti. La guardia esplicita sospende le
-- collisioni aperte e ogni sorgente continua a essere letta con la RLS.
do $$
declare
 percorso text := current_setting('search_path');
 firma regprocedure := 'public.fattura_iva_documenti_protetti(uuid,date,date,boolean)'::regprocedure;
 rpc text := pg_get_functiondef(firma);
 vista text;
 sorgente text := 'public.fatture_vendite_iva d';
 inizio_antijoin text := E' AND NOT (EXISTS ( SELECT 1\n           FROM public.documenti_fiscali d\n          WHERE d.company_id = i.company_id AND d.deleted_at IS NULL AND ';
 fine_antijoin text := 'AND abs(d.totale_documento - i.total) < 0.005));';
 da integer;
begin
 -- Decompila con nomi qualificati per il search_path vuoto della RPC.
 perform set_config('search_path', '', true);
 vista := rtrim(pg_get_viewdef('public.fatture_vendite_iva'::regclass, true));
 perform set_config('search_path', percorso, true);
 da := position(inizio_antijoin in vista);
 if da = 0 or right(vista, length(fine_antijoin)) <> fine_antijoin
    or (length(rpc) - length(replace(rpc, sorgente, ''))) <> 3 * length(sorgente) then
  raise exception 'Definizione sorgenti Registro IVA inattesa: migrazione da verificare';
 end if;
 execute replace(rpc, sorgente, '(' || left(vista, da - 1) || ') d');
end$$;
revoke all on function public.fattura_iva_documenti_protetti(uuid,date,date,boolean) from public,anon;
grant execute on function public.fattura_iva_documenti_protetti(uuid,date,date,boolean) to authenticated;

-- Una scrittura contabile può avere una data diversa da quella del documento.
-- Ricava data e origine dalle fonti visibili, quindi legge il giorno effettivo
-- con le stesse guardie del registro, nello snapshot di questa chiamata.
create function public.fattura_fonte_vendita_protetta(p_company uuid,p_id uuid,p_origine text default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare data_documento date; origine_documento text; numero_fonti bigint; risultato jsonb;
begin
 if p_company is null or p_id is null or p_origine not in ('nativa','importata') then
  raise exception 'Riferimento documento non valido' using errcode='22023';
 end if;
 if p_origine is null and private.fattura_protocollo_ambiguo(p_company,p_id) then
  raise exception 'Documento sorgente da verificare';
 end if;
 select min(f.data_documento),min(f.origine),count(*) into data_documento,origine_documento,numero_fonti
 from (
  select d.data_emissione data_documento,'nativa'::text origine from public.documenti_fiscali d
  where d.company_id=p_company and d.id=p_id and d.deleted_at is null and p_origine is distinct from 'importata'
  union all
  select i.issue_date,'importata'::text from public.invoices i
  where i.company_id=p_company and i.id=p_id and i.deleted_at is null and p_origine is distinct from 'nativa'
 ) f;
 if numero_fonti<>1 or data_documento is null then raise exception 'Documento sorgente da verificare';end if;
 select jsonb_agg(r.documento) into risultato
 from jsonb_array_elements(public.fattura_iva_documenti_protetti(p_company,data_documento,data_documento)) r(documento)
 where r.documento->>'id'=p_id::text and r.documento->>'origine'=origine_documento;
 if risultato is null or jsonb_array_length(risultato)<>1 then raise exception 'Documento sorgente da verificare';end if;
 return risultato->0;
end$$;
revoke all on function public.fattura_fonte_vendita_protetta(uuid,uuid,text) from public,anon;
grant execute on function public.fattura_fonte_vendita_protetta(uuid,uuid,text) to authenticated;

-- Le RPC protette leggono queste proiezioni dopo le verifiche di accesso e
-- collisione. Le viste pubbliche ricevono la guardia per documento più sotto.
do $$
declare
 percorso text := current_setting('search_path');
 emesse text;
 ricavi text;
 iva text;
 inizio_antijoin_iva text := E' AND NOT (EXISTS ( SELECT 1\n           FROM public.documenti_fiscali d\n          WHERE d.company_id = i.company_id AND d.deleted_at IS NULL AND ';
 fine_antijoin_iva text := 'AND abs(d.totale_documento - i.total) < 0.005));';
 inizio_antijoin text := E' AND NOT (EXISTS ( SELECT 1\n           FROM public.invoices g\n          WHERE g.company_id = d.company_id AND g.deleted_at IS NULL AND ';
 fine_antijoin text := '(g.document_type = ''credit_note''::text) = (d.tipo = ''nota_credito''::text))));';
 fonte_ricavi text := 'FROM public.v_cg_fatture_emesse f;';
 scarto_cg text := $a$COALESCE(d.sdi_stato, ''::text) <> 'NS'::text$a$;
 filtro_scarto_cg text := $b$upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'$b$;
 fonte_nativa_iva text := E'FROM public.documenti_fiscali d\nUNION ALL';
 filtro_nativa_iva text := E'FROM public.documenti_fiscali d\n  WHERE upper(btrim(coalesce(d.sdi_stato, ''''))) <> ''NS''\nUNION ALL';
 da integer;
begin
 perform set_config('search_path', '', true);
 emesse := rtrim(pg_get_viewdef('public.v_cg_fatture_emesse'::regclass, true));
 ricavi := rtrim(pg_get_viewdef('public.v_cg_ricavi_classificati'::regclass, true));
 iva := rtrim(pg_get_viewdef('public.fatture_vendite_iva'::regclass, true));
 perform set_config('search_path', percorso, true);
 da := position(inizio_antijoin in emesse);
 if da = 0 or right(emesse,length(fine_antijoin)) <> fine_antijoin
  or right(ricavi,length(fonte_ricavi)) <> fonte_ricavi
  or length(emesse)-length(replace(emesse,scarto_cg,''))<>length(scarto_cg) then
  raise exception 'Definizione delle fonti Controllo di Gestione inattesa: migrazione da verificare';
 end if;
 execute 'create view private.cg_fatture_emesse_fonti with (security_invoker=true) as ' || replace(left(emesse,da-1),scarto_cg,filtro_scarto_cg);
 execute 'create view private.cg_ricavi_classificati_fonti with (security_invoker=true) as '
  || replace(ricavi,fonte_ricavi,'FROM private.cg_fatture_emesse_fonti f;');
 da := position(inizio_antijoin_iva in iva);
 if da=0 or right(iva,length(fine_antijoin_iva)) <> fine_antijoin_iva
  or length(iva)-length(replace(iva,fonte_nativa_iva,''))<>length(fonte_nativa_iva) then
  raise exception 'Definizione fonte IVA per Stato patrimoniale inattesa: migrazione da verificare';
 end if;
 execute 'create view private.cg_fatture_vendite_iva_fonti with (security_invoker=true) as ' || replace(left(iva,da-1),fonte_nativa_iva,filtro_nativa_iva);
end$$;
revoke all on private.cg_fatture_emesse_fonti,private.cg_ricavi_classificati_fonti,private.cg_fatture_vendite_iva_fonti from public,anon,authenticated,service_role;

-- Nel ramo INVOKER lo stesso controllo va oltre la RLS senza esporre righe,
-- ma solo dopo i controlli dell'ingresso corrispondente. Nessun grant SELECT
-- sulle fonti private: la query delle fatture resta sotto la RLS del lettore.
create function private.fattura_collisioni_verifica_lettura(
 p_company uuid,p_lettura text,p_dal date default null,p_al date default null
) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(current_setting('role',true),'')<>'authenticated' or p_company is null then
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 case p_lettura
 when 'liquidazione' then
  if not has_function_privilege('authenticated','public.user_can_access_company(uuid)','EXECUTE')
    or public.user_can_access_company(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 when 'riepilogo' then
  if not has_function_privilege('authenticated','public.contabilita_puo_leggere(uuid)','EXECUTE')
    or public.contabilita_puo_leggere(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 when 'cruscotto' then
  if not has_function_privilege('authenticated','public.assert_company_access(uuid)','EXECUTE')
    or not has_function_privilege('authenticated','public.puo_vedere_metrica(uuid,text)','EXECUTE') then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
  perform public.assert_company_access(p_company);
  if public.puo_vedere_metrica(p_company,'finanza') is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 when 'ce','dettaglio' then
  if not has_function_privilege('authenticated','public._cg_assert_lettura(uuid)','EXECUTE') then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
  perform public._cg_assert_lettura(p_company);
  if p_company is distinct from public.get_my_company_id()
   and public.has_role(auth.uid(),'super_admin'::public.app_role) is not true then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
 else
  raise exception 'Accesso negato' using errcode='42501';
 end case;
 if p_dal is null and p_al is null then
  perform private.fattura_collisioni_verifica_finanza(p_company);
 elsif p_dal is not null and p_al is not null and p_al>=p_dal and p_lettura in ('ce','dettaglio') then
  perform private.fattura_collisioni_verifica_periodo(p_company,p_dal,p_al);
 else
  raise exception 'Periodo non valido' using errcode='22023';
 end if;
end$$;
revoke all on function private.fattura_collisioni_verifica_lettura(uuid,text,date,date) from public,anon,authenticated,service_role;
grant execute on function private.fattura_collisioni_verifica_lettura(uuid,text,date,date) to authenticated;

-- L'utente deve poter invocare soltanto la verifica che ricava la visibilità
-- dalla RLS. Il confronto non è risolvibile per nome dal client, che non può
-- sostituire i conteggi della query con valori scelti.
create schema if not exists fatture_verifica_accesso;
revoke all on schema fatture_verifica_accesso from public,anon,authenticated,service_role;

create function fatture_verifica_accesso.autorizza_iva(
 p_company uuid,p_lettura text,p_dal date,p_al date
) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(current_setting('role',true),'')<>'authenticated' or p_company is null then
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 if p_lettura='liquidazione' then
  if not has_function_privilege('authenticated','public.user_can_access_company(uuid)','EXECUTE')
    or public.user_can_access_company(p_company) is not true then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
 elsif p_lettura='riepilogo' then
  if not has_function_privilege('authenticated','public.contabilita_puo_leggere(uuid)','EXECUTE')
    or public.contabilita_puo_leggere(p_company) is not true then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
 else
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 if p_dal is null or p_al is null or p_al<p_dal
  or extract(year from p_dal) not between 2000 and 2100
  or extract(day from p_dal)<>1 or extract(year from p_dal)<>extract(year from p_al)
  or (p_lettura='liquidazione' and p_al<>(p_dal+interval '1 month - 1 day')::date
    and ((extract(month from p_dal)::integer-1)%3<>0 or p_al<>(p_dal+interval '3 months - 1 day')::date))
  or (p_lettura='riepilogo' and (extract(month from p_dal)<>1 or p_al<>(p_dal+interval '1 year - 1 day')::date)) then
  raise exception 'Periodo non valido' using errcode='22023';
 end if;
end$$;

-- Ogni insieme è monotono rispetto alla RLS: nascondere una fonte può solo
-- ridurre il relativo conteggio. Le dipendenze fuori dalle date delle vendite
-- sono limitate alle integrazioni, ai protocolli e all'IVA differita consultati.
do $$
declare
 percorso text := current_setting('search_path');
 vendite text;
begin
 perform set_config('search_path','',true);
 vendite := rtrim(pg_get_viewdef('private.cg_fatture_vendite_iva_fonti'::regclass,true),E'; \n\t');
 perform set_config('search_path',percorso,true);
 if position('public.invoice_lines' in vendite)=0 or position('UNION ALL' in vendite)=0 then
  raise exception 'Sorgente IVA per verifica completezza inattesa';
 end if;
 execute replace($ddl$
create function fatture_verifica_accesso.conta_fonti_iva(
 p_company uuid,p_lettura text,p_dal date,p_al date
) returns bigint[] language sql stable security invoker set search_path=''
begin atomic
 with tipi as (
  select array['reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'] integrazioni,
         array['bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','rifiutata','in_invio','errore'] esclusi
 ), acquisti as materialized (
  select f.id,f.numero_fattura,f.data_fattura,f.cedente_piva,f.imponibile_totale,
         case when det.con_protocollo is distinct from det.senza_protocollo then p.id end protocollo_id
  from public.fatture_ricevute f
  left join public.iva_protocolli p on p.company_id=f.company_id and p.documento_id=f.id
   and p.lato='acquisti' and p.annullato_il is null and f.data_registrazione_iva is null
  cross join lateral (
   select public.iva_competenza_il(f.data_fattura,f.data_competenza_iva) competenza,
          public.ricezione_iva_il(f.data_ricezione_sdi,f.ricezione_dichiarata_il) ricevuta
  ) date_base
  cross join lateral (
   select public.data_detrazione_iva(date_base.competenza,date_base.ricevuta,
    public.iva_registrazione_il(f.data_registrazione_iva,p.data_registrazione,date_base.ricevuta,f.data_fattura)) con_protocollo,
    public.data_detrazione_iva(date_base.competenza,date_base.ricevuta,
    public.iva_registrazione_il(f.data_registrazione_iva,null,date_base.ricevuta,f.data_fattura)) senza_protocollo
  ) det
  where f.company_id=p_company and f.stato in ('non_letta','letta','contabilizzata')
   and f.data_fattura between (p_dal-interval '13 months')::date and p_al
   -- Una policy che nasconde il protocollo può cambiare il periodo di
   -- detrazione. Controlliamo anche i documenti che entrerebbero senza di esso.
   and (det.con_protocollo between p_dal and p_al or det.senza_protocollo between p_dal and p_al)
 ), vendite as materialized (
  select v.id,v.origine,v.tipo,v.data_emissione
  from (__SORGENTE_VENDITE__) v cross join tipi
  where v.company_id=p_company and v.deleted_at is null
   and (
    (v.data_emissione between p_dal and p_al and not (v.stato=any(tipi.esclusi))
     and (v.origine<>'nativa' or exists(select from public.documenti_fiscali d
      where d.id=v.id and d.company_id=v.company_id and upper(btrim(coalesce(d.sdi_stato,'')))<>'NS'))
     and (v.tipo=any(tipi.integrazioni) or v.tipo in ('fattura','fattura_pa','nota_credito','nota_debito',
       'autofattura','fattura_riepilogativa','parcella','fattura_accompagnatoria')))
    or (v.tipo=any(tipi.integrazioni) and exists (
     select from acquisti a where a.numero_fattura=v.numero and a.data_fattura=v.data_emissione
    ))
   )
 ), integrazioni_native as materialized (
  select d.id,d.fattura_ricevuta_id
  from public.documenti_fiscali d cross join tipi
  where d.company_id=p_company and d.deleted_at is null and d.tipo=any(tipi.integrazioni)
   and (exists(select from vendite v where v.origine='nativa' and v.id=d.id and v.data_emissione between p_dal and p_al)
        or (d.stato not in ('bozza','annullata')
            and exists(select from acquisti a where a.id=d.fattura_ricevuta_id)))
 )
 select array[
  (select count(*) from vendite where origine='nativa'),
  (select count(*) from vendite where origine='importata'),
  (select count(*) from public.invoice_lines l join public.invoices i on i.id=l.invoice_id
   where i.company_id=p_company and not public.iva_ha_riepilogo(i.external_tax_summary)
    and exists(select from vendite v where v.origine='importata' and v.id=i.id
               and v.data_emissione between p_dal and p_al)),
  (select count(*) from acquisti),
  (select count(protocollo_id) from acquisti),
  (select count(*) from integrazioni_native),
  (select count(*) from public.fatture_ricevute g
   where g.company_id=p_company and (
    (g.stato in ('non_letta','letta','contabilizzata')
     and exists(select from integrazioni_native i where i.fattura_ricevuta_id=g.id))
    or (public.iva_ricevuta_e_integrazione(g.tipo_documento) and exists (
     select from acquisti a where a.data_fattura<=g.data_fattura and g.data_fattura<=a.data_fattura+180
      and regexp_replace(upper(coalesce(a.cedente_piva,'')),'^IT','')<>''
      and regexp_replace(upper(coalesce(g.cedente_piva,'')),'^IT','')=regexp_replace(upper(coalesce(a.cedente_piva,'')),'^IT','')
      and abs(abs(coalesce(g.imponibile_totale,0))-abs(coalesce(a.imponibile_totale,0)))<0.01
    ))
   )),
  (select count(*) from public.documenti_fiscali d cross join tipi
   where p_lettura='liquidazione' and d.company_id=p_company and d.deleted_at is null
    and not (d.stato=any(tipi.esclusi)) and upper(btrim(coalesce(d.sdi_stato,'')))<>'NS'
    and (d.tipo=any(tipi.integrazioni) or d.tipo in ('fattura','fattura_pa','nota_credito','nota_debito',
      'autofattura','fattura_riepilogativa','parcella','fattura_accompagnatoria'))
    and d.data_emissione<p_dal and (d.pagato_at is null or (d.pagato_at at time zone 'Europe/Rome')::date>=p_dal)
    and (upper(coalesce(d.esigibilita_iva,''))='D' or d.riepilogo_iva @> '[{"esigibilita":"D"}]'::jsonb)),
  (select count(*) from public.iva_codici c where c.company_id=p_company
   and (p_lettura='riepilogo' or exists(select from acquisti)))
 ];
end
$ddl$,'__SORGENTE_VENDITE__',vendite);
end$$;

create function fatture_verifica_accesso.confronta_fonti_iva(
 p_company uuid,p_lettura text,p_dal date,p_al date,p_visibili bigint[]
) returns void language plpgsql stable security definer set search_path='' as $$
begin
 perform fatture_verifica_accesso.autorizza_iva(p_company,p_lettura,p_dal,p_al);
 -- Se il proprietario non ha più la visibilità attesa, il confronto
 -- tra due insiemi già filtrati non dimostra la completezza.
 if exists(select from unnest(array['public.invoices'::regclass,'public.invoice_lines'::regclass,
  'public.documenti_fiscali'::regclass,'public.fatture_ricevute'::regclass,
  'public.iva_protocolli'::regclass,'public.iva_codici'::regclass]) f(relazione)
  where pg_catalog.row_security_active(f.relazione)) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
 if p_visibili is distinct from fatture_verifica_accesso.conta_fonti_iva(p_company,p_lettura,p_dal,p_al) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
end$$;
revoke all on function fatture_verifica_accesso.autorizza_iva(uuid,text,date,date),
 fatture_verifica_accesso.conta_fonti_iva(uuid,text,date,date),
 fatture_verifica_accesso.confronta_fonti_iva(uuid,text,date,date,bigint[]) from public,anon,authenticated,service_role;
grant execute on function fatture_verifica_accesso.autorizza_iva(uuid,text,date,date),
 fatture_verifica_accesso.conta_fonti_iva(uuid,text,date,date),
 fatture_verifica_accesso.confronta_fonti_iva(uuid,text,date,date,bigint[]) to authenticated;

-- Il corpo SQL lega le funzioni allo schema al momento della creazione. Il
-- lettore ha EXECUTE sui riferimenti legati e nessun USAGE sullo schema.
create function private.fattura_iva_verifica_completezza(
 p_company uuid,p_lettura text,p_dal date,p_al date
) returns void language sql stable security invoker set search_path=''
begin atomic
 select fatture_verifica_accesso.autorizza_iva(p_company,p_lettura,p_dal,p_al);
 select fatture_verifica_accesso.confronta_fonti_iva(p_company,p_lettura,p_dal,p_al,
        fatture_verifica_accesso.conta_fonti_iva(p_company,p_lettura,p_dal,p_al))
 where p_lettura<>'riepilogo' or exists (
  select from public.fiscalita_impostazioni_iva i
  where i.company_id=p_company and i.anno=extract(year from p_dal) and i.periodicita is not null
 );
end;
revoke all on function private.fattura_iva_verifica_completezza(uuid,text,date,date) from public,anon,authenticated,service_role;
grant execute on function private.fattura_iva_verifica_completezza(uuid,text,date,date) to authenticated;

-- I wrapper commerciali e i loro grant rimangono intatti. Il resolver usa
-- le deleghe del catalogo corrente, senza dipendere dagli OID di un database.
do $$
declare
 ingresso record;
 ramo record;
 definizione text;
 proprietario text;
 origine_privata text;
 origine_inline text;
 vista_iva text;
 vista_emesse text;
 vista_ricavi text;
 percorso text := current_setting('search_path');
 controllo text;
 controllo_periodo text;
 ancora_completezza text;
 verifica_completezza text;
 fonte_rc text := $a$WHERE i.fattura_ricevuta_id = a.id AND i.deleted_at IS NULL$a$;
 fonte_permessi text;
 ce_interna text;
 liquidazione_interna text;
 posizione integer;
 definer boolean;
 stato_vecchio text := $a$d.stato NOT IN ('bozza', 'annullata')$a$;
 stato_valido text := $b$d.stato NOT IN ('bozza', 'draft', 'annullata', 'annullato', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'in_invio', 'errore')$b$;
 stato_df_vecchio text := $a$df.stato NOT IN ('bozza', 'annullata')$a$;
 scarto_pregresso text := $a$upper(coalesce(d.sdi_stato, '')) <> 'NS'$a$;
 filtro_scarto_pregresso text := $b$upper(btrim(coalesce(d.sdi_stato, ''))) <> 'NS'$b$;
 scarto text := $a$AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali s WHERE s.id = d.id AND upper(coalesce(s.sdi_stato, '')) = 'NS')$a$;
 filtro_scarto text := $b$AND (d.origine <> 'nativa' OR NOT EXISTS (SELECT 1 FROM public.documenti_fiscali s WHERE s.id = d.id AND s.company_id = d.company_id AND upper(btrim(coalesce(s.sdi_stato, ''))) = 'NS'))$b$;
 fonte_integrazione text := 'WHERE df.company_id = p_company AND df.deleted_at IS NULL';
 filtro_integrazione text := $b$ AND upper(btrim(coalesce(df.sdi_stato, ''))) <> 'NS'$b$;
 duplicato_cruscotto text := E'       and not exists (select 1 from app a where a.giorno = i.issue_date and abs(a.totale - i.total) < 0.01)\n';
 tipo_cruscotto text := $a$       and d.tipo in ('fattura', 'fattura_pa', 'nota_credito')$a$;
 invocazione_ce text := 'public.cg_get_conto_economico_riclassificato(';
 invocazione_iva text := 'public.liquidazione_iva_periodo(';
 invocazione_privata text;
 vecchia_guardia_dettaglio text := E'  if p_codice = ''01'' then perform private.fattura_collisioni_verifica_finanza(v_company_id);end if;\n';
 inizio_posizione text := E'  v_rif := LEAST(COALESCE(p_data_riferimento, CURRENT_DATE), make_date(p_anno, 12, 31));\n';
 inizio_periodi text := '  select lower(i.periodicita), i.credito_anno_precedente into v_per, v_cred_prec';
begin
 perform set_config('search_path','',true);
 vista_emesse := rtrim(pg_get_viewdef('private.cg_fatture_emesse_fonti'::regclass,true),E'; \n\t');
 vista_iva := rtrim(pg_get_viewdef('private.cg_fatture_vendite_iva_fonti'::regclass,true),E'; \n\t');
 vista_ricavi := rtrim(pg_get_viewdef('private.cg_ricavi_classificati_fonti'::regclass,true),E'; \n\t');
 perform set_config('search_path',percorso,true);
 if length(vista_ricavi)-length(replace(vista_ricavi,'private.cg_fatture_emesse_fonti',''))<>length('private.cg_fatture_emesse_fonti') then
  raise exception 'Proiezione ricavi inattesa: migrazione da verificare';
 end if;
 vista_ricavi := replace(vista_ricavi,'private.cg_fatture_emesse_fonti','('||vista_emesse||')');
 select format('%I.%I(',n.nspname,p.proname) into strict ce_interna
 from private.fattura_rpc_implementazioni('public.cg_get_conto_economico_riclassificato(uuid,integer,integer,integer,text)'::regprocedure) i
 join pg_proc p on p.oid=i.funzione join pg_namespace n on n.oid=p.pronamespace where not i.ristretta;
 select format('%I.%I(',n.nspname,p.proname) into strict liquidazione_interna
 from private.fattura_rpc_implementazioni('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure) i
 join pg_proc p on p.oid=i.funzione join pg_namespace n on n.oid=p.pronamespace where not i.ristretta;

 for ingresso in select * from (values
  ('liquidazione','public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure,'p_company_id',
   'IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN',
   E'  IF p_anno IS NULL OR p_anno < 2000 OR p_anno > 2100 THEN',
   'public.fatture_vendite_iva',2,2,0,0),
  ('riepilogo','public.iva_riepilogo_registri(uuid,integer,integer)'::regprocedure,'p_company',
   'IF p_company IS NULL OR auth.uid() IS NULL OR public.contabilita_puo_leggere(p_company) IS NOT TRUE THEN',
   E'  IF p_anno IS NULL OR p_anno < 2000 OR p_anno > 2100 THEN',
   'public.fatture_vendite_iva',2,1,1,0),
  ('cruscotto','public.cruscotto_indicatori(uuid)'::regprocedure,'p_company_id',
   'perform public.assert_company_access(p_company_id);',
   E'  with app as (',null,0,0,0,0),
  ('ce','public.cg_get_conto_economico_riclassificato(uuid,integer,integer,integer,text)'::regprocedure,'v_company_id',
   'PERFORM public._cg_assert_lettura(p_company_id);',
   E'  SELECT COALESCE(sum(importo_imponibile), 0) INTO v_ricavi\n',
   'public.v_cg_ricavi_classificati',1,0,0,2),
  ('dettaglio','public.cg_get_dettaglio_voce_mese(uuid,integer,integer,text)'::regprocedure,'v_company_id',
   'PERFORM public._cg_assert_lettura(p_company_id);',
   E'    v_label := ''Ricavi delle vendite'';\n',
   'public.v_cg_fatture_emesse',2,0,0,0),
  ('sp','public.cg_get_stato_patrimoniale_riclassificato(uuid,integer,date)'::regprocedure,'v_company_id',
   'PERFORM public._cg_assert_lettura(p_company_id);',
   inizio_posizione,null,0,0,0,2),
  ('versamenti','public.cg_get_versamenti_fiscali(uuid,integer)'::regprocedure,'v_company_id',
   'perform public._cg_assert_lettura(p_company_id);',
   E'  -- Imposte dell''anno prima, stimate dal conto economico, e acconti usciti dalla banca quell''anno.',
   null,0,0,0,1)
 ) x(tipo,firma,azienda,autorizzazione,ancora,fonte,occorrenze,stati,stati_df,invocazioni_ce) loop
  for ramo in select * from private.fattura_rpc_implementazioni(ingresso.firma) loop
   -- Entrambi questi report ristretti usano operatori privati owner-only.
   -- Il rifiuto 42501 esistente resta in vigore, senza grant di recupero.
   if ramo.ristretta and ingresso.tipo in ('sp','versamenti') then continue;end if;
   select pg_get_functiondef(p.oid), pg_get_userbyid(p.proowner), p.prosecdef,
          format('%I.%I(',n.nspname,p.proname)
   into strict definizione,proprietario,definer,invocazione_privata
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=ramo.funzione;
   posizione := position(ingresso.ancora in definizione);
   if definer=ramo.ristretta or proprietario in ('public','anon','authenticated','service_role')
    or posizione=0 or position(ingresso.autorizzazione in definizione) not between 1 and posizione-1
    or length(definizione)-length(replace(definizione,ingresso.ancora,''))<>length(ingresso.ancora) then
    raise exception 'Definizione lettura inattesa: %', ramo.funzione;
   end if;
   if ingresso.tipo in ('ce','sp','dettaglio','versamenti')
    and position('v_company_id is distinct from public.get_my_company_id()' in lower(definizione)) not between 1 and posizione-1 then
    raise exception 'Controllo azienda inatteso: %', ramo.funzione;
   end if;
   if ingresso.tipo='sp' and position('public.richiedi_saldi_bancari(p_company_id)' in definizione) not between 1 and posizione-1
    or ingresso.tipo='versamenti' and position('public._cg_assert_enabled(v_company_id)' in definizione) not between 1 and posizione-1
    or ingresso.tipo='cruscotto' and position('public.puo_vedere_metrica(p_company_id, ''finanza'')' in definizione) not between 1 and posizione-1 then
    raise exception 'Autorizzazione finanziaria inattesa: %', ramo.funzione;
   end if;
   if ingresso.tipo='dettaglio' then definizione:=replace(definizione,vecchia_guardia_dettaglio,'');end if;

   controllo_periodo := case ingresso.tipo
    when 'ce' then $a$,make_date(p_anno,p_mese_da,1),(make_date(p_anno,p_mese_a,1)+interval '1 month - 1 day')::date$a$
    when 'dettaglio' then $a$,make_date(p_anno,coalesce(p_mese,1),1),(make_date(p_anno,coalesce(p_mese,12),1)+interval '1 month - 1 day')::date$a$
    else '' end;
   if ramo.ristretta then
    controllo := format('perform private.fattura_collisioni_verifica_lettura(%s,%L%s);',ingresso.azienda,ingresso.tipo,controllo_periodo);
   else
    controllo := format('perform private.fattura_collisioni_verifica_%s(%s%s);',
                         case when controllo_periodo='' then 'finanza' else 'periodo' end,ingresso.azienda,controllo_periodo);
   end if;
   if ingresso.tipo='dettaglio' then
    controllo := E'if p_anno between 1 and 9999 and (p_mese is null or p_mese between 1 and 12) then\n     '
      || controllo || E'\n    else\n     '
      || case when ramo.ristretta then format('perform private.fattura_collisioni_verifica_lettura(%s,%L);',ingresso.azienda,ingresso.tipo)
              else format('perform private.fattura_collisioni_verifica_finanza(%s);',ingresso.azienda) end || E'\n    end if;';
   end if;

   if ingresso.fonte is not null then
    if length(definizione)-length(replace(definizione,ingresso.fonte,''))<>ingresso.occorrenze*length(ingresso.fonte) then
     raise exception 'Sorgente inattesa: %',ramo.funzione;
    end if;
    origine_privata := case ingresso.fonte when 'public.fatture_vendite_iva' then 'private.cg_fatture_vendite_iva_fonti'
                      when 'public.v_cg_fatture_emesse' then 'private.cg_fatture_emesse_fonti'
                      when 'public.v_cg_ricavi_classificati' then 'private.cg_ricavi_classificati_fonti' end;
    origine_inline := case ingresso.fonte when 'public.fatture_vendite_iva' then vista_iva
                     when 'public.v_cg_fatture_emesse' then vista_emesse
                     when 'public.v_cg_ricavi_classificati' then vista_ricavi end;
    if ramo.ristretta then
     definizione := replace(definizione,ingresso.fonte,'('||origine_inline||')'
       ||case when ingresso.tipo='ce' then ' ricavi' else '' end);
     -- Anche i grant della vista preesistente partecipano all'accesso.
     fonte_permessi := case ingresso.tipo
      when 'ce' then 'company_id, anno, mese, importo_imponibile'
      when 'dettaglio' then 'id, company_id, numero, data, controparte, document_type, segno, imponibile'
      when 'liquidazione' then 'id, company_id, numero, data_emissione, tipo, origine, stato, deleted_at, imponibile_totale, iva_totale, totale_documento, riepilogo_iva, esigibilita_iva'
      when 'riepilogo' then 'id, company_id, numero, data_emissione, tipo, stato, deleted_at, imponibile_totale, iva_totale, totale_documento, riepilogo_iva, esigibilita_iva'
     end;
     controllo := controllo||format(E'\n  perform %s from %s where false;',fonte_permessi,ingresso.fonte);
    else
     definizione := replace(definizione,ingresso.fonte,origine_privata);
     execute format('grant select on %s to %I',origine_privata,proprietario);
     if ingresso.tipo='ce' then execute format('grant select on private.cg_fatture_emesse_fonti to %I',proprietario);end if;
    end if;
   end if;

   if ingresso.tipo in ('liquidazione','riepilogo') then
    if length(definizione)-length(replace(definizione,scarto,''))<>length(scarto)
     or length(definizione)-length(replace(definizione,stato_vecchio,''))<>ingresso.stati*length(stato_vecchio)
     or length(definizione)-length(replace(definizione,stato_df_vecchio,''))<>ingresso.stati_df*length(stato_df_vecchio)
     or (ingresso.stati_df=1 and length(definizione)-length(replace(definizione,fonte_integrazione,''))<>length(fonte_integrazione))
     or (ingresso.tipo='liquidazione' and length(definizione)-length(replace(definizione,scarto_pregresso,''))<>length(scarto_pregresso)) then
     raise exception 'Filtri fiscali inattesi: %',ramo.funzione;
    end if;
    definizione := replace(replace(definizione,scarto,filtro_scarto),stato_vecchio,stato_valido);
    -- Un riferimento anomalo da un'altra azienda non decide il reverse charge.
    if length(definizione)-length(replace(definizione,fonte_rc,''))<>length(fonte_rc) then
     raise exception 'Collegamento reverse charge inatteso: %',ramo.funzione;
    end if;
    definizione := replace(definizione,fonte_rc,fonte_rc||format(' AND i.company_id = %s',ingresso.azienda));
    if ramo.ristretta then
     if ingresso.tipo='liquidazione' then
      ancora_completezza := E'  WITH\n  vend_doc AS (';
      verifica_completezza := E'  PERFORM private.fattura_iva_verifica_completezza(p_company_id,''liquidazione'',v_dal,v_al);\n';
      definizione := replace(definizione,ancora_completezza,verifica_completezza||ancora_completezza);
     else
      ancora_completezza := E'  v_anno_al := make_date(p_anno, 12, 31);\n';
      verifica_completezza := E'  PERFORM private.fattura_iva_verifica_completezza(p_company,''riepilogo'',v_anno_dal,v_anno_al);\n';
      definizione := replace(definizione,ancora_completezza,ancora_completezza||verifica_completezza);
     end if;
     if length(definizione)-length(replace(definizione,verifica_completezza,''))<>length(verifica_completezza) then
      raise exception 'Periodo verifica completezza inatteso: %',ramo.funzione;
     end if;
    end if;
    if ingresso.stati_df=1 then
     definizione := replace(replace(definizione,stato_df_vecchio,'df'||substr(stato_valido,2)),
                           fonte_integrazione,fonte_integrazione||filtro_integrazione);
    else
     definizione := replace(definizione,scarto_pregresso,filtro_scarto_pregresso);
    end if;
   elsif ingresso.tipo='cruscotto' then
    if length(definizione)-length(replace(definizione,duplicato_cruscotto,''))<>length(duplicato_cruscotto)
     or length(definizione)-length(replace(definizione,tipo_cruscotto,''))<>length(tipo_cruscotto) then
     raise exception 'Fonti cruscotto inattese: %',ramo.funzione;
    end if;
    definizione := replace(replace(definizione,duplicato_cruscotto,''),tipo_cruscotto,
                  tipo_cruscotto||E'\n       and upper(btrim(coalesce(d.sdi_stato, ''''))) <> ''NS''');
   end if;
   if ingresso.invocazioni_ce>0 then
    if length(definizione)-length(replace(definizione,invocazione_ce,''))<>ingresso.invocazioni_ce*length(invocazione_ce) then
     raise exception 'Dipendenza conto economico inattesa: %',ramo.funzione;
    end if;
    definizione := replace(definizione,invocazione_ce,case when ingresso.tipo='ce' then invocazione_privata else ce_interna end);
   end if;
   if ingresso.tipo='sp' then
    definizione := replace(definizione,ingresso.ancora,ingresso.ancora||'  '||controllo||E'\n');
   else
    definizione := replace(definizione,ingresso.ancora,'  '||controllo||E'\n'||ingresso.ancora);
   end if;
   if not ramo.ristretta then
    execute format('grant execute on function private.fattura_collisioni_verifica_finanza(uuid),private.fattura_collisioni_verifica_periodo(uuid,date,date) to %I',proprietario);
   end if;
   execute definizione;
   if ingresso.tipo in ('ce','sp','dettaglio') then execute format('alter function %s stable',ramo.funzione);end if;
  end loop;
 end loop;

 -- Gli helper SP e versamenti esistenti sono owner-only. Il ramo normale
 -- usa la medesima liquidazione già autorizzata, senza riaprire il dispatcher.
 for ingresso in select * from (values
  ('private.cg_crediti_clienti_al(uuid,date)'::regprocedure,'public.v_cg_fatture_emesse','private.cg_fatture_emesse_fonti',false),
  ('private.cg_posizione_iva_al(uuid,date)'::regprocedure,'public.fatture_vendite_iva','private.cg_fatture_vendite_iva_fonti',true),
  ('private.cg_iva_periodi(uuid,integer)'::regprocedure,'public.fatture_vendite_iva','private.cg_fatture_vendite_iva_fonti',true)
 ) x(firma,fonte,fonte_privata,iva) loop
  select pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),p.prosecdef and p.provolatile='s'
   into strict definizione,proprietario,definer from pg_proc p where p.oid=ingresso.firma;
  if not definer or proprietario in ('public','anon','authenticated','service_role')
   or has_function_privilege('authenticated',ingresso.firma,'EXECUTE')
   or has_function_privilege('anon',ingresso.firma,'EXECUTE')
   or has_function_privilege('service_role',ingresso.firma,'EXECUTE')
   or length(definizione)-length(replace(definizione,ingresso.fonte,''))<>length(ingresso.fonte) then
   raise exception 'Helper finanziario privato inatteso: %',ingresso.firma;
  end if;
  definizione := replace(definizione,ingresso.fonte,ingresso.fonte_privata);
  if ingresso.iva then
   if length(definizione)-length(replace(definizione,invocazione_iva,''))<>length(invocazione_iva)
    or length(definizione)-length(replace(definizione,inizio_periodi,''))<>length(inizio_periodi)
    or length(definizione)-length(replace(definizione,'exception when others then',''))<>length('exception when others then') then
    raise exception 'Helper periodi IVA inatteso: %',ingresso.firma;
   end if;
   definizione := replace(definizione,invocazione_iva,liquidazione_interna);
   definizione := replace(definizione,inizio_periodi,E'  perform private.fattura_collisioni_verifica_finanza(p_company);\n'||inizio_periodi);
   definizione := replace(definizione,'exception when others then',E'exception when others then\n  if sqlstate = ''P0001'' and sqlerrm = ''Documenti potenzialmente sovrapposti: riepilogo da verificare'' then raise;end if;');
   execute format('grant execute on function private.fattura_collisioni_verifica_finanza(uuid) to %I',proprietario);
  end if;
  execute format('grant select on %s to %I',ingresso.fonte_privata,proprietario);
  execute definizione;
 end loop;
end$$;


-- Modifica le implementazioni effettive conservando dispatcher, ACL e RLS.
-- La stessa serratura viene usata dai trigger di entrambe le sorgenti.
do $$
declare ramo record; definizione text; vista text; percorso text:=current_setting('search_path');
 ancora text := 'PERFORM 1 FROM public.iva_sezionali WHERE id=s.id FOR UPDATE;';
 fonte text:='public.fatture_vendite_iva f';
 scarto text:=$a$d.sdi_stato='NS'$a$;
 stati text:=$a$f.stato NOT IN ('bozza','annullata','scartata','rifiutata')$a$;
begin
 perform set_config('search_path','',true);
 vista:=rtrim(pg_get_viewdef('private.cg_fatture_vendite_iva_fonti'::regclass,true),E'; \n\t');
 perform set_config('search_path',percorso,true);
 for ramo in select * from private.fattura_rpc_implementazioni('public.iva_assegna_protocollo(uuid,uuid,date,integer)'::regprocedure) loop
  definizione:=pg_get_functiondef(ramo.funzione);
  if length(definizione)-length(replace(definizione,ancora,''))<>length(ancora) then
   raise exception 'Implementazione protocolli inattesa: migrazione da verificare' using errcode='55000';
  end if;
  if length(definizione)-length(replace(definizione,fonte,''))<>length(fonte)
   or length(definizione)-length(replace(definizione,scarto,''))<>length(scarto)
   or length(definizione)-length(replace(definizione,stati,''))<>length(stati) then
   raise exception 'Eleggibilità protocolli inattesa: migrazione da verificare' using errcode='55000';
  end if;
  definizione:=replace(definizione,fonte,'('||vista||') f');
  definizione:=replace(definizione,scarto,$a$upper(btrim(coalesce(d.sdi_stato,'')))='NS'$a$);
  definizione:=replace(definizione,stati,$a$f.stato NOT IN ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','scartata','rifiutata','in_invio','errore')$a$);
  execute replace(definizione,ancora,ancora||E'\n  IF s.lato=''vendite'' THEN PERFORM private.fattura_protocollo_fonte_univoca(s.company_id,p_documento); END IF;');
 end loop;
end$$;


-- Registro e controllo annuale leggono sotto la RLS. Anche una normale
-- policy restrittiva, non solo le regole commerciali, può occultare una
-- fonte e trasformare un totale aziendale in un totale parziale.
create function fatture_verifica_accesso.conta_fonti_registro(
 p_company uuid,p_dal date,p_al date,p_controllo boolean
) returns bigint[] language sql stable security invoker set search_path=''
begin atomic
 select array[
  (select count(*) from public.invoices i where i.company_id=p_company
   and i.deleted_at is null and i.issue_date between p_dal and p_al),
  (select count(*) from public.invoice_lines l join public.invoices i on i.id=l.invoice_id
   where i.company_id=p_company and i.deleted_at is null and i.issue_date between p_dal and p_al),
  (select count(*) from public.documenti_fiscali d where d.company_id=p_company
   and d.deleted_at is null and d.data_emissione between p_dal and p_al),
  (select count(*) from public.fatture_ricevute f where f.company_id=p_company
   and f.stato<>'rifiutata' and (not p_controllo or f.data_fattura between p_dal and p_al)),
  (select count(*) from public.iva_protocolli p where p.company_id=p_company and p.annullato_il is null),
  (select count(*) from public.iva_sezionali s where s.company_id=p_company),
  (select count(*) from public.iva_codici c where c.company_id=p_company)
 ];
end;
create function fatture_verifica_accesso.confronta_fonti_registro(
 p_company uuid,p_dal date,p_al date,p_controllo boolean,p_visibili bigint[]
) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(current_setting('role',true),'')<>'authenticated'
  or p_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
  or not ((public.get_my_company_id()=p_company and public.user_can_access_company(p_company) is true
     and public.puo_gestire_documento_fiscale(p_company,'fattura') is true)
    or public.user_can_read_accountant_company(p_company) is true) then
  raise exception 'Accesso negato' using errcode='42501';
 end if;
 if p_dal is null or p_al is null or p_al<p_dal or p_controllo is null then
  raise exception 'Periodo non valido' using errcode='22023';
 end if;
 if exists(select from unnest(array['public.invoices'::regclass,'public.invoice_lines'::regclass,
  'public.documenti_fiscali'::regclass,'public.fatture_ricevute'::regclass,
  'public.iva_protocolli'::regclass,'public.iva_sezionali'::regclass,'public.iva_codici'::regclass]) f(relazione)
  where pg_catalog.row_security_active(f.relazione)) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
 if p_visibili is distinct from fatture_verifica_accesso.conta_fonti_registro(p_company,p_dal,p_al,p_controllo) then
  raise exception 'Dati fiscali non disponibili con i permessi correnti' using errcode='42501';
 end if;
end$$;
revoke all on function fatture_verifica_accesso.conta_fonti_registro(uuid,date,date,boolean),
 fatture_verifica_accesso.confronta_fonti_registro(uuid,date,date,boolean,bigint[]) from public,anon,authenticated,service_role;
grant execute on function fatture_verifica_accesso.conta_fonti_registro(uuid,date,date,boolean),
 fatture_verifica_accesso.confronta_fonti_registro(uuid,date,date,boolean,bigint[]) to authenticated;
create function private.fattura_registro_verifica_completezza(p_company uuid,p_dal date,p_al date,p_controllo boolean)
returns void language sql stable security invoker set search_path=''
begin atomic
 select fatture_verifica_accesso.confronta_fonti_registro(p_company,p_dal,p_al,p_controllo,
        fatture_verifica_accesso.conta_fonti_registro(p_company,p_dal,p_al,p_controllo));
end;
revoke all on function private.fattura_registro_verifica_completezza(uuid,date,date,boolean) from public,anon,authenticated,service_role;
grant execute on function private.fattura_registro_verifica_completezza(uuid,date,date,boolean) to authenticated;

-- Le viste pubbliche sono ingressi anche via REST. Mantengono le proiezioni
-- e la RLS originali, con entrambe le fonti e una verifica sulle righe lette.
create view private.fattura_collisioni_pendenti as
 select s.* from private.fattura_collisioni_segnalazioni s
 join private.fattura_collisioni_candidati a on (a.archivio,a.id)=(s.archivio_a,s.id_a)
 join private.fattura_collisioni_candidati b on (b.archivio,b.id)=(s.archivio_b,s.id_b)
 where not exists(select 1 from private.fattura_collisioni_decisioni d
  where d.company_id=s.company_id and (d.archivio_a,d.id_a,d.archivio_b,d.id_b)=(s.archivio_a,s.id_a,s.archivio_b,s.id_b)
  and (d.versione_a,d.versione_b)=(a.revisione,b.revisione) and d.decisione='distinti');
revoke all on private.fattura_collisioni_pendenti from public,anon,authenticated,service_role;

create function fatture_verifica_accesso.collisione_riga(p_company uuid,p_archivio text,p_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if exists(select from private.fattura_collisioni_pendenti s
  where s.company_id=p_company and (s.archivio_a,s.id_a)=(p_archivio,p_id)
  union all
  select from private.fattura_collisioni_pendenti s
  where s.company_id=p_company and (s.archivio_b,s.id_b)=(p_archivio,p_id)
 ) then
  raise exception 'Documenti potenzialmente sovrapposti: riepilogo da verificare' using errcode='P0001';
 end if;
 return true;
end$$;
revoke all on function fatture_verifica_accesso.collisione_riga(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function fatture_verifica_accesso.collisione_riga(uuid,text,uuid) to authenticated,service_role;

-- Il bridge può essere chiamato anche via SQL. Il controllo INVOKER sulla
-- riga impedisce di usare UUID arbitrari per sondare fatture nascoste.
create function private.fattura_collisioni_riga_leggibile(p_company uuid,p_archivio text,p_id uuid)
returns boolean language sql stable security invoker set search_path=''
begin atomic
 select case
  when p_archivio='invoices' and exists(select from public.invoices i where (i.company_id,i.id)=(p_company,p_id))
   then fatture_verifica_accesso.collisione_riga(p_company,p_archivio,p_id)
  when p_archivio='documenti_fiscali' and exists(select from public.documenti_fiscali d where (d.company_id,d.id)=(p_company,p_id))
   then fatture_verifica_accesso.collisione_riga(p_company,p_archivio,p_id)
  else true end;
end;
revoke all on function private.fattura_collisioni_riga_leggibile(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function private.fattura_collisioni_riga_leggibile(uuid,text,uuid) to authenticated,service_role;

do $$
declare
 voce record;
 ddl text;
 percorso text := current_setting('search_path');
begin
 for voce in select * from (values
  ('public.fatture_vendite_iva'::regclass,'private.cg_fatture_vendite_iva_fonti'::regclass,
    $q$case origine when 'nativa' then 'documenti_fiscali' when 'importata' then 'invoices' end$q$),
  ('public.v_cg_fatture_emesse'::regclass,'private.cg_fatture_emesse_fonti'::regclass,'origine')
 ) x(vista,fonte,archivio) loop
  perform set_config('search_path','',true);
  ddl:=rtrim(pg_get_viewdef(voce.fonte,true),E'; \n\t');
  execute format('create or replace view %s with (security_invoker=true,security_barrier=true) as
   select f.* from (%s) f where private.fattura_collisioni_riga_leggibile(f.company_id,%s,f.id)',voce.vista,ddl,voce.archivio);
  perform set_config('search_path',percorso,true);
 end loop;
end$$;

-- Il batch contabile usa UUID senza archivio nelle scritture storiche. Una
-- doppia identità attiva richiede riconciliazione anche dopo una decisione Distinti.
create function private.fattura_collisioni_prepara_contabilita(p_company uuid,p_anno integer,p_anteprima boolean,p_generazione boolean)
returns void language plpgsql security definer set search_path='' as $$
declare dal date; al date;
begin
 if p_company is null or not (
    coalesce(auth.role(),'')='service_role' and coalesce(current_setting('role',true),'')='service_role'
    or auth.uid() is not null and case when p_anteprima then public.contabilita_puo_leggere(p_company) is true
     else public.contabilita_puo_scrivere(p_company) is true end
 ) then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_anno is null or p_anno not between 2000 and 2100 then
  raise exception 'Esercizio non valido' using errcode='22023';
 end if;
 if not p_anteprima then
  -- Dopo l'attesa occorre lo snapshot aggiornato di READ COMMITTED.
  if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Per generare le scritture avvia una nuova transazione' using errcode='25001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fattura-contabilita:'||p_company,0));
  if auth.uid() is not null and public.contabilita_puo_scrivere(p_company) is not true
     and not (coalesce(auth.role(),'')='service_role' and coalesce(current_setting('role',true),'')='service_role') then
   raise exception 'Accesso negato' using errcode='42501';
  end if;
 end if;
 if p_generazione then
  dal:=make_date(p_anno,1,1);al:=make_date(p_anno,12,31);
  perform private.fattura_collisioni_verifica_periodo(p_company,dal,al);
  if exists(select from private.fattura_collisioni_segnalazioni s where s.company_id=p_company
   and s.archivio_a<>s.archivio_b and s.id_a=s.id_b
   and (exists(select from public.invoices i where (i.company_id,i.id)=(p_company,s.id_a) and i.issue_date between dal and al)
    or exists(select from public.documenti_fiscali d where (d.company_id,d.id)=(p_company,s.id_a) and d.data_emissione between dal and al))) then
   raise exception 'Identità della fattura da riconciliare prima di generare le scritture' using errcode='P0001';
  end if;
 else
  perform private.fattura_collisioni_verifica_finanza(p_company);
 end if;
end$$;
revoke all on function private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean) to authenticated,service_role;

-- La guardia resta fuori dai blocchi che raccolgono gli errori delle singole
-- registrazioni. L'attesa delle scritture conserva il dispatch e le ACL.
do $$
declare
 voce record;
 ramo record;
 ddl text;
 lettura_sorgenti text := 'SELECT * INTO r FROM public.fatture_vendite_iva WHERE id = e.id AND company_id = p_company;';
 lettura_emessa text := $q$SELECT * INTO r FROM public.fatture_vendite_iva
  WHERE id=e.id AND company_id=p_company AND deleted_at IS NULL AND data_emissione=e.data
    AND tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
    AND coalesce(stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata');$q$;
begin
 for voce in select * from (values
  ('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure,
   '  SELECT coalesce(jsonb_object_agg(chiave, id)',
   '  PERFORM private.fattura_collisioni_prepara_contabilita(p_company,p_anno,false,true);',true),
  ('public.contabilita_rimanenze(uuid,integer,boolean,numeric,numeric)'::regprocedure,
   '  -- Proposte: lavori in corso',
   '  PERFORM private.fattura_collisioni_prepara_contabilita(p_company,p_anno,p_anteprima,false);',false)
 ) x(firma,ancora,guardia,generazione) loop
  for ramo in select * from private.fattura_rpc_implementazioni(voce.firma) loop
   ddl:=pg_get_functiondef(ramo.funzione);
   if length(ddl)-length(replace(ddl,voce.ancora,''))<>length(voce.ancora)
    or position('USING ERRCODE = ''42501''' in ddl) not between 1 and position(voce.ancora in ddl)-1 then
    raise exception 'Definizione scrittura contabile inattesa: %',ramo.funzione using errcode='55000';
   end if;
   if voce.generazione then
    if length(ddl)-length(replace(ddl,lettura_sorgenti,''))<>length(lettura_sorgenti)
     or position('SELECT ''emessa'', v.id, v.data_emissione, 1 FROM public.fatture_vendite_iva v' in ddl)=0 then
     raise exception 'Fonte per scritture contabili inattesa: %',ramo.funzione using errcode='55000';
    end if;
    ddl:=replace(ddl,lettura_sorgenti,lettura_emessa);
   end if;
   execute replace(ddl,voce.ancora,voce.guardia||E'\n'||voce.ancora);
  end loop;
 end loop;
end$$;

-- Gli aggregati storici verificano l'ambito anche quando la RLS restituisce
-- zero righe. Le viste protette continuano a rispettare le policy del ramo.
do $$
declare
 voce record;
 ramo record;
 ddl text;
 guardia text;
 periodo text;
 autorizzazione text := 'perform public._cg_assert_lettura(p_company_id);';
begin
 for voce in select * from (values
  ('public.cg_ricavi_provenienza(uuid,integer,integer,integer)'::regprocedure,
   '  select count(*), coalesce(sum(importo_imponibile), 0)', 'mese'),
  ('public.cg_get_bep(uuid,integer)'::regprocedure,
   '  SELECT COALESCE(sum(importo_imponibile), 0) INTO v_ricavi', 'anno'),
  ('public.cg_get_ce_mensile(uuid,integer)'::regprocedure,
   '  SELECT (public.cg_get_bep(', 'anno'),
  ('public.cg_get_indici_avanzati(uuid,integer)'::regprocedure,
   '  -- Anno in corso: fino al mese corrente, come lo Stato patrimoniale.', 'anno'),
  ('public.cg_get_health_check(uuid,integer)'::regprocedure,
   '  v_mesi_attesi := CASE', 'anno'),
  ('public.cg_lavori_in_corso(uuid,integer)'::regprocedure,
   '  select count(*), coalesce(sum(maturato), 0)', null)
 ) x(firma,ancora,ambito) loop
  for ramo in select * from private.fattura_rpc_implementazioni(voce.firma) loop
   ddl:=pg_get_functiondef(ramo.funzione);
   if length(ddl)-length(replace(ddl,voce.ancora,''))<>length(voce.ancora)
    or position(autorizzazione in lower(ddl)) not between 1 and position(voce.ancora in ddl)-1
    or position('v_company_id is distinct from public.get_my_company_id()' in lower(ddl)) not between 1 and position(voce.ancora in ddl)-1 then
    raise exception 'Definizione lettura finanziaria inattesa: %',ramo.funzione using errcode='55000';
   end if;
   guardia:=case when ramo.ristretta then $q$perform private.fattura_collisioni_verifica_lettura(v_company_id,'ce'%s);$q$
    when voce.ambito is null then 'perform private.fattura_collisioni_verifica_finanza(v_company_id);'
    else 'perform private.fattura_collisioni_verifica_periodo(v_company_id%s);' end;
   if voce.ambito='mese' then
    periodo:=',make_date(p_anno,p_mese_da,1),(make_date(p_anno,p_mese_a,1)+interval ''1 month - 1 day'')::date';
    guardia:=format('if p_anno between 1 and 9999 and p_mese_da between 1 and 12 and p_mese_a between p_mese_da and 12 then %s end if;',format(guardia,periodo));
   elsif voce.ambito='anno' then
    periodo:=',make_date(p_anno,1,1),make_date(p_anno,12,31)';
    guardia:=format('if p_anno between 1 and 9999 then %s end if;',format(guardia,periodo));
   elsif ramo.ristretta then
    guardia:=format(guardia,'');
   end if;
   execute replace(ddl,voce.ancora,'  '||guardia||E'\n'||voce.ancora);
   execute format('alter function %s stable',ramo.funzione);
  end loop;
 end loop;
end$$;

-- I prospetti per commessa e per commessa generale selezionano direttamente
-- le fonti. Applicano la stessa verifica sulle righe del proprio ambito.
do $$
declare
 voce record;
 ddl text;
 aggiornato text;
 vecchio_iva text := $q$     and not exists (select 1 from public.documenti_fiscali df where df.company_id = o.company_id
                      and (df.numero = i.invoice_number OR (df.id=i.id AND df.data_emissione=i.issue_date
 AND round(df.totale_documento,2)=round(i.total,2) AND round(df.imponibile_totale,2)=round(i.subtotal,2))) and df.deleted_at is null)$q$;
 vecchio_generale text := '     and not exists (select 1 from app a where a.order_id = i.order_id and a.giorno = i.issue_date and abs(a.totale - coalesce(i.total, 0)) < 0.01)';
 vecchio_piano text := $q$       and not exists (select 1 from public.invoices i4
                        where i4.order_id = d.ordine_id and i4.deleted_at is null
                          and i4.issue_date = d.data_emissione
                          and abs(coalesce(i4.total, 0) - coalesce(d.totale_documento, 0)) < 0.01
                          and i4.document_type in ('invoice', 'fattura', 'fattura_accompagnatoria', 'parcella')
                          and i4.status not in ('cancelled', 'canceled', 'annullata', 'credited'))$q$;
 nativa text := $q$and upper(btrim(coalesce(d.sdi_stato,'')))<>'NS'
       and fatture_verifica_accesso.collisione_riga(d.company_id,'documenti_fiscali',d.id)$q$;
 importata text := $q$and fatture_verifica_accesso.collisione_riga(i.company_id,'invoices',i.id)$q$;
begin
 for voce in select * from (values
  ('public.generale_fatture_nette(uuid,uuid[])'::regprocedure,vecchio_generale,$q$coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')$q$,importata),
  ('public.generale_fatture_righe(uuid,uuid[])'::regprocedure,vecchio_generale,$q$coalesce(d.stato, '') not in ('bozza', 'annullata', 'rifiutata')$q$,importata),
  ('public.generale_piano_righe_reali(uuid,boolean,boolean)'::regprocedure,vecchio_piano,$q$i.status not in ('cancelled', 'canceled', 'annullata', 'credited')$q$,nativa)
 ) x(firma,filtro,ancora,guardia) loop
  ddl:=pg_get_functiondef(voce.firma);
  if length(ddl)-length(replace(ddl,voce.filtro,''))<>length(voce.filtro)
   or length(ddl)-length(replace(ddl,voce.ancora,''))<>length(voce.ancora)
   or has_function_privilege('authenticated',voce.firma,'execute') or has_function_privilege('anon',voce.firma,'execute') then
   raise exception 'Definizione lettura commessa generale inattesa: %',voce.firma using errcode='55000';
  end if;
  aggiornato:=case when voce.filtro=vecchio_piano then importata else nativa end;
  execute replace(replace(ddl,voce.ancora,voce.ancora||E'\n       '||aggiornato),voce.filtro,'       '||voce.guardia);
 end loop;
 ddl:=pg_get_functiondef('public.commessa_iva(uuid)'::regprocedure);
 if length(ddl)-length(replace(ddl,vecchio_iva,''))<>length(vecchio_iva)
  or length(ddl)-length(replace(ddl,$q$and df.stato not in ('bozza', 'annullata')$q$,''))<>length($q$and df.stato not in ('bozza', 'annullata')$q$) then
  raise exception 'Definizione IVA commessa inattesa' using errcode='55000';
 end if;
 execute replace(replace(ddl,vecchio_iva,$q$     and i.company_id=o.company_id
     and private.fattura_collisioni_riga_leggibile(i.company_id,'invoices',i.id)$q$),
  $q$and df.stato not in ('bozza', 'annullata')$q$, $q$and df.stato not in ('bozza', 'annullata')
     and upper(btrim(coalesce(df.sdi_stato,'')))<>'NS'
     and private.fattura_collisioni_riga_leggibile(df.company_id,'documenti_fiscali',df.id)$q$);
end$$;

-- Lo scadenzario, i totali per commessa e la tesoreria riusano questa
-- proiezione delle quote. Le verifiche avvengono sulle fonti già autorizzate.
do $$
declare
 ddl text := pg_get_functiondef('private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)'::regprocedure);
 nativa text := E'  ), links_base as (';
 filtro_nativa text := $q$  ), native_verificate as materialized (
    select d.* from native d
    where fatture_verifica_accesso.collisione_riga(d.company_id,'documenti_fiscali',d.id)
  ), links_base as ($q$;
 importata text := 'from importate_visibili i';
begin
 if length(ddl)-length(replace(ddl,nativa,''))<>length(nativa)
  or length(ddl)-length(replace(ddl,importata,''))<>length(importata) then
  raise exception 'Definizione proiezione credito per commessa inattesa' using errcode='55000';
 end if;
 ddl:=replace(ddl,'from native d','from native_verificate d');
 execute replace(replace(ddl,nativa,filtro_nativa),importata,importata||E'\n      where fatture_verifica_accesso.collisione_riga(i.company_id,''invoices'',i.id)');
end$$;

commit;
