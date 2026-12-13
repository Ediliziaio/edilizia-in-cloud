-- Chat interna del team (7 azioni), Silvio · assistente interno (3), Creazione corsi (3).
-- Nessuna delle tre ha un permesso nativo: il tetto restano le regole di riga
-- (membro del canale, azienda, autore). Qui conta solo il «nega».
--
-- Chat del team, sulle scritture del browser (current_user='authenticated'):
--   canali: nuovo → .2 avviare; modifiche (nome, descrizione, privato…) e
--     cancellazione → .5 gestire il gruppo. Il ritocco di updated_at che segue
--     ogni messaggio è l'invio (.3); cancellare la propria conversazione appena
--     nata e ancora vuota (il ripiego se i membri non entrano) è .2.
--   membri: entrare da sé, o mettere i membri in una conversazione propria
--     ancora vuota → .2; aggiungere, togliere, cambiare ruolo ad altri → .5;
--     uscire, silenziare, fissare, notifiche → .7; segnare come letto è libero.
--   messaggi: scrivere, modificare, reazioni, fissare → .3; con un allegato
--     anche → .4.
--   .1 «Consultare» negata ferma tutto. .1 e .6 (cercare) li toglie l'interfaccia.
-- Le conversazioni con Silvio (dm_user_ids con l'utente virtuale di Silvio)
-- stanno nelle stesse tabelle, ma sono di Silvio: scriverci è silvio_interno.2.
--
-- Silvio: le edge function silvio-chat (.2) e silvio-execute-action (.3) chiedono
-- a authorization_silvio_interno_negata; .1 negata ferma tutto e chiude il
-- pannello nell'interfaccia.
--
-- Creazione corsi: il builder salva sulle tabelle del Portale (20290914290000),
-- il cui controllo ora guarda anche creazione_corsi .1 creare, .2 modificare,
-- .3 pubblicare. Le azioni valgono da sé, senza cascata.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_chat_silvio_corsi_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_chat_silvio_corsi_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_chat_silvio_corsi_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('chat_team','silvio_interno','creazione_corsi');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('chat_team','silvio_interno','creazione_corsi')
  AND grant_check IS NOT NULL)<>13 THEN
  RAISE EXCEPTION 'Chat, Silvio e corsi: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Vero se per l'utente, nell'azienda, è negata l'azione del dominio; con
