-- Silvio: «quadro incassi» e «lista scadenze» di nuovo leggibili (07/12/2026).
--
-- I due strumenti di Silvio (definer, solo service role: chi chiama è la edge
-- function, che ha già deciso l'azienda) toglievano dal residuo delle fatture le
-- note di credito con public.documento_stornato(id). Quella funzione passa dal
-- controllo commerciale con l'id del documento: documenti_fiscali non è tra le
-- tabelle che il controllo sa ricondurre a un'azienda, quindi guarda TUTTE le
-- aziende configurate della piattaforma, e basta che ce ne sia una dove chi
-- chiede non è amministratore per pretendere un lettore «authenticated».
-- Dentro una funzione definer non lo è mai: errore 42501 «Authenticated
-- resource-aware reader required» per tutti, dal bot WhatsApp come da Silvio
-- nell'app (ultimo uso riuscito: 23/11).
--
-- Qui lo storno si calcola nell'azienda che lo strumento sta già leggendo:
-- stesso conto (note di credito non in bozza né annullate, non nel cestino),
-- mai documenti di un'altra azienda.

CREATE OR REPLACE FUNCTION public.storno_documento_azienda(p_documento_id uuid, p_company_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT coalesce(sum(abs(coalesce(nc.totale_da_pagare, nc.totale_documento, 0))), 0)
    FROM public.documenti_fiscali nc
   WHERE nc.documento_correlato_id = p_documento_id
     AND nc.company_id = p_company_id
     AND nc.tipo = 'nota_credito'
     AND nc.stato NOT IN ('bozza', 'annullata')
     AND nc.deleted_at IS NULL;
$function$;

REVOKE ALL ON FUNCTION public.storno_documento_azienda(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storno_documento_azienda(uuid, uuid) TO service_role;

-- I corpi dei due strumenti restano quelli in produzione: cambia solo la chiamata.
-- Se il testo atteso non c'è più (qualcuno li ha riscritti), la migrazione si ferma.
DO $migr$
DECLARE
  def text;
  nuovo text;
BEGIN
  def := pg_get_functiondef('public.silvio_tool_quadro_incassi(uuid,integer)'::regprocedure);
  nuovo := replace(def, 'public.documento_stornato(id)', 'public.storno_documento_azienda(id, p_company_id)');
  IF nuovo = def AND position('storno_documento_azienda' IN def) = 0 THEN
    RAISE EXCEPTION 'silvio_tool_quadro_incassi: chiamata a documento_stornato non trovata';
  END IF;
  EXECUTE nuovo;

  def := pg_get_functiondef('public.silvio_tool_lista_scadenze(uuid,uuid,integer,boolean)'::regprocedure);
  nuovo := replace(def, 'public.documento_stornato(d.id)', 'public.storno_documento_azienda(d.id, p_company_id)');
  IF nuovo = def AND position('storno_documento_azienda' IN def) = 0 THEN
    RAISE EXCEPTION 'silvio_tool_lista_scadenze: chiamata a documento_stornato non trovata';
  END IF;
  EXECUTE nuovo;
END
$migr$;
