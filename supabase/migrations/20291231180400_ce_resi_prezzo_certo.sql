-- Resi di materiali coperti da un ordine d'acquisto, e un solo arrotondamento.
--
-- RESI. Prima il prezzo del lotto valeva solo se i lotti usciti ricostruivano al
-- centesimo l'intero ordine; altrimenti si divideva per numero di pezzi, sommando
-- pezzi da 10 euro e pezzi da 1 euro. Ora, per ogni riga di contratto:
--  1. prezzo del lotto se è certo per tutti i pezzi resi: stesso articolo e lotto,
--     un solo prezzo, non provvisorio, reso non superiore all'uscito, nessuna
--     «Divisione tra le fasi» sulla riga;
--  2. se i lotti usciti valgono più dell'ordine (sconto di testata), i loro prezzi
--     si riducono nella stessa proporzione: rendere tutto toglie l'ordine, mai di più;
--  3. prezzo non certo: resta il valore storico (proporzione sulle quantità). Fra
--     articoli diversi quel valore non è affidabile: la riga si conta in
--     movimenti_magazzino_senza_costo, che già fa dire «margine da verificare».
-- ARROTONDAMENTO. Le voci si arrotondano ai centesimi in un punto solo, prima delle
-- somme: consuntivo e margine sono la somma esatta delle voci mostrate.
--
-- La regola gemella a schermo è resoAcquisto() in src/lib/orders/costiFaseDdt.ts.
-- Nessuna riscrittura di movimenti, prezzi o documenti. Rieseguibile.
do $fix$
declare
  percorso text := current_setting('search_path');
  attesa text := current_setting('lock_timeout');
  target regclass := 'private.office_order_economics_base'::regclass;
  api regprocedure;
  lettore regprocedure;
  prima text;
  dopo text;
  sorgente text;
  chiamata text;
  blocco text;
  inizio int;
  fine int;
  coda constant text := 'OFFSET 0) k';
  apertura constant text := 'CROSS JOIN LATERAL ( SELECT ( SELECT sum(ov.impatto_economico)';
  -- Un solo valore per commessa: {importo dei resi, righe da verificare}.
  resi constant text := $resi$(select array[sum(ce_resi.importo), count(*) filter (where ce_resi.da_verificare)::numeric]
      from (
        select case
            when ce_riga.valore_oda>0 and ce_riga.certo then
              least(ce_riga.valore_oda, ce_riga.reso_lotti * case
                when round(ce_riga.uscito_lotti,2)>round(ce_riga.valore_oda,2) then ce_riga.valore_oda/ce_riga.uscito_lotti
                else 1::numeric end)
            else ce_riga.valore_oda*least(1::numeric, ce_riga.tornato /
              nullif(greatest(ce_riga.uscito,ce_riga.coperta,ce_riga.tornato),0::numeric))
          end as importo,
          ce_riga.valore_oda>0 and not ce_riga.certo and ce_riga.articoli>1 as da_verificare
        from (
          select min(ce_lotti_resi.valore_oda) valore_oda, min(ce_lotti_resi.coperta) coperta,
            sum(ce_lotti_resi.uscito) uscito, sum(ce_lotti_resi.tornato) tornato,
            count(distinct ce_lotti_resi.stock_item_id) articoli,
            sum(ce_lotti_resi.tornato*ce_lotti_resi.minimo) reso_lotti,
            sum(ce_lotti_resi.uscito*ce_lotti_resi.minimo) filter (where ce_lotti_resi.prezzo_certo) uscito_lotti,
            not bool_or(ce_lotti_resi.divisa) and bool_and(ce_lotti_resi.tornato=0
              or (ce_lotti_resi.prezzo_certo and ce_lotti_resi.tornato<=ce_lotti_resi.uscito)) certo
          from (
            select wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda,
              sum(case when wm.movement_type='scarico' then wm.quantity
                  when coalesce(wm.notes,'') like 'Divisione tra le fasi:%' then -wm.quantity else 0 end) uscito,
              sum(case when wm.movement_type='carico'
                  and coalesce(wm.notes,'') not like 'Divisione tra le fasi:%' then wm.quantity else 0 end) tornato,
              min(wm.unit_cost) minimo,
              bool_or(coalesce(wm.notes,'') like 'Divisione tra le fasi:%') divisa,
              min(wm.unit_cost)=max(wm.unit_cost)
                and bool_and(nullif(btrim(wm.lot_number),'') is not null
                  and coalesce(wm.unit_cost,0)>0 and coalesce(wm.quantity,0)>0
                  and not coalesce(wm.costo_provvisorio,false)) prezzo_certo
            from public.warehouse_movements wm
            join public.oda_copertura_righe(o.id) cop(order_item_id,order_id,coperta,valore_oda)
              on cop.order_item_id=wm.order_item_id and cop.order_id=wm.order_id
            where wm.order_id=o.id and wm.company_id=o.company_id
              and (wm.movement_type='scarico' or (wm.movement_type='carico' and wm.rientro_commessa))
            group by wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda
          ) ce_lotti_resi
          group by ce_lotti_resi.order_item_id
          having sum(ce_lotti_resi.tornato)>0
        ) ce_riga
      ) ce_resi)$resi$;
  -- Unico punto di arrotondamento delle voci di costo.
  voci constant text := $voci$CROSS JOIN LATERAL ( SELECT ce_voci.variazioni_approvate,
        round(ce_voci.costo_acquisti-coalesce(ce_voci.resi[1],0::numeric),2) as costo_acquisti,
        round(ce_voci.costo_materiali_magazzino,2) as costo_materiali_magazzino,
        (ce_voci.movimenti_magazzino_senza_costo+coalesce(ce_voci.resi[2],0::numeric))::bigint as movimenti_magazzino_senza_costo,
        round(ce_voci.costo_errori,2) as costo_errori,
        round(ce_voci.costo_manodopera,2) as costo_manodopera,
        round(ce_voci.costo_provvigioni,2) as costo_provvigioni,
        round(ce_voci.costo_diretto,2) as costo_diretto,
        round(ce_voci.costo_rimborsi_km,2) as costo_rimborsi_km,
        ce_voci.rimborsi_km_da_approvare,
        ce_voci.numero_rimborsi_da_approvare
      FROM ( SELECT ( SELECT sum(ov.impatto_economico)$voci$;
begin
  perform set_config('lock_timeout','3s',true);
  perform set_config('search_path','',true);
  if (select reloptions from pg_class where oid=target) is not null then
    raise exception 'Opzioni inattese su %',target;
  end if;
  prima := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  if strpos(prima,'ce_voci')=0 then
    -- Togliere il ramo dei resi scritto da 20291225150000: sta fra il costo degli
    -- ordini e la fine della voce acquisti.
    inizio := strpos(prima,'marginalita_costo_oda(o.id)');
    if inizio=0 then raise exception 'Costo degli ordini non trovato in %',target; end if;
    inizio := inizio + strpos(substr(prima,inizio),'UNION ALL') - 1;
    fine := strpos(prima,') a) AS costo_acquisti');
    blocco := substr(prima,inizio,greatest(fine-inizio,0));
    if fine<=inizio or left(blocco,9)<>'UNION ALL'
       or length(blocco)-length(replace(blocco,'UNION',''))<>5
       or strpos(blocco,'ce_lotti_resi')=0
       or strpos(blocco,'JOIN public.oda_copertura_righe(o.id) cop')=0
       or strpos(blocco,'Divisione tra le fasi:')=0
       or blocco !~ 'HAVING sum\(ce_lotti_resi\.tornato\) > 0::numeric$'
       or strpos(replace(prima,blocco,''),'ce_lotti_resi')>0 then
      raise exception 'Sezione resi inattesa in %',target;
    end if;
    dopo := overlay(prima placing '' from inizio for fine-inizio);
    foreach chiamata in array array[apertura,coda] loop
      if length(dopo)-length(replace(dopo,chiamata,''))<>length(chiamata) then
        raise exception 'Voci di costo inattese in %',target;
      end if;
    end loop;
    dopo := replace(dopo,apertura,voci);
    dopo := replace(dopo,coda,', '||resi||' AS resi OFFSET 0) ce_voci) k');
    execute 'create or replace view private.office_order_economics_base as ' || dopo;
  end if;
  -- Riprendere la forma canonica salvata da PostgreSQL, inclusi cast e alias.
  dopo := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  foreach lettore in array array['public.oda_copertura_righe(uuid)'::regprocedure,
                                 'public.marginalita_costo_oda(uuid)'::regprocedure]
  loop
    select 'public.' || proname || '(o.id)' into strict chiamata from pg_proc where oid=lettore;
    if strpos(prima,chiamata)=0 or strpos(dopo,chiamata)=0 then raise exception 'Lettore mancante %',lettore; end if;
    blocco := format('private.commercial_raw_rpc_%s(o.id)',lettore::oid);
    prima := replace(prima,chiamata,blocco);
    dopo := replace(dopo,chiamata,blocco);
  end loop;
  -- Non cambiare i controlli esterni alla query né accettare lettori divergenti.
  foreach api in array array['private.office_order_economics_projection()'::regprocedure,
                             'public.ordine_margine_valuta(uuid,text)'::regprocedure]
  loop
    select prosrc into strict sorgente from pg_proc where oid=api;
    if strpos(sorgente,dopo)>0 then continue; end if;
    if strpos(sorgente,prima)=0 then raise exception 'Definizione inattesa in %',api; end if;
    execute replace(pg_get_functiondef(api),sorgente,replace(sorgente,prima,dopo));
    if strpos((select prosrc from pg_proc where oid=api),dopo)=0 then raise exception 'Lettore non aggiornato %',api; end if;
  end loop;
  perform set_config('search_path',percorso,true);
  perform set_config('lock_timeout',attesa,true);
end
$fix$;
