-- Rilettura per la commessa, inclusi i costi storici che conservano solo i nomi.
-- Riconcilia lo sconto di testata sul documento intero. Nessuna riscrittura di costi o fatture.
create or replace function public.parti_costi_commessa(p_ordine uuid, p_costi uuid[])
returns table(costo_id uuid, parti jsonb)
language sql stable security invoker set search_path = '' as $$
  with fonti as (
    select c.id, c.company_id, c.category, f.conto_generale_id, c.amount, a.q,
           f.righe, f.conti_righe, f.imponibile_totale, count(*) over (partition by c.id) as corrispondenze
    from public.company_costs c
    join public.orders o on o.company_id=c.company_id and o.id=p_ordine
    join public.fatture_ricevute f on f.company_cost_id=c.id and f.company_id=c.company_id
    left join lateral jsonb_array_elements(case when jsonb_typeof(c.allocations)='array'
      then c.allocations else '[]' end) a(q) on true
    where c.id=any(p_costi) and public.puo_vedere_costi(c.company_id) and c.annullato_il is null
      and (a.q->>'order_id'=p_ordine::text or (a.q is null and c.order_id=p_ordine))
  ), selezione as (
    select f.*, x.righe_scelte, x.conti, x.distinte, x.somma,
           case when jsonb_typeof(f.q->'righe')='array' then jsonb_array_length(f.q->'righe') end as richieste
    from fonti f
    cross join lateral (
      select jsonb_agg(jsonb_build_object('numero_linea',v.num,'imponibile',v.imp)) as righe_scelte,
        -- La chiave composta separa i conti omonimi e non espone riferimenti di altre aziende.
        jsonb_object_agg(v.num,jsonb_build_array(
          case when v.scelta like 'conto:%' and pc.id is null then null
               else coalesce(pc.descrizione,v.scelta,f.category) end,pc.id,pc.codice)::text) as conti,
        count(distinct v.num) as distinte,
        sum(case when v.imp ~ '^[+-]?[0-9]+([.][0-9]+)?$' then v.imp::numeric end) as somma
      from (
        select n.*, nullif(btrim(f.conti_righe->>n.num),'') as scelta from (
          select coalesce(nullif(btrim(r->>'numero_linea'),''),i::text) as num,
            coalesce(nullif(r->>'imponibile',''),nullif(r->>'prezzo_totale',''),
              nullif(r->>'totale_riga',''),nullif(r->>'totale',''),'0') as imp
          from jsonb_array_elements(case when jsonb_typeof(f.righe)='array' then f.righe else '[]' end)
            with ordinality t(r,i)
        ) n
      ) v
      left join public.contabilita_conti pc on pc.company_id=f.company_id and pc.id =
        case when v.scelta is null then f.conto_generale_id
             when v.scelta ~* '^conto:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then substring(v.scelta from 7)::uuid end
      where case when jsonb_typeof(f.q->'righe')='array'
        then v.num in (select jsonb_array_elements_text(f.q->'righe')) else true end
      having bool_and(v.imp ~ '^[+-]?[0-9]+([.][0-9]+)?$')
    ) x
    where f.corrispondenze=1 and jsonb_typeof(f.conti_righe)='object' and f.conti_righe<>'{}'::jsonb
  ), rettifica as (
    -- Come contabilita_righe_costo, assegna la differenza al conto generale solo
    -- per un documento intero. Una quota selettiva non può assorbire sconti di altri cantieri.
    select s.*, jsonb_build_array(coalesce(h.descrizione,s.category),h.id,h.codice)::text as testata,
      case when (s.richieste is null or (s.richieste=jsonb_array_length(s.righe)
             and abs((s.q->>'importo')::numeric)=abs(s.amount)))
           and s.somma<>0 and abs(s.amount)=abs(s.imponibile_totale)
           and not s.conti ? '__ce_testata'
        then round((abs(s.amount)-abs(s.somma))*sign(s.somma),2) else 0 end as differenza
    from selezione s
    left join public.contabilita_conti h on h.id=s.conto_generale_id and h.company_id=s.company_id
  )
  select s.id, (
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'categoria',(p->>'categoria')::jsonb->>0,
      'conto_generale_id',(p->>'categoria')::jsonb->>1,
      'codice_conto',(p->>'categoria')::jsonb->>2,
      'importo',p->'importo')) order by pos)
    from jsonb_array_elements(public.costo_ripartizione_da_righe(
      case when s.differenza=0 then s.righe_scelte else s.righe_scelte || jsonb_build_array(
        jsonb_build_object('numero_linea','__ce_testata','imponibile',s.differenza)) end,
      case when s.differenza=0 then s.conti else s.conti || jsonb_build_object('__ce_testata',s.testata) end,null,
      case when s.richieste is null then s.amount else sign(s.amount)*abs((s.q->>'importo')::numeric) end,
      s.company_id)) with ordinality t(p,pos)
  )
  from rettifica s where s.distinte>0 and s.distinte=jsonb_array_length(s.righe_scelte)
    and (s.richieste is null or (s.distinte=s.richieste and s.q->>'importo' ~ '^-?[0-9]+([.][0-9]+)?$'))
$$;
revoke all on function public.parti_costi_commessa(uuid,uuid[]) from public,anon;
grant execute on function public.parti_costi_commessa(uuid,uuid[]) to authenticated;
