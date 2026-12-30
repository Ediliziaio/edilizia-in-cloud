-- Solo attività generate dai controlli. Nessun aggiornamento retroattivo.
alter table public.tasks add column if not exists verifica_sviluppo text;
create index if not exists tasks_verifica_sviluppo_attiva on public.tasks(company_id,order_id,verifica_sviluppo)
  where verifica_sviluppo is not null and status = 'da_fare';

-- La RPC esistente mantiene i vincoli fiscali. Questa operazione aggiunge il perimetro
-- della generale, il controllo di concorrenza e il totale esatto delle quote.
create or replace function public.sviluppo_ripartisci_fattura(
 p_generale uuid,p_fattura uuid,p_costo uuid,p_versione timestamptz,p_quote jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  azienda uuid;
  netto numeric;
  totale numeric;
  esito jsonb;
  costo record;
begin
  select company_id into azienda from public.commesse_generali
    where order_id=p_generale and modello='sviluppo';
  if azienda is null or auth.uid() is null or public.puo_registrare_costi(azienda) is not true
     or public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda) is not true then
    raise exception 'Operazione non consentita' using errcode='42501';
  end if;
  select imponibile_totale into netto from public.fatture_ricevute
    where id=p_fattura and company_id=azienda and company_cost_id=p_costo
      and coalesce(tipo_documento,'') not in ('TD04','TD08') for update;
  select amount,updated_at,allocations,order_id,quota_magazzino into costo
    from public.company_costs where id=p_costo and company_id=azienda and annullato_il is null for update;
  if not found or netto is null or netto<=0 or netto is distinct from costo.amount or p_versione is null
      or costo.updated_at is distinct from p_versione or coalesce(costo.quota_magazzino,0)<>0
      or exists(select from public.fatture_ricevute where company_cost_id=p_costo and id<>p_fattura) then
    raise exception 'Documento modificato o non ripartibile. Ricarica le fatture.' using errcode='P0001';
  end if;
  if costo.order_id is distinct from p_generale or coalesce(jsonb_array_length(costo.allocations),0)>0 then
    raise exception 'La fattura non è interamente sulla generale.' using errcode='22023';
  end if;
  if jsonb_typeof(p_quote) is distinct from 'array' or jsonb_array_length(p_quote)<2 then
    raise exception 'Seleziona almeno due unità.' using errcode='22023';
  end if;
  select sum((q->>'importo')::numeric) into totale from jsonb_array_elements(p_quote) q;
  if totale is distinct from netto or exists(
    select from jsonb_array_elements(p_quote) q
    where jsonb_typeof(q->'importo') is distinct from 'number' or (q->>'importo')::numeric<=0
      or round((q->>'importo')::numeric,2)<>(q->>'importo')::numeric
      or not exists(select from public.orders o join public.unita_immobiliari u
        on u.order_id=o.id and u.company_id=o.company_id and u.divisa_il is null
        where o.id=(q->>'order_id')::uuid and o.company_id=azienda and o.commessa_generale_id=p_generale and o.deleted_at is null)
  ) or (select count(distinct (q->>'order_id')::uuid) from jsonb_array_elements(p_quote) q)<>jsonb_array_length(p_quote) then
    raise exception 'Controlla importi e unità della commessa.' using errcode='22023';
  end if;
  select jsonb_agg(jsonb_build_object('order_id',(q->>'order_id')::uuid,'importo',(q->>'importo')::numeric) order by n)
    into p_quote from jsonb_array_elements(p_quote) with ordinality as x(q,n);
  select public.fattura_collega_commesse(p_fattura,p_quote,0,null) into esito;
  -- Anche le letture storiche che usano pct devono riprodurre la quota in centesimi.
  update public.company_costs c set allocations=(
    select jsonb_agg(q || jsonb_build_object('pct',round((q->>'importo')::numeric*100/netto,14)) order by n)
    from jsonb_array_elements(c.allocations) with ordinality as x(q,n)
  ) where c.id=p_costo and c.company_id=azienda and c.order_id is null
    and jsonb_array_length(c.allocations)=jsonb_array_length(p_quote)
    and (select sum((q->>'importo')::numeric) from jsonb_array_elements(c.allocations) q)=netto;
  if not found then raise exception 'Riparto non confermato'; end if;
  return esito;
end $$;
revoke all on function public.sviluppo_ripartisci_fattura(uuid,uuid,uuid,timestamptz,jsonb) from public,anon;
grant execute on function public.sviluppo_ripartisci_fattura(uuid,uuid,uuid,timestamptz,jsonb) to authenticated;
