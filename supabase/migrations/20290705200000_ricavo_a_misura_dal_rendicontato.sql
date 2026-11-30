-- Una commessa «a misura» vale quello che rendiconti: la regola era già scritta nella scheda della
-- commessa (src/lib/appalto/rendiconto.ts, accordoCommessa) ma non nella vista che alimenta
-- Marginalità e Controllo di gestione. Risultato: la stessa commessa aveva due ricavi diversi —
-- 3.322 € nella scheda, 0 € nelle pagine d'azienda.
--
-- Regola PRUDENTE: il rendicontato vale solo dove non c'è un importo. Applicare la dottrina alla
-- lettera (a misura = sempre il rendicontato) avrebbe azzerato il ricavo di due commesse di aziende
-- vere, segnate «a misura» ma che i rendiconti non li usano: 620.542 € e 20.000 €.
-- Misurato prima: cambiano 8 commesse, tutte di un'azienda di prova, nessuna azienda vera.
--
-- Il testo della vista non si ricopia a mano (10.500 caratteri): si riscrive la sola espressione del
-- ricavo, con due guardie. Se la vista non ha più la forma attesa la migrazione si ferma con un
-- errore invece di rovinare i margini in silenzio.
do $$
declare
  v_def text;
  v_nuovo text;
  -- `rr_ricavo` è anche il segno che la modifica c'è già: serve a non applicarla due volte.
  v_expr constant text :=
    '(CASE WHEN o.valorizzazione = ''a_misura'' AND COALESCE(o.total_amount, 0) <= 0
           THEN COALESCE((SELECT sum(rr_ricavo.importo) FROM public.appalto_rendiconto_righe rr_ricavo
                           WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> ''bozza''), 0)
           ELSE o.total_amount END)';
begin
  select pg_get_viewdef('private.office_order_economics_base'::regclass, true) into v_def;

  if position('rr_ricavo' in v_def) > 0 then
    raise notice 'Il ricavo a misura è già al suo posto: niente da fare.';
    return;
  end if;
  if position('o.total_amount AS preventivo_contratto' in v_def) = 0 then
    raise exception 'La vista office_order_economics_base non ha la forma attesa: non la tocco.';
  end if;

  -- «preventivo_contratto» resta il concordato: si mette da parte e si rimette alla fine.
  v_nuovo := replace(v_def, 'o.total_amount AS preventivo_contratto', '@@CONTRATTO@@');
  if position('o.total_amount' in v_nuovo) = 0 then
    raise exception 'Nessun ricavo da sostituire nella vista: non la tocco.';
  end if;
  v_nuovo := replace(v_nuovo, 'o.total_amount', v_expr);
  v_nuovo := replace(v_nuovo, '@@CONTRATTO@@', 'o.total_amount AS preventivo_contratto');

  execute 'create or replace view private.office_order_economics_base as ' || v_nuovo;
end
$$;