-- _cascata anche quando è negata la .1. L'amministratore non ha regole che lo fermino.
CREATE FUNCTION private.authorization_azione_negata(_actor uuid,_company uuid,_domain text,_action int,_cascata boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT coalesce((SELECT bool_or(coalesce(s.action_permissions->'actions'->(_domain||'.'||a)->>'decision','')='deny')
  FROM public.staff_permissions s
  CROSS JOIN unnest(CASE WHEN _cascata THEN ARRAY[1,_action] ELSE ARRAY[_action] END)a
  WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL AND _company IS NOT NULL
  AND NOT private.authorization_target_is_administrator(s.company_id,_actor)),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_azione_negata(uuid,uuid,text,int,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_azione_assert(_company uuid,_domain text,_action int,_cascata boolean,_messaggio text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_azione_negata(private.authorization_request_actor(),_company,_domain,_action,_cascata) THEN
  RAISE EXCEPTION '%',_messaggio USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_azione_assert(uuid,text,int,boolean,text) FROM PUBLIC,anon,authenticated,service_role;

-- Per le edge function di Silvio (service role): utente e azienda li hanno già
-- verificati loro (token, canale, requireCompanyAccess, proposta).
CREATE FUNCTION public.authorization_silvio_interno_negata(_user uuid,_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_azione_negata(_user,_company,'silvio_interno',_action,true); $fn$;
REVOKE ALL ON FUNCTION public.authorization_silvio_interno_negata(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_silvio_interno_negata(uuid,uuid,int) TO service_role;

-- Il canale è una conversazione con Silvio?
CREATE FUNCTION private.authorization_canale_di_silvio(_channel uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.internal_chat_channels c WHERE c.id=_channel
 AND c.dm_user_ids @> ARRAY['00000000-0000-0000-0000-000000000002'::uuid]); $fn$;
REVOKE ALL ON FUNCTION private.authorization_canale_di_silvio(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Conversazione propria appena nata: creata da chi scrive e ancora senza messaggi.
CREATE FUNCTION private.authorization_canale_proprio_vuoto(_channel uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.internal_chat_channels c WHERE c.id=_channel AND c.created_by=_actor)
 AND NOT EXISTS(SELECT 1 FROM public.internal_chat_messages m WHERE m.channel_id=_channel); $fn$;
REVOKE ALL ON FUNCTION private.authorization_canale_proprio_vuoto(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_chat_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
 io uuid:=private.authorization_request_actor();
 canale uuid;
 azione int;
 cambiate text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='internal_chat_channels' THEN
  IF coalesce(NEW.dm_user_ids,OLD.dm_user_ids) @> ARRAY['00000000-0000-0000-0000-000000000002'::uuid] THEN
   PERFORM private.authorization_azione_assert(azienda,'silvio_interno',1,true,'Silvio non ti è consentito.');
   RETURN coalesce(NEW,OLD);END IF;
  IF TG_OP='INSERT' THEN azione:=2;
  ELSIF TG_OP='DELETE' THEN
   azione:=CASE WHEN private.authorization_canale_proprio_vuoto(OLD.id,io) THEN 2 ELSE 5 END;
  ELSE
   cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k AND k<>'updated_at');
   IF cardinality(cambiate)=0 THEN azione:=3;ELSE azione:=5;END IF;
   IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    PERFORM private.authorization_azione_assert(OLD.company_id,'chat_team',5,true,'Non ti è consentito gestire questa conversazione.');END IF;
  END IF;
 ELSIF TG_TABLE_NAME='internal_chat_members' THEN
  canale:=coalesce(NEW.channel_id,OLD.channel_id);
  IF private.authorization_canale_di_silvio(canale) THEN
   PERFORM private.authorization_azione_assert(azienda,'silvio_interno',1,true,'Silvio non ti è consentito.');
   RETURN coalesce(NEW,OLD);END IF;
  IF TG_OP='INSERT' THEN
   azione:=CASE WHEN NEW.user_id=io OR private.authorization_canale_proprio_vuoto(canale,io) THEN 2 ELSE 5 END;
  ELSIF TG_OP='DELETE' THEN
   azione:=CASE WHEN OLD.user_id=io THEN 7 ELSE 5 END;
  ELSE
   cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k);
   IF cardinality(cambiate)=0 OR cambiate<@ARRAY['last_read_at'] THEN RETURN NEW;END IF;
   azione:=CASE WHEN OLD.user_id=io AND NEW.user_id=io AND cambiate<@ARRAY['last_read_at','is_muted','notification_pref','is_pinned']
    THEN 7 ELSE 5 END;
  END IF;
 ELSE
  canale:=coalesce(NEW.channel_id,OLD.channel_id);
  IF private.authorization_canale_di_silvio(canale) THEN
   PERFORM private.authorization_azione_assert(azienda,'silvio_interno',2,true,'Non ti è consentito conversare con Silvio.');
   RETURN coalesce(NEW,OLD);END IF;
  IF TG_OP<>'DELETE' AND NEW.attachment_url IS NOT NULL
   AND (TG_OP='INSERT' OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url) THEN
   PERFORM private.authorization_azione_assert(azienda,'chat_team',4,true,'Non ti è consentito condividere allegati nella chat.');END IF;
  azione:=3;
 END IF;
 PERFORM private.authorization_azione_assert(azienda,'chat_team',azione,true,
  CASE azione WHEN 2 THEN 'Non ti è consentito avviare conversazioni nella chat.'
   WHEN 3 THEN 'Non ti è consentito scrivere nella chat.'
   WHEN 5 THEN 'Non ti è consentito gestire questa conversazione.'
   ELSE 'Non ti è consentito cambiare le tue preferenze della chat.' END);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_chat_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_chat ON public.internal_chat_channels;
CREATE TRIGGER zz_authorization_chat BEFORE INSERT OR UPDATE OR DELETE ON public.internal_chat_channels
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_chat_guard();
DROP TRIGGER IF EXISTS zz_authorization_chat ON public.internal_chat_members;
CREATE TRIGGER zz_authorization_chat BEFORE INSERT OR UPDATE OR DELETE ON public.internal_chat_members
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_chat_guard();
DROP TRIGGER IF EXISTS zz_authorization_chat ON public.internal_chat_messages;
CREATE TRIGGER zz_authorization_chat BEFORE INSERT OR UPDATE OR DELETE ON public.internal_chat_messages
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_chat_guard();

-- Creazione corsi: lo stesso controllo del Portale guarda anche il builder.
CREATE OR REPLACE FUNCTION private.authorization_portale_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE io uuid:=private.authorization_request_actor();
BEGIN
 IF private.authorization_portale_denied(private.authorization_portale_policy(io,_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sul portale formativo non ti è consentita.' USING ERRCODE='42501';END IF;
 IF _action BETWEEN 1 AND 3 AND private.authorization_azione_negata(io,_company,'creazione_corsi',_action,false) THEN
  RAISE EXCEPTION '%',CASE _action WHEN 1 THEN 'Non ti è consentito creare corsi.' WHEN 2 THEN 'Non ti è consentito modificare i corsi.'
   ELSE 'Non ti è consentito pubblicare i corsi.' END USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
