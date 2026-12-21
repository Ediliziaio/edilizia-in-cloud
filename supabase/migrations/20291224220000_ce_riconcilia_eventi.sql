-- Solo metadati e letture. Nessuna riscrittura di incarichi, SAL o movimenti.
alter table public.order_external_teams add column if not exists ce_contratto_id uuid;
alter table public.sal_records add column if not exists ce_base_importo text
  check (ce_base_importo in ('progressivo','periodo'));

-- I vincoli si applicano ai nuovi riferimenti, senza aggiornare lo storico.
create or replace function private.ce_valida_incarico()
returns trigger language plpgsql security invoker set search_path='' as $ce_link$
begin
  if not exists (
    select from public.orders o
    join public.external_teams e on e.company_id=o.company_id and e.id=new.external_team_id
    join public.subappaltatori_sicurezza x on x.company_id=o.company_id and x.order_id=o.id
      and x.campo_subappaltatore_id=e.subappaltatore_id
    join public.contratti_subappalto k on k.order_id=o.id and k.company_id=o.company_id
      and k.subappaltatore_id=x.id and k.stato <> 'annullato'
    where o.id=new.order_id and k.id=new.ce_contratto_id
  ) then raise exception 'Il contratto non corrisponde alla ditta e alla commessa' using errcode='23514'; end if;
  return new;
end
$ce_link$;
revoke all on function private.ce_valida_incarico() from public,anon,authenticated;
create or replace trigger ce_valida_incarico
  before insert or update of ce_contratto_id,order_id,external_team_id on public.order_external_teams
  for each row when (new.ce_contratto_id is not null) execute function private.ce_valida_incarico();

