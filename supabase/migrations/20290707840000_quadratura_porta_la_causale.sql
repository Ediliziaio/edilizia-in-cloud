-- ============================================================================
-- La quadratura porta anche la causale della banca (30/11/2026)
-- ----------------------------------------------------------------------------
-- Un addebito senza nessuna rata accanto dice al titolare che dei soldi sono
-- usciti e che in piattaforma non c'è il costo. Ma quale costo? Finché la riga
-- diceva solo «1.593,87 € il 31/08», bisognava andare a cercarlo sull'estratto
-- conto. Con la causale della banca — «ADDEBITO SDD FINANZIAMENTI
-- MercedesBenzFiSerIT S.p.A.» — si riconosce in un secondo.
--
-- PERCHÉ LA CAUSALE GREZZA E NON IL NOME DEL FORNITORE. Su `bank_transactions`
-- il nome della controparte c'è come colonna (`creditor_name`), ma sui 56
-- addebiti SDD di Impresa Vulcano è vuoto in tutti e 56, e l'IBAN del creditore
-- pure. L'unica fonte è la descrizione, e lì il nome a volte c'è e a volte no:
--
--   ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.A.   → il nome c'è
--   ADDEBITO SDD I.V.N.G. S.p.a. N: 4646256986/23           → il nome c'è
--   SDD Core - Richiesta Incasso SEPA Wind Tre S.p.A.       → il nome c'è
--   SDD Core - Richiesta Incasso SEPA 176979/121026 35      → è un contratto
--   SDD Core - Richiesta Incasso SEPA 21015 LONATE POZZOLO  → è un paese
--   SDD Core - Richiesta Incasso SEPA RID 7098927 CTR 1     → è un numero RID
--
-- Un estrattore su queste righe scriverebbe «21015 LONATE POZ» come nome del
-- fornitore in un'email al titolare. È lo stesso difetto degli scarti del
-- +5935%: un dato che sembra preciso e non lo è, e che fa smettere di credere a
-- tutto l'avviso. Quindi si passa la causale COM'È: sono le parole della banca,
-- le stesse che il titolare ha sull'estratto conto, e non c'è niente da
-- indovinare. Se un giorno l'importatore riempirà `creditor_name`, quello sarà
-- il posto giusto da cui prenderlo.
--
-- La causale c'è solo quando la riga è UN movimento: per i RID sempre, per le
-- Ri.Ba. solo se quel giorno la distinta è una. Due distinte in un giorno
-- fanno una riga a totale, e una delle due causali sarebbe una mezza verità.
-- ============================================================================

-- Entrambe prendono una colonna in più: il tipo di ritorno cambia e vanno
-- ricreate, non sostituite.
drop function if exists public.riba_quadratura_distinte(uuid);
drop function if exists private.distinte_addebiti(uuid);

create or replace function private.distinte_addebiti(p_company_id uuid)
returns table(
  chiave         text,
  strumento      text,
  data_addebito  date,
  importo_banca  numeric,
  movimenti      integer,
  movimento_id   uuid,
  riconciliati   boolean,
  causale        text
)
language sql
stable
set search_path to ''
as $$
  with mov as (
    select case
             when b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%' then 'riba'
             -- La banca scrive «SDD Core», «SDD B2B» o «ADDEBITO SDD»: è il RID.
             when b.description ilike '%SDD%' then 'rid'
           end as strumento,
           b.id, b.booking_date, abs(b.amount) as importo,
           coalesce(b.reconciliation_status, '') = 'reconciled' as riconciliata,
           nullif(btrim(b.description), '') as causale
    from public.bank_transactions b
    where b.company_id = p_company_id and b.amount < 0 and b.booking_date is not null
      and (b.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N.%'
        or b.description ilike '%SDD%')
  )
  -- Le Ri.Ba.: un blocco per giorno. `movimento_id` e la causale ci sono solo
  -- se quel giorno il movimento è uno, perché con due non si sa da quale
  -- partire per chiudere, e una causale su due sarebbe una mezza verità.
  select 'riba:' || to_char(m.booking_date, 'YYYY-MM-DD'), 'riba', m.booking_date, sum(m.importo), count(*)::int,
         case when count(*) = 1 then (array_agg(m.id))[1] end,
         bool_and(m.riconciliata),
         case when count(*) = 1 then (array_agg(m.causale))[1] end
  from mov m where m.strumento = 'riba'
  group by m.booking_date
  union all
  -- I RID: un addebito per riga, che è come la banca li ha fatti.
  select 'rid:' || m.id, 'rid', m.booking_date, m.importo, 1, m.id, m.riconciliata, m.causale
  from mov m where m.strumento = 'rid';
$$;

revoke all on function private.distinte_addebiti(uuid) from public, anon, authenticated, service_role;

create or replace function public.riba_quadratura_distinte(p_company_id uuid)
returns table(
  riga            text,
  strumento       text,
  data_distinta   date,
  movimento_id    uuid,
  importo_banca   numeric,
  riconciliata    boolean,
  riba_nostre     integer,
  importo_nostro  numeric,
  scarto          numeric,
  scarto_pct      numeric,
  causale         text
)
language sql
stable
security definer
set search_path to ''
as $$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), addebiti as (
    select a.* from private.distinte_addebiti(p_company_id) a cross join permesso where permesso.puo
  ), rate as (
    select r.* from private.distinte_rate(p_company_id) r cross join permesso where permesso.puo
  ), per_gruppo as (
    select r.chiave, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga = 'distinta' group by 1
  ), resto as (
    select r.strumento, r.riga, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga <> 'distinta' group by 1, 2
  )
  select 'distinta', a.strumento, a.data_addebito, a.movimento_id, a.importo_banca, a.riconciliati,
         coalesce(g.quante, 0), coalesce(g.importo, 0),
         round(coalesce(g.importo, 0) - a.importo_banca, 2),
         case when a.importo_banca > 0
              then round((coalesce(g.importo, 0) - a.importo_banca) / a.importo_banca * 100, 1) end,
         a.causale
  from addebiti a left join per_gruppo g on g.chiave = a.chiave
  union all
  select r.riga, r.strumento, null::date, null::uuid, null::numeric, null::boolean,
         r.quante, r.importo, null::numeric, null::numeric, null::text
  from resto r
  order by 2, 1, 3;
$$;

revoke all on function public.riba_quadratura_distinte(uuid) from public, anon;
grant execute on function public.riba_quadratura_distinte(uuid) to authenticated, service_role;

comment on function public.riba_quadratura_distinte(uuid) is
  'Ogni addebito Ri.Ba. o RID della banca accanto alle rate che gli corrispondono, con lo scarto e la causale della banca. Una riga per strumento: le Ri.Ba. a blocchi di un giorno (la distinta), i RID un addebito per riga, accoppiato per importo esatto entro una settimana dalla scadenza e solo quando la scelta è unica. Il resto esce in tre righe a sé per strumento: futura, senza_distinta (l''arretrato e i RID senza addebito) e senza_data. La causale c''è solo quando la riga è un movimento solo.';

notify pgrst, 'reload schema';
