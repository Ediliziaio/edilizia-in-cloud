-- La lettura a blocchi dei costi da pagare risponde come il quadro di una commessa sola, voce per voce.
-- Solo dati inventati e rollback. Due aziende uguali: la prima ha i criteri commerciali (chi non è amministratore passa
-- dal ramo con le regole di accesso attive), la seconda no (ramo normale).
begin;
set local statement_timeout='120s';
set local jit=off; -- come in produzione
set local session_replication_role=replica;
create function pg_temp.k(p text) returns uuid language sql immutable as $$select md5('insieme:'||p)::uuid$$;
create function pg_temp.az(k int) returns uuid language sql immutable as $$select ('d3250000-0000-4000-a000-00000000000'||k)::uuid$$;
create function pg_temp.ut(k int) returns uuid language sql immutable as $$select ('83250000-0000-4000-a000-00000000000'||k)::uuid$$;

insert into public.companies(id,name,email,status,payment_method,billing_mode)
select pg_temp.az(k),'Collaudo insieme '||k,'insieme-'||k||'@example.invalid','active','comped','native' from generate_series(1,2) k;
insert into auth.users(id,email) select pg_temp.ut(i),'insieme-u'||i||'@example.invalid' from generate_series(1,6) i;
-- 1 e 4 amministratori; 2 e 5 solo commesse e costi; 3 senza costi; 6 tutto ciò che il quadro legge.
insert into public.profiles(id,company_id,first_name,last_name,email)
select pg_temp.ut(i),pg_temp.az(case when i in (4,5) then 2 else 1 end),'Utente','Sintetico','insieme-u'||i||'@example.invalid' from generate_series(1,6) i;
insert into public.user_roles(user_id,role)
select pg_temp.ut(i),(case when i in (1,4) then 'company_admin' else 'company_staff' end)::public.app_role from generate_series(1,6) i;
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_view_costs,can_view_order_amounts,
  can_view_prima_nota,can_view_mezzi,can_view_subappaltatori,can_view_subappaltatori_amministrazione,can_view_billing,can_manage_purchasing,can_view_settings_suppliers)
select pg_temp.ut(i),pg_temp.az(case when i=5 then 2 else 1 end),true,true,i<>3,false,i=6,i=6,i=6,i=6,i=6,i=6,i=6 from unnest(array[2,3,5,6]) i;
insert into public.marketing_pipelines(id,company_id,name) values(pg_temp.k('pipeline'),pg_temp.az(1),'Pipeline riservata');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values(pg_temp.az(1),'pipeline',pg_temp.k('pipeline'),'admin');

-- Sessanta commesse per azienda; la settima della prima azienda è nella pipeline riservata.
insert into public.orders(id,company_id,description,total_amount,vat_rate,commercial_pipeline_id)
select pg_temp.k(k||':o:'||i),pg_temp.az(k),'Commessa '||i,1000,case i%4 when 0 then 10 when 1 then 22 when 2 then null else 4 end,
  case when k=1 and i=7 then pg_temp.k('pipeline') end
from generate_series(1,2) k,generate_series(1,60) i;
insert into public.suppliers(id,company_id,name,tipo)
select pg_temp.k(k||':f:'||i),pg_temp.az(k),'Fornitore '||i,(array['materiali','subappalto','professionisti','noli_servizi','mezzi',null])[i] from generate_series(1,2) k,generate_series(1,6) i;

-- Costi: diretti, pagati a mano, annullati, ripartiti su due o tre commesse, con percentuali scritte male o senza la commessa stessa.
insert into public.company_costs(id,company_id,order_id,name,category,amount,vat_rate,due_date,is_paid,paid_date,supplier_id,senza_fattura,allegato_path,annullato_il,allocations)
select pg_temp.k(k||':c:'||n),pg_temp.az(k),case when n%5=0 then null else pg_temp.k(k||':o:'||(1+n%60)) end,'Costo '||n,
  (array['materiali','subappalti','progettazione','noleggio gru','varie'])[1+n%5],10+n*1.37,(array[0,10,22,null])[1+n%4],current_date-300+n*3,
  n%6=0,case when n%6=0 then date '2026-02-01'+n end,case when n%7=0 then null else pg_temp.k(k||':f:'||(1+n%6)) end,n%9=0,case when n%8=0 then 'ricevute/'||n end,
  case when n%23=0 then now() end,
  case when n%5=0 then jsonb_build_array(jsonb_build_object('order_id',pg_temp.k(k||':o:'||(1+n%60))::text,'pct',case when n%35=0 then 'metà' else '33.5' end),
                                         jsonb_build_object('order_id',pg_temp.k(k||':o:'||(1+(n+7)%60))::text,'pct',40),
                                         jsonb_build_object('order_id',pg_temp.k(k||':o:'||(1+(n+7)%60))::text,'pct',5.25))
       when n%11=0 then jsonb_build_array(jsonb_build_object('order_id',pg_temp.k(k||':o:'||(1+(n+3)%60))::text,'pct',100))
       when n%13=0 then '[]'::jsonb when n%17=0 then '{}'::jsonb end
