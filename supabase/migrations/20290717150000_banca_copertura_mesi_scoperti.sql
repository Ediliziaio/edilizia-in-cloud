-- ============================================================================
-- I mesi che la banca non copre devono dirsi (01/12/2026) — lotto 5
-- ----------------------------------------------------------------------------
-- Il collegamento bancario di Impresa Vulcano parte dal 19 agosto 2026. Da
-- gennaio al 18 agosto la quadratura non poteva confrontare NIENTE, e taceva:
-- nessuna distinta fuori soglia, nessuna uscita non abbinata, riquadro muto.
-- Il silenzio sembrava «tutto a posto», ed è così che 151.036,59 € di pagamenti
-- sono cresciuti per otto mesi senza che nessuno se ne accorgesse.
--
-- È la stessa famiglia del typecheck che risponde «exit 0» senza aver compilato
-- e della contabilità generale accesa senza piano dei conti: un controllo che
-- sembra verde perché non ha guardato. Un controllo che non può guardare deve
-- dirlo.
--
-- `banca_copertura(azienda)` dice, mese per mese, se in banca ci sono movimenti,
-- e raggruppa i mesi vuoti in periodi leggibili: su Vulcano un periodo solo,
-- dal 01/01/2026 al 18/08/2026. L'estremo destro non è la fine del mese ma il
-- giorno prima del primo movimento che la banca ha portato: «al 18 agosto» è
-- quello che il titolare può verificare sull'estratto conto.
--
-- Tre scelte, e il motivo:
--
--  1. **La finestra parte dal 1° gennaio dell'anno in corso**, e non prima del
--     mese della prima attività in piattaforma. Non si va a chiedere l'estratto
--     conto del 2023 a nessuno; e a un'azienda entrata a marzo non si rimprovera
--     gennaio.
--  2. **Il mese in corso non si valuta.** Il 2 dicembre non c'è niente da dire
--     su dicembre: un avviso che suona il primo del mese è un avviso che si
--     impara a ignorare.
--  3. **Senza permesso sui costi non si restituiscono zeri.** `permesso: false`
--     e nessun numero: zero vorrebbe dire «coperto», che è la bugia da cui
--     nasce tutto questo.
-- ============================================================================

create or replace function public.banca_copertura(p_company_id uuid)
returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_dal date;
  v_al date;
  v_attivita date;
  v_esito jsonb;
begin
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.puo_vedere_costi(p_company_id)) then
    -- Niente conteggi: un numero senza permesso sarebbe uno zero, e uno zero
    -- qui si legge «la banca copre tutto».
    return jsonb_build_object('permesso', false);
  end if;

  -- Il primo giorno in cui questa azienda ha qualcosa da confrontare.
  select least(
           (select min(f.data_fattura) from public.fatture_ricevute f where f.company_id = p_company_id),
           (select min(coalesce(r.scadenza, r.pagata_il)) from public.rate_fornitori r where r.company_id = p_company_id),
           (select min(b.booking_date) from public.bank_transactions b where b.company_id = p_company_id)
         )
    into v_attivita;

  v_dal := greatest(date_trunc('year', v_oggi)::date,
                    date_trunc('month', coalesce(v_attivita, v_oggi))::date);
  -- Fino alla fine del mese scorso: il mese in corso è ancora in volo.
  v_al := (date_trunc('month', v_oggi) - interval '1 day')::date;

  with mov as (
    select b.booking_date
      from public.bank_transactions b
     where b.company_id = p_company_id and b.booking_date is not null
  ), mesi as (
    select g::date as mese
      from generate_series(v_dal, greatest(v_al, v_dal), interval '1 month') g
     where v_al >= v_dal
  ), conteggi as (
    select x.mese,
           (select count(*) from mov v
             where v.booking_date >= x.mese and v.booking_date < (x.mese + interval '1 month')::date)::int as movimenti
      from mesi x
  ), numerati as (
    select c.*, row_number() over (order by c.mese) as rn from conteggi c
  ), scoperti as (
    -- Isole di mesi vuoti consecutivi: la differenza fra le due numerazioni è
    -- costante dentro un'isola.
    select n.mese, n.rn - row_number() over (order by n.mese) as isola
      from numerati n where n.movimenti = 0
  ), periodi as (
    select min(s.mese) as dal, max(s.mese) as ultimo_mese, count(*)::int as mesi
      from scoperti s group by s.isola
  ), periodi_chiusi as (
    select p.dal, p.mesi,
           -- Il giorno prima del primo movimento che la banca porta dopo il
           -- periodo. Dove non ne porta nessuno, la fine del mese.
           coalesce(
             (select min(v.booking_date) - 1 from mov v
               where v.booking_date >= (p.ultimo_mese + interval '1 month')::date),
             (p.ultimo_mese + interval '1 month' - interval '1 day')::date
           ) as al
      from periodi p
  )
  select jsonb_build_object(
    'permesso', true,
    'dal', v_dal,
    'al', v_al,
    'mesi', (select count(*) from conteggi),
    'mesi_scoperti', (select coalesce(sum(p.mesi), 0) from periodi p),
    'movimenti', (select count(*) from mov),
    'primo_movimento', (select min(v.booking_date) from mov v),
    'ultimo_movimento', (select max(v.booking_date) from mov v),
    'conti', (select count(*) from public.bank_accounts a
               where a.company_id = p_company_id and coalesce(a.is_active, true)),
    'conti_manuali', (select count(*) from public.bank_accounts a
                       where a.company_id = p_company_id and a.is_manual and coalesce(a.is_active, true)),
    'periodi', (select coalesce(jsonb_agg(jsonb_build_object('dal', c.dal, 'al', c.al, 'mesi', c.mesi)
                                          order by c.dal), '[]'::jsonb)
                  from periodi_chiusi c),
    'elenco', (select coalesce(jsonb_agg(jsonb_build_object('mese', c.mese, 'movimenti', c.movimenti)
                                         order by c.mese), '[]'::jsonb)
                 from conteggi c)
  ) into v_esito;

  return v_esito;
end;
$function$;

revoke all on function public.banca_copertura(uuid) from public, anon;
grant execute on function public.banca_copertura(uuid) to authenticated, service_role;

comment on function public.banca_copertura(uuid) is
  'Mese per mese, se in banca ci sono movimenti per questa azienda, e i mesi vuoti raggruppati in periodi («dal 01/01/2026 al 18/08/2026»). La finestra parte dal 1° gennaio dell''anno in corso, non prima del mese della prima attività, e finisce con il mese scorso. Senza il permesso sui costi restituisce permesso:false e nessun numero: uno zero si leggerebbe «coperto».';

notify pgrst, 'reload schema';
