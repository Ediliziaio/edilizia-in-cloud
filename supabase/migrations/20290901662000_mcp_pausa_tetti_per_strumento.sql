-- MCP: interruttore generale di pausa (azienda/piattaforma) + tetti per strumento e per
-- destinatario sui collegamenti OAuth (sezione 9 del masterprompt MP-MCP, "Paletti per
-- l'agente" — due paletti indipendenti).
--
-- 1) INTERRUTTORE GENERALE
-- Oggi la sola leva è mcp_oauth_grants.revoked_at, un collegamento alla volta. Serve un
-- modo per metterli TUTTI in pausa in un colpo (es. un incidente di prompt-injection):
--   - public.companies.mcp_collegamenti_in_pausa boolean, per l'ambito 'azienda';
--   - platform_settings.key='mcp_collegamenti_piattaforma_in_pausa' (non segreto: niente
--     _key/_secret/_token/_pass/_password, letto direttamente dalla tabella), per l'ambito
--     'piattaforma'.
-- Punto d'innesto: mcp_authorize_principal, PRIMA del controllo super_admin — esattamente
-- dove un collegamento revocato già fa fallire v_actor is null. Così la pausa blocca TUTTO
-- (lettura e scrittura, consulente/proponi/operativo) con un solo punto di modifica, senza
-- toccare index.ts, e blocca anche un eventuale collegamento del super_admin scoped a
-- un'azienda in pausa (la pausa azienda non ha eccezioni "di ruolo", come una revoca).
-- La pausa piattaforma e quella di un'azienda sono indipendenti: metterne una non tocca
-- l'altra (provato).
--
-- RPC separata (SECURITY DEFINER, non passa da mcp_authorize_principal, che pretende un
-- kind/id di un collegamento già esistente): public.mcp_collegamenti_pausa_imposta(
-- p_company_id, p_ambito, p_in_pausa). Autorizzata solo a mcp_e_admin_azienda() per l'ambito
-- 'azienda', solo a super_admin per l'ambito 'piattaforma' — stesso schema di
-- agente_azioni_lista/agente_azione_decidi nella migrazione precedente. La lettura dello
-- stato non serve una RPC dedicata: companies ha già il GRANT di colonna per
-- authenticated, protetto dalle policy RLS riga per riga già esistenti su companies (la
-- propria azienda, un admin multi-azienda, ecc.); platform_settings non è overridata per
-- questa chiave, quindi solo il super_admin la rilegge via select diretto (la pagina
-- Integrazioni per l'ambito piattaforma la vede comunque solo lui).
--
-- 2) TETTI PER STRUMENTO E PER DESTINATARIO
-- Oltre ai tre tetti esistenti (per-minuto, per-giorno, azioni sensibili/giorno, letti
-- dalla riga del collegamento), due nuovi SOLO su mcp_oauth_grants (le chiavi API non
-- hanno equivalente: scelta del masterprompt, i connettori AI passano da OAuth):
--   - tetto_per_strumento jsonb, es. {"invia_email": 50} — al massimo N chiamate/24h a
--     quello strumento con quel collegamento;
--   - tetto_destinatario_giorno integer — al massimo N chiamate/24h verso lo STESSO
--     destinatario, qualunque strumento, ma sempre con quel collegamento (non tra
--     collegamenti diversi: un tetto per-connettore, come i tre esistenti).
-- index.ts calcola già tool_name e destinatario lato TypeScript; mcp_tool_requests riceve
-- due colonne nuove NULLABILI (ALTER TABLE... ADD COLUMN IF NOT EXISTS, mai un secondo
-- CREATE TABLE — vedi CLAUDE.md) per poter contare, non una tabella di log separata.
-- mcp_reserve_tool_call resta in un'unica transazione col lock advisory di sempre; i due
-- parametri nuovi sono opzionali e in coda, quindi un index.ts non ancora aggiornato
-- continua a funzionare esattamente come oggi (nessun tetto nuovo si applica senza
-- tool_name/destinatario). Firma cambiata (10 parametri invece di 8): la funzione va
-- DROPpata esplicitamente prima di ricrearla, altrimenti CREATE OR REPLACE aggiungerebbe
-- un overload ambiguo invece di sostituirla (mcp_reserve_tool_call non è mai chiamata da
-- PostgREST — solo service_role/postgres hanno EXECUTE — quindi il drop è sicuro: nessuna
-- sessione client tiene un riferimento al vecchio overload).
--
-- "La riga appena creata non esiste ancora" (CLAUDE.md): non si applica. Nessuna delle
-- funzioni qui sotto è un INSERT...RETURNING passato da una regola RLS — sono tutte
-- SECURITY DEFINER di proprietà di `postgres`, che bypassa RLS come da sempre per questa
-- famiglia di funzioni (mcp_tool_requests ha RLS attiva e ZERO policy: è chiusa del tutto,
-- letta e scritta solo da qui). Verificato: nessuna nuova regola RLS introdotta.
--
-- Funzioni esposte ad anon: nessuna delle funzioni nuove ha un GRANT ad anon o PUBLIC;
-- v_funzioni_aperte_ad_anon non si tocca.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────── 1. Interruttore generale ─────────────────────────
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS mcp_collegamenti_in_pausa boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.companies.mcp_collegamenti_in_pausa IS
  'Interruttore generale: true blocca TUTTI i collegamenti MCP (OAuth e chiavi API) di questa azienda, come se fossero revocati. Si legge/scrive con mcp_collegamenti_pausa_imposta().';

