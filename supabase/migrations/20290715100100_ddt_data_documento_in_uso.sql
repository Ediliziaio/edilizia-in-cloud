-- ════════════════════════════════════════════════════════════════════════════
-- I tre punti che datavano una bolla col giorno di registrazione (30/11/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Seguito di 20290715100000, che crea `public.ddt_data_documento`. Qui i tre
-- punti che confrontavano una bolla con la data scritta in fattura la chiamano,
-- invece di riscrivere la regola (o di usare `data_ricezione`).
--
-- Tutto idempotente: `create or replace` sulle due funzioni riscritte, e il
-- blocco finale si accorge se la sostituzione è già stata fatta.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- ─── I candidati per un riferimento della fattura ────────────────────────────
-- Era `d.data_ricezione` in tre posti: la data restituita, `vicina` e il
-- confronto del numero (che sulla data decide fra anno e serie).
create or replace function public.acquisti_ddt_candidati(p_company uuid, p_fornitore uuid, p_numero text, p_data date)
returns table(ddt_id uuid, numero text, data date, vicina boolean)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select d.id, d.numero_ddt, public.ddt_data_documento(d.ai_lettura, d.data_ricezione),
         p_data is not null
           and public.ddt_data_documento(d.ai_lettura, d.data_ricezione) is not null
           and abs(public.ddt_data_documento(d.ai_lettura, d.data_ricezione) - p_data) <= 10
    from public.ddt_ricezione d
   where p_fornitore is not null
     and d.company_id = p_company and d.supplier_id = p_fornitore
     and (public.acquisti_numero_documento(d.numero_ddt)).chiave = (public.acquisti_numero_documento(p_numero)).chiave
     and public.acquisti_stesso_numero(p_numero, p_data, d.numero_ddt,
           public.ddt_data_documento(d.ai_lettura, d.data_ricezione))
$function$;

-- ─── I duplicati in ingresso: la stessa regola, non più a mano ───────────────
create or replace function public.ddt_ingresso_duplicati(p_company uuid, p_documenti uuid[])
returns table(documento_id uuid, altro_id uuid, registrato boolean)
language sql
stable
set search_path to ''
as $function$
  select j.id, coalesce(archivio.id, ingresso.id), archivio.id is not null
  from public.ddt_document_jobs j
  cross join lateral (select public.ddt_confronto_numero(j.result#>>'{intestazione,numero_ddt}') numero,
    j.result#>>'{intestazione,data_ddt}' giorno, j.result#>>'{mittente,ragione_sociale}' fornitore,
    j.result#>>'{mittente,partita_iva}' piva) k
  left join lateral (
    select d.id from public.ddt_ricezione d
    left join public.suppliers s on s.id=d.supplier_id and s.company_id=d.company_id
    where d.company_id=p_company and d.id is distinct from j.ddt_id
    and public.ddt_confronto_numero(d.numero_ddt)=k.numero
    -- `to_char` e non `::text`: il confronto non deve dipendere dal DateStyle della sessione.
    and to_char(public.ddt_data_documento(d.ai_lettura, d.data_ricezione), 'YYYY-MM-DD')=k.giorno
    and public.ddt_confronto_fornitore(k.fornitore,k.piva,s.name,s.vat_number)
    order by d.created_at, d.id limit 1
  ) archivio on true
  left join lateral (
    select a.id from public.ddt_document_jobs a
    where a.company_id=p_company and a.status in ('review','registered')
      and (a.created_at,a.id)<(j.created_at,j.id)
      and public.ddt_confronto_numero(a.result#>>'{intestazione,numero_ddt}')=k.numero
      and a.result#>>'{intestazione,data_ddt}'=k.giorno
      and public.ddt_confronto_fornitore(k.fornitore,k.piva,a.result#>>'{mittente,ragione_sociale}',a.result#>>'{mittente,partita_iva}')
    order by a.created_at, a.id limit 1
  ) ingresso on archivio.id is null
  where j.company_id=p_company and j.id=any(p_documenti[1:120]) and j.status='review'
    and k.numero is not null and k.giorno ~ '^\d{4}-\d{2}-\d{2}$' and (archivio.id is not null or ingresso.id is not null);
$function$;

-- ─── Il piano dei prezzi: due espressioni dentro una funzione lunga ──────────
-- Si sostituiscono per testo, non riscrivendo la funzione: il resto non si tocca.
-- Se il testo atteso non c'è, la migrazione FALLISCE invece di non fare niente
-- (una sostituzione muta è il modo di credere corretto ciò che non è cambiato).
do $patch$
declare
  d text := pg_get_functiondef('private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure);
  vecchio text := $v$      and l.data_ddt=data_rif and abs(d.data_ricezione-data_rif)<=10
      and public.acquisti_stesso_numero(d.numero_ddt,d.data_ricezione,rif.numero,data_rif,true)$v$;
  nuovo text := $n$      and l.data_ddt=data_rif and abs(public.ddt_data_documento(d.ai_lettura,d.data_ricezione)-data_rif)<=10
      and public.acquisti_stesso_numero(d.numero_ddt,public.ddt_data_documento(d.ai_lettura,d.data_ricezione),rif.numero,data_rif,true)$n$;
begin
  if position(nuovo in d) > 0 then
    raise notice 'ddt_piano_prezzi_riferimento già aggiornata: non la tocco';
    return;
  end if;
  if position(vecchio in d) = 0 then
    raise exception 'ddt_piano_prezzi_riferimento: il testo da sostituire non c''è più. Rileggere la definizione prima di riprovare.';
  end if;
  execute replace(d, vecchio, nuovo);
end $patch$;
