-- Importazione deterministica di DDT emessi. Nessun invio, emissione o movimento di magazzino.
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create or replace function public.ddt_righe_fattura(p_righe jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare r jsonb; righe jsonb:='[]'; riepilogo jsonb; q numeric; prezzo numeric; base numeric; netto numeric; imposta numeric; aliquota numeric; sp numeric; sv numeric;
begin
 if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe)>2000 then raise exception 'Righe del documento non valide.' using errcode='22023';end if;
 for r in select value from jsonb_array_elements(p_righe) loop
  q:=coalesce(nullif(r->>'quantita','')::numeric,0);prezzo:=coalesce(nullif(r->>'prezzo_unitario','')::numeric,0);
  aliquota:=coalesce(nullif(r->>'aliquota_iva','')::numeric,0);
  if q<0 or prezzo<0 or aliquota<0 or aliquota>100 or q::text in ('NaN','Infinity','-Infinity') or prezzo::text in ('NaN','Infinity','-Infinity') then raise exception 'Quantità o prezzo non validi.' using errcode='22023';end if;
  sp:=coalesce(nullif(r->>'sconto_percentuale','')::numeric,0);sv:=coalesce(nullif(r->>'sconto_valore','')::numeric,0);
  if aliquota::text in ('NaN','Infinity','-Infinity') or sp::text in ('NaN','Infinity','-Infinity') or sv::text in ('NaN','Infinity','-Infinity') or sp<0 or sp>100 or sv<0 then raise exception 'Sconto o aliquota non validi.' using errcode='22023';end if;
  base:=q*prezzo;
  netto:=round(base-case when sp<>0 then base*sp/100 else sv end,2);
  if netto<0 then raise exception 'Lo sconto supera il valore della riga.' using errcode='22023';end if;
  imposta:=case when nullif(r->>'natura_iva','') is not null then 0 else round(netto*aliquota/100,2) end;
  righe:=righe||jsonb_build_array(r||jsonb_build_object('imponibile',netto,'imposta',imposta,'totale_riga',netto+imposta));
 end loop;
 select coalesce(jsonb_agg(x),'[]') into riepilogo from (
  select jsonb_strip_nulls(jsonb_build_object('aliquota',value->>'aliquota_iva','natura',nullif(value->>'natura_iva',''),'imponibile',sum((value->>'imponibile')::numeric),'imposta',case when nullif(value->>'natura_iva','') is not null then 0 else round(sum((value->>'imponibile')::numeric)*(value->>'aliquota_iva')::numeric/100,2) end,'esigibilita','I')) x
  from jsonb_array_elements(righe) group by value->>'aliquota_iva',value->>'natura_iva'
 ) g;
 return jsonb_build_object('righe',righe,'riepilogo_iva',riepilogo,'subtotale',coalesce((select sum((value->>'imponibile')::numeric) from jsonb_array_elements(righe)),0),
  'imponibile_totale',coalesce((select sum((value->>'imponibile')::numeric) from jsonb_array_elements(righe)),0),
  'iva_totale',coalesce((select sum((value->>'imposta')::numeric) from jsonb_array_elements(riepilogo)),0),
  'totale_documento',coalesce((select sum((value->>'imponibile')::numeric+(value->>'imposta')::numeric) from jsonb_array_elements(riepilogo)),0),
  'totale_da_pagare',coalesce((select sum((value->>'imponibile')::numeric+(value->>'imposta')::numeric) from jsonb_array_elements(riepilogo)),0));
end $$;
revoke all on function public.ddt_righe_fattura(jsonb) from public,anon;
grant execute on function public.ddt_righe_fattura(jsonb) to authenticated,service_role;

