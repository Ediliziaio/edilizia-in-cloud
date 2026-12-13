-- Lo stato della bolla rispetto alla merce, calcolato e mai scritto a mano (07/12/2026,
-- docs/piano-magazzino-bolla-fattura.md §2, lotto L1).
--
-- Una bolla è «da confermare» finché ha righe di merce arrivata che non sono diventate né giacenza né
-- materiale ricevuto in commessa. Il conto è quello di ddt_conferma_consegna: quantità della riga meno
-- le consegne già confermate e le quote collegate a ricezioni autonome; le righe passate dalla
-- procedura vecchia (movimento_id, o arrivo registrato senza consegne) sono chiuse.
--   caricata       righe aperte, caricata da meno di 2 giorni: nessuno deve ancora fare niente
--   da_confermare  righe aperte da 2 giorni o più: va confermata la consegna
--   confermata     nessuna riga aperta, nessuna fattura agganciata
--   fatturata      nessuna riga aperta, e la fattura la cita (fattura_ddt)
--   senza_righe    la bolla non ha righe con quantità: c'è solo la testata
-- «Discordante» arriva col confronto fattura-bolla (lotto L5).
--
-- Security invoker: si vedono solo le bolle che chi chiama vede già (RLS delle tabelle lette).
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Le quote delle ricezioni autonome non hanno GRANT per authenticated (le legge
-- ddt_ricezioni_documentali_riepilogo): qui solo la somma per riga, a chi accede all'azienda.
create or replace function public.ddt_quote_ricezioni_azienda(p_company uuid)
 returns table(ddt_riga_id uuid, quantita numeric)
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select q.ddt_riga_id, sum(q.quantita)
    from public.ricezione_autonoma_ddt_quote q
   where q.company_id = p_company
     and coalesce(public.user_can_access_company(p_company), false)
   group by q.ddt_riga_id;
$function$;

revoke all on function public.ddt_quote_ricezioni_azienda(uuid) from public, anon;
grant execute on function public.ddt_quote_ricezioni_azienda(uuid) to authenticated, service_role;

create or replace function public.ddt_stato_conferma(p_company uuid)
 returns table(ddt_id uuid, righe integer, righe_aperte integer, stato text)
 language sql
 stable
 security invoker
 set search_path to ''
as $function$
  with r as (
    select d.id as ddt_id, d.created_at, x.id as riga_id,
           coalesce(x.quantita, 0) as quantita,
           x.movimento_id is not null as vecchia,
           coalesce((select sum(c.quantita) from public.ddt_consegne c where c.riga_id = x.id), 0) as consegnata,
           coalesce(q.quantita, 0) as quota,
           x.arrivo_registrato_il is not null as arrivo
      from public.ddt_ricezione d
      join public.ddt_righe x on x.ddt_ricezione_id = d.id
      left join public.ddt_quote_ricezioni_azienda(p_company) q on q.ddt_riga_id = x.id
     where d.company_id = p_company
  ), per_bolla as (
    select r.ddt_id, min(r.created_at) as created_at,
           count(*) filter (where r.quantita > 0)::integer as righe,
           count(*) filter (where r.quantita > 0 and not r.vecchia
                              and not (r.arrivo and r.consegnata + r.quota = 0)
                              and r.quantita - r.consegnata - r.quota > 0.000001)::integer as righe_aperte
      from r group by r.ddt_id
  )
  select d.id,
         coalesce(p.righe, 0),
         coalesce(p.righe_aperte, 0),
         case
           when coalesce(p.righe, 0) = 0 then 'senza_righe'
           when p.righe_aperte > 0 and d.created_at > now() - interval '2 days' then 'caricata'
           when p.righe_aperte > 0 then 'da_confermare'
           when exists (select 1 from public.fattura_ddt f where f.ddt_ricezione_id = d.id) then 'fatturata'
           else 'confermata'
         end
    from public.ddt_ricezione d
    left join per_bolla p on p.ddt_id = d.id
   where d.company_id = p_company;
$function$;

comment on function public.ddt_stato_conferma(uuid) is
  'Stato di ogni bolla dell''azienda rispetto alla merce: caricata, da_confermare, confermata, fatturata, senza_righe. Righe aperte contate come ddt_conferma_consegna. Security invoker.';

revoke all on function public.ddt_stato_conferma(uuid) from public, anon;
grant execute on function public.ddt_stato_conferma(uuid) to authenticated, service_role;
