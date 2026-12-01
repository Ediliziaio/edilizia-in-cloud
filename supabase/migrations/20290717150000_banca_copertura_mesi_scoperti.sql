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
    return jsonb_build_object('permesso', false);
  end if;

  select least(
           (select min(f.data_fattura) from public.fatture_ricevute f where f.company_id = p_company_id),
           (select min(coalesce(r.scadenza, r.pagata_il)) from public.rate_fornitori r where r.company_id = p_company_id),
           (select min(b.booking_date) from public.bank_transactions b where b.company_id = p_company_id)
         )
    into v_attivita;

  v_dal := greatest(date_trunc('year', v_oggi)::date,
                    date_trunc('month', coalesce(v_attivita, v_oggi))::date);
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
    select n.mese, n.rn - row_number() over (order by n.mese) as isola
      from numerati n where n.movimenti = 0
  ), periodi as (
    select min(s.mese) as dal, max(s.mese) as ultimo_mese, count(*)::int as mesi
      from scoperti s group by s.isola
  ), periodi_chiusi as (
    select p.dal, p.mesi,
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
