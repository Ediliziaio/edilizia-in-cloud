set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function private.ordine_riga_reale(p_id uuid)
returns public.orders language sql stable security definer set search_path = '' as $f$
  select o.* from public.orders o
   where o.id = p_id
     and (coalesce(auth.role(), '') not in ('authenticated', 'anon')
          or private.office_visible_order(o.id))
$f$;
revoke all on function private.ordine_riga_reale(uuid) from public, anon;
grant execute on function private.ordine_riga_reale(uuid) to authenticated, service_role;
comment on function private.ordine_riga_reale(uuid) is
  'La riga di orders coi valori VERI, per il codice server che ne ha bisogno dopo la revoca per colonna. A un utente collegato (authenticated) la da'' solo se la riga gli e'' visibile; agli altri ruoli (service_role, proprietario, pg_cron) sempre, come quando il codice leggeva la tabella. Non esposta da PostgREST (schema private): non va mai restituita a chi non ha «Venduto e importi». Migrazioni 20290801170000 e 20290801170300.';