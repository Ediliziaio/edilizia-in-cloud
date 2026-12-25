-- Costi da pagare delle commesse: ogni commessa scorreva i costi di tutte le aziende.
--
-- Misurato il 24/12/2026 in produzione: commesse_costi_da_pagare 1,2 s per 50 commesse, cioè 24 ms
-- l'una; 9 ms sono la lettura di tutta company_costs, perché «è della commessa OPPURE è ripartito
-- anche su di lei» non può usare un indice. Stesso difetto, più piccolo, sulla prima nota del costo.
-- I due casi si leggono separati, ciascuno col suo indice, e si uniscono. Stesse righe, stessi importi.
-- La stima dei mezzi (5 ms) ricalcolava ogni volta tutti i cantieri, anche per chi di mezzi non ne ha.
-- A parità di stato, scadenza e fornitore l'ordine delle uscite era casuale: ora segue la chiave.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100200_uscite_commessa_con_indice.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100200',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.oid='private.office_quadro_uscite_raw(uuid)'::regprocedure and strpos(p.prosrc,') scelti')=0
  on conflict do nothing;

create index if not exists company_costs_ripartiti_idx on public.company_costs (company_id)
  where jsonb_typeof(allocations)='array' and allocations<>'[]'::jsonb;

-- Con i permessi di chi chiama. Sta a parte perché una funzione aperta agli utenti che nomina la tabella delle
-- commesse insieme a una colonna di importi (qui l'IVA del costo) finisce in private.commessa_importi_lettori_scoperti,
-- e finché quella vista non è vuota nessuna azienda può configurare l'accesso commerciale.
create or replace function private.commessa_leggibile(p_order_id uuid) returns boolean
language sql stable set search_path='' as $f$ select exists(select 1 from public.orders o where o.id=p_order_id) $f$;
revoke all on function private.commessa_leggibile(uuid) from public,anon;
grant execute on function private.commessa_leggibile(uuid) to authenticated;

do $quadro$
declare v_ddl text; v_punti text[]:=array[
$p$    FROM public.company_costs c
    JOIN o ON o.company_id = c.company_id
   WHERE c.annullato_il IS NULL AND (c.order_id = p_order_id
      OR (jsonb_typeof(c.allocations) = 'array'
          AND c.allocations @> jsonb_build_array(jsonb_build_object('order_id', p_order_id::text)))
)),$p$,
$p$    FROM (SELECT x.id FROM public.company_costs x WHERE x.order_id = p_order_id
          UNION
          SELECT x.id FROM public.company_costs x JOIN o ON o.company_id = x.company_id
           WHERE jsonb_typeof(x.allocations) = 'array' AND x.allocations <> '[]'::jsonb
             AND x.allocations @> jsonb_build_array(jsonb_build_object('order_id', p_order_id::text))) scelti
    JOIN public.company_costs c ON c.id = scelti.id
    JOIN o ON o.company_id = c.company_id
   WHERE c.annullato_il IS NULL
),$p$,
$p$        FROM public.prima_nota_entries p
       WHERE p.company_id = c.company_id
         AND (p.cost_id = c.id OR EXISTS (SELECT 1 FROM public.scadenze d
                                           WHERE d.id = p.scadenza_id AND d.cost_id = c.id))$p$,
$p$        FROM (SELECT x.id FROM public.prima_nota_entries x WHERE x.cost_id = c.id
              UNION
              SELECT x.id FROM public.scadenze d JOIN public.prima_nota_entries x ON x.scadenza_id = d.id
               WHERE d.cost_id = c.id) mosse
        JOIN public.prima_nota_entries p ON p.id = mosse.id
       WHERE p.company_id = c.company_id$p$,
$p$                        u.scadenza NULLS LAST, u.controparte)$p$,
$p$                        u.scadenza NULLS LAST, u.controparte, u.chiave)$p$,
$p$  'mezzi_stimati', (SELECT jsonb_build_object('costo', m.costo_mezzi_stimato, 'mezzi', m.mezzi_usati, 'giorni', m.giorni_mezzo)
                      FROM public.v_ordine_costi_mezzi_stimati m WHERE m.order_id = p_order_id LIMIT 1)$p$,
$p$  -- La vista calcola i mezzi di tutti i cantieri: si legge solo se la commessa ne ha, altrimenti è zero.
  'mezzi_stimati', CASE
     WHEN EXISTS (SELECT 1 FROM public.mezzi_assegnazioni x WHERE x.order_id = p_order_id)
       OR EXISTS (SELECT 1 FROM public.mezzi_allocazioni x WHERE x.order_id = p_order_id)
       OR EXISTS (SELECT 1 FROM public.rapportino_mezzi_costi x WHERE x.order_id = p_order_id) THEN
       (SELECT jsonb_build_object('costo', m.costo_mezzi_stimato, 'mezzi', m.mezzi_usati, 'giorni', m.giorni_mezzo)
          FROM public.v_ordine_costi_mezzi_stimati m WHERE m.order_id = p_order_id LIMIT 1)
     WHEN private.commessa_leggibile(p_order_id) THEN jsonb_build_object('costo', 0::numeric, 'mezzi', 0, 'giorni', 0) END$p$];
begin
  v_ddl:=pg_get_functiondef('private.office_quadro_uscite_raw(uuid)'::regprocedure);
  if strpos(v_ddl,') scelti')=0 then
    for i in 1..4 loop
      if (length(v_ddl)-length(replace(v_ddl,v_punti[2*i-1],'')))<>length(v_punti[2*i-1]) then
        raise exception 'Quadro delle uscite: punto % non riconosciuto',i;
      end if;
      v_ddl:=replace(v_ddl,v_punti[2*i-1],v_punti[2*i]);
    end loop;
    execute v_ddl;
  end if;
  if exists(select 1 from private.commessa_importi_lettori_scoperti where funzione like 'private.office\_quadro\_uscite\_raw(%') then
    raise exception 'Quadro delle uscite: legge gli importi delle commesse dalla tabella grezza: bloccherebbe l''accesso commerciale';
  end if;
end $quadro$;
