-- ============================================================================
-- «Quanto ho pagato a CANDIANI in Ri.Ba. quest'anno?» (07/12/2026)
-- ----------------------------------------------------------------------------
-- Il registro risponde per distinta: il 30 settembre la banca ha ritirato
-- 148.321,05 € e dentro c'erano 83 effetti. Ma le due domande che arrivano
-- davvero — quella del fornitore e quella del commercialista — sono per
-- FORNITORE e per NUMERO DI FATTURA, e attraverso le distinte, non dentro una.
-- Oggi si aprono le distinte una per una e si cerca a occhio.
--
-- Una funzione sola, perché le due domande sono la stessa vista da due lati:
--   · senza `p_fornitore` e senza `p_cerca` → l'elenco dei fornitori con
--     quanto è uscito, in quante distinte e l'ultima volta;
--   · con uno dei due → le righe: rata, fattura, scadenza, importo e la
--     distinta che l'ha portata via (con il suo movimento, per il link).
--
-- Niente logica nuova: le rate e la loro distinta vengono da
-- `private.distinte_rate` + `private.distinte_addebiti`, come il giro inverso
-- del 07/12; fornitore, numero e data della fattura da `v_riba_fornitori`.
-- Così i numeri non possono contraddire il registro.
--
-- Il permesso è quello del registro (`puo_vedere_costi`), e a chi non ce l'ha
-- torna un oggetto con `permesso: false` e le liste vuote, come
-- `distinte_registro`: le pagine sanno già leggerlo.
-- ============================================================================

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.distinte_fornitori(
  p_company_id uuid,
  p_dal date default null,
  p_al date default null,
  p_strumento text default null,
  p_cerca text default null,
  p_fornitore uuid default null
) returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), rate as (
    select r.rata_id, r.chiave
      from private.distinte_rate(p_company_id) r
     cross join permesso
     where permesso.puo and r.riga = 'distinta'
  ), addebiti as (
    select a.chiave, a.movimento_id, a.data_addebito, a.strumento
      from private.distinte_addebiti(p_company_id) a
     cross join permesso
     where permesso.puo
  ), unite as (
    select v.rata_id, v.supplier_id, v.fornitore, v.numero_fattura, v.data_fattura,
           v.numero_rata, v.scadenza, v.importo, v.order_code,
           a.movimento_id, a.data_addebito, a.strumento
      from rate r
      join addebiti a on a.chiave = r.chiave
      join public.v_riba_fornitori v on v.rata_id = r.rata_id
     where v.company_id = p_company_id
       and (p_dal is null or a.data_addebito >= p_dal)
       and (p_al is null or a.data_addebito <= p_al)
       and (p_strumento is null or a.strumento = p_strumento)
  ), cercate as (
    -- La ricerca guarda i tre modi in cui una persona nomina una riga: il
    -- fornitore, il numero della fattura, l'importo esatto.
    select u.* from unite u
     where p_cerca is null or btrim(p_cerca) = ''
        or u.fornitore ilike '%' || btrim(p_cerca) || '%'
        or u.numero_fattura ilike '%' || btrim(p_cerca) || '%'
        or (btrim(p_cerca) ~ '^[0-9]+([.,][0-9]+)?$'
            and round(u.importo, 2) = round(replace(btrim(p_cerca), ',', '.')::numeric, 2))
  ), scelte as (
    select c.* from cercate c
     where p_fornitore is null or c.supplier_id = p_fornitore
  )
  select jsonb_build_object(
    'permesso', (select puo from permesso),
    'fornitori', coalesce((
      select jsonb_agg(f order by f->>'totale' is null, (f->>'totale')::numeric desc)
        from (
          select jsonb_build_object(
                   'supplier_id', s.supplier_id,
                   'fornitore', coalesce(s.fornitore, 'Senza fornitore'),
                   'rate', count(*),
                   'distinte', count(distinct s.movimento_id),
                   'totale', round(sum(s.importo), 2),
                   'ultima', max(s.data_addebito)
                 ) as f
            from cercate s
           group by s.supplier_id, s.fornitore
        ) g
    ), '[]'::jsonb),
    'righe', case when p_fornitore is null and coalesce(btrim(p_cerca), '') = '' then '[]'::jsonb
      else coalesce((
        select jsonb_agg(r order by r->>'data_distinta' desc, (r->>'importo')::numeric desc)
          from (
            select jsonb_build_object(
                     'rata_id', s.rata_id,
                     'fornitore', s.fornitore,
                     'numero_fattura', s.numero_fattura,
                     'data_fattura', s.data_fattura,
                     'numero_rata', s.numero_rata,
                     'scadenza', s.scadenza,
                     'importo', round(s.importo, 2),
                     'commessa', s.order_code,
                     'movimento_id', s.movimento_id,
                     'data_distinta', s.data_addebito,
                     'strumento', s.strumento
                   ) as r
              from scelte s
             order by s.data_addebito desc, s.importo desc
             limit 300
          ) h
      ), '[]'::jsonb) end,
    'totali', (
      select jsonb_build_object(
               'fornitori', count(distinct coalesce(c.supplier_id::text, c.fornitore)),
               'rate', count(*),
               'distinte', count(distinct c.movimento_id),
               'totale', coalesce(round(sum(c.importo), 2), 0)
             ) from cercate c
    )
  );
$function$;

revoke all on function public.distinte_fornitori(uuid, date, date, text, text, uuid) from public, anon;
grant execute on function public.distinte_fornitori(uuid, date, date, text, text, uuid) to authenticated, service_role;

comment on function public.distinte_fornitori(uuid, date, date, text, text, uuid) is
  'Le Ri.Ba./RID uscite, viste per fornitore e cercabili per fornitore, numero di fattura o importo esatto, attraverso le distinte. Senza fornitore né ricerca dà solo l''aggregato; con uno dei due anche le righe, ognuna con la distinta che l''ha portata via. Permesso: puo_vedere_costi.';

NOTIFY pgrst, 'reload schema';
