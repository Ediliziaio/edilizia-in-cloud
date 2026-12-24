-- Il consumo Distyra del mese per il pannello admin: Consumi per azienda → Banche.
--
-- La quota gratuita è una sola per tutta la piattaforma (10.000 al mese UTC, la stessa di QUOTA_MENSILE in
-- _shared/distyraArricchimento.ts). `usati` è lo stesso numero su cui si fermano gli arricchimenti; `prima` è la
-- parte letta nel portale il 24/12/2026, che nessuno può attribuire a una banca.
create or replace function public.admin_consumo_distyra() returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '10s' as $$
declare v_dal timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  if auth.uid() is null or not coalesce(public.has_role(auth.uid(), 'super_admin'::public.app_role), false)
     or coalesce(public.utente_bloccato(), true) then
    raise exception 'Accesso riservato al superadmin' using errcode = '42501';
  end if;
  return (
    with lotti as (
      select company_id, connection_id, sum(conteggiati) usati
        from public.distyra_arricchimenti where created_at >= v_dal and stato <> 'rettifica' group by 1, 2
    ), giri as (
      select l.id, l.connection_id, l.sync_type, l.status, l.started_at, l.error_message,
             l.movimenti_scaricati, l.movimenti_nuovi, l.movimenti_arricchiti,
             row_number() over (partition by l.connection_id order by l.started_at desc) recente
        from public.bank_sync_logs l join public.bank_connections c on c.id = l.connection_id and c.provider_slug = 'distyra'
       where l.started_at >= v_dal
    ), attivita as (
      select connection_id, count(*) giri, count(*) filter (where status = 'error') falliti,
             sum(movimenti_scaricati) scaricati, sum(movimenti_nuovi) nuovi,
             jsonb_agg(jsonb_build_object('id', id, 'quando', started_at, 'automatico', sync_type = 'scheduled', 'stato', status,
               'scaricati', movimenti_scaricati, 'nuovi', movimenti_nuovi, 'arricchiti', movimenti_arricchiti,
               'errore', case when status = 'error' then error_message end) order by started_at desc) filter (where recente <= 10) ultimi
        from giri group by 1
    ), banche as (
      select c.id::text id, c.company_id, c.institution_name banca, c.status = 'linked' collegata, c.last_sync_at, c.error_message,
             coalesce(l.usati, 0) usati, a.giri, a.falliti, a.scaricati, a.nuovi, a.ultimi
        from public.bank_connections c
        left join lotti l on l.connection_id = c.id
        left join attivita a on a.connection_id = c.id
       where c.provider_slug = 'distyra' and (c.status = 'linked' or l.usati > 0 or a.giri > 0)
      union all
      -- Il collegamento non c'è più, ma il suo consumo conta ancora nella quota.
      select 'rimossa-' || company_id, company_id, null, false, null, null, usati, null, null, null, null, null
        from lotti where connection_id is null
    )
    select jsonb_build_object(
      'quota', 10000, 'usati', public.distyra_consumo_mese(),
      'prima', (select coalesce(sum(conteggiati), 0) from public.distyra_arricchimenti where created_at >= v_dal and stato = 'rettifica'),
      'azzera', (v_dal at time zone 'UTC' + interval '1 month') at time zone 'UTC',
      'banche', coalesce((select jsonb_agg(jsonb_build_object(
        'id', b.id, 'company_id', b.company_id, 'azienda', coalesce(co.name, 'Azienda rimossa'), 'banca', b.banca, 'collegata', b.collegata,
        'ultima', b.last_sync_at, 'errore', b.error_message, 'usati', b.usati, 'giri', coalesce(b.giri, 0), 'falliti', coalesce(b.falliti, 0),
        'scaricati', b.scaricati, 'nuovi', b.nuovi, 'ultimi', coalesce(b.ultimi, '[]'::jsonb)
      ) order by b.usati desc, co.name, b.banca) from banche b left join public.companies co on co.id = b.company_id), '[]'::jsonb))
  );
end $$;
revoke all on function public.admin_consumo_distyra() from public, anon, authenticated, service_role;
grant execute on function public.admin_consumo_distyra() to authenticated;
