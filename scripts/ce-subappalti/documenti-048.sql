-- Solo Demo Azienda 2 sintetica, dopo associazioni-048.sql e stima-noleggi-048.sql.
-- DDT di consegne già ricevute. Non caricare di nuovo la merce né creare nuovi costi.
begin;
set local statement_timeout='150s';
set local lock_timeout='3s';
do $$
declare
 a constant uuid := 'd2000000-0000-4000-a000-000000000002';
 o constant uuid := 'd2550000-0000-4000-a000-000000000048';
 u uuid; s uuid; r record; d uuid; f uuid; prezzo numeric; lordo numeric; righe jsonb;
 primo boolean; n integer; versato numeric; richiesta uuid; rata numeric; voce text; xml_demo text;
 costi uuid[]; movimenti integer; controlli record;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
   or not exists(select from companies where id=a and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
 select id into strict u from auth.users where email='ce22-admin@example.invalid';
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform from orders where company_id=a and id=o and order_code='DEMO-2025-048'
   and description='Rinnovo locali commerciali · Simulazione 048' and client_name='Cliente demo locale'
   and work_end_date=date '2025-12-03' for update;
 if not found then raise exception 'Commessa sintetica non riconosciuta'; end if;
 select id into strict s from suppliers where company_id=a and name='Forniture • Simulazione locale';
 select array_agg(id order by id) into costi from company_costs where company_id=a and order_id=o;
 select count(*) into movimenti from warehouse_movements where company_id=a and order_id=o;
 select not exists(select from fatture_ricevute where company_id=a and numero_fattura like 'SIM048-%') into primo;
 if primo and (exists(select from ddt_ricezione where company_id=a and order_id=o)
    or exists(select from fatture_ricevute where company_id=a and company_cost_id=any(costi))
    or exists(select from prima_nota_entries where company_id=a and order_id=o))
 then raise exception 'Documenti o movimenti preesistenti da preservare'; end if;
 if primo then
   -- Identificativo fittizio riservato al fornitore della simulazione.
   update suppliers set fiscal_code='99000000044' where id=s and company_id=a
      and fiscal_code is null and vat_number is null;
   if not found then raise exception 'Anagrafica demo diversa'; end if;
 end if;
 n:=0;
 for r in
   select p.id oda,p.oda_number,i.id articolo,c.id costo,c.order_work_phase_id fase,c.amount,x.*
   from (values
     ('0056',3080,3183.00,'56','Pannelli isolanti',array[1500,500]::numeric[]),
     ('0057',670,714.00,'57','Profili metallici',array[871.08]::numeric[]),
     ('0058',697,731.50,'58','Kit impermeabilizzazione',array[300]::numeric[]),
     ('0059',650,693.40,'59','Rivestimenti interni',array[]::numeric[]),
     ('0060',100,48.00,'60-A','Acconto kit fissaggi',array[58.56]::numeric[]),
     ('0060',100,90.00,'60-S','Kit fissaggi',array[50]::numeric[])
   ) x(num,preventivo,netto,suffisso,descrizione,acconti)
   join purchase_orders p on p.oda_number='ODA-2026-'||x.num and p.company_id=a and p.order_id=o
   join purchase_order_items i on i.purchase_order_id=p.id and i.company_id=a
   join company_costs c on c.company_id=a and c.order_id=o and c.purchase_order_id=p.id and c.amount=x.netto
   join order_work_phases ph on ph.id=c.order_work_phase_id and ph.order_id=o and ph.company_id=a
   where p.status='ricevuto' and p.issue_date='2026-11-19' and p.supplier_id=s and p.subtotal=x.preventivo
     and c.supplier_id=s and c.annullato_il is null and c.vat_rate=22 and c.category='materiali'
     and ph.name='Materiali e forniture' and i.quantity_received=1 and i.quantity=1
   order by x.suffisso
 loop
   n:=n+1;
   prezzo:=case when r.suffisso='60-S' then 138 else r.netto end;
   lordo:=round(1.22*r.netto,2);
   voce:='SIM048-'||r.suffisso;
   d:=null;
   if primo then
     if r.suffisso<>'60-A' then
       -- Il seed ha valorizzato solo il contatore a 1. Sostituiamo il segnaposto
       -- con l'unica consegna effettiva nella stessa transazione, senza maggiorazioni.
       update purchase_order_items set quantity_received=0 where id=r.articolo and company_id=a
         and purchase_order_id=r.oda and order_item_id is null and quantity_received=1
         and received_date is null and not exists(select from ddt_consegne where purchase_order_item_id=r.articolo);
       if not found then raise exception 'Ricezione non sintetica %',r.num; end if;
       d:=(ddt_registra_con_ordini(
          jsonb_build_object('company_id',a,'purchase_order_id',r.oda,'order_id',o,'supplier_id',s,
            'destinazione','cantiere','numero_ddt','DDT048-'||r.num,'data_ricezione','2026-11-20',
            'stato','ricevuto','note','Simulazione locale 048 · consegna già registrata'),
          jsonb_build_array(jsonb_build_object('descrizione',r.descrizione,'unita_misura','pz','quantita',1,
            'prezzo_unitario',prezzo,'importo',prezzo,'iva_percentuale',22,'purchase_order_item_id',r.articolo,
            'abbinamento','manuale')),array[r.oda])->>'id')::uuid;
       update ddt_ricezione set quantita_ricevuta=ddt_quantita_omogenea(id) where id=d and company_id=a;
       select jsonb_build_array(jsonb_build_object('riga_id',id,'quantita',1,'residuo_atteso',1,
         'tipo','ingresso','destinazione','cantiere','order_id',o,'crea_articolo',true))
          into strict righe from ddt_righe where ddt_ricezione_id=d and company_id=a;
       richiesta:=gen_random_uuid();
       for j in 1..2 loop
         perform ddt_conferma_consegna(richiesta,d,righe);
       end loop;
       -- Il materiale creato all'arrivo appartiene alla fase del costo già presente.
       update order_items i set phase_id=r.fase from ddt_consegne dc
         where dc.ddt_id=d and dc.company_id=a and dc.order_id=o and i.order_id=o
           and i.id=dc.order_item_id and i.ddt_riga_origine_id=dc.riga_id;
       if not found then raise exception 'Articolo di consegna assente'; end if;
       update purchase_order_items i set order_item_id=dc.order_item_id from ddt_consegne dc
         where dc.ddt_id=d and dc.company_id=a and dc.order_id=o
           and i.id=dc.purchase_order_item_id and i.id=r.articolo and i.order_item_id is null;
     end if;
     righe:=jsonb_build_array(jsonb_build_object('numero_linea',1,'descrizione',r.descrizione,'quantita',1,
       'unita_misura','pz','prezzo_unitario',prezzo,'imponibile',prezzo,'aliquota_iva',22));
     if r.suffisso='60-S' then
       righe:=righe||jsonb_build_array(jsonb_build_object('numero_linea',2,'descrizione','Deduzione acconto SIM048-60-A',
         'quantita',1,'prezzo_unitario',-48,'imponibile',-48,'aliquota_iva',22));
     end if;
     -- Corpo XML sintetico per il lettore DDT, privo di invio e di intestazione SDI.
     xml_demo:=format('<FatturaElettronica><FatturaElettronicaBody>
       <DatiGenerali><DatiGeneraliDocumento><TipoDocumento>%s</TipoDocumento><Divisa>EUR</Divisa>
       <Data>%s</Data><Numero>%s</Numero><ImportoTotaleDocumento>%s</ImportoTotaleDocumento>
       </DatiGeneraliDocumento>%s</DatiGenerali><DatiBeniServizi>%s
       <DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>%s</ImponibileImporto>
       <Imposta>%s</Imposta></DatiRiepilogo></DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>',
       case when d is null then 'TD02' else 'TD24' end,
       case when d is null then '2026-11-19' else '2026-11-23' end,voce,lordo,
       case when d is not null then format('<DatiDDT><NumeroDDT>DDT048-%s</NumeroDDT><DataDDT>2026-11-20</DataDDT>
         <RiferimentoNumeroLinea>1</RiferimentoNumeroLinea></DatiDDT>',r.num) else '' end,
       (select string_agg(format('<DettaglioLinee><NumeroLinea>%s</NumeroLinea><Descrizione>%s</Descrizione>
         <Quantita>1</Quantita><UnitaMisura>pz</UnitaMisura><PrezzoUnitario>%s</PrezzoUnitario>
         <PrezzoTotale>%s</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee>',
         v->>'numero_linea',v->>'descrizione',v->>'prezzo_unitario',v->>'imponibile'),''
         order by v->>'numero_linea') from jsonb_array_elements(righe) v),r.netto,lordo-r.netto);
     insert into fatture_ricevute(company_id,fornitore_id,cedente_cf,xml_raw,cedente_ragione_sociale,numero_fattura,data_fattura,
       imponibile_totale,iva_totale,totale_documento,tipo_documento,righe,stato,company_cost_id,purchase_order_id,
       piano_pagamento,note)
     values(a,s,'99000000044',xml_demo,'Forniture • Simulazione locale',voce,
       case when d is null then date '2026-11-19' else date '2026-11-23' end,
       r.netto,lordo-r.netto,lordo,case when d is null then 'TD02' else 'TD24' end,righe,
       'contabilizzata',r.costo,r.oda,jsonb_build_array(jsonb_build_object('scadenza','2026-12-19',
       'modalita','MP05','importo',lordo)),'Simulazione locale 048') returning id into f;
     if d is not null then
       -- L'importatore crea il riferimento dal corpo XML, anche quando manca l'abbinamento.
       update fattura_ddt set ddt_ricezione_id=d where company_id=a and fattura_ricevuta_id=f
         and numero_ddt='DDT048-'||r.num and data_ddt='2026-11-20' and ddt_ricezione_id is null;
       select jsonb_build_array(jsonb_build_object('riga_id',id,'quantita',1,'prezzo_unitario',prezzo))
         into strict righe from ddt_righe where company_id=a and ddt_ricezione_id=d;
       perform ddt_valorizza_da_fattura(d,f,righe);
     end if;
     set local role authenticated;
     foreach rata in array r.acconti loop
       richiesta:=gen_random_uuid();
       for j in 1..2 loop
         perform registra_pagamento_costo(r.costo,richiesta,rata,
            case when r.suffisso='60-A' then date '2026-11-19' when rata=500 then date '2026-12-15'
                 else date '2026-12-04' end,'bonifico',voce);
       end loop;
     end loop;
     reset role;
   end if;
   select id into strict f from fatture_ricevute righe_ft where company_id=a and numero_fattura=voce
      and company_cost_id=r.costo and purchase_order_id=r.oda and fornitore_id=s and stato='contabilizzata'
      and totale_documento=lordo and imponibile_totale=r.netto
      and (select sum((v->>'imponibile')::numeric) from jsonb_array_elements(righe_ft.righe) v)=r.netto;
   if r.suffisso<>'60-A' then
     -- Nel clone non gira il cron. Stessa verifica della coda, limitata al documento appena creato.
     if primo then
       update private.fattura_prezzi_verifiche set
         esito=private.ddt_prezzi_verifica(f) - 'righe' - 'ddts' - 'materiali',
         prossima_verifica=null,tentativi=0 where fattura_id=f;
     end if;
     if private.ddt_prezzi_stato(f)->>'stato' is distinct from 'confermata'
        or (select count(*) from fattura_ddt where fattura_ricevuta_id=f)<>1
        or not exists(
          select from fattura_ddt l join ddt_ricezione b on b.id=l.ddt_ricezione_id
          join ddt_consegne dc on dc.ddt_id=b.id and dc.company_id=b.company_id
          join ddt_valorizzazioni v on v.riga_id=dc.riga_id and v.fattura_id=l.fattura_ricevuta_id
          join purchase_order_items i on i.id=dc.purchase_order_item_id and i.company_id=b.company_id
          join order_items oi on oi.id=dc.order_item_id and oi.order_id=o and oi.ddt_riga_origine_id=dc.riga_id
          where l.company_id=a and l.fattura_ricevuta_id=f and b.order_id=o and b.company_id=a
            and b.purchase_order_id=r.oda and b.supplier_id=s and b.numero_ddt='DDT048-'||r.num
            and b.quantita_ricevuta=1 and b.company_cost_id is null and i.id=r.articolo
            and i.order_item_id=oi.id and i.quantity_received=1 and oi.quantity_received=1
            and oi.phase_id=r.fase and v.quantita=1 and v.prezzo_unitario=prezzo and dc.quantita=1
          having count(*)=1)
     then raise exception 'Consegna, prezzo o documento incoerente %',voce; end if;
   elsif exists(select from fattura_ddt where fattura_ricevuta_id=f) then
     raise exception 'L’acconto non deve generare una seconda consegna';
   end if;
   select coalesce(sum(x),0) into versato from unnest(r.acconti) x;
   set local role authenticated;
   select * into strict controlli from fatture_ricevute_saldi(a,null) where id=f;
   raise notice '% dovuto %, pagato %, residuo %',voce,controlli.dovuto,controlli.pagato,controlli.residuo;
   if controlli.dovuto is distinct from lordo or controlli.pagato is distinct from versato
     or controlli.residuo is distinct from lordo-versato or controlli.stornata
     or coalesce(controlli.segnata_non_registrata,0)<>0 then raise exception 'Saldo errato %',voce; end if;
   select * into strict controlli from scadenzario_fonti(a) where cost_id=r.costo;
   if controlli.amount is distinct from lordo or controlli.paid_amount is distinct from versato
       or controlli.direction is distinct from 'uscita' or controlli.order_id is distinct from o
   then raise exception 'Scadenza incoerente %',voce; end if;
   reset role;
   if not exists(select from prima_nota_entries where company_id=a and order_id=o and cost_id=r.costo
       having count(*)=cardinality(r.acconti) and coalesce(sum(amount),0)=versato)
      or not exists(select from rate_fornitori where company_id=a and company_cost_id=r.costo
        having count(*)=1 and bool_and(fattura_ricevuta_id=f and importo=lordo and (stato='pagata')=(lordo=versato)))
   then raise exception 'Rate o prima nota incoerenti %',voce; end if;
 end loop;
 if n<>6 or (select array_agg(id order by id) from company_costs where company_id=a and order_id=o) is distinct from costi
    or (select count(*) from warehouse_movements where company_id=a and order_id=o)<>movimenti
    or (select count(*) from ddt_ricezione where company_id=a and order_id=o)<>5
    or (select count(*) from ddt_consegne where company_id=a and order_id=o)<>5
    or not exists(select from fatture_ricevute where company_id=a and company_cost_id=any(costi)
       having count(*)=6 and count(distinct purchase_order_id)=5 and count(distinct company_cost_id)=6
         and sum(imponibile_totale)=5459.90 and sum(totale_documento)=6661.08)
    or not exists(select from prima_nota_entries where company_id=a and order_id=o
       having count(*)=6 and sum(amount)=3279.64 and bool_and(direction='uscita'))
    or not exists(select from private.office_order_economics_base where company_id=a and id=o
       and round(costo_acquisti,2)=34251.49 and round(consuntivo,2)=59843.84 and round(margine,2)=-1579.76)
 then raise exception 'Verificare totali della simulazione 048'; end if;
 raise notice '048, nuovi dati %, 5 DDT, 6 fatture, pagato 3279.64, residuo 3381.44, margine -1579.76',primo;
end$$;
commit;
