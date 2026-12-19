create or replace function public.riconcilia_quota_sal(p_fattura uuid, p_sal uuid, p_movimento uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 f public.fatture_ricevute;
 s public.sal_subappaltatori;
 c public.company_costs;
 p public.prima_nota_entries;
 esito jsonb;
begin
 select * into strict f from public.fatture_ricevute where id=p_fattura for update;
 perform public.spesa_pagamento_autorizza(f.company_id);
 select * into strict s from public.sal_subappaltatori where id=p_sal and company_id=f.company_id
  and contratto_id=f.contratto_subappalto_id and id=f.sal_subappaltatore_id and stato in ('verificato','pagato') for update;
 select * into strict c from public.company_costs where id=f.company_cost_id and company_id=f.company_id for update;
 if c.is_paid or f.stato='rifiutata' or f.tipo_documento in ('TD04','passive_credit_note') or f.subappalto_acconto
  or exists(select from public.fatture_ricevute where id<>f.id and company_cost_id=c.id)
 then raise exception 'Fattura non riconciliabile o già saldata'; end if;
 select * into strict p from public.prima_nota_entries where id=p_movimento and company_id=s.company_id and sal_sub_id=s.id for update;
 if p.cost_id is not null or p.auto_source is distinct from 'sal_sub_payment' or p.direction is distinct from 'uscita'
 or p.scadenza_id is not null or p.reversal_of is not null or p.amount<=0
 or exists(select from public.prima_nota_entries where reversal_of=p.id)
 or not exists(select from public.sal_sub_pagamenti a where a.prima_nota_id=p.id and a.company_id=s.company_id and a.sal_id=s.id and a.importo=p.amount)
 then raise exception 'Movimento già utilizzato o non valido per il SAL'; end if;
 esito:=public.spesa_pagamento_sincronizza(c.id);
 if p.amount>coalesce((esito->>'residuo')::numeric,0) then raise exception 'Versamento superiore al residuo fattura'; end if;
 update public.prima_nota_entries set cost_id=c.id where id=p.id and company_id=c.company_id and cost_id is null;
 if not found then raise exception 'Versamento non aggiornabile'; end if;
 esito:=public.spesa_pagamento_sincronizza(c.id);
 update public.fatture_ricevute set updated_at=now() where id=f.id;
 return esito;
end $$;
revoke all on function public.riconcilia_quota_sal(uuid,uuid,uuid) from public,anon;
grant execute on function public.riconcilia_quota_sal(uuid,uuid,uuid) to authenticated;
