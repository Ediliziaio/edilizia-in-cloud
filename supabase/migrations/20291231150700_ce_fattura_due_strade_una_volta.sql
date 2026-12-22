-- Conto economico, lotto 6 (22/12/2026). Nessuna riga riscritta: solo calcolo e permessi.
--
-- A10. Una fattura divisa fra più ordini ha una quota per ordine e un costo senza
-- ordine. Le funzioni pubbliche rifiutano il secondo legame, ma un aggiornamento
-- diretto di fatture_ricevute.purchase_order_id (o del costo) lo crea: il costo
-- finisce anche sull'ordine e lo stesso documento conta due volte. Dal costo
-- legato all'ordine si tolgono le quote della sua stessa fattura: il documento
-- vale una volta e la divisione scelta resta quella. Senza doppio legame non
-- c'è niente da togliere e nessun margine cambia.
--
-- A15. Le note di credito sono quelle di e_nota_credito_ricevuta() (TD04, TD08 e
-- le importate): qui c'era un secondo elenco, senza la TD08.
--
-- V01. Una nota di credito libera l'ordine: la merce resa non arriva più. Ma se la
-- nota annulla tutto un costo e sullo stesso ordine c'è poi un'altra fattura
-- (stessa data o dopo), la fattura è stata rifatta: quella parte dell'ordine
-- resta impegnata. Una fattura annullata e non ancora rifatta resta come prima.
-- Stessa regola di src/lib/orders/impegniAcquisti.ts.
--
-- A20. La vista del margine non serve a chi non è entrato: la lettura anonima
-- veniva già respinta, ma i privilegi c'erano tutti, scrittura compresa.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $oda$
declare
  api constant regprocedure := 'public.marginalita_costo_oda(uuid)'::regprocedure;
  firme regprocedure[] := array['public.marginalita_costo_oda()'::regprocedure];
  firma regprocedure;
  prima text;
  dopo text;
  suffisso text;
  filtro text;
  nota constant text := $q$fr.tipo_documento in ('TD04', 'passive_credit_note')$q$;
  somma constant text := 'coalesce(cc.tot, 0) + coalesce(qf.tot, 0)';
  credito constant text := 'coalesce(nc.tot, 0)';
  ancora constant text := 'on nc.purchase_order_id = po.id and nc.company_id = po.company_id';
begin
  -- Il corpo vero sta nelle copie chiamate dal lettore pubblico, da
  -- office_order_economics_base e da ordine_margine_valuta: si aggiornano
  -- quelle, mantenendo nome, proprietario e permessi.
  select prosrc into strict prima from pg_proc where oid = api;
  suffisso := substring(prima from 'private[.]commercial_raw_rpc_([0-9]+)');
  if suffisso is not null then
    if strpos(prima, 'commercial_guard_rpc_' || suffisso) = 0 then raise exception 'Instradamento ODA inatteso'; end if;
    firme := firme || array[('private.commercial_raw_rpc_' || suffisso || '(uuid)')::regprocedure,
                           ('private.commercial_rls_rpc_' || suffisso || '(uuid)')::regprocedure];
  else
    firme := array_append(firme, api);
  end if;

  foreach firma in array firme loop
    select prosrc into strict prima from pg_proc where oid = firma;
    if strpos(prima, '/* CE_fattura_una_volta */') > 0 then continue; end if;
    if strpos(prima, nota) = 0 or strpos(prima, somma) = 0 or strpos(prima, ancora) = 0
       or strpos(prima, credito) = 0
       or strpos(prima, 'c.annullato_il is null') = 0 then
      raise exception 'Definizione costo ODA inattesa %', firma;
    end if;
    filtro := case when firma = 'public.marginalita_costo_oda()'::regprocedure then ''
                   else 'p3.order_id = p_order_id and ' end;
    dopo := replace(prima, nota, 'public.e_nota_credito_ricevuta(fr.tipo_documento)');
    dopo := replace(dopo, somma, 'coalesce(cc.tot, 0) - coalesce(dq.tot, 0) + coalesce(qf.tot, 0)');
    dopo := replace(dopo, credito, '(coalesce(nc.tot, 0) - coalesce(rf.tot, 0))');
    dopo := replace(dopo, ancora, ancora || format($q$
    -- le quote della stessa fattura che ha già il costo su un ordine
    left join (select c.purchase_order_id, c.company_id, sum(q.importo) as tot
                 from public.company_costs c
                 join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                 join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                  and fr.stato = 'contabilizzata'
                 join public.fattura_ricevuta_ordini q on q.fattura_id = fr.id and q.company_id = fr.company_id
                where %1$sc.annullato_il is null
                group by c.purchase_order_id, c.company_id) dq
           on dq.purchase_order_id = po.id and dq.company_id = po.company_id
    -- le fatture annullate per intero e poi rifatte sullo stesso ordine
    left join (select z.purchase_order_id, z.company_id, sum(least(z.credito, coalesce(r.tot, 0))) as tot
                 from (select c.id, c.purchase_order_id, c.company_id, min(fr.data_fattura) as dal,
                              sum(abs(coalesce(fr.imponibile_totale, 0))) as credito
                         from public.company_costs c
                         join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                         join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                        where %1$sc.annullato_il is null and coalesce(c.amount, 0) <= 0.005
                          and public.e_nota_credito_ricevuta(fr.tipo_documento)
                        group by c.id, c.purchase_order_id, c.company_id) z
                 cross join lateral (
                   select sum(n.importo) as tot from (
                     select coalesce(fr.imponibile_totale, 0) as importo
                       from public.company_costs c
                       join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                      where c.purchase_order_id = z.purchase_order_id and c.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and not public.e_nota_credito_ricevuta(fr.tipo_documento) and fr.data_fattura >= z.dal
                     union all
                     select q.importo
                       from public.fattura_ricevuta_ordini q
                       join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
                       join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
                      where q.purchase_order_id = z.purchase_order_id and q.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and fr.data_fattura >= z.dal) n) r
                group by z.purchase_order_id, z.company_id) rf
           on rf.purchase_order_id = po.id and rf.company_id = po.company_id$q$, filtro));
    dopo := '/* CE_fattura_una_volta */ ' || dopo;
    execute replace(pg_get_functiondef(firma), prima, dopo);
    if (select prosrc from pg_proc where oid = firma) is distinct from dopo then
      raise exception 'Funzione ODA non aggiornata %', firma;
    end if;
  end loop;
end
$oda$;

revoke all on public.v_ordine_marginalita from anon;
