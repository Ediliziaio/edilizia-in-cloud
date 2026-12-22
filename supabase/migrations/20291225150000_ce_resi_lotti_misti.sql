-- Un'unica voce OdA può coprire articoli fisici di unità diverse.
-- Solo se il dettaglio dei lotti quadra con l'OdA, valorizza il reso
-- al prezzo di uscita verificato. Altrimenti conserva la regola storica.
-- Nessuna riscrittura di movimenti, prezzi o documenti.
do $fix$
declare
  percorso text := current_setting('search_path');
  target regclass := 'private.office_order_economics_base'::regclass;
  api regprocedure;
  prima text;
  dopo text;
  inizio int;
  fine int;
  chiamata text;
  lettore regprocedure;
  sorgente text;
  blocco text;
  nuovo constant text := $resa$SELECT -CASE
          WHEN count(distinct ce_lotti_resi.stock_item_id)>1
            AND bool_and(ce_lotti_resi.certo and ce_lotti_resi.tornato<=ce_lotti_resi.uscito and ce_lotti_resi.minimo=ce_lotti_resi.massimo)
            AND min(ce_lotti_resi.valore_oda)>0
            AND round(sum(ce_lotti_resi.uscito*ce_lotti_resi.minimo),2)=round(min(ce_lotti_resi.valore_oda),2)
          THEN least(min(ce_lotti_resi.valore_oda), sum(ce_lotti_resi.tornato*ce_lotti_resi.minimo))
          ELSE min(ce_lotti_resi.valore_oda)*least(1::numeric, sum(ce_lotti_resi.tornato) /
            nullif(greatest(sum(ce_lotti_resi.uscito),min(ce_lotti_resi.coperta),sum(ce_lotti_resi.tornato)),0::numeric))
        END AS importo
      FROM (
        SELECT wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda,
          sum(case when wm.movement_type='scarico' then wm.quantity
              when wm.rientro_commessa and coalesce(wm.notes,'') like 'Divisione tra le fasi:%'
              then -wm.quantity else 0 end) uscito,
          sum(case when wm.movement_type='carico' and wm.rientro_commessa
              and coalesce(wm.notes,'') not like 'Divisione tra le fasi:%'
              then wm.quantity else 0 end) tornato,
          min(wm.unit_cost) minimo, max(wm.unit_cost) massimo,
          bool_and(wm.stock_item_id is not null and nullif(btrim(wm.lot_number),'') is not null
              and coalesce(wm.unit_cost,0)>0 and coalesce(wm.quantity,0)>0
              and not coalesce(wm.costo_provvisorio,false)
              and coalesce(wm.notes,'') not like 'Divisione tra le fasi:%') certo
        FROM public.warehouse_movements wm
        JOIN public.oda_copertura_righe(o.id) cop(order_item_id,order_id,coperta,valore_oda)
          ON cop.order_item_id=wm.order_item_id and cop.order_id=wm.order_id
        WHERE wm.order_id=o.id and wm.company_id=o.company_id
          and (wm.movement_type='scarico' or (wm.movement_type='carico' and wm.rientro_commessa))
        GROUP BY wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda
      ) ce_lotti_resi
      GROUP BY ce_lotti_resi.order_item_id
      HAVING sum(ce_lotti_resi.tornato)>0$resa$;
begin
  perform set_config('search_path','',true);
  prima := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  if strpos(prima,'ce_lotti_resi')=0 then
    inizio := strpos(prima,'SELECT (- k2.valore_oda) * LEAST(');
    fine := strpos(prima,') a) AS costo_acquisti');
    if inizio=0 or fine<=inizio then raise exception 'Sezione resi inattesa in %',target; end if;
    blocco := substr(prima,inizio,fine-inizio);
    if strpos(blocco,'JOIN public.oda_copertura_righe(o.id) cop')=0
       or strpos(blocco,'Divisione tra le fasi:')=0
       or strpos(blocco,'k2.rientrato / NULLIF(GREATEST(k2.scaricato, k2.coperta, k2.rientrato)')=0
       or strpos(blocco,'UNION')>0 or right(blocco,2)<>'k2' then
      raise exception 'Copertura OdA non riconosciuta';
    end if;
    execute 'create or replace view private.office_order_economics_base as ' ||
      overlay(prima placing nuovo from inizio for fine-inizio);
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
end
$fix$;
