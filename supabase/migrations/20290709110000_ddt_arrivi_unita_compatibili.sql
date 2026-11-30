-- La registrazione legacy sommava quantità OCR senza controllare le unità.
-- La guardia precede ogni arrivo: una riga incompatibile annulla l'intera operazione.
-- Il corpo e i permessi già installati restano quelli della versione corrente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $migrazione$
declare
  definizione text := pg_get_functiondef('public.bolla_registra_arrivo(uuid)'::regprocedure);
  punto text := E'  for v_po in\n    select x.po_id,';
  guardia text := $guardia$
  -- ddt_arrivo_guardia_unita_v1: prima delle somme e di qualsiasi scrittura.
  perform r.id
    from public.ddt_righe r
    join public.purchase_order_items p on p.id = r.purchase_order_item_id
    join public.purchase_orders po on po.id = p.purchase_order_id
   where r.ddt_ricezione_id = p_ddt
   order by po.id, p.id, r.id
   for update of r, p, po;

  if exists (
    select 1 from public.ddt_righe r
    join public.purchase_order_items p on p.id = r.purchase_order_item_id
    join public.purchase_orders po on po.id = p.purchase_order_id
    where r.ddt_ricezione_id = p_ddt
      and (r.company_id is distinct from v_company or p.company_id is distinct from v_company or po.company_id is distinct from v_company)
  ) then
    raise exception 'Il collegamento tra DDT e ordine appartiene a un’altra azienda' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.ddt_righe r
    join public.purchase_order_items p on p.id = r.purchase_order_item_id
    join public.purchase_orders po on po.id = p.purchase_order_id
    where r.ddt_ricezione_id = p_ddt and r.arrivo_registrato_il is null
      and coalesce(r.quantita, 0) > 0 and po.status <> 'annullato'
      and not public.riga_e_su_misura(p.order_item_id)
      and (public.ddt_unita(r.unita_misura) = '' or public.ddt_unita(p.unit_of_measure) = ''
        or public.ddt_unita(r.unita_misura) is distinct from public.ddt_unita(p.unit_of_measure))
  ) then
    raise exception 'Unità di misura diverse o mancanti: verifica le righe del DDT e dell’ordine prima di registrare l’arrivo' using errcode = '22023';
  end if;

$guardia$;
begin
  if position('ddt_arrivo_guardia_unita_v1' in definizione) > 0 then return; end if;
  -- Fallisce se la funzione è cambiata: nessuna sostituzione silenziosa del codice di produzione.
  if position(punto in definizione) = 0 then
    raise exception 'Guardia UM non installata: il corpo di bolla_registra_arrivo è cambiato';
  end if;
  execute replace(definizione, punto, guardia || punto);
end;
$migrazione$;