create or replace function public.documento_fattura_da_ddt_multipli(p_company_id uuid,p_ddt_ids uuid[],p_opzioni jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare ids uuid[]; d public.documenti_fiscali%rowtype; v_fattura public.documenti_fiscali%rowtype; primo public.documenti_fiscali%rowtype;
 documenti jsonb:='[]'; riferimenti jsonb:='[]'; righe jsonb:='[]'; r jsonb; indice integer:=0; origine integer; linee jsonb;
 cliente text; identita text; fiscale text; fiscale_atteso text; creato jsonb; collegata uuid; collegate uuid[]:='{}'; candidati uuid[];
 righe_ddt jsonb; sconto numeric; residuo numeric; base_ddt numeric; netto_riga numeric; n_riga integer; aggiornati integer;
 v_tipo text:=coalesce(nullif(p_opzioni->>'tipo',''),'fattura_riepilogativa'); pagamento boolean; ordine uuid; ordini uuid[]:='{}'; data_min date;data_max date;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.user_can_access_company(p_company_id) is not true or public.puo_gestire_documento_fiscale(p_company_id,'fattura') is not true or public.utente_sola_lettura(p_company_id) then raise exception 'Non hai il permesso di creare fatture.' using errcode='42501';end if;
 if v_tipo not in ('fattura','fattura_riepilogativa') or jsonb_typeof(p_opzioni) is distinct from 'object' then raise exception 'Tipo di fattura non valido.' using errcode='22023';end if;
 select array_agg(distinct x order by x) into ids from unnest(p_ddt_ids) x where x is not null;
 if coalesce(cardinality(ids),0)=0 or cardinality(ids)>100 or cardinality(ids)<>cardinality(p_ddt_ids) then raise exception 'Seleziona da 1 a 100 DDT distinti.' using errcode='22023';end if;
 -- Stesso ordine di blocco anche per richieste che condividono solo alcuni DDT.
 for d in select * from public.documenti_fiscali where company_id=p_company_id and id=any(ids) order by id for update loop
  if d.tipo<>'ddt' or d.deleted_at is not null or d.stato='annullata' then raise exception 'Uno dei DDT non è disponibile.' using errcode='22023';end if;
  if d.ordine_id is not null and not exists(select 1 from public.orders_visibili o where o.id=d.ordine_id and o.company_id=p_company_id) then raise exception 'Commessa del DDT non accessibile.' using errcode='42501';end if;
  identita:=coalesce(d.anagrafica_id::text,nullif(upper(regexp_replace(coalesce(nullif(d.cliente_snapshot->>'partita_iva',''),d.cliente_snapshot->>'codice_fiscale',''),'\s','','g')),''));
  fiscale:=nullif(upper(regexp_replace(coalesce(nullif(d.cliente_snapshot->>'partita_iva',''),d.cliente_snapshot->>'codice_fiscale',''),'\s','','g')),'');
  if identita is null then raise exception 'Completa il cliente del DDT prima di fatturarlo.' using errcode='22023';end if;
  if cliente is not null and cliente<>identita or fiscale_atteso is not null and fiscale is not null and fiscale<>fiscale_atteso then raise exception 'I DDT selezionati appartengono a clienti o intestatari fiscali diversi.' using errcode='22023';end if;
  cliente:=identita;fiscale_atteso:=coalesce(fiscale_atteso,fiscale);
  if primo.id is null then primo:=d;ordine:=d.ordine_id;end if;
  if d.ordine_id is distinct from ordine then ordine:=null;end if;
  if d.ordine_id is not null then ordini:=array_append(ordini,d.ordine_id);end if;
  if d.ddt_fattura_id is not null then
   select * into v_fattura from public.documenti_fiscali where id=d.ddt_fattura_id and company_id=p_company_id and tipo in ('fattura','fattura_pa','fattura_riepilogativa') and deleted_at is null and stato<>'annullata';
   if found then collegate:=array_append(collegate,v_fattura.id);end if;
  end if;
  -- Recupera anche i collegamenti storici basati soltanto su numero e data.
  select array_agg(id) into candidati from public.documenti_fiscali where company_id=p_company_id and deleted_at is null and stato<>'annullata' and tipo in ('fattura','fattura_pa','fattura_riepilogativa')
   and (documento_correlato_id=d.id or riferimenti_ddt @> jsonb_build_array(jsonb_build_object('numero',d.numero,'data',d.data_emissione)));
  collegate:=collegate||coalesce(candidati,'{}');
  documenti:=documenti||jsonb_build_array(to_jsonb(d));
  data_min:=least(data_min,d.data_emissione);data_max:=greatest(data_max,d.data_emissione);
 end loop;
 if jsonb_array_length(documenti)<>cardinality(ids) then raise exception 'Uno dei DDT non è visibile o appartiene a un’altra azienda.' using errcode='42501';end if;
 if cardinality(collegate)>0 then
  select array_agg(distinct x) into collegate from unnest(collegate) x;
  if cardinality(collegate)<>1 then raise exception 'I DDT sono già collegati a fatture diverse. Apri le fatture esistenti.' using errcode='22023';end if;
  collegata:=collegate[1];
  if exists(select 1 from jsonb_array_elements(documenti) e where not exists(select 1 from public.documenti_fiscali f where f.id=collegata and (f.documento_correlato_id=(e->>'id')::uuid or f.riferimenti_ddt @> jsonb_build_array(jsonb_build_object('numero',e->>'numero','data',e->>'data_emissione'))))) then raise exception 'Una parte dei DDT è già in una fattura. Aprila oppure seleziona solo i DDT liberi.' using errcode='22023';end if;
  return jsonb_build_object('id',collegata,'riutilizzata',true);
 end if;
 if cardinality(ordini)=cardinality(ids) and (select count(distinct x) from unnest(ordini)x)=1 then ordine:=ordini[1];else ordine:=null;end if;
 if v_tipo='fattura_riepilogativa' and to_char(data_min,'YYYY-MM') is distinct from to_char(data_max,'YYYY-MM') then raise exception 'Per la fattura differita seleziona DDT dello stesso mese. Puoi separarli per periodo.' using errcode='22023';end if;
 for d in select (jsonb_populate_record(null::public.documenti_fiscali,value)).* from jsonb_array_elements(documenti) order by value->>'data_emissione',value->>'numero',value->>'id' loop
  if d.stato='bozza' or d.data_emissione is null or nullif(btrim(d.numero),'') is null then raise exception 'Emetti i DDT prima di generare la fattura.' using errcode='22023';end if;
  if d.ddt_fatturato then raise exception 'Un DDT risulta già fatturato: verifica la fattura collegata.' using errcode='22023';end if;
  if lower(btrim(coalesce(d.ddt_causale_trasporto,'')))<>'vendita' then raise exception 'Questa causale non è una vendita. Verifica il DDT prima di fatturarlo.' using errcode='22023';end if;
  -- Ripartizione dello sconto commerciale in centesimi sulle righe, conservando il totale.
  righe_ddt:=public.ddt_righe_fattura(d.righe)->'righe';
  base_ddt:=(public.ddt_righe_fattura(righe_ddt)->>'subtotale')::numeric;
  sconto:=round(case when coalesce(d.sconto_globale_percentuale,0)<>0 then base_ddt*d.sconto_globale_percentuale/100 else coalesce(d.sconto_globale_valore,0) end,2);
  if sconto<0 or sconto>base_ddt then raise exception 'Sconto del DDT non valido.' using errcode='22023';end if;
  residuo:=sconto;n_riga:=0;
  if jsonb_array_length(coalesce(d.righe,'[]'))=0 then raise exception 'Un DDT non contiene righe.' using errcode='22023';end if;
  origine:=0;linee:='[]';
  for r in select value from jsonb_array_elements(righe_ddt) loop
   n_riga:=n_riga+1;
   if sconto<>0 then
    netto_riga:=(r->>'imponibile')::numeric;
    -- Allocazione progressiva sul residuo: l'ultima riga assorbe solo i centesimi residui.
    sconto:=case when base_ddt>0 then least(netto_riga,round(residuo*netto_riga/base_ddt,2)) else 0 end;
    residuo:=residuo-sconto;base_ddt:=base_ddt-netto_riga;
    r:=r||jsonb_build_object('sconto_percentuale',0,'sconto_valore',(r->>'quantita')::numeric*(r->>'prezzo_unitario')::numeric-netto_riga+sconto);
    sconto:=residuo;
   end if;
   indice:=indice+1;if indice>2000 then raise exception 'La fattura supera 2.000 righe: dividi la selezione.' using errcode='22023';end if;origine:=origine+1;linee:=linee||jsonb_build_array(indice);
   righe:=righe||jsonb_build_array(r||jsonb_build_object('id',gen_random_uuid(),'numero_linea',indice,'origine_ddt_id',d.id,'origine_ddt_riga',origine,
    'origine_ddt_quantita',coalesce(r->'quantita','0'),'origine_ordine_id',d.ordine_id,
    'prezzo_da_definire',coalesce((r->>'prezzo_da_definire')::boolean,false) or r->>'prezzo_unitario' is null,
    'prezzo_unitario',coalesce(nullif(r->'prezzo_unitario','null'::jsonb),'0'::jsonb)));
  end loop;
  riferimenti:=riferimenti||jsonb_build_array(jsonb_build_object('id_ddt',d.id,'numero',d.numero,'data',d.data_emissione,'RiferimentoNumeroLinea',linee));
 end loop;
 if indice>2000 then raise exception 'La fattura supera 2.000 righe: dividi la selezione.' using errcode='22023';end if;
 -- Il cliente scelto è uno dei documenti autorizzati; nessuna anagrafica viene modificata.
 if nullif(p_opzioni->>'cliente_ddt_id','') is not null then
  select (jsonb_populate_record(null::public.documenti_fiscali,value)).* into primo from jsonb_array_elements(documenti) where value->>'id'=p_opzioni->>'cliente_ddt_id';
  if primo.id is null then raise exception 'Cliente del riepilogo non valido.' using errcode='22023';end if;
 end if;
 pagamento:=coalesce(p_opzioni->>'pagamento','da_definire')='origine';
 if pagamento and exists(select 1 from jsonb_array_elements(documenti) e where (e->'metodo_pagamento_codice') is distinct from to_jsonb(primo)->'metodo_pagamento_codice' or (e->'iban_pagamento') is distinct from to_jsonb(primo)->'iban_pagamento') then raise exception 'Condizioni di pagamento diverse: definiscile nella bozza.' using errcode='22023';end if;
 creato:=public.documento_crea(p_company_id,public.ddt_righe_fattura(righe)||jsonb_strip_nulls(jsonb_build_object('tipo',v_tipo,'anagrafica_id',primo.anagrafica_id,'cliente_snapshot',primo.cliente_snapshot,
  'ordine_id',ordine,'documento_correlato_id',case when cardinality(ids)=1 then ids[1] else null end,'riferimenti_ddt',riferimenti,
  'metodo_pagamento_codice',case when pagamento then primo.metodo_pagamento_codice else null end,
  'iban_pagamento',case when pagamento then primo.iban_pagamento else null end,
  'note_documento','Merce consegnata con '||(select string_agg('DDT n. '||(e->>'numero')||' del '||(e->>'data_emissione'),', ') from jsonb_array_elements(documenti) e))));
 collegata:=(creato->>'id')::uuid;
 if collegata is null then raise exception 'La bozza non è stata creata.';end if;
 update public.documenti_fiscali set ddt_fattura_id=collegata,updated_at=now() where id=any(ids) and company_id=p_company_id;
 get diagnostics aggiornati=row_count;
 if aggiornati<>cardinality(ids) then raise exception 'Collegamento ai DDT non confermato.';end if;
 -- Collegamenti documentali separati dalle quote economiche: nessuna attribuzione
 -- dell'intera fattura alla prima commessa quando i DDT provengono da più cantieri.
 insert into public.fattura_ordine(company_id,fattura_id,ordine_id)
  select distinct p_company_id,collegata,x from unnest(ordini)x
  where not exists(select 1 from public.fattura_ordine f where f.company_id=p_company_id and f.fattura_id=collegata and f.ordine_id=x);
 return creato||jsonb_build_object('ddt',cardinality(ids));
end $$;
revoke all on function public.documento_fattura_da_ddt_multipli(uuid,uuid[],jsonb) from public,anon;
grant execute on function public.documento_fattura_da_ddt_multipli(uuid,uuid[],jsonb) to authenticated;

-- Le bozze prenotano l'intero DDT: niente fatturazioni parziali simulate.
create or replace function private.ddt_fattura_guardia() returns trigger
language plpgsql security definer set search_path='' as $$
declare d public.documenti_fiscali%rowtype; r jsonb; trovato jsonb; conta integer; fonte integer;
begin
 if old.tipo='ddt' and old.ddt_fattura_id is not null and exists(select 1 from public.documenti_fiscali where id=old.ddt_fattura_id and company_id=old.company_id and deleted_at is null and stato<>'annullata') then
  if (new.righe,new.cliente_snapshot,new.anagrafica_id,new.ordine_id,new.data_emissione,new.numero,new.ddt_causale_trasporto) is distinct from (old.righe,old.cliente_snapshot,old.anagrafica_id,old.ordine_id,old.data_emissione,old.numero,old.ddt_causale_trasporto)
   or new.deleted_at is not null or new.stato='annullata' then raise exception 'Il DDT è già collegato a una fattura. Modifica prima la bozza della fattura.' using errcode='22023';end if;
 end if;
 if new.tipo not in ('fattura','fattura_pa','fattura_riepilogativa') then return new;end if;
 if (old.stato='bozza' or old.deleted_at is not null) and (new.deleted_at is not null or new.stato='annullata') then
  update public.documenti_fiscali set ddt_fattura_id=null,updated_at=now() where company_id=old.company_id and ddt_fattura_id=old.id and not coalesce(ddt_fatturato,false);
  return new;
 end if;
 -- Una bozza ripristinata deve riacquisire le sue prenotazioni, o fallire atomicamente.
 if old.deleted_at is not null and new.deleted_at is null then
  for d in select * from public.documenti_fiscali x where x.company_id=new.company_id and x.tipo='ddt'
   and exists(select 1 from jsonb_array_elements(coalesce(new.righe,'[]'))e where e->>'origine_ddt_id'=x.id::text) order by x.id for update loop
   if d.deleted_at is not null or d.stato='annullata' or d.ddt_fatturato or
    (d.ddt_fattura_id is not null and d.ddt_fattura_id<>new.id and exists(select 1 from public.documenti_fiscali f where f.id=d.ddt_fattura_id and f.company_id=new.company_id and f.deleted_at is null and f.stato<>'annullata')) then
    raise exception 'Non puoi ripristinare questa bozza: un DDT è già impegnato o non è più disponibile.' using errcode='22023';
   end if;
   update public.documenti_fiscali set ddt_fattura_id=new.id,updated_at=now() where id=d.id and company_id=new.company_id;
  end loop;
 end if;
 -- Togliere tutte le righe di un DDT libera soltanto quel DDT. Le altre prenotazioni restano.
 if old.stato='bozza' and new.stato='bozza' and new.righe is distinct from old.righe then
  for d in select * from public.documenti_fiscali where company_id=old.company_id and ddt_fattura_id=old.id and tipo='ddt' order by id for update loop
   if exists(select 1 from jsonb_array_elements(old.righe) o where o->>'origine_ddt_id'=d.id::text) and not exists(select 1 from jsonb_array_elements(new.righe) n where n->>'origine_ddt_id'=d.id::text or n->>'id' in(select o->>'id' from jsonb_array_elements(old.righe)o where o->>'origine_ddt_id'=d.id::text)) then
    update public.documenti_fiscali set ddt_fattura_id=null,updated_at=now() where id=d.id and company_id=old.company_id;
    select coalesce(jsonb_agg(e),'[]') into new.riferimenti_ddt from jsonb_array_elements(new.riferimenti_ddt)e where e->>'id_ddt' is distinct from d.id::text;
   end if;
  end loop;
 end if;
 if new.deleted_at is null and new.stato<>'bozza' and new.stato<>'annullata' then
  if exists(select 1 from jsonb_array_elements(coalesce(new.righe,'[]')) e where e->>'prezzo_da_definire'='true') then raise exception 'Completa i prezzi da definire prima di emettere la fattura.' using errcode='22023';end if;
  for d in select * from public.documenti_fiscali where company_id=new.company_id and ddt_fattura_id=new.id and tipo='ddt' order by id for update loop
   -- I documenti legacy senza provenienza per riga conservano il vecchio flusso.
   if not exists(select 1 from jsonb_array_elements(coalesce(old.righe,'[]')) e where e->>'origine_ddt_id'=d.id::text) and
      not exists(select 1 from jsonb_array_elements(coalesce(new.righe,'[]')) e where e->>'origine_ddt_id'=d.id::text) then continue;end if;
   if not exists(select 1 from jsonb_array_elements(coalesce(new.riferimenti_ddt,'[]')) e where e->>'id_ddt'=d.id::text and e->>'numero'=d.numero and e->>'data'=d.data_emissione::text) then raise exception 'Ripristina i riferimenti ai DDT prima di emettere la fattura.' using errcode='22023';end if;
   fonte:=0;
   for r in select value from jsonb_array_elements(d.righe) loop
    fonte:=fonte+1;
    select count(*),min(e::text)::jsonb into conta,trovato from jsonb_array_elements(new.righe)e where e->>'origine_ddt_id'=d.id::text and e->>'origine_ddt_riga'=fonte::text;
    if conta<>1 or (trovato->>'quantita')::numeric is distinct from (r->>'quantita')::numeric or trovato->>'unita_misura' is distinct from r->>'unita_misura' then raise exception 'Le quantità devono corrispondere al DDT. La fatturazione parziale non è disponibile: ripristina le quantità o togli tutte le righe del DDT.' using errcode='22023';end if;
   end loop;
  end loop;
  if exists(select 1 from jsonb_array_elements(coalesce(new.righe,'[]')) e where e?'origine_ddt_id' and not exists(select 1 from public.documenti_fiscali x where x.id=(e->>'origine_ddt_id')::uuid and x.company_id=new.company_id and x.ddt_fattura_id=new.id and x.deleted_at is null)) then raise exception 'Una riga ha perso il collegamento al DDT: verifica la bozza.' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.ddt_fattura_guardia() from public,anon,authenticated;
create trigger ddt_fattura_coerenza before update on public.documenti_fiscali for each row execute function private.ddt_fattura_guardia();
notify pgrst,'reload schema';
