-- WhatsApp Locale: ogni numero ha uno scopo, e il numero «operativo» parla
-- col bot operativo (07/12/2026, piano
-- docs/superpowers/plans/2026-12-07-whatsapp-locale-multinumero-operativo.md).
--
-- 1. company_openwa_sessions.purpose: marketing (predefinito, com'era),
--    operativo, assistenza. Al massimo un numero operativo attivo per azienda.
-- 2. Il bot operativo trova scopo, agente e impostazioni in ai_whatsapp_numbers.
--    Per il numero Locale operativo il trigger tiene una riga «gemella»
--    (provider 'openwa', openwa_session_id): la crea quando il numero si
--    collega, la sospende quando cade, la toglie quando viene scollegato o
--    cambia scopo. Agente e impostazioni si copiano dal numero Meta operativo
--    dell'azienda, se c'è, così valgono le stesse regole.
-- 3. Un'azienda può avere un numero operativo Meta e uno Locale insieme:
--    l'unicità per scopo diventa per scopo e canale.
-- Idempotente.

ALTER TABLE public.company_openwa_sessions
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'marketing';

DO $$ BEGIN
  ALTER TABLE public.company_openwa_sessions
    ADD CONSTRAINT company_openwa_sessions_purpose_check
    CHECK (purpose IN ('marketing', 'operativo', 'assistenza'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS company_openwa_un_operativo_attivo
  ON public.company_openwa_sessions (company_id)
  WHERE purpose = 'operativo' AND revoked_at IS NULL;

ALTER TABLE public.ai_whatsapp_numbers
  ADD COLUMN IF NOT EXISTS openwa_session_id uuid
  REFERENCES public.company_openwa_sessions(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_wa_numbers_openwa_session
  ON public.ai_whatsapp_numbers (openwa_session_id)
  WHERE openwa_session_id IS NOT NULL AND deleted_at IS NULL;

-- Unicità per scopo E canale (prima: per scopo).
DROP INDEX IF EXISTS public.ux_wa_numbers_company_purpose_active;
CREATE UNIQUE INDEX IF NOT EXISTS ux_wa_numbers_company_purpose_canale_active
  ON public.ai_whatsapp_numbers (company_id, purpose, (coalesce(provider, 'meta') = 'openwa'))
  WHERE deleted_at IS NULL;

-- Il browser legge la nuova colonna (WA_NUMBER_COLUMNS).
GRANT SELECT (openwa_session_id) ON public.ai_whatsapp_numbers TO authenticated;

CREATE OR REPLACE FUNCTION private.company_openwa_gemello_bot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  gemello uuid;
  meta public.ai_whatsapp_numbers;
  telefono text := nullif(regexp_replace(coalesce(NEW.phone, ''), '[^0-9]', '', 'g'), '');
BEGIN
  SELECT id INTO gemello FROM public.ai_whatsapp_numbers
   WHERE openwa_session_id = NEW.id AND deleted_at IS NULL;

  -- Scollegato o non più operativo: il gemello esce.
  IF NEW.revoked_at IS NOT NULL OR NEW.revocation_pending OR NEW.purpose <> 'operativo' THEN
    IF gemello IS NOT NULL THEN
      UPDATE public.ai_whatsapp_numbers SET deleted_at = now(), stato = 'disconnected' WHERE id = gemello;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.state = 'connected' AND telefono IS NOT NULL THEN
    IF gemello IS NULL THEN
      SELECT * INTO meta FROM public.ai_whatsapp_numbers
       WHERE company_id = NEW.company_id AND purpose = 'bot_operativo'
         AND coalesce(provider, 'meta') <> 'openwa' AND deleted_at IS NULL
       ORDER BY creato_il LIMIT 1;
      INSERT INTO public.ai_whatsapp_numbers (
        company_id, numero, display_name, provider, purpose, stato, webhook_verified,
        openwa_session_id, agent_id, operational_settings, daily_budget_eur
      ) VALUES (
        NEW.company_id, '+' || telefono, 'WhatsApp Locale · operativo', 'openwa', 'bot_operativo',
        'active', true, NEW.id, meta.agent_id, coalesce(meta.operational_settings, '{}'::jsonb),
        coalesce(meta.daily_budget_eur, 10.00)
      );
    ELSE
      UPDATE public.ai_whatsapp_numbers SET stato = 'active', numero = '+' || telefono
       WHERE id = gemello AND (stato IS DISTINCT FROM 'active' OR numero IS DISTINCT FROM '+' || telefono);
    END IF;
  ELSIF gemello IS NOT NULL AND NEW.state IN ('disconnected', 'banned', 'error') THEN
    -- Il bot non risponde da un numero caduto; torna attivo alla riconnessione.
    UPDATE public.ai_whatsapp_numbers SET stato = 'suspended' WHERE id = gemello AND stato = 'active';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION private.company_openwa_gemello_bot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS company_openwa_gemello_bot ON public.company_openwa_sessions;
CREATE TRIGGER company_openwa_gemello_bot
  AFTER INSERT OR UPDATE OF state, phone, purpose, revoked_at, revocation_pending
  ON public.company_openwa_sessions
  FOR EACH ROW EXECUTE FUNCTION private.company_openwa_gemello_bot();
