-- `private.ordine_riga_reale` deve servire anche il codice che gira senza JWT.
--
-- 20290801170000 l'ha creata con questo filtro:
--     where o.id = p_id and (coalesce(auth.role(),'') = 'service_role'
--                            or private.office_visible_order(o.id))
-- Giusto per un utente collegato e per il service role, ma lascia fuori il
-- contesto interno: un job `pg_cron`, un trigger lanciato da una manutenzione,
-- una funzione definer in una catena senza JWT. Lì `auth.role()` è nullo e
-- `office_visible_order` è falso (si appoggia a `auth.uid()`), quindi la
-- funzione non restituisce NIENTE — e chi la chiama non vede un errore, vede un
-- NULL. Misurato il 02/12/2026: `public.commessa_iva` chiamata senza JWT
-- restituiva `null` invece dell'IVA, mentre prima della modifica leggeva
-- `public.orders` e funzionava (chi gira come proprietario scavalca la RLS).
--
-- Un NULL silenzioso su un numero di IVA è il tipo di guasto che non si nota
-- finché non è su una fattura. Oggi non morde — le quattro funzioni che usano
-- questa helper (commessa_iva, create_contract_intervention,
-- riclassifica_righe_storiche, check71_verifica_erogazione) sono chiamate solo
-- come RPC dal browser col JWT, nessun job `pg_cron` e nessuna funzione SQL le
-- richiama (verificato) — ma la trappola va chiusa adesso, non quando qualcuno
-- aggiungerà il primo job.
--
-- Il filtro nuovo distingue le due cose:
--   * richiesta di un UTENTE (`authenticated`, o `anon` che qui non ha
--     comunque il permesso di esecuzione): serve la visibilità della riga,
--     esattamente come prima;
--   * qualunque altro ruolo (service_role, postgres, il proprietario sotto
--     `pg_cron`): la riga esce, come quando il codice leggeva la tabella.
-- Non allarga niente per gli utenti finali: `authenticated` resta legato a
-- `private.office_visible_order`.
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
