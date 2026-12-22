-- Ritorno indietro della migrazione 20291229140000: rimette il calcolo e i
-- permessi di prima. Non tocca righe. Va eseguito solo se si decide di annullarla.
do $ritorno$
declare
  firma regprocedure;
  prima text;
  dopo text;
begin
  for firma in select oid::regprocedure from pg_proc where strpos(prosrc, '/* CE_fattura_una_volta */')=1 loop
    select prosrc into strict prima from pg_proc where oid=firma;
    dopo := replace(prima, '/* CE_fattura_una_volta */ ', '');
    dopo := replace(dopo, 'coalesce(cc.tot, 0) - coalesce(dq.tot, 0) + coalesce(qf.tot, 0)', 'coalesce(cc.tot, 0) + coalesce(qf.tot, 0)');
    dopo := replace(dopo, 'public.e_nota_credito_ricevuta(fr.tipo_documento)', $q$fr.tipo_documento in ('TD04', 'passive_credit_note')$q$);
    dopo := regexp_replace(dopo, '\n    -- le quote della stessa fattura che ha già.*dq\.company_id = po\.company_id', '');
    if dopo ~ '\mdq\M' then raise exception 'Ritorno incompleto %', firma; end if;
    execute replace(pg_get_functiondef(firma), prima, dopo);
  end loop;
end
$ritorno$;
grant all on public.v_ordine_marginalita to anon;
