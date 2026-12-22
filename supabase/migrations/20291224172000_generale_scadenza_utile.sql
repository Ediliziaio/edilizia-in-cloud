-- Un solo job per tutte le generali. Il 30, oppure l'ultimo giorno di febbraio.
create or replace function private.generale_giorno_utile(giorno date)
returns boolean language sql immutable strict set search_path = '' as $$
  select extract(day from giorno) = 30 or
    (extract(month from giorno) = 2 and extract(day from giorno + 1) = 1)
$$;
revoke all on function private.generale_giorno_utile(date) from public, anon, authenticated;
select cron.schedule('generale-piano-fotografie', '30 21 28-30 * *',
  $$select case when private.generale_giorno_utile((now() at time zone 'Europe/Rome')::date)
    then public.generale_piano_fotografie_mensili(true) else 0 end$$);
