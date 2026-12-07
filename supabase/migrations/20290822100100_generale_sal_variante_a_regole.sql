-- 07/12/2026 — «Emetti» del SAL di contratto (commessa generale) falliva con
-- «permission denied for table sal_records».
--
-- Trovato durante le simulazioni della fase 1 del piano SAL (docs/piano-sal-situazioni.md).
-- `generale_sal_crea`, `generale_sal_emetti` e `generale_sal_annulla` hanno due corpi: quello
-- da proprietario (`commercial_raw_rpc_*`, SECURITY DEFINER) e quello «a regole»
-- (`commercial_rls_rpc_*`, gira come l'utente), scelto da `commercial_rpc_restricted`. Per
-- emetti e annulla, che ricevono l'id del SAL e non quello di un'azienda, la scelta cade quasi
-- sempre sul corpo a regole. E il corpo a regole non può funzionare come utente:
--   - legge `select * from sal_records`, ma dal 09/11/2026 il browser non ha più la colonna
--     `importo_totale` (GRANT per colonna);
--   - scrive su `generale_sal` e `generale_sal_voci`, dove il browser non ha alcun GRANT di
--     scrittura.
-- Al 07/12/2026 falliva per il titolare dell'impresa del caso pilota (la bozza del SAL per
-- il comune committente) e per la Demo Azienda; l'ultimo SAL di contratto emesso è dell'11/11.
--
-- Correzione: il corpo a regole fa SOLO il controllo che gli spetta — la riga (il SAL, o la
-- commessa generale per crea) deve essere visibile e modificabile da chi chiama secondo le sue
-- regole RLS, comprese quelle per risorsa — e poi passa il lavoro al corpo da proprietario,
-- che rifà i controlli di permesso (`generale_sal_controlla`: `puo_modificare_commessa` e
-- `can_view_order_amounts` con `auth.uid()`). Il passaggio avviene con tre funzioni ponte,
-- perché i corpi da proprietario non sono eseguibili dal browser e restano così.
--
-- Idempotente.

set local lock_timeout = '3s';

-- I corpi si chiamano commercial_{raw,rls}_rpc_<OID della funzione pubblica>: l'OID dipende dal
-- database (in produzione 1044419 crea, 1044424 emetti, 1044426 annulla), quindi si calcola.

-- ── Ponti verso i corpi da proprietario ──────────────────────────────────────────────────
DO $migr$
DECLARE
  crea oid := 'public.generale_sal_crea(uuid,date,date,date,jsonb,text)'::regprocedure::oid;
  emetti oid := 'public.generale_sal_emetti(uuid)'::regprocedure::oid;
  annulla oid := 'public.generale_sal_annulla(uuid)'::regprocedure::oid;
  sql text;
BEGIN
  -- I due corpi esistono già col nome calcolato: senza, si creerebbero funzioni orfane.
  IF to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,date,date,date,jsonb,text)', crea)) IS NULL
     OR to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)', emetti)) IS NULL
     OR to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)', annulla)) IS NULL THEN
    RAISE EXCEPTION 'Corpi di generale_sal_crea/emetti/annulla mancanti' USING ERRCODE = '55000';
  END IF;
  EXECUTE replace(replace(replace($s0$
create or replace function private.generale_sal_crea_esegui(
  p_generale_id uuid, p_dal date, p_al date, p_data date, p_avanzamenti jsonb, p_note text)
returns uuid language plpgsql security definer set search_path to '' as $$
begin
  return private.commercial_raw_rpc_@CREA@(p_generale_id, p_dal, p_al, p_data, p_avanzamenti, p_note);
end $$;
$s0$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
  EXECUTE replace(replace(replace($s1$
create or replace function private.generale_sal_emetti_esegui(p_sal_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  return private.commercial_raw_rpc_@EMETTI@(p_sal_id);
end $$;
$s1$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
  EXECUTE replace(replace(replace($s2$
create or replace function private.generale_sal_annulla_esegui(p_sal_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform private.commercial_raw_rpc_@ANNULLA@(p_sal_id);
end $$;
$s2$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
END
$migr$;

revoke all on function private.generale_sal_crea_esegui(uuid, date, date, date, jsonb, text) from public, anon;
revoke all on function private.generale_sal_emetti_esegui(uuid) from public, anon;
revoke all on function private.generale_sal_annulla_esegui(uuid) from public, anon;
grant execute on function private.generale_sal_crea_esegui(uuid, date, date, date, jsonb, text) to authenticated;
grant execute on function private.generale_sal_emetti_esegui(uuid) to authenticated;
grant execute on function private.generale_sal_annulla_esegui(uuid) to authenticated;

-- ── Corpi a regole: controllo RLS, poi il ponte ─────────────────────────────────────────
DO $migr$
DECLARE
  crea oid := 'public.generale_sal_crea(uuid,date,date,date,jsonb,text)'::regprocedure::oid;
  emetti oid := 'public.generale_sal_emetti(uuid)'::regprocedure::oid;
  annulla oid := 'public.generale_sal_annulla(uuid)'::regprocedure::oid;
  sql text;
BEGIN
  -- I due corpi esistono già col nome calcolato: senza, si creerebbero funzioni orfane.
  IF to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,date,date,date,jsonb,text)', crea)) IS NULL
     OR to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)', emetti)) IS NULL
     OR to_regprocedure(format('private.commercial_rls_rpc_%s(uuid)', annulla)) IS NULL THEN
    RAISE EXCEPTION 'Corpi di generale_sal_crea/emetti/annulla mancanti' USING ERRCODE = '55000';
  END IF;
  EXECUTE replace(replace(replace($s0$
create or replace function private.commercial_rls_rpc_@CREA@(
  p_generale_id uuid, p_dal date, p_al date, p_data date default current_date,
  p_avanzamenti jsonb default '{}'::jsonb, p_note text default null)
returns uuid language plpgsql set search_path to 'public' as $$
begin
  -- La commessa generale dev'essere visibile a chi chiama con le sue regole.
  perform 1 from public.orders o where o.id = p_generale_id;
  if not found then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  return private.generale_sal_crea_esegui(p_generale_id, p_dal, p_al, p_data, p_avanzamenti, p_note);
end $$;
$s0$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
  EXECUTE replace(replace(replace($s1$
create or replace function private.commercial_rls_rpc_@EMETTI@(p_sal_id uuid)
returns jsonb language plpgsql set search_path to 'public' as $$
begin
  -- Il SAL dev'essere modificabile da chi chiama con le sue regole (FOR UPDATE = regole di UPDATE).
  perform 1 from public.sal_records s where s.id = p_sal_id for update;
  if not found then
    raise exception 'SAL di contratto non trovato.' using errcode = 'P0002';
  end if;
  return private.generale_sal_emetti_esegui(p_sal_id);
end $$;
$s1$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
  EXECUTE replace(replace(replace($s2$
create or replace function private.commercial_rls_rpc_@ANNULLA@(p_sal_id uuid)
returns void language plpgsql set search_path to 'public' as $$
begin
  perform 1 from public.sal_records s where s.id = p_sal_id for update;
  if not found then
    raise exception 'SAL di contratto non trovato.' using errcode = 'P0002';
  end if;
  perform private.generale_sal_annulla_esegui(p_sal_id);
end $$;
$s2$, '@CREA@', crea::text), '@EMETTI@', emetti::text), '@ANNULLA@', annulla::text);
END
$migr$;
