begin;
set local lock_timeout='3s';
create temporary table oda_lettori_attributi on commit drop as select oid,proowner,proacl,proconfig,prosecdef,proargtypes,prorettype from pg_proc where oid in ('public.materiali_prezzo_da_ordine()'::regprocedure,'private.pagamento_fornitore_controllo(uuid)'::regprocedure);
-- Solo lettori e raccordo del costo corrente, senza ricalcolo degli storici.
-- 04d85d... è la history ricostruita: differisce da cf8b4c... soltanto
-- per il commento sul riordino presente nella migrazione 20290103100000.
do $verifica$ declare p record; begin
 select * into p from pg_proc where oid=to_regprocedure('public.materiali_prezzo_da_ordine()');
 if p.oid is null or md5(p.prosrc) not in ('cf8b4c286110b1d3f23e6fbfd9c9d265','04d85d41e825b544d5a254dd53a82821','e1f1ffb5ea45de8749df063571ba7155') then raise exception 'EIC_ODA_READER_GUARD signature=public.materiali_prezzo_da_ordine() body_md5=%',coalesce(md5(p.prosrc),repeat('0',32)) using errcode='55000';end if;
end $verifica$;
CREATE OR REPLACE FUNCTION public.materiali_prezzo_da_ordine()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  prezzo numeric;
begin
  if coalesce(new.price_pending,true) or new.order_item_id is null or (coalesce(new.unit_price, 0) < 0 or (coalesce(new.unit_price, 0) = 0 and coalesce(new.price_pending,true))) or new.riordino_motivo is not null then
    return null;
  end if;
  if tg_op = 'UPDATE'
     and new.unit_price is not distinct from old.unit_price
     and new.discount_percent is not distinct from old.discount_percent
     and new.order_item_id is not distinct from old.order_item_id and new.price_pending is not distinct from old.price_pending
     and new.line_total is not distinct from old.line_total and new.quantity is not distinct from old.quantity then
    return null;
  end if;
  if exists (select 1 from public.purchase_orders po
              where po.id = new.purchase_order_id and po.status = 'annullato') then
    return null;
  end if;
  prezzo := round(new.line_total / nullif(new.quantity,0), 4);
  update public.order_items oi
     set prezzo_prima_ordine = case
           when oi.prezzo_fonte in ('ordine', 'offerta') then oi.prezzo_prima_ordine
           else jsonb_build_object('prezzo', oi.purchase_price, 'fonte', oi.prezzo_fonte)
         end,
         purchase_price = prezzo, prezzo_da_definire = false, -- preparazione_prezzo_confermato_v1

         prezzo_fonte = case when new.rfq_item_id is not null then 'offerta' else 'ordine' end,
         prezzo_aggiornato_il = now()
   where oi.id = new.order_item_id
     and coalesce(oi.prezzo_fonte,'') not in ('ddt','fattura') -- materiali_documenti_precedenza_v1
     and exists (select 1 from public.orders o
                  where o.id = oi.order_id and o.company_id = new.company_id)
     and (oi.origine_materiale is not null
          or oi.gruppo_id is not null
          or coalesce(oi.purchase_price, 0) = 0)
     and (oi.purchase_price is distinct from prezzo or oi.prezzo_da_definire is true or coalesce(oi.prezzo_fonte,'') not in ('ordine','offerta'));
  return null;
end;
$function$;

do $verifica$ declare p record; begin
 select * into p from pg_proc where oid=to_regprocedure('private.pagamento_fornitore_controllo(uuid)');
 if p.oid is null or md5(p.prosrc) not in ('c87618656cd6b87f625c8137183c63d5','aaf42d60b982fb958daf70d3233caaa0') then raise exception 'EIC_ODA_READER_GUARD signature=private.pagamento_fornitore_controllo(uuid) body_md5=%',coalesce(md5(p.prosrc),repeat('0',32)) using errcode='55000';end if;
