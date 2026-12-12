-- MCP: livello "proponi" per i collegamenti OAuth (P1-E "Paletti per l'agente", Fase 2).
--
-- Cosa si poteva fare prima: solo "consulente" (sola lettura) e "operativo" (scrive subito).
-- Con "proponi", gli strumenti di scrittura non eseguono: finiscono in coda
-- (private.agente_azioni_in_attesa) per l'approvazione di un amministratore, ed eseguono
-- UNA sola volta quando approvati (reclamo atomico + rilettura fresca dei permessi).
--
-- Revisionata dal guardiano-accessi prima di essere applicata (prova in transazione
-- annullata, 19 controlli, mai committati): vincolo CHECK aggiornato; accodamento
-- nuovo/idempotente/con fingerprint diverso rifiutato; decisione negata a staff non
-- admin e ad admin di un'altra azienda, concessa all'admin giusto e bloccata in
-- doppio; reclamo atomico e doppio reclamo bloccato; completamento e doppio
-- completamento bloccato; lista visibile solo all'admin; ambito piattaforma riservato
-- al super_admin; mcp_reserve_tool_call continua a dare scope lettura E scrittura col
-- livello "proponi" (l'intercettazione vera sta in index.ts, non qui); una chiave API
-- non passa mai dalla coda.
--
-- Perché la tabella è in `private` e non in `public` con RLS diretta: il pattern già
-- in uso in questo progetto per code di approvazione sensibili multi-tenant è
-- private.operations_approval_receipts (20290824130000_approvazioni_operative.sql) —
-- tabella chiusa del tutto (REVOKE ALL da authenticated/anon), letta e scritta SOLO
-- da funzioni SECURITY DEFINER che fanno i controlli riga per riga. Due precedenti in
-- CLAUDE.md mostrano quanto costa sbagliare una policy pubblica su dati multi-azienda
-- (v_cg_costi_classificati ha mostrato i costi di dieci aziende; campo_rapportini_visibili
-- è diventata illeggibile per tutti): chiuderla del tutto elimina la classe di errore
-- "WITH CHECK sbagliato", non solo la riduce.
--
-- Segreto nuovo nel Vault: mcp_agente_internal_secret (uno per questo gruppo di edge
-- function, come da convenzione — letto anche dalla edge function come variabile
-- d'ambiente MCP_AGENTE_INTERNAL_SECRET, impostata separatamente con `supabase secrets
-- set`). Il metodo JSON-RPC interno "interno/agente_esegui" non è esposto in tools/list.
--
-- Manutenzione periodica: senza un cron, una riga "in_attesa" mai decisa resta per
-- sempre, e un'approvazione la cui sveglia pg_net è andata persa resta "approvata" e
-- non reclamata all'infinito (stessa classe di guasto silenzioso di outreach-imap-poll,
-- EarlyDrop). Il cron agente_azioni_manutenzione (ogni 5 minuti) scade l'in_attesa oltre
-- scadenza e ritenta la sveglia per l'approvata non reclamata da più di 2 minuti.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────── 0. Vincolo del livello ─────────────────────────
ALTER TABLE public.mcp_oauth_grants DROP CONSTRAINT IF EXISTS mcp_oauth_grants_livello_check;
ALTER TABLE public.mcp_oauth_grants ADD CONSTRAINT mcp_oauth_grants_livello_check
  CHECK (livello = ANY (ARRAY['consulente','proponi','operativo']));

-- ───────────────────────── 1. Tabella in `private`, non `public` con RLS ─────────────────────────
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE IF NOT EXISTS private.agente_azioni_in_attesa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind = 'oauth'),
  principal_id uuid NOT NULL REFERENCES public.mcp_oauth_grants(id),
  ambito text NOT NULL CHECK (ambito IN ('azienda','piattaforma')),
  company_id uuid,
  actor_id uuid NOT NULL,
  tool_name text NOT NULL,
  args jsonb NOT NULL DEFAULT '{}'::jsonb,
  scope text,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  stato text NOT NULL DEFAULT 'in_attesa'
    CHECK (stato IN ('in_attesa','approvata','rifiutata','scaduta','eseguita','fallita')),
  decisa_da uuid,
  decisa_il timestamptz,
  motivo_rifiuto text,
  reclamata_il timestamptz,
  completata_il timestamptz,
  esito jsonb,
  scadenza timestamptz NOT NULL DEFAULT (now() + interval '72 hours'),
  creato_il timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agente_azioni_in_attesa_dedup UNIQUE (kind, principal_id, request_id)
);
ALTER TABLE private.agente_azioni_in_attesa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.agente_azioni_in_attesa FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON private.agente_azioni_in_attesa TO service_role;
CREATE INDEX IF NOT EXISTS agente_azioni_in_attesa_company_idx
  ON private.agente_azioni_in_attesa (company_id, stato, creato_il DESC);
CREATE INDEX IF NOT EXISTS agente_azioni_in_attesa_approvate_idx
  ON private.agente_azioni_in_attesa (stato, decisa_il) WHERE stato = 'approvata';

-- ───────────────────────── 2. Accoda (service_role) ─────────────────────────
CREATE OR REPLACE FUNCTION public.agente_azione_coda(
  p_kind text, p_id uuid, p_tool text, p_args jsonb, p_request_id uuid, p_fingerprint text,
  p_scope text, p_company_id uuid, p_actor_id uuid, p_ambito text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_grant public.mcp_oauth_grants%rowtype; v_existing private.agente_azioni_in_attesa%rowtype; v_new_id uuid;
BEGIN
  IF p_kind <> 'oauth' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Solo i collegamenti OAuth passano dal livello proponi');
  END IF;
  SELECT * INTO v_grant FROM public.mcp_oauth_grants WHERE id = p_id;
  IF NOT FOUND OR v_grant.revoked_at IS NOT NULL OR v_grant.livello <> 'proponi'
     OR v_grant.company_id IS DISTINCT FROM p_company_id OR v_grant.user_id IS DISTINCT FROM p_actor_id
     OR v_grant.ambito IS DISTINCT FROM p_ambito THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Collegamento non a livello proponi, revocato o con ambito/titolare cambiati');
  END IF;

  SELECT * INTO v_existing FROM private.agente_azioni_in_attesa
    WHERE kind = p_kind AND principal_id = p_id AND request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.fingerprint <> p_fingerprint THEN
      RETURN jsonb_build_object('ok', false, 'error', 'request_id già usato con parametri diversi');
    END IF;
    RETURN jsonb_build_object('ok', true, 'cached', true, 'id', v_existing.id, 'stato', v_existing.stato);
  END IF;

  INSERT INTO private.agente_azioni_in_attesa
    (kind, principal_id, ambito, company_id, actor_id, tool_name, args, scope, request_id, fingerprint)
  VALUES (p_kind, p_id, p_ambito, p_company_id, p_actor_id, p_tool, coalesce(p_args, '{}'::jsonb), p_scope, p_request_id, p_fingerprint)
  RETURNING id INTO v_new_id;

  RETURN jsonb_build_object('ok', true, 'cached', false, 'id', v_new_id, 'stato', 'in_attesa');
END $$;
REVOKE ALL ON FUNCTION public.agente_azione_coda(text, uuid, text, jsonb, uuid, text, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agente_azione_coda(text, uuid, text, jsonb, uuid, text, text, uuid, uuid, text) TO service_role;

-- ───────────────────────── 3. Elenco per la pagina «Da approvare» ─────────────────────────
CREATE OR REPLACE FUNCTION public.agente_azioni_lista(p_company_id uuid, p_ambito text DEFAULT 'azienda') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE autorizzato boolean;
BEGIN
  IF p_ambito = 'piattaforma' THEN
    autorizzato := public.has_role(auth.uid(), 'super_admin'::public.app_role);
  ELSE
    autorizzato := public.mcp_e_admin_azienda(auth.uid(), p_company_id);
  END IF;
  IF NOT coalesce(autorizzato, false) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', a.id, 'tool_name', a.tool_name, 'args', a.args, 'stato', a.stato,
      'creato_il', a.creato_il, 'scadenza', a.scadenza, 'decisa_da', a.decisa_da, 'decisa_il', a.decisa_il,
      'motivo_rifiuto', a.motivo_rifiuto, 'completata_il', a.completata_il, 'esito', a.esito
    ) ORDER BY a.creato_il DESC)
    FROM private.agente_azioni_in_attesa a
    WHERE a.ambito = p_ambito AND (p_ambito = 'piattaforma' OR a.company_id = p_company_id)
    LIMIT 200
  ), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.agente_azioni_lista(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agente_azioni_lista(uuid, text) TO authenticated;

-- ───────────────────────── 4. Decisione dell'amministratore (authenticated) ─────────────────────────
CREATE OR REPLACE FUNCTION public.agente_azione_decidi(p_id uuid, p_decisione text, p_motivo text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r private.agente_azioni_in_attesa%rowtype; autorizzato boolean;
BEGIN
  IF p_decisione NOT IN ('approva','rifiuta') THEN RAISE EXCEPTION 'Decisione non valida'; END IF;
  SELECT * INTO r FROM private.agente_azioni_in_attesa WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Azione non trovata' USING ERRCODE = '42501'; END IF;

  IF r.ambito = 'piattaforma' THEN
    autorizzato := public.has_role(auth.uid(), 'super_admin'::public.app_role);
  ELSE
    autorizzato := public.mcp_e_admin_azienda(auth.uid(), r.company_id);
  END IF;
  IF NOT coalesce(autorizzato, false) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;

  IF r.stato <> 'in_attesa' THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'stato', r.stato);
  END IF;
  IF r.scadenza <= now() THEN
    UPDATE private.agente_azioni_in_attesa SET stato = 'scaduta' WHERE id = p_id AND stato = 'in_attesa';
    RETURN jsonb_build_object('ok', true, 'changed', true, 'stato', 'scaduta');
  END IF;

  UPDATE private.agente_azioni_in_attesa
     SET stato = CASE WHEN p_decisione = 'approva' THEN 'approvata' ELSE 'rifiutata' END,
         decisa_da = auth.uid(), decisa_il = now(),
         motivo_rifiuto = CASE WHEN p_decisione = 'rifiuta' THEN p_motivo ELSE NULL END
   WHERE id = p_id AND stato = 'in_attesa';

  RETURN jsonb_build_object('ok', true, 'changed', true,
    'stato', CASE WHEN p_decisione = 'approva' THEN 'approvata' ELSE 'rifiutata' END);
END $$;
REVOKE ALL ON FUNCTION public.agente_azione_decidi(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.agente_azione_decidi(uuid, text, text) TO authenticated;

-- ───────────────────────── 5. Trigger: approvata → sveglia l'esecuzione ─────────────────────────
CREATE OR REPLACE FUNCTION private.agente_azione_sveglia(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'mcp_agente_internal_secret' LIMIT 1;
  IF v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/platform-mcp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-mcp-agente-secret', v_secret),
    body := jsonb_build_object('jsonrpc', '2.0', 'method', 'interno/agente_esegui', 'params', jsonb_build_object('id', p_id)),
    timeout_milliseconds := 15000
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'agente_azione_sveglia: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION private.agente_azione_sveglia(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.agente_azione_dopo_approvazione() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.agente_azione_sveglia(NEW.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.agente_azione_dopo_approvazione() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS agente_azione_dopo_approvazione ON private.agente_azioni_in_attesa;
CREATE TRIGGER agente_azione_dopo_approvazione
  AFTER UPDATE OF stato ON private.agente_azioni_in_attesa
  FOR EACH ROW WHEN (NEW.stato = 'approvata' AND OLD.stato = 'in_attesa')
  EXECUTE FUNCTION private.agente_azione_dopo_approvazione();

-- ───────────────────────── 6. Reclamo atomico (service_role) ─────────────────────────
CREATE OR REPLACE FUNCTION public.agente_azione_reclama(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r private.agente_azioni_in_attesa%rowtype;
BEGIN
  UPDATE private.agente_azioni_in_attesa SET reclamata_il = now()
    WHERE id = p_id AND stato = 'approvata' AND reclamata_il IS NULL AND scadenza > now()
    RETURNING * INTO r;
  IF FOUND THEN
    RETURN jsonb_build_object('id', r.id, 'kind', r.kind, 'principal_id', r.principal_id, 'ambito', r.ambito,
      'company_id', r.company_id, 'actor_id', r.actor_id, 'tool_name', r.tool_name, 'args', r.args,
      'scope', r.scope, 'request_id', r.request_id, 'fingerprint', r.fingerprint);
  END IF;
  UPDATE private.agente_azioni_in_attesa SET stato = 'scaduta'
    WHERE id = p_id AND stato = 'approvata' AND reclamata_il IS NULL AND scadenza <= now();
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.agente_azione_reclama(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agente_azione_reclama(uuid) TO service_role;

-- ───────────────────────── 7. Esito finale (service_role) ─────────────────────────
CREATE OR REPLACE FUNCTION public.agente_azione_completa(p_id uuid, p_ok boolean, p_esito jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  UPDATE private.agente_azioni_in_attesa
     SET stato = CASE WHEN p_ok THEN 'eseguita' ELSE 'fallita' END, completata_il = now(), esito = p_esito
   WHERE id = p_id AND stato = 'approvata' AND reclamata_il IS NOT NULL AND completata_il IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION public.agente_azione_completa(uuid, boolean, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agente_azione_completa(uuid, boolean, jsonb) TO service_role;

-- ───────────────────────── 8. Manutenzione periodica ─────────────────────────
CREATE OR REPLACE FUNCTION private.agente_azioni_manutenzione() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
  UPDATE private.agente_azioni_in_attesa SET stato = 'scaduta' WHERE stato = 'in_attesa' AND scadenza <= now();
  FOR r IN SELECT id FROM private.agente_azioni_in_attesa
           WHERE stato = 'approvata' AND reclamata_il IS NULL AND scadenza > now()
             AND decisa_il <= now() - interval '2 minutes'
           LIMIT 50
  LOOP
    PERFORM private.agente_azione_sveglia(r.id);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.agente_azioni_manutenzione() FROM PUBLIC, anon, authenticated, service_role;

DO $cron$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'agente_azioni_manutenzione') THEN
    PERFORM cron.schedule('agente_azioni_manutenzione', '*/5 * * * *', 'SELECT private.agente_azioni_manutenzione()');
  END IF;
END $cron$;

-- ───────────────────────── 9. mcp_reserve_tool_call: 'proponi' ≈ 'operativo' per gli scope ─────────────────────────
CREATE OR REPLACE FUNCTION public.mcp_reserve_tool_call(p_kind text, p_id uuid, p_request_id uuid, p_fingerprint text, p_sensitive boolean, p_scope text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_min integer; v_day integer; v_sensitive integer; v_existing public.mcp_tool_requests%rowtype; v_receipt uuid;
  v_scopes text[]; v_level text; v_sends boolean; v_company uuid; v_actor uuid; v_ambito text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_kind || ':' || p_id::text, 0));
  if not public.mcp_authorize_principal(p_kind, p_id) then
    return jsonb_build_object('ok', false, 'error', 'Collegamento revocato o amministratore non più autorizzato');
  end if;
  if p_kind = 'api_key' then
    select scopes, company_id, created_by into v_scopes, v_company, v_actor from public.api_keys where id = p_id;
  else
    select livello, invii, company_id, user_id, ambito into v_level, v_sends, v_company, v_actor, v_ambito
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
  insert into public.mcp_tool_requests (kind, principal_id, request_id, fingerprint, sensitive)
    values (p_kind, p_id, p_request_id, p_fingerprint, p_sensitive) returning receipt into v_receipt;
  return jsonb_build_object('ok', true, 'cached', false, 'receipt', v_receipt);
end $function$;