from generate_series(1,2) k,generate_series(1,300) n;

-- Fatture (anche note di credito e annullate), storni, rate, scadenze e pagamenti: diretti, dalla scadenza e da tutte e due le strade.
insert into public.fatture_ricevute(id,company_id,company_cost_id,cedente_ragione_sociale,numero_fattura,data_fattura,tipo_documento,totale_documento,imponibile_totale,stato)
select pg_temp.k(k||':fr:'||n||':'||j),pg_temp.az(k),pg_temp.k(k||':c:'||n),'Cedente',n||'/'||j,date '2026-01-01'+n+j,
  case when j=2 then 'TD04' else 'TD01' end,case when j=2 then 3.11 else 12+n*1.5 end,case when j=2 then 2.55 else 10+n end,case when n%10=0 then 'rifiutata' else 'non_letta' end
from generate_series(1,2) k,generate_series(3,300,3) n,generate_series(1,2) j where j=1 or n%2=0;
insert into public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,tipo_documento,totale_documento,imponibile_totale)
select pg_temp.k(k||':nota'),pg_temp.az(k),'Cedente','NC1',date '2026-03-01','TD04',50,41 from generate_series(1,2) k;
insert into public.note_credito_storni(id,company_id,nota_id,fattura_id,company_cost_id,importo)
select pg_temp.k(k||':st:'||n),pg_temp.az(k),pg_temp.k(k||':nota'),pg_temp.k(k||':fr:'||n||':1'),pg_temp.k(k||':c:'||n),1.25 from generate_series(1,2) k,generate_series(3,60,9) n;
insert into public.rate_fornitori(id,company_id,company_cost_id,numero,origine,scadenza,stato,importo)
select pg_temp.k(k||':rf:'||n||':'||j),pg_temp.az(k),pg_temp.k(k||':c:'||n),j,'costo',current_date-20+n*j,case when j=1 then 'pagata' else 'da_pagare' end,5
from generate_series(1,2) k,generate_series(4,300,4) n,generate_series(1,3) j;
insert into public.scadenze(id,company_id,cost_id,description,amount,due_date,tipo,status)
select pg_temp.k(k||':s:'||n||':'||j),pg_temp.az(k),pg_temp.k(k||':c:'||n),'Scadenza',5,current_date+20+n*j,'pagamento_fornitore',(array['da_pagare','parziale','pagata'])[1+(n+j)%3]
from generate_series(1,2) k,generate_series(2,300,3) n,generate_series(1,2) j;
insert into public.prima_nota_entries(id,company_id,cost_id,scadenza_id,description,amount,direction,entry_date)
select pg_temp.k(k||':pn:'||n||':'||j),pg_temp.az(k),case when j<>2 then pg_temp.k(k||':c:'||n) end,case when j<>1 then pg_temp.k(k||':s:'||n||':1') end,'Movimento',
  case when n%14=0 then 5000 else (array[4.5,3,1.25])[j] end,case when j=3 then 'entrata' else 'uscita' end,date '2026-05-01'
from generate_series(1,2) k,generate_series(2,300,6) n,generate_series(1,3) j;

-- Ordini d'acquisto: con costo, con fattura, in bozza, senza niente dietro.
insert into public.purchase_orders(id,company_id,supplier_id,order_id,oda_number,status,subtotal,total,expected_delivery_date)
select pg_temp.k(k||':po:'||i),pg_temp.az(k),pg_temp.k(k||':f:'||(1+i%6)),pg_temp.k(k||':o:'||i),'ODA-'||k||'-'||i,(array['inviato','bozza','confermato','annullato'])[1+i%4],100+i,
  case when i%3=0 then 0 else 122+i end,date '2026-06-01'+i from generate_series(1,2) k,generate_series(1,60) i where i%2=0 or i%5=0;