end $verifica$;
CREATE OR REPLACE FUNCTION private.pagamento_fornitore_controllo(p_fattura uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  f public.fatture_ricevute%rowtype;
  g public.company_governance_settings%rowtype;
  corpo xml;
  riferimenti jsonb;
  bolle uuid[];
  ordini uuid[];
  legami jsonb;
  r record;
  d record;
  o record;
  ddts_riga uuid[];
  odas_riga uuid[];
  gia_usate uuid[]:='{}';
  mancanti jsonb:='[]';
  problemi jsonb:='[]';
  impronta_attuale text;
  nota text;
  residuo numeric;
  prezzo numeric;
  q_calcolata numeric;
  somma_consegnata numeric;
  somma_consumata numeric;
  fatture_concorrenti uuid[];
  q_margine numeric;
  p_margine numeric;
  data_consegna date;
  ha_oda boolean;
  ordine_irrisolto boolean;
  ordine_storico boolean;
  stato_fattura jsonb;
begin
  select * into f from public.fatture_ricevute where id=p_fattura;
  if not found or f.stato in ('rifiutata','scartata','annullata','eliminata')
    or public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) then
    return jsonb_build_object('stato','non_applicabile','bloccata',false);
  end if;

  select * into g from public.company_governance_settings where company_id=f.company_id;
  if nullif(f.xml_raw,'') is not null then
    begin
      corpo:=(xpath('(//*[local-name()="FatturaElettronicaBody"])['||(coalesce(f.indice_corpo,0)+1)||']',
        xmlparse(document f.xml_raw)))[1];
    exception when data_exception then corpo:=null;
    end;
  end if;

  -- I riferimenti strutturati precedono le descrizioni libere. Una bolla è
  -- risolta quando la stessa azienda e lo stesso fornitore hanno un esito univoco.
  with xml_ddt as (
    select x.numero,public.acquisti_data_italiana(x.data) data
    from xmltable('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiDDT"]' passing corpo
      columns numero text path 'normalize-space(*[local-name()="NumeroDDT"])',
        data text path 'normalize-space(*[local-name()="DataDDT"])') x
    where nullif(x.numero,'') is not null
  ), ref as (
    select numero,data from xml_ddt
    union
    select coalesce(nullif(l.numero_ddt,''),b.numero_ddt),coalesce(l.data_ddt,b.data_ricezione)
    from public.fattura_ddt l left join public.ddt_ricezione b on b.id=l.ddt_ricezione_id and b.company_id=f.company_id
    where l.fattura_ricevuta_id=f.id and l.company_id=f.company_id
      and not exists(select 1 from xml_ddt x where (x.numero,x.data) is not distinct from
        (coalesce(nullif(l.numero_ddt,''),b.numero_ddt),coalesce(l.data_ddt,b.data_ricezione)))
  ), candidati as (
    select citazione.*,
      array(select distinct c.ddt_id
        from public.acquisti_ddt_candidati(f.company_id,f.fornitore_id,citazione.numero,citazione.data) c
        where citazione.data is null or c.data=citazione.data) ids
    from ref citazione
  )
  select coalesce(jsonb_agg(jsonb_build_object('numero',c.numero,'data',c.data,
      'ddt_id',case when cardinality(c.ids)=1 then c.ids[1] end,'candidati',cardinality(c.ids))
      order by c.numero,c.data),'[]'),
    coalesce(array_agg(distinct c.ids[1]) filter(where cardinality(c.ids)=1),'{}')
  into riferimenti,bolle from candidati c;

  select coalesce(jsonb_agg(x),'[]') into mancanti
  from jsonb_array_elements(riferimenti) x where x->>'ddt_id' is null;
  if private.ddt_prezzi_documentata(f) and jsonb_array_length(riferimenti)=0 then
    mancanti:=jsonb_build_array(jsonb_build_object('candidati',0));
  end if;

  ha_oda:=coalesce(xpath_exists('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiOrdineAcquisto"]',corpo),false);
  ordine_storico:=exists(select 1 from public.acquisti_collegamenti l
    where l.company_id=f.company_id and l.da_tipo='fattura_ricevuta' and l.da_id=f.id
      and l.a_id=f.purchase_order_id and l.stato='collegato' and l.regola='oda_importo_fornitore_storico');
  with od_xml as (
    select x.numero,public.acquisti_data_italiana(x.data) data
    from xmltable('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiOrdineAcquisto"]' passing corpo
      columns numero text path 'normalize-space(*[local-name()="IdDocumento"])',
        data text path 'normalize-space(*[local-name()="Data"])') x
  ), od_match as (
    select array(select distinct p.id from public.purchase_orders p
      cross join lateral (values(p.oda_number),(p.supplier_reference)) codici(codice)
      cross join lateral public.acquisti_numero_documento(codici.codice) n
      cross join lateral public.acquisti_numero_documento(citazione.numero) rc
      where p.company_id=f.company_id and p.supplier_id=f.fornitore_id
        and p.status not in ('bozza','annullato') and p.issue_date<=f.data_fattura
        and n.chiave=rc.chiave and (rc.serie is null or n.serie is null or rc.serie=n.serie)
        and (rc.anno is null or rc.anno=coalesce(n.anno,extract(year from p.issue_date)::int))
        and (citazione.data is null or citazione.data=p.issue_date)) ids
    from od_xml citazione
  )
  select coalesce(array_agg(distinct v.id) filter(where v.id is not null),'{}'),
    exists(select 1 from od_match where cardinality(ids)<>1) into ordini,ordine_irrisolto
  from (
    select ids[1] id from od_match where cardinality(ids)=1
    union select p.id from public.purchase_orders p where p.id=f.purchase_order_id
      and p.company_id=f.company_id and p.supplier_id=f.fornitore_id and p.status not in ('bozza','annullato') and not ordine_storico
  ) v;
  if ordine_irrisolto or ((ha_oda or f.purchase_order_id is not null) and cardinality(ordini)=0) then
    problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','ordine'));
  end if;
  if xpath_exists('/*/*[local-name()="DatiGenerali"]/*[local-name()="DatiGeneraliDocumento"]/*[local-name()="Divisa"][normalize-space(.) != "EUR"]',corpo) then
    problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','divisa'));
  end if;
  if f.verifica_manuale='da_rettificare' then
    problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','rettifica','motivo',f.rettifica_motivo));
  end if;

  if jsonb_array_length(riferimenti)>0 or cardinality(ordini)>0 then
    if not coalesce(xpath_exists('/*/*[local-name()="DatiBeniServizi"]/*[local-name()="DettaglioLinee"]',corpo),false) then
      problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','righe'));
    end if;
    legami:=private.fattura_documenti_per_riga(f,bolle,ordini);
    for r in
      select x.n,x.descrizione,public.fattura_numero(x.q) q,public.fattura_unita(x.um) um,
        public.fattura_numero(x.tot) tot,
        array(select distinct public.fattura_identita(a::text)
          from unnest(xpath('/*/*[local-name()="CodiceArticolo"]/*[local-name()="CodiceValore"]/text()',x.dettaglio)) a
          where public.fattura_identita(a::text)<>'') codici
      from xmltable('/*/*[local-name()="DatiBeniServizi"]/*[local-name()="DettaglioLinee"]' passing corpo
        columns n integer path '*[local-name()="NumeroLinea"]', descrizione text path '*[local-name()="Descrizione"]',
          q text path '*[local-name()="Quantita"]', um text path '*[local-name()="UnitaMisura"]',
          tot text path '*[local-name()="PrezzoTotale"]', dettaglio xml path '.') x order by x.n
    loop
      -- Oneri senza merce (trasporto, sconto, testo) non si confrontano come pezzi.
      if cardinality(r.codici)=0 and (r.q is null or coalesce(r.um,'')='') then continue; end if;
      if r.q is null or r.q<=0 or r.um='' or r.tot is null or r.tot<0 then
        problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','articolo','riga',r.n,'descrizione',r.descrizione));
        continue;
      end if;
      ddts_riga:=case when legami->'ddt_per_riga' ? r.n::text then
        array(select x::uuid from jsonb_array_elements_text(legami->'ddt_per_riga'->r.n::text) x) else bolle end;
      odas_riga:=case when legami->'oda_per_riga' ? r.n::text then
        array(select x::uuid from jsonb_array_elements_text(legami->'oda_per_riga'->r.n::text) x) else ordini end;
      if legami->'ddt_per_riga' ? r.n::text and cardinality(ddts_riga)=0 then
        if jsonb_array_length(mancanti)=0 then
          problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','articolo','riga',r.n,'descrizione',r.descrizione));
        end if;
        continue;
      end if;
      q_margine:=r.q*coalesce(g.acquisti_quantita_toll_perc,0)/100;
      q_calcolata:=null;

      select count(*) n,(array_agg(b.id))[1] id,(array_agg(b.ddt_ricezione_id))[1] bolla,
        (array_agg(b.purchase_order_item_id))[1] riga_ordine,(array_agg(b.quantita))[1] quantita,
        (array_agg(b.arrivo_registrato_il))[1] arrivo
      into d from public.ddt_righe b where b.company_id=f.company_id and b.ddt_ricezione_id=any(ddts_riga)
        and public.fattura_unita(b.unita_misura)=r.um
        and (public.fattura_identita(b.codice_articolo)=any(r.codici)
          or ((cardinality(r.codici)=0 or public.fattura_identita(b.codice_articolo)='')
            and length(public.fattura_identita(r.descrizione))>=8
            and public.fattura_identita(b.descrizione)=public.fattura_identita(r.descrizione)));

      if cardinality(ddts_riga)>0 and (d.n<>1 or d.id=any(gia_usate)) then
        problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','articolo','riga',r.n,'descrizione',r.descrizione));
        continue;
      end if;
      if d.n=1 then
        gia_usate:=array_append(gia_usate,d.id);
        select coalesce(sum(greatest(c.quantita-coalesce(resi.totale,0),0)),0)
        into somma_consegnata from public.ddt_consegne c
        left join lateral (
          select sum(s.quantita) totale from public.ddt_consegne s where s.company_id=f.company_id
            and s.consegna_origine_id=c.id and s.tipo='reso'
        ) resi on true
        where c.company_id=f.company_id and c.riga_id=d.id and c.tipo='ingresso'
          and public.fattura_unita(c.unita_misura)=r.um;
        if somma_consegnata=0 and d.arrivo is not null
          and not exists(select 1 from public.ddt_consegne c where c.company_id=f.company_id and c.riga_id=d.id) then
          somma_consegnata:=coalesce(d.quantita,0);
        end if;
        select coalesce(sum(c.quantita),0) into somma_consumata
        from public.fattura_ddt_consumi(f.company_id,array[d.bolla],f.id) c where c.riga_id=d.id;
        q_calcolata:=greatest(0,somma_consegnata-somma_consumata);
        select array_agg(altra.id order by altra.id) into fatture_concorrenti
        from private.operazioni_fatture_della_bolla(f.company_id,d.bolla) l
        join public.fatture_ricevute altra on altra.id=l.fattura_id and altra.company_id=f.company_id
        where altra.id<>f.id and altra.fornitore_id=f.fornitore_id
          and altra.stato not in ('rifiutata','scartata','annullata','eliminata')
          and not public.e_nota_credito_ricevuta(altra.tipo_documento)
          and not public.e_autofattura_ricevuta(altra.tipo_documento)
          and not exists (
            select 1 from public.fattura_ddt_consumi(f.company_id,array[d.bolla],f.id) c
            where c.fattura_id=altra.id and c.quantita>0
          );
        if cardinality(fatture_concorrenti)>0 then
          problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','ddt_su_piu_fatture','riga',r.n,
            'descrizione',r.descrizione,'ddt_id',d.bolla,'fatture',fatture_concorrenti));
        end if;
      end if;

      select count(*) n,(array_agg(i.purchase_order_id))[1] ordine,
        (array_agg(coalesce(i.line_total/nullif(i.quantity,0),i.unit_price*(1-coalesce(i.discount_percent,0)/100))))[1] unitario,
        (array_agg(i.quantity_received))[1] ricevuto, (array_agg(i.quantity))[1] ordinato
      into o from public.purchase_order_items i
      join public.purchase_orders po on po.id=i.purchase_order_id and po.company_id=f.company_id
        and po.supplier_id=f.fornitore_id and po.status not in ('bozza','annullato')
      where i.company_id=f.company_id and public.fattura_unita(i.unit_of_measure)=r.um and (
        (i.id=d.riga_ordine and (not ha_oda or po.id=any(odas_riga)))
        or (d.riga_ordine is null and (po.id=any(odas_riga) or (not ha_oda and exists(
          select 1 from public.ddt_consegne c where c.company_id=f.company_id and c.riga_id=d.id and c.purchase_order_item_id=i.id
        )))
          and public.fattura_identita(i.sku)=any(r.codici))
      ) and not i.price_pending;
      if o.n=1 then

        if q_calcolata is null and jsonb_array_length(riferimenti)=0 then
          q_calcolata:=coalesce(o.ricevuto,0);
          if exists (
            select 1 from public.fatture_ricevute altra
            where altra.company_id=f.company_id and altra.purchase_order_id=o.ordine and altra.id<>f.id
              and altra.stato not in ('rifiutata','scartata','annullata','eliminata')
              and not public.e_nota_credito_ricevuta(altra.tipo_documento)
              and not public.e_autofattura_ricevuta(altra.tipo_documento)
          ) then
            problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','ordine_su_piu_fatture','riga',r.n,
              'descrizione',r.descrizione,'ordine_id',o.ordine));
          end if;
        end if;
        prezzo:=round(r.tot/r.q,4);
        p_margine:=greatest(abs(o.unitario)*coalesce(g.acquisti_prezzo_toll_perc,0)/100,
          coalesce(g.acquisti_prezzo_toll_cent,1)/100);
        if o.unitario is not null and abs(prezzo-o.unitario)>p_margine then
          problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','prezzo','riga',r.n,'descrizione',r.descrizione,
            'ordine_id',o.ordine,'prezzo_fattura',prezzo,'prezzo_ordine',round(o.unitario,4)));
        end if;
      elsif ha_oda or cardinality(odas_riga)>0 then
        problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','ordine','riga',r.n,'descrizione',r.descrizione));
      end if;
      if q_calcolata is not null and r.q-q_calcolata>greatest(q_margine,0.000001) then
        problemi:=problemi||jsonb_build_array(jsonb_build_object('tipo','quantita','riga',r.n,'descrizione',r.descrizione,
          'ddt_id',d.bolla,'ordine_id',o.ordine,'fatturata',r.q,'ricevuta',q_calcolata,'mancante',r.q-q_calcolata,'unita',r.um));
      end if;
    end loop;
  end if;

  if jsonb_array_length(mancanti)=0 and jsonb_array_length(problemi)=0 then
    return jsonb_build_object('stato',case when f.pagata_il is null then 'pronta' else 'chiusa' end,
      'bloccata',false,'numero',f.numero_fattura,'ddt',mancanti,'problemi',problemi);
  end if;
  select s.residuo into residuo from private.fatture_ricevute_calcola_saldi(f.company_id,null,f.id) s;
  data_consegna:=coalesce((select min(rata.scadenza) from public.rate_fornitori rata where rata.company_id=f.company_id
      and rata.fattura_ricevuta_id=f.id and rata.stato not in ('pagata','stornata') and rata.scadenza<date '9999-12-31'),
    (select min(nullif(s.due_date,date '9999-12-31')) from public.scadenze s where s.company_id=f.company_id
      and s.cost_id=f.company_cost_id and s.direction='uscita' and s.status in ('da_pagare','parziale')));
  impronta_attuale:=md5(jsonb_build_array(f.fornitore_id,f.totale_documento,md5(f.xml_raw),mancanti,problemi)::text);
  select v.nota into nota from public.pagamenti_verifiche_fornitori v
  where v.company_id=f.company_id and v.fattura_id=f.id and v.impronta=impronta_attuale;
  stato_fattura:=jsonb_build_object('stato',case when f.pagata_il is not null or residuo=0 then 'chiusa'
    when nota is not null and coalesce(f.verifica_manuale,'')<>'da_rettificare'
      and not (problemi @> '[{"tipo":"divisa"}]') then 'verificata'
    when jsonb_array_length(mancanti)>0 or jsonb_array_length(problemi)>0 then 'da_verificare'
    else 'pronta' end,'bloccata',false,'impronta',impronta_attuale,'ddt',mancanti,'problemi',problemi,'nota',nota,
    'scadenza',data_consegna,'numero',f.numero_fattura,'data',f.data_fattura,'fornitore',f.cedente_ragione_sociale,
    'puo_confermare',coalesce(f.verifica_manuale,'')<>'da_rettificare' and not (problemi @> '[{"tipo":"divisa"}]'));
  return jsonb_set(stato_fattura,'{bloccata}',to_jsonb(stato_fattura->>'stato'='da_verificare'));
exception when data_exception then
  return jsonb_build_object('stato','da_verificare','bloccata',true,'ddt','[]'::jsonb,
    'problemi',jsonb_build_array(jsonb_build_object('tipo','righe')),'impronta',md5(coalesce(f.xml_raw,'')||coalesce(f.righe::text,'')),
    'numero',f.numero_fattura,'data',f.data_fattura,'fornitore',f.cedente_ragione_sociale);
end
$function$;

drop trigger if exists materiali_prezzo_da_ordine on public.purchase_order_items;
create trigger materiali_prezzo_da_ordine after insert or update of unit_price,discount_percent,order_item_id,price_pending,quantity,discount_fixed,global_discount_amount on public.purchase_order_items for each row execute function public.materiali_prezzo_da_ordine();
do $attributi$ begin
 if exists(select 1 from oda_lettori_attributi a join pg_proc p using(oid) where row(a.proowner,a.proacl,a.proconfig,a.prosecdef,a.proargtypes,a.prorettype) is distinct from row(p.proowner,p.proacl,p.proconfig,p.prosecdef,p.proargtypes,p.prorettype)) then raise exception 'Attributi lettori costo ODA alterati';end if;
end $attributi$;
commit;