-- Nessun INSERT massivo: companies ha 177 righe, l'ALTER con DEFAULT costante è istantaneo
-- (Postgres non riscrive la tabella per un DEFAULT non-volatile da PG11+).

CREATE OR REPLACE FUNCTION public.mcp_authorize_principal(p_kind text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid; v_company uuid; v_ambito text;
begin
  if p_kind = 'api_key' then
    select k.created_by, k.company_id into v_actor, v_company from public.api_keys k
    where k.id = p_id and k.is_active and (k.expires_at is null or k.expires_at > now());
    v_ambito := 'azienda';
  elsif p_kind = 'oauth' then
    select g.user_id, g.company_id, g.ambito into v_actor, v_company, v_ambito from public.mcp_oauth_grants g
    where g.id = p_id and g.revoked_at is null;
  else return false;
  end if;

  -- Interruttore generale: tratta una pausa esattamente come una revoca, PRIMA di
  -- qualunque eccezione di ruolo (super_admin incluso). Due switch indipendenti.
  if v_actor is not null then
    if v_ambito = 'piattaforma' then
      if coalesce((select value from public.platform_settings
                   where key = 'mcp_collegamenti_piattaforma_in_pausa'), 'false') = 'true' then
        v_actor := null;
      end if;
    else
      if coalesce((select c.mcp_collegamenti_in_pausa from public.companies c where c.id = v_company), false) then
        v_actor := null;
      end if;
    end if;
  end if;

  if v_actor is null or not exists (
    select 1 from auth.users u where u.id = v_actor and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
  ) or not exists (
    select 1 from public.profiles p where p.id = v_actor
    and not coalesce(p.is_blocked, false) and p.deleted_at is null
  ) then return false; end if;
  if public.has_role(v_actor, 'super_admin'::public.app_role) then return true; end if;
  if v_company is null then return false; end if;
  if public.mcp_e_admin_azienda(v_actor, v_company) then return true; end if;
  -- Il dipendente, solo col proprio consenso OAuth (mai con una chiave API).
  return p_kind = 'oauth' and public.mcp_dipendente_collegabile(v_actor, v_company);
end $function$;

-- RPC: legge/scrive la pausa. Non passa da mcp_authorize_principal (non richiede un
-- collegamento esistente): è lo strumento dell'amministratore, non dell'agente.
CREATE OR REPLACE FUNCTION public.mcp_collegamenti_pausa_imposta(
  p_company_id uuid, p_ambito text, p_in_pausa boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE autorizzato boolean;
BEGIN
  IF p_ambito NOT IN ('azienda', 'piattaforma') THEN
    RAISE EXCEPTION 'Ambito non valido';
  END IF;

  IF p_ambito = 'piattaforma' THEN
    autorizzato := public.has_role(auth.uid(), 'super_admin'::public.app_role);
  ELSE
    autorizzato := public.mcp_e_admin_azienda(auth.uid(), p_company_id);
  END IF;
  IF NOT coalesce(autorizzato, false) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  IF p_ambito = 'piattaforma' THEN
    INSERT INTO public.platform_settings (key, value, updated_at, updated_by)
    VALUES ('mcp_collegamenti_piattaforma_in_pausa', p_in_pausa::text, now(), auth.uid())
    ON CONFLICT (key) DO UPDATE
      SET value = excluded.value, updated_at = now(), updated_by = auth.uid();
  ELSE
    UPDATE public.companies SET mcp_collegamenti_in_pausa = p_in_pausa WHERE id = p_company_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'ambito', p_ambito, 'in_pausa', p_in_pausa);
END $$;
REVOKE ALL ON FUNCTION public.mcp_collegamenti_pausa_imposta(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mcp_collegamenti_pausa_imposta(uuid, text, boolean) TO authenticated;

-- ───────────────────────── 2. Tetti per strumento e per destinatario ─────────────────────────
ALTER TABLE public.mcp_oauth_grants
  ADD COLUMN IF NOT EXISTS tetto_per_strumento jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS tetto_destinatario_giorno integer;

ALTER TABLE public.mcp_oauth_grants DROP CONSTRAINT IF EXISTS mcp_oauth_grants_tetto_per_strumento_check;
ALTER TABLE public.mcp_oauth_grants ADD CONSTRAINT mcp_oauth_grants_tetto_per_strumento_check
  CHECK (jsonb_typeof(tetto_per_strumento) = 'object');

ALTER TABLE public.mcp_oauth_grants DROP CONSTRAINT IF EXISTS mcp_oauth_grants_tetto_destinatario_check;
ALTER TABLE public.mcp_oauth_grants ADD CONSTRAINT mcp_oauth_grants_tetto_destinatario_check
  CHECK (tetto_destinatario_giorno IS NULL OR tetto_destinatario_giorno > 0);

COMMENT ON COLUMN public.mcp_oauth_grants.tetto_per_strumento IS
  'Tetto/24h per singolo strumento su questo collegamento, es. {"invia_email": 50}. Assente/0 = nessun tetto per quello strumento (restano comunque i tre tetti globali).';
COMMENT ON COLUMN public.mcp_oauth_grants.tetto_destinatario_giorno IS
  'Tetto/24h di chiamate verso lo stesso destinatario (qualunque strumento), con questo collegamento. NULL = nessun tetto.';

-- mcp_tool_requests: 887 righe oggi, ALTER istantaneo. Colonne nullabili, mai un secondo
-- CREATE TABLE (CLAUDE.md).
ALTER TABLE public.mcp_tool_requests
  ADD COLUMN IF NOT EXISTS tool_name text,
  ADD COLUMN IF NOT EXISTS destinatario text;

CREATE INDEX IF NOT EXISTS mcp_tool_requests_strumento_idx
  ON public.mcp_tool_requests (kind, principal_id, tool_name, created_at)
  WHERE tool_name IS NOT NULL;
CREATE INDEX IF NOT EXISTS mcp_tool_requests_destinatario_idx
  ON public.mcp_tool_requests (kind, principal_id, destinatario, created_at)
  WHERE destinatario IS NOT NULL;

-- Firma cambiata: drop esplicito del vecchio overload a 8 parametri (vedi commento in
-- testa al file) prima di ricreare la funzione con i due parametri nuovi in coda.
DROP FUNCTION IF EXISTS public.mcp_reserve_tool_call(text, uuid, uuid, text, boolean, text, uuid, uuid);

CREATE FUNCTION public.mcp_reserve_tool_call(
  p_kind text, p_id uuid, p_request_id uuid, p_fingerprint text, p_sensitive boolean,
  p_scope text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_actor_id uuid DEFAULT NULL::uuid,
  p_tool_name text DEFAULT NULL::text, p_destinatario text DEFAULT NULL::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_min integer; v_day integer; v_sensitive integer; v_existing public.mcp_tool_requests%rowtype; v_receipt uuid;
  v_scopes text[]; v_level text; v_sends boolean; v_company uuid; v_actor uuid; v_ambito text;
  v_tetto_strumento jsonb; v_tetto_destinatario integer; v_tetto_tool integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_kind || ':' || p_id::text, 0));
  if not public.mcp_authorize_principal(p_kind, p_id) then
    return jsonb_build_object('ok', false, 'error', 'Collegamento revocato o amministratore non più autorizzato');
  end if;
  if p_kind = 'api_key' then
    select scopes, company_id, created_by into v_scopes, v_company, v_actor from public.api_keys where id = p_id;
  else
    select livello, invii, company_id, user_id, ambito, tetto_per_strumento, tetto_destinatario_giorno
      into v_level, v_sends, v_company, v_actor, v_ambito, v_tetto_strumento, v_tetto_destinatario
      from public.mcp_oauth_grants where id = p_id;
    v_sends := v_sends and (v_ambito = 'piattaforma' or public.mcp_e_admin_azienda(v_actor, v_company));
    v_scopes := array['contacts:read','opportunities:read','tasks:read','orders:read','products:read',
      'quotes:read','warehouse:read','hr:read','safety:read','email:read','appointments:read','stats:read'];
    if v_ambito = 'piattaforma' then v_scopes := v_scopes || array['platform:read']; end if;
    if v_level in ('operativo', 'proponi') then
      v_scopes := v_scopes || array['contacts:write','opportunities:write','tasks:write','orders:write',
        'products:write','quotes:write','warehouse:write','hr:write','appointments:write'];
      if v_ambito = 'piattaforma' then v_scopes := v_scopes || array['platform:write']; end if;
      if v_sends then v_scopes := v_scopes || array['actions:sensitive','email:send']; end if;
    end if;
  end if;
  if v_company is distinct from p_company_id or v_actor is distinct from p_actor_id then
    return jsonb_build_object('ok', false, 'error', 'Ambito o titolare del collegamento cambiati. Ricollega l''assistente.');
  end if;
  if p_scope is not null and not coalesce('*' = any(v_scopes) or p_scope = any(v_scopes)
    or (right(p_scope, 5) = ':read' and replace(p_scope, ':read', ':write') = any(v_scopes)), false) then
    return jsonb_build_object('ok', false, 'error', 'Scope non più autorizzato per questo collegamento');
  end if;
  select * into v_existing from public.mcp_tool_requests
    where kind = p_kind and principal_id = p_id and request_id = p_request_id;
  if found then
    if v_existing.fingerprint <> p_fingerprint then
      return jsonb_build_object('ok', false, 'error', 'request_id già usato con parametri diversi');
    end if;
    if v_existing.completed_at is null then
      return jsonb_build_object('ok', false, 'error', 'Richiesta in corso o esito da verificare. Non ripetere con un nuovo request_id.');
    end if;
    return jsonb_build_object('ok', true, 'cached', true, 'response', v_existing.response);
  end if;
  if p_kind = 'api_key' then
    select rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day into v_min, v_day, v_sensitive
      from public.api_keys where id = p_id;
  else
    select rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day into v_min, v_day, v_sensitive
      from public.mcp_oauth_grants where id = p_id;
  end if;
  if (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '1 minute') >= coalesce(v_min, 60)
    or (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '24 hours') >= coalesce(v_day, 5000)
    or (p_sensitive and (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and sensitive and created_at > now() - interval '24 hours') >= coalesce(v_sensitive, 100)) then
    return jsonb_build_object('ok', false, 'error', 'Limite di chiamate raggiunto. Riprova più tardi.');
  end if;

  -- Tetto per strumento: solo collegamenti OAuth, solo se lo strumento compare nella mappa.
  if p_kind = 'oauth' and p_tool_name is not null and v_tetto_strumento ? p_tool_name then
    v_tetto_tool := (v_tetto_strumento ->> p_tool_name)::integer;
    if v_tetto_tool is not null and v_tetto_tool > 0
       and (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
             and tool_name = p_tool_name and created_at > now() - interval '24 hours') >= v_tetto_tool then
      return jsonb_build_object('ok', false, 'error', format('Limite giornaliero raggiunto per lo strumento "%s"', p_tool_name));
    end if;
  end if;

  -- Tetto per destinatario: solo collegamenti OAuth, qualunque strumento, stesso collegamento.
  if p_kind = 'oauth' and p_destinatario is not null and v_tetto_destinatario is not null
     and (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
           and destinatario = p_destinatario and created_at > now() - interval '24 hours') >= v_tetto_destinatario then
    return jsonb_build_object('ok', false, 'error', 'Limite giornaliero raggiunto verso questo destinatario');
  end if;

  insert into public.mcp_tool_requests (kind, principal_id, request_id, fingerprint, sensitive, tool_name, destinatario)
    values (p_kind, p_id, p_request_id, p_fingerprint, p_sensitive, p_tool_name, p_destinatario) returning receipt into v_receipt;
  return jsonb_build_object('ok', true, 'cached', false, 'receipt', v_receipt);
end $function$;
REVOKE ALL ON FUNCTION public.mcp_reserve_tool_call(text, uuid, uuid, text, boolean, text, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mcp_reserve_tool_call(text, uuid, uuid, text, boolean, text, uuid, uuid, text, text) TO service_role;