update public.company_costs c set purchase_order_id=pg_temp.k(k||':po:'||(10*k2)) from generate_series(1,2) k,generate_series(1,3) k2 where c.id=pg_temp.k(k||':c:'||(10*k2-1));
update public.fatture_ricevute f set purchase_order_id=pg_temp.k(k||':po:20') from generate_series(1,2) k where f.id=pg_temp.k(k||':fr:9:1');

-- Subappalti: contratti con e senza SAL, ditte assegnate alla stessa impresa, incarichi già coperti dal contratto.
insert into public.external_teams(id,company_id,name,vat_rate,subappaltatore_id)
select pg_temp.k(k||':et:'||i),pg_temp.az(k),'Ditta '||i,(array[22,null,0,10])[i],case when i<4 then pg_temp.k(k||':campo:'||i) end from generate_series(1,2) k,generate_series(1,4) i;
insert into public.subappaltatori_sicurezza(id,company_id,order_id,ragione_sociale,campo_subappaltatore_id)
select pg_temp.k(k||':ss:'||i),pg_temp.az(k),pg_temp.k(k||':o:'||i),'Impresa '||i,pg_temp.k(k||':campo:'||(1+i%4)) from generate_series(1,2) k,generate_series(1,40) i;
insert into public.contratti_subappalto(id,company_id,order_id,subappaltatore_id,descrizione_lavori,numero_contratto,importo_contrattuale,oneri_sicurezza,stato)
select pg_temp.k(k||':ks:'||i),pg_temp.az(k),pg_temp.k(k||':o:'||i),pg_temp.k(k||':ss:'||i),'Lavori '||i,case when i%5<>0 then 'C'||i end,case when i%8=0 then 200 else 5000 end,case when i%2=0 then 50 else 0 end,
  case when i%9=0 then 'bozza' else 'attivo' end from generate_series(1,2) k,generate_series(1,40) i;
insert into public.sal_subappaltatori(id,company_id,order_id,contratto_id,subappaltatore_id,numero_sal,stato,importo_lordo,ritenuta_pct,pagato_registrato,data_emissione)
select pg_temp.k(k||':sal:'||i||':'||j),pg_temp.az(k),pg_temp.k(k||':o:'||i),pg_temp.k(k||':ks:'||i),pg_temp.k(k||':ss:'||i),j,(array['verificato','pagato','ricevuto'])[1+(i/3+j)%3],
  100,case when i%2=0 then 0 else 5 end,case when i%4=0 then 30 end,date '2026-04-01'+i*j from generate_series(1,2) k,generate_series(1,40,3) i,generate_series(1,2) j;
insert into public.order_external_teams(id,order_id,external_team_id,total_cost,vat_rate,is_paid,paid_date,payment_date,notes,ce_contratto_id)
select pg_temp.k(k||':oet:'||i),pg_temp.k(k||':o:'||i),pg_temp.k(k||':et:'||(1+i%4)),case when i%10=9 then 0 else 100+i end,case when i%3=0 then 22 else 0 end,i%5=0,case when i%5=0 then date '2026-05-05' end,
  current_date-290+i*8,case when i%2=0 then 'Posa '||i end,case when i%6=1 then pg_temp.k(k||':ks:'||i) end from generate_series(1,2) k,generate_series(1,60) i where i%4<>0;
-- La stessa posa registrata come SAL e come costo della squadra: il quadro la conta una volta sola.
insert into public.company_costs(id,company_id,order_id,name,amount,vat_rate,due_date,is_paid,order_external_team_id)
select pg_temp.k(k||':cc:'||i),pg_temp.az(k),pg_temp.k(k||':o:'||i),'Posa coperta '||i,(select sum(importo_netto) from public.sal_subappaltatori where contratto_id=pg_temp.k(k||':ks:'||i) and stato in ('verificato','pagato')),0,date '2026-07-01',false,pg_temp.k(k||':oet:'||i)
from generate_series(1,2) k,unnest(array[7,13,19,25,31,37]) i;
insert into public.fatture_ricevute(id,company_id,company_cost_id,cedente_ragione_sociale,numero_fattura,data_fattura,tipo_documento,totale_documento,imponibile_totale)
select pg_temp.k('frc:'||c.id),c.company_id,c.id,'Impresa','P1',date '2026-07-01','TD01',c.amount,c.amount from public.company_costs c where c.name like 'Posa coperta %' and c.company_id in (pg_temp.az(1),pg_temp.az(2));
-- La fattura del SAL: quel costo è già nel contratto e non si conta di nuovo.
update public.fatture_ricevute f set contratto_subappalto_id=pg_temp.k(k||':ks:16'),sal_subappaltatore_id=pg_temp.k(k||':sal:16:1') from generate_series(1,2) k where f.id=pg_temp.k(k||':fr:15:1');

