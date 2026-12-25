-- Solo clone del lotto dopo il riparto 60/40 di due originali.
begin read only;
set local request.jwt.claim.sub='d3000000-0000-4000-a000-000000000011';
set local role authenticated;
do $$
declare
 c uuid:='d3000000-0000-4000-a000-000000000001';
 f record;
 n int:=0;
begin
 if get_my_company_id() is distinct from c then raise exception 'Demo assente'; end if;
 for f in select r.id,r.company_cost_id,r.totale_documento,cost.allocations,cost.amount
          from fatture_ricevute r join company_costs cost on cost.id=r.company_cost_id and cost.company_id=r.company_id
          where r.company_id=c and exists(select from estere_allegati a where a.ricevuta=r.id and a.company_id=c)
 loop
  n:=n+1;
  if (f.amount=f.totale_documento and jsonb_array_length(f.allocations)=2
      and (select count(distinct o.id)=2 and sum(q.importo)=f.amount
           and max(q.importo)=round(f.amount*0.60,2)
           from jsonb_to_recordset(f.allocations) q(order_id uuid,importo numeric)
           join orders o on o.id=q.order_id and o.company_id=c)
      and (select count(*)=1 and sum(amount)=f.amount from scadenzario_fonti(c) where cost_id=f.company_cost_id or fattura_ricevuta_id=f.id)
      and (select count(*)=2 from estere_allegati where ricevuta=f.id and company_id=c)) is not true
  then raise exception 'Riparto o scadenza incoerente'; end if;
 end loop;
 if n<>2 then raise exception 'Attesi due riparti, trovati %',n; end if;
 raise notice 'Due riparti coerenti, scadenze uniche e allegati conservati';
end $$;
rollback;
