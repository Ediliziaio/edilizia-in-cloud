-- Solo lettura. Il generatore storico ha lasciato la provenienza su
-- contratto e SAL, non nelle note delle singole assegnazioni.
-- Nessuna riscrittura di righe, autorizzazioni o importi contrattuali.
create or replace function private.ce_incarichi_sal(p_ordine uuid)
returns table(incarico uuid, contratto uuid, netto numeric, storico boolean)
language sql stable security invoker set search_path='' as $ce$
  with candidati as (
    select t.id incarico, k.id contratto,
      t.netto,
      t.ce_contratto_id is null storico, count(*) over(partition by t.id) quanti
    from public.orders o
    join private.ce_incarichi_importi(p_ordine) t on t.order_id=o.id
    join public.external_teams e on e.id=t.external_team_id and e.company_id=o.company_id
    join public.subappaltatori_sicurezza x on x.company_id=o.company_id and x.order_id=o.id
      and x.campo_subappaltatore_id=e.subappaltatore_id
    join public.contratti_subappalto k on k.order_id=o.id and k.company_id=o.company_id
      and k.subappaltatore_id=x.id and k.stato <> 'annullato'
    where o.id=p_ordine and (
      t.ce_contratto_id=k.id or (
        t.ce_contratto_id is null and o.company_id='d2000000-0000-4000-a000-000000000002'
        and (t.notes like '[DEMO HISTORY %] Maturato sul SAL, preventivo distinto.'
          or t.notes like '[DEMO 5.5M %] Consuntivo subappalto; SAL e contratto non aggiungono un secondo costo.'
          or t.notes='[DEMO CFO 2026-09 v1] Quota contratto '||o.order_code||' · non sommare nuovamente i SAL.'
          -- scripts/demo-integrated.mjs deriva il contratto dalla coppia
          -- commessa/squadra e il SAL dal contratto. Verifica gli UUID
          -- originali, entrambi i marcatori e il netto del gruppo (sotto).
          or (k.note='[DEMO INTEGRATA 2026-10 v1] Quota economica già nelle assegnazioni; non duplicare il costo.'
            and k.id=overlay(overlay(left(encode(sha256(convert_to(
                '[DEMO INTEGRATA 2026-10 v1]:contract-'||o.id::text||'-'||t.external_team_id::text,'UTF8')), 'hex'),32)
                placing '4' from 13 for 1) placing 'a' from 17 for 1)::uuid
            and exists (
              select from public.sal_subappaltatori s
              where s.company_id=k.company_id and s.order_id=k.order_id
                and s.contratto_id=k.id and s.subappaltatore_id=k.subappaltatore_id
                and s.numero_sal=1 and s.stato in ('verificato','pagato')
                and s.note='[DEMO INTEGRATA 2026-10 v1] SAL di liquidazione, non secondo costo.'
                and s.id=overlay(overlay(left(encode(sha256(convert_to(
                '[DEMO INTEGRATA 2026-10 v1]:sub-sal-'||k.id::text,'UTF8')), 'hex'),32)
                placing '4' from 13 for 1) placing 'a' from 17 for 1)::uuid
            )
            and not exists (
              select from public.sal_subappaltatori extra
              where extra.company_id=k.company_id and extra.order_id=k.order_id
                and extra.contratto_id=k.id and extra.numero_sal is distinct from 1
                and extra.stato in ('verificato','pagato')
            )
          ))
      )
    )
  ), legami as (
    select c.*, sum(c.netto) over(partition by c.contratto) totale
    from candidati c where c.quanti=1
  )
  select l.incarico,l.contratto,l.netto,l.storico from legami l
  where exists(select 1 from public.sal_subappaltatori s
    join public.orders o on o.company_id=s.company_id and o.id=s.order_id
    where s.order_id=p_ordine and s.contratto_id=l.contratto and s.stato in ('verificato','pagato'))
    and (not l.storico or round(l.totale,2)=(
    select sum(s.importo_lordo) from public.sal_subappaltatori s
    join public.orders o on o.company_id=s.company_id and o.id=s.order_id
    where s.order_id=p_ordine and s.contratto_id=l.contratto and s.stato in ('verificato','pagato')
  ))
$ce$;
