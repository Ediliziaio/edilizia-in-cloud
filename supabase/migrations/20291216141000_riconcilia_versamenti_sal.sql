create or replace function public.riconcilia_versamenti_sal(p_fattura uuid, p_sal uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
 f public.fatture_ricevute;
 s public.sal_subappaltatori;
 c public.company_costs;
 totale numeric;
begin
 select * into strict f from public.fatture_ricevute where id=p_fattura for update;
 perform public.spesa_pagamento_autorizza(f.company_id);
 select * into strict s from public.sal_subappaltatori where id=p_sal and company_id=f.company_id
  and contratto_id=f.contratto_subappalto_id and id=f.sal_subappaltatore_id for update;
 select * into strict c from public.company_costs where id=f.company_cost_id and company_id=f.company_id for update;
 if f.stato='rifiutata' or f.tipo_documento in ('TD04','passive_credit_note') or f.subappalto_acconto
  or exists(select from public.fatture_ricevute where id<>f.id and (sal_subappaltatore_id=s.id or company_cost_id=c.id))
 then raise exception 'Collegamento non univoco. Controlla le fatture del SAL.'; end if;
 if c.is_paid then raise exception 'Costo già saldato. Aggiorna la scheda.'; end if;
 totale:=public.spesa_pagamento_totale(c.id);
 if totale is null or totale<=0 or totale is distinct from s.pagato_registrato or totale is distinct from s.importo_netto
  or exists(select from public.prima_nota_entries where cost_id=c.id)
 then raise exception 'Il saldo non coincide o il costo ha già movimenti.'; end if;
 perform 1 from public.prima_nota_entries where sal_sub_id=s.id order by id for update;
 if totale is distinct from (select sum(p.amount) from public.prima_nota_entries p
   join public.sal_sub_pagamenti a on a.prima_nota_id=p.id and a.sal_id=s.id and a.importo=p.amount and a.company_id=s.company_id
   where p.company_id=s.company_id and p.sal_sub_id=s.id and p.auto_source='sal_sub_payment'
   and p.direction='uscita' and p.cost_id is null and p.scadenza_id is null and p.reversal_of is null
   and not exists(select from public.prima_nota_entries x where x.reversal_of=p.id))
 then raise exception 'Versamenti non interamente attribuibili a questa fattura.'; end if;
 update public.prima_nota_entries p set cost_id=c.id
 where p.company_id=s.company_id and p.sal_sub_id=s.id and p.cost_id is null and p.auto_source='sal_sub_payment'
 and p.direction='uscita' and p.scadenza_id is null and p.reversal_of is null
 and exists(select from public.sal_sub_pagamenti a where a.prima_nota_id=p.id and a.sal_id=s.id and a.importo=p.amount and a.company_id=s.company_id)
 and not exists(select from public.prima_nota_entries x where x.reversal_of=p.id);
 perform public.spesa_pagamento_sincronizza(c.id);
 if not exists(select from public.company_costs where id=c.id and is_paid) then raise exception 'Saldo non confermato'; end if;
 update public.fatture_ricevute set updated_at=now() where id=f.id;
end $$;
revoke all on function public.riconcilia_versamenti_sal(uuid,uuid) from public,anon;
grant execute on function public.riconcilia_versamenti_sal(uuid,uuid) to authenticated;