insert into public.mezzi(id,company_id,nome,rata_mensile) select pg_temp.k(k||':m:'||i),pg_temp.az(k),'Mezzo '||i,300*i from generate_series(1,2) k,generate_series(1,3) i;
insert into public.mezzi_assegnazioni(id,company_id,mezzo_id,order_id,dal,al)
select pg_temp.k(k||':ma:'||i),pg_temp.az(k),pg_temp.k(k||':m:'||(1+i%3)),pg_temp.k(k||':o:'||(i*3)),timestamptz '2026-01-01 08:00+01'+i*interval '2 days',timestamptz '2026-02-01 18:00+01'+i*interval '3 days' from generate_series(1,2) k,generate_series(1,12) i;
set local session_replication_role=origin;
-- Senza statistiche il database crede vuote le tabelle appena riempite, e il quadro di una commessa sola passa da millisecondi a mezzo minuto.
analyze public.orders;analyze public.company_costs;analyze public.fatture_ricevute;analyze public.note_credito_storni;analyze public.rate_fornitori;analyze public.scadenze;
analyze public.prima_nota_entries;analyze public.purchase_orders;analyze public.suppliers;analyze public.external_teams;analyze public.order_external_teams;
analyze public.subappaltatori_sicurezza;analyze public.contratti_subappalto;analyze public.sal_subappaltatori;analyze public.mezzi;analyze public.mezzi_assegnazioni;

create temp table esiti(utente int,commesse int,voci int,firme text[]);
grant all on esiti to authenticated;
grant execute on function pg_temp.k(text),pg_temp.az(int),pg_temp.ut(int) to authenticated;
-- Coi permessi di chi è collegato: stesse voci con la stessa scrittura dei numeri, stesse altre chiavi. L'ordine fra
-- voci pari nella funzione di una commessa può essere casuale, quindi le voci si confrontano senza guardarlo.
create function pg_temp.confronta(p_utente int,p_az int,p_una_ogni int) returns void language plpgsql as $f$
declare ids uuid[];diverse int;righe int;voci int;firme text[];
begin
 select array_agg(pg_temp.k(p_az||':o:'||i)) into ids from generate_series(1,60,p_una_ogni) i where not(p_az=1 and i=7);
 create temp table a_blocchi as select * from public.commesse_costi_da_pagare(pg_temp.az(p_az),ids);
 create temp table una_per_volta as select x id,private.commessa_uscite_protette(x) quadro from unnest(ids) x;
 select count(*) into diverse from una_per_volta u full join a_blocchi b on b.order_id=u.id
  where (u.quadro-'uscite')::text is distinct from (b.quadro-'uscite')::text
     or (select array_agg(v::text order by v::text) from jsonb_array_elements(u.quadro->'uscite') v)
        is distinct from (select array_agg(v::text order by v::text) from jsonb_array_elements(b.quadro->'uscite') v);
 if diverse<>0 then raise exception 'Utente %: % commesse diverse fra lettura a blocchi e commessa sola',p_utente,diverse;end if;
 select count(distinct b.order_id),count(v),array_agg(distinct (v->>'origine_tipo')||'/'||(v->>'stato')) into righe,voci,firme
   from a_blocchi b left join lateral jsonb_array_elements(b.quadro->'uscite') v on true;
 insert into esiti values(p_utente,righe,voci,firme);
 if righe<>cardinality(ids) then raise exception 'Utente %: % commesse su %',p_utente,righe,cardinality(ids);end if;
 drop table a_blocchi;drop table una_per_volta;
end $f$;
grant execute on function pg_temp.confronta(int,int,int) to authenticated;

