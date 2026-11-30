-- ════════════════════════════════════════════════════════════════════════════
-- La data di una bolla è quella del documento, non il giorno in cui la si
-- registra (30/11/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- `ddt_ricezione` non ha una colonna per la data del documento: ha
-- `data_ricezione`, che è il giorno in cui l'arrivo è stato registrato, e la data
-- letta dal foglio sta in `ai_lettura -> intestazione -> data_ddt`.
--
-- Tre punti confrontavano una bolla con la data scritta in fattura usando
-- `data_ricezione`. Chi carica oggi una bolla di tre settimane fa — cioè chi
-- lavora l'arretrato su fatture di mesi prima — usciva dalla finestra di ±10
-- giorni: la bolla non risultava fra i candidati, o il piano dei prezzi si
-- fermava con «ddt_da_collegare» pur essendo la bolla collegata.
--
-- La regola esisteva già, scritta a mano in `ddt_ingresso_duplicati`:
--   coalesce(nullif(ai_lettura #>> '{intestazione,data_ddt}',''), data_ricezione)
-- Qui diventa una funzione sola, gemella di `shared/acquisti/dataBolla.ts`
-- (`dataBolla`), e i tre punti la chiamano invece di riscriverla.
--
-- Una bolla registrata a mano, senza lettura AI, non cambia comportamento: la sua
-- unica data resta `data_ricezione`, ed è quella del documento perché è
-- l'operatore a scriverla.
--
-- Effetto da sapere: da qui in avanti una bolla caricata in ritardo entra fra i
-- candidati e il suo prezzo può arrivare dalla fattura, dove prima il sistema si
-- fermava. È la semantica voluta, ed è un cambiamento su una strada che porta
-- soldi: la decisione è del 30/11/2026.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ─── La regola, una volta ────────────────────────────────────────────────────
create or replace function public.ddt_data_documento(p_ai_lettura jsonb, p_data_ricezione date)
returns date
language sql
immutable
set search_path to ''
as $function$
  select coalesce(
    public.acquisti_data_italiana(nullif(p_ai_lettura #>> '{intestazione,data_ddt}', '')),
    p_data_ricezione);
$function$;

comment on function public.ddt_data_documento(jsonb, date) is
  'La data di una bolla: quella letta sull''intestazione del documento, altrimenti il giorno in cui è stata registrata. Gemella di dataBolla() in shared/acquisti/dataBolla.ts. 30/11/2026.';

revoke all on function public.ddt_data_documento(jsonb, date) from public, anon;
grant execute on function public.ddt_data_documento(jsonb, date) to authenticated, service_role;
