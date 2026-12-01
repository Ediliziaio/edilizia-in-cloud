-- Le ricezioni già registrate possono documentare tutta la riga della bolla.
-- Conserva il percorso ordinario; riconosce solo il caso interamente coperto
-- da carichi tracciati, nella stessa unità e senza imputazione diretta.
do $migration$
declare
 definizione text := pg_get_functiondef('private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure);
 prima text := $old$    if not ha_cantiere or not destinazioni_valide or consegnata<>bolla.quantita then
      return private.ddt_prezzi_esito('consegna',id_ddt,voce.n);
    end if;$old$;
 dopo text := $new$    if not ha_cantiere or not destinazioni_valide or consegnata<>bolla.quantita then
      -- PREZZI_XML_RICEZIONI_DDT_V1
      if consegnata<>0 or not exists (
        select 1
        from public.ricezione_autonoma_ddt_quote q
        join public.warehouse_oda_scan_receipts_v3 rec on rec.id=q.ricezione_id and rec.company_id=q.company_id
        join public.warehouse_movements mov on mov.id=rec.movimento_id and mov.company_id=rec.company_id
        where q.company_id=f.company_id and q.ddt_riga_id=bolla.id
        group by q.ddt_riga_id
        having sum(q.quantita)=bolla.quantita
          and bool_and(q.quantita>0 and rec.request_id is not null and rec.ddt_ricezione_id is null
            and public.fattura_unita(rec.unita_snapshot)=voce.unita
            and mov.movement_type='carico' and mov.stock_item_id is not null
            and not exists (select 1 from public.fattura_ricezione_autonoma_quote fq
              where fq.company_id=q.company_id and fq.ricezione_id=q.ricezione_id))
      ) then
        return private.ddt_prezzi_esito('consegna',id_ddt,voce.n);
      end if;
    end if;$new$;
begin
 if position('PREZZI_XML_RICEZIONI_DDT_V1' in definizione)>0 then return; end if;
 if position(prima in definizione)=0 then raise exception 'Piano prezzi DDT diverso dalla versione attesa'; end if;
 execute replace(definizione,prima,dopo);
end $migration$;