-- Un riferimento ha valore solo nella commessa, azienda e ditta di appartenenza.
-- La compatibilità con i vecchi generatori è confinata alla loro azienda
-- sintetica. Mai associare in base alla sola uguaglianza di due importi.
create or replace function private.ce_incarichi_sal(p_ordine uuid)
returns table(incarico uuid, contratto uuid, netto numeric, storico boolean)
language sql stable set search_path='' as $ce$
  with candidati as (
    select t.id incarico, k.id contratto,
      t.total_cost / nullif(1 + coalesce(t.vat_rate,0)/100,0) netto,
      t.ce_contratto_id is null storico, count(*) over(partition by t.id) quanti
    from public.orders o
    join public.order_external_teams t on t.order_id=o.id
    join public.external_teams e on e.id=t.external_team_id and e.company_id=o.company_id
    join public.subappaltatori_sicurezza x on x.company_id=o.company_id and x.order_id=o.id
      and x.campo_subappaltatore_id=e.subappaltatore_id
    join public.contratti_subappalto k on k.order_id=o.id and k.company_id=o.company_id
      and k.subappaltatore_id=x.id and k.stato <> 'annullato'
    where o.id=p_ordine and t.total_cost>0 and (
      t.ce_contratto_id=k.id or (
        t.ce_contratto_id is null and o.company_id='d2000000-0000-4000-a000-000000000002'
        and (t.notes like '[DEMO HISTORY %] Maturato sul SAL, preventivo distinto.'
          or t.notes like '[DEMO 5.5M %] Consuntivo subappalto; SAL e contratto non aggiungono un secondo costo.'
          or t.notes='[DEMO CFO 2026-09 v1] Quota contratto '||o.order_code||' · non sommare nuovamente i SAL.')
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
revoke all on function private.ce_incarichi_sal(uuid) from public,anon,authenticated;

-- Conserva firma, proprietario, ACL, autorizzazioni e regole sugli acconti del lettore.
-- Una fattura esplicitamente legata ha precedenza. Non trasferire al contratto
-- eccedenze delle quote già documentate su un singolo SAL.
do $patch$
declare
  api regprocedure := 'private.sal_sub_da_fatturare(uuid)'::regprocedure;
  testo text := pg_get_functiondef(api);
  ancora text := '  ), coperture AS (';
begin
  if strpos(testo,'private.ce_incarichi_sal(')>0 then return; end if;
  if (select md5(prosrc) from pg_proc where oid=api)<>'b22583eec17fd27193e5cb0bd3bdfa4f' or strpos(testo,ancora)=0 or strpos(testo,'private.ce_quote_attive(')=0 then
    raise exception 'Definizione di copertura SAL non riconosciuta';
  end if;
  execute replace(testo,ancora,$body$
    union all
    select l.contratto, null::uuid, false, l.netto
    from private.ce_incarichi_sal(p_order) l
    where not exists (select 1 from documenti d where d.order_external_team_id=l.incarico)
      and not exists (select 1 from documenti d where d.contratto_id=l.contratto
        and d.order_external_team_id is null)
$body$||ancora);
end
$patch$;

-- Un SAL di periodo contribuisce una volta. Con base mista o progressivi
-- duplicati il cumulativo è indeterminato. L'acconto non è produzione.
create or replace function private.ce_sal_cliente(p_ordine uuid)
returns table(id uuid, numero_sal integer, data_emissione date, stato text,
  importo_totale numeric, maturato_il date, installment_id uuid, periodo boolean, quota numeric)
language sql stable set search_path='' as $ce$
 with v as (
   select s.*,coalesce(s.ce_base_importo='periodo',
     s.company_id='d2000000-0000-4000-a000-000000000002'
       and s.note like '[DEMO CFO 2026-09 v1] SAL della rata, non cumulativo%',false) as di_periodo
   from public.sal_records s join public.orders o on o.id=s.order_id and o.company_id=s.company_id
   where o.id=p_ordine
 ), cumulati as (
   select v.*,sum(v.importo_totale) filter(where v.stato in ('approvato','firmato'))
      over(order by v.numero_sal) as cumulato,
      bool_and(v.di_periodo) filter(where v.stato in ('approvato','firmato')) over() as periodi,
      bool_or(v.di_periodo) filter(where v.stato in ('approvato','firmato')) over() as almeno_uno,
      count(*) filter(where v.stato in ('approvato','firmato')) over(partition by v.numero_sal) as copie
   from v
 )
 select c.id,c.numero_sal::integer,c.data_emissione::date,c.stato::text,
    case when c.stato not in ('approvato','firmato') then c.importo_totale
      when c.periodi<>c.almeno_uno or bool_or(c.copie>1 or
        (c.stato in ('approvato','firmato') and (c.numero_sal is null or c.importo_totale is null))) over() then null
      when c.di_periodo then c.cumulato else c.importo_totale end,
    c.maturato_il::date,c.installment_id,c.di_periodo,c.importo_totale
 from cumulati c
$ce$;
revoke all on function private.ce_sal_cliente(uuid) from public,anon,authenticated;

-- Anche il wrapper con RLS opera con i diritti del chiamante.
grant execute on function private.ce_sal_cliente(uuid), private.ce_incarichi_sal(uuid) to authenticated;

-- Nel piano finanziario la fattura già attribuita alla squadra resta la fonte
-- dell'uscita IVA compresa. Il contratto conserva maturato e residuo lavori.
do $patch$
declare
  api regprocedure := 'private.office_quadro_pagamenti_raw(uuid)'::regprocedure;
  testo text := pg_get_functiondef(api);
  chiave text;
begin
  if strpos(testo,'private.ce_incarichi_sal(')>0 then return; end if;
  if (select md5(prosrc) from pg_proc where oid=api)<>'aaa392833df1a14846c0730a66e54de6' then
    raise exception 'Definizione del quadro cambiata. Verificare la migrazione';
  end if;
  foreach chiave in array array['sal_cliente AS (','FROM public.sal_records s','s.importo_totale - coalesce(p.precedente, 0)',
    'WHERE c.order_id = p_order_id','uscite_sub_base AS (','round(importo * f, 2)','round(pagato * f, 2)',
    'FROM uscite_sub us) x','FROM public.order_external_teams oet','JOIN o ON o.id = ss.order_id AND o.company_id = ss.company_id' ] loop
    if strpos(testo,chiave)=0 then raise exception 'Quadro non riconosciuto (%)',chiave; end if;
  end loop;
  testo := replace(testo,'FROM public.sal_records s'||chr(10)||'    JOIN o ON o.id = s.order_id',
    'FROM private.ce_sal_cliente(p_order_id) s CROSS JOIN o');
  testo := replace(testo,'x.order_id = s.order_id AND x.id <> s.id','x.order_id = p_order_id and x.company_id=o.company_id AND x.id <> s.id');
  testo := replace(testo,'s.importo_totale - coalesce(p.precedente, 0)',
    'case when s.periodo then s.quota else s.importo_totale - coalesce(p.precedente, 0) end');
  testo := replace(testo,'WHERE c.order_id = p_order_id','WHERE c.annullato_il IS NULL AND (c.order_id = p_order_id');
  testo := replace(testo,chr(10)||'),'||chr(10)||'costi_calc AS (',chr(10)||')),'||chr(10)||'costi_calc AS (');
  testo := replace(testo,'WHERE frs.company_cost_id = c.id AND ks.order_id = p_order_id',
    'WHERE frs.company_cost_id = c.id AND ks.order_id = p_order_id and frs.company_id=c.company_id and ks.company_id=c.company_id
      and coalesce(frs.stato,'''') not in (''annullata'',''scartata'',''rifiutata'')');
  testo := replace(testo,'JOIN o ON o.id = ss.order_id AND o.company_id = ss.company_id',
    'JOIN o ON o.id = ss.order_id AND o.company_id = ss.company_id WHERE ss.stato IN (''verificato'',''pagato'')');
  testo := replace(testo,'uscite_sub_base AS (',$body$
legami_ce as materialized (select * from private.ce_incarichi_sal(p_order_id)),
coperto_ce as (
  select l.contratto, sum(c.amount) netto, sum(u.importo) lordo, sum(u.pagato) pagato
  from legami_ce l
  join costi c on c.order_external_team_id=l.incarico and c.purchase_order_id is null and c.quota=1
  join uscite_costi u on u.origine_id=c.id
  join lateral (
    select sum(case when f.tipo_documento in ('TD04','TD08','passive_credit_note')
      then -abs(f.imponibile_totale) else f.imponibile_totale end) as netto
    from public.fatture_ricevute f
    where f.company_cost_id=c.id and f.company_id=c.company_id
      and f.contratto_subappalto_id is null and f.sal_subappaltatore_id is null
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
  ) doc on doc.netto=c.amount
  group by l.contratto
),
uscite_sub_base AS ($body$);
  testo := replace(testo,'round(importo * f, 2)','case when assorbito then 0 else round(importo * f, 2) end');
  testo := replace(testo,'round(pagato * f, 2)','case when assorbito then 0 else round(pagato * f, 2) end');
  testo := replace(testo,'SELECT us.*, CASE WHEN us.reverse_charge',$body$
           SELECT us.*, (cov.netto=us.importo and us.importo>0 and
             ((cov.pagato=0 and us.pagato=0) or (cov.pagato=cov.lordo and us.pagato=us.importo))) as assorbito,
             CASE WHEN us.reverse_charge$body$);
  testo := replace(testo,'FROM uscite_sub us) x',
      'FROM uscite_sub us left join coperto_ce cov on cov.contratto=us.origine_id) x where assorbito is not true or contratto>maturato_lordo or ritenute>0');
  testo := replace(testo,'WHERE cc.order_external_team_id = oet.id)',
    'WHERE cc.order_external_team_id = oet.id AND cc.company_id=o.company_id AND cc.annullato_il IS NULL)');
  -- Conserva la precedenza finanziaria storica per gli incarichi ambigui.
  -- Un legame certo vale anche per un SAL approvato su un contratto in bozza.
  testo:=replace(testo,'AND NOT EXISTS (SELECT 1 FROM public.contratti_subappalto k',
    'and not exists (select from legami_ce l where l.incarico=oet.id)
     AND NOT EXISTS (SELECT 1 FROM public.contratti_subappalto k');
  if strpos(testo,'private.ce_sal_cliente(')=0 or strpos(testo,'as assorbito')=0 then
    raise exception 'Definizione uscite non riconosciuta';
  end if;
  execute testo;
end
$patch$;