do $prova$
declare u int;azienda int;
begin
 foreach u in array array[1,2,4,5,6] loop
  azienda:=case when u in (4,5) then 2 else 1 end;
  perform set_config('request.jwt.claims',json_build_object('sub',pg_temp.ut(u),'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',pg_temp.ut(u)::text,true);
  set local role authenticated;
  if private.commercial_rpc_restricted(pg_temp.az(azienda),'{}'::uuid[]) is distinct from (u in (2,6)) then raise exception 'Utente %: ramo diverso da quello previsto',u;end if;
  -- Con le regole attive il quadro di una commessa sola è lento: tutte le commesse le controlla l'utente 6, l'utente 2 una su due.
  perform pg_temp.confronta(u,azienda,case when u=2 then 2 else 1 end);
  reset role;
 end loop;
end $prova$;

-- I dati di prova devono attraversare tutte le strade del quadro, altrimenti il confronto direbbe sì a niente.
do $copertura$
declare tutte text[];
begin
 select array_agg(distinct f) into tutte from esiti,unnest(firme) f;
 if not tutte @> array['costo/pagato','costo/scaduto','costo/parziale','costo/da_pagare','oda/fattura_da_arrivare','subappalto/da_maturare','subappalto/da_pagare','subappalto/parziale','subappalto/pagato','ditta/pagato','ditta/scaduto','ditta/da_pagare'] then
  raise exception 'Strade del quadro non provate: %',tutte;
 end if;
 if (select voci from esiti where utente=1)<300 or (select voci from esiti where utente=2)<100 or (select voci from esiti where utente=6)<=(select voci from esiti where utente=2) then
  raise exception 'Voci insufficienti: %',(select json_agg(e) from esiti e);
 end if;
end $copertura$;

-- Rifiuti: una commessa riservata, di un'altra azienda, eliminata o inesistente ferma tutto il blocco; chi non ha i costi non entra.
update public.orders set deleted_at=now() where id=pg_temp.k('2:o:60');
do $rifiuti$
declare caso record;
begin
 for caso in select nome,utente,azienda,ammessa,array_remove(array[ammessa,vietata],null) ids from (values
   ('riservata',2,1,pg_temp.k('1:o:1'),pg_temp.k('1:o:7')),
   ('di un''altra azienda',1,1,pg_temp.k('1:o:1'),pg_temp.k('2:o:1')),
   ('di un''altra azienda, ramo normale',5,2,pg_temp.k('2:o:1'),pg_temp.k('1:o:1')),
   ('eliminata',4,2,pg_temp.k('2:o:1'),pg_temp.k('2:o:60')),
   ('inesistente',4,2,pg_temp.k('2:o:1'),pg_temp.k('nessuna')),
   ('senza il permesso dei costi',3,1,null::uuid,pg_temp.k('1:o:1')),
   ('dell''azienda di un altro',5,1,null::uuid,pg_temp.k('1:o:1'))) v(nome,utente,azienda,ammessa,vietata) loop
  perform set_config('request.jwt.claims',json_build_object('sub',pg_temp.ut(caso.utente),'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',pg_temp.ut(caso.utente)::text,true);
  set local role authenticated;
  begin
   perform * from public.commesse_costi_da_pagare(pg_temp.az(caso.azienda),caso.ids);
   raise exception 'Blocco ammesso con una commessa %',caso.nome;
  exception when insufficient_privilege then null;end;
  -- La lettura interna non dà le commesse vietate nemmeno a chi la chiama direttamente.
  if exists(select 1 from private.commesse_uscite_insieme(pg_temp.az(caso.azienda),caso.ids) u where u.order_id is distinct from caso.ammessa) then
   raise exception 'Lettura interna: esposta una commessa %',caso.nome;
  end if;
  reset role;
 end loop;
end $rifiuti$;
do $$begin
 if has_function_privilege('anon','private.commesse_uscite_insieme(uuid,uuid[])','execute') or has_function_privilege('anon','private.commesse_uscite_insieme_protette(uuid,uuid[])','execute')
   or has_function_privilege('anon','private.commesse_costi_metadati(uuid,uuid[])','execute') or has_function_privilege('anon','public.commesse_costi_da_pagare(uuid,uuid[])','execute') then
  raise exception 'Costi da pagare aperti a chi non è collegato';
 end if;
 raise notice 'PASS costi da pagare: blocco uguale alla commessa sola, due rami, rifiuti %',(select json_agg(json_build_object('utente',utente,'commesse',commesse,'voci',voci)) from esiti);
end$$;
rollback;
