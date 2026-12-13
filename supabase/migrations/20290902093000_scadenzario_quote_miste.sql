-- Mantiene l'RPC security invoker, le sue autorizzazioni e le quote permesse
-- dal lettore bancario. I costi con più fatture non ricevono quote senza origine.
create or replace function public.scadenzario_rate_fornitori(p_company_id uuid)
returns table(id uuid, numero integer, scadenza date, importo numeric, metodo text, stato text,
  pagata_il date, updated_at timestamptz, residuo numeric, fattura_id uuid, numero_fattura text, fornitore text)
language sql stable security invoker set search_path='' as $function$
with permesso as (
  select public.ai_is_service_role()
    or public.user_can_read_accountant_company(p_company_id)
    or public.has_role(auth.uid(),'super_admin'::public.app_role)
    or (p_company_id=public.get_my_company_id() and (
      public.e_amministratore_di(p_company_id) or public.has_permission(auth.uid(),'can_view_prima_nota')
    )) as legge
), banca as materialized (
  select * from public.fornitore_quote_per_scadenze(p_company_id)
), rate as materialized (
  select r.*,c.supplier_id,c.is_paid, greatest(0,r.importo-coalesce(b.importo,0)) bisogno
  from public.rate_fornitori r
  join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
  left join banca b on b.rata_id=r.id and b.costo_id=c.id
  where r.company_id=p_company_id and r.stato<>'stornata' and c.annullato_il is null
), costi as (
  select company_cost_id, count(distinct fattura_ricevuta_id) documenti,
         coalesce(sum(bisogno) filter(where stato='pagata'),0) chiuso
    from rate group by 1
), quote_collegate as materialized (
  select distinct r.company_cost_id cost_id,b.transaction_id,b.prima_nota_id,b.matched_amount,b.id
  from public.bank_reconciliations b join rate r on r.company_id=b.company_id and
    (r.id=b.rata_fornitore_id or (b.rata_fornitore_id is null and r.fattura_ricevuta_id=b.fattura_ricevuta_id))
  where b.company_id=p_company_id and b.unmatched_at is null
    and b.payment_source->>'tipo' in ('quota_fornitore','rata_fornitore')
), per_transazione as (
  select cost_id,transaction_id,sum(matched_amount) banca
  from quote_collegate group by 1,2
), per_nota as (
  select cost_id,prima_nota_id,min(transaction_id::text)::uuid transaction_id
  from quote_collegate where prima_nota_id is not null group by 1,2
), movimenti as (
  select p.cost_id,coalesce(l.transaction_id,p.bank_transaction_id) tx,p.direction,p.amount,p.entry_date
  from public.prima_nota_entries p left join per_nota l on l.cost_id=p.cost_id and l.prima_nota_id=p.id
  where p.company_id=p_company_id and (select legge from permesso) and p.cost_id in (select company_cost_id from costi)
), per_movimento as (
  -- Su un movimento ripartito si sottrae la sovrapposizione una sola volta.
  select m.cost_id,max(m.entry_date) data,
    greatest(0,sum(case when m.direction='uscita' then m.amount else 0 end)-coalesce(q.banca,0))
    -sum(case when m.direction='uscita' then 0 else m.amount end) netto
  from movimenti m left join per_transazione q on q.cost_id=m.cost_id and q.transaction_id=m.tx
  group by m.cost_id,m.tx,q.banca
), pagamenti as (
  select cost_id,sum(netto) versato from per_movimento group by 1
), anticipi as materialized (
  select a.cost_id,sum(a.amount) versato
  from public.previsionale_compensazioni_anticipi(p_company_id,current_date) a
  where (select legge from permesso)
  group by a.cost_id
), fondi as materialized (
  select c.company_cost_id,case when permesso.legge and (c.documenti<=1 or b.importo is null)
    then greatest(0,coalesce(p.versato,0)+coalesce(b.importo,0)
      +coalesce(a.versato,0)-c.chiuso)
    end disponibile
  from costi c cross join permesso
  left join anticipi a on a.cost_id=c.company_cost_id
  left join pagamenti p on p.cost_id=c.company_cost_id
  left join banca b on b.costo_id=c.company_cost_id and b.rata_id is null
), ordinate as (
  select r.*,coalesce(sum(bisogno) filter(where stato<>'pagata') over (
    partition by company_cost_id order by scadenza nulls last,numero,id
    rows between unbounded preceding and 1 preceding),0) prima from rate r
)
select r.id,r.numero,nullif(r.scadenza,date '9999-12-31'),r.importo,r.metodo,
  case when r.is_paid and r.stato not in ('da_bloccare','richiamata') then 'pagata' else r.stato end,
  r.pagata_il,r.updated_at,
  case when r.is_paid or r.stato='pagata' then 0
       when r.importo is null or k.disponibile is null then null
       else round(greatest(0,r.bisogno-greatest(0,k.disponibile-r.prima)),2) end,
  f.id,f.numero_fattura,coalesce(nullif(f.cedente_ragione_sociale,''),s.name)
from ordinate r join fondi k on k.company_cost_id=r.company_cost_id
left join public.fatture_ricevute f on f.id=r.fattura_ricevuta_id and f.company_id=r.company_id
left join public.suppliers s on s.id=r.supplier_id and s.company_id=p_company_id
$function$;
revoke all on function public.scadenzario_rate_fornitori(uuid) from public,anon;
grant execute on function public.scadenzario_rate_fornitori(uuid) to authenticated, service_role;
