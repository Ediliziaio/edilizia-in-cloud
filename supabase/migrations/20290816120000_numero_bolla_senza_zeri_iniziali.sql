-- Numero di bolla e di fattura: gli zeri iniziali non contano (07/12/2026,
-- docs/piano-magazzino-bolla-fattura.md, lotto L0, difetto B15).
--
-- bolla_numero_norma toglieva prefissi («DDT n.»), spazi e punteggiatura («10.104» = «10104») ma
-- teneva gli zeri: «0010736» e «10736» erano due bolle diverse, e lo stesso documento scritto dal
-- cantiere con gli zeri e dall'ufficio senza passava i controlli antidoppione. Ora si tolgono gli zeri
-- in testa; un numero fatto solo di zeri resta com'è (non diventa «senza numero»).
-- La usano i trigger antidoppione di bolle e fatture e la ricerca della bolla all'arrivo dall'ordine;
-- nessun indice la usa, quindi cambiarla non lascia indici da ricostruire.
-- Anteprima del 07/12/2026: 24 bolle con zeri in testa, 0 nuovi doppioni fra le bolle, nessuno fra
-- le fatture senza P.IVA oltre a quello già noto (20290816110000).
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.bolla_numero_norma(p_numero text)
 returns text
 language sql
 immutable
 set search_path to 'public'
as $function$
  select case
    when p_numero is null or btrim(p_numero) ~* '^s[ ./]*n([ ./]|$)' then ''
    else coalesce(nullif(ltrim(n.v, '0'), ''), n.v)
  end
  from (select upper(regexp_replace(
      regexp_replace(btrim(coalesce(p_numero, '')), '^(d[. ]*d[. ]*t[. ]*|bolla[ ]*|doc[. ]*)?(n[.°º ]+(?=[0-9a-z])|nr[. ]*|num[. ]*)?', '', 'i'),
      '[^[:alnum:]]', '', 'g')) as v) n;
$function$;
