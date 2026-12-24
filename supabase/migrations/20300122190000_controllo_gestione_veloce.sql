-- Controllo di gestione veloce anche con tanti dati: stato patrimoniale, marginalità delle commesse e punto di pareggio.
-- Stessi numeri, stessi permessi, stesso ordine delle righe.
--
-- Nelle aziende con più dati queste letture impiegavano da due secondi e mezzo a quasi cinque, e di più quando partono
-- insieme; oltre gli 8 secondi la pagina dà errore. La causa non erano i dati: erano conti rifatti più volte.
--
--  1. DEBITI VERSO I FORNITORI (stato patrimoniale). Ogni costo andava a cercarsi da sé fatture, prima nota, banca e
--     storni: con qualche migliaio di costi erano migliaia di ricerche. Ora un giro solo per tabella, poi si somma.
--  2. CEDOLINI (stato patrimoniale e pareggio). Si leggevano da public.cedolini, che alla tabella aggiunge solo il nome
--     del dipendente: qui non serve, ma per averlo si ripassava tutto il personale, coi suoi controlli, a ogni cedolino.
--     Ora si leggono da hr_cedolini, la tabella che c'è sotto: le regole di accesso alle righe sono le stesse.
--  3. DATE DELL'IVA (stato patrimoniale). Una funzione con un search_path tutto suo Postgres non può metterla in linea:
--     la chiama, e lo faceva più volte per ogni fattura di ogni mese. Sono funzioni di una riga che non nominano
--     tabelle: senza quell'impostazione entrano nella query che le usa.
--  4. MARGINALITÀ. private.office_order_economics_projection() non ha parametri: a ogni lettura controlla una per una le
--     commesse di tutte le aziende e rifà i conti di tutte quelle che chi legge può vedere, anche di quelle che la pagina
--     non mostra. Ora la lettura sceglie prima le commesse, e chiede controlli e conti solo di quelle e solo delle
--     cifre che mostra.
--  5. CONTROLLI PER COMMESSA (marginalità). Una funzione SQL chiamata dentro un'altra Postgres la prepara da capo a ogni
--     giro: succedeva ai diritti, ai SAL dei subappalti e al controllo dei documenti, una volta per commessa. E il costo
--     degli ordini d'acquisto sommava ogni volta quelli di tutte le aziende per tenerne uno.
--
-- Non cambiano le regole di accesso delle tabelle, né chi può eseguire le funzioni. Rilanciarla non cambia niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Se nel frattempo un'altra migrazione ha cambiato una di queste funzioni ci si ferma, invece di cancellarle la modifica
-- o di toglierle un'impostazione che il testo nuovo pretende. «prima» è l'impronta del testo di partenza; «segno» una
-- riga che c'è solo in quello nuovo, dove il testo cambia.
DO $guardia$
DECLARE r record; v_testo text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private.cg_debiti_fornitori_al(uuid,date)', 'a3c6c701fd0f641959e6a46768d8223e', 'WITH legati AS ('),
    ('private.office_order_rights(uuid)', '9c910c93c904a65d0295ec93ad441cc0', 'v_azienda uuid;'),
    ('public.data_detrazione_iva(date,timestamptz,date)', 'f9bad1d71c7ae7c32b864945c4675c13', '-- Una sola espressione, con la data di arrivo'),
    ('public.ricezione_iva_il(timestamptz,date)', '17d71de64367b38f2efed32824c3c74c', NULL),
    ('public.iva_competenza_il(date,date)', 'c93351e43a670a8c088946b4073e4c49', NULL),
    ('public.iva_registrazione_il(date,date,timestamptz,date)', 'eb1c69dfeabfd9ac1233b82f7f693124', NULL),
    ('public.iva_ha_riepilogo(jsonb)', '1cad10086278f62c09242ae168d954b7', NULL),
    ('public.iva_ricevuta_e_integrazione(text)', '0a3af445bece0958793a01f50ba64f95', NULL),
    ('public.iva_imposta_versata_dal_cessionario(text)', 'becc9568afe94475e5e69ba70431b597', NULL),
    ('public.iva_detrazione_scadenza(integer)', '1d7c2df6970c5dac08e9432555d07def', NULL),
    ('private.ce_incarichi_sal(uuid)', '8e8649fd50b0dcf07f28d7d1ec22fb71', NULL),
    ('private.commercial_storage_source_table(text)', 'e814601e87843de4da8a2104393f9cab', NULL)
  ) AS x(firma, prima, segno) LOOP
    SELECT p.prosrc INTO v_testo FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(r.firma);
    IF v_testo IS NULL OR (md5(v_testo) <> r.prima AND (r.segno IS NULL OR strpos(v_testo, r.segno) = 0)) THEN
      RAISE EXCEPTION 'Testo inatteso di %: un''altra migrazione l''ha cambiata, rivedere prima di toccarla', r.firma USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$guardia$;

-- 1. Debiti verso i fornitori.

create or replace function private.cg_debiti_fornitori_al(p_company uuid, p_rif date)
 returns numeric
 language sql
 stable security definer
 set search_path to ''
as $function$
  -- Un giro solo per tabella. Prima ogni costo andava a cercarsi da sé fatture, prima
  -- nota, banca e storni: con qualche migliaio di costi erano migliaia di ricerche.
  -- Qui si raccoglie tutto quello che riguarda i costi dell'azienda e si somma per costo.
  WITH legati AS (
    SELECT f.company_cost_id costo_id,
      CASE WHEN f.tipo_documento IN ('TD04','TD08','passive_credit_note')
        THEN -abs(coalesce(f.netto_a_pagare,f.totale_documento)) ELSE coalesce(f.netto_a_pagare,f.totale_documento) END fatturato,
      1 fatture, f.data_fattura, NULL::numeric stornato, NULL::numeric versato, 0 pagamenti
    FROM public.fatture_ricevute f
    WHERE f.company_id=$1 AND f.company_cost_id IS NOT NULL
      AND coalesce(f.stato,'') NOT IN ('annullata','scartata','rifiutata')
    UNION ALL
    -- Come costo_stornato_da_note(): solo le note che non hanno un costo loro.
    SELECT s.company_cost_id, NULL, 0, NULL, s.importo, NULL, 0
    FROM public.note_credito_storni s
    JOIN public.fatture_ricevute n ON n.id=s.nota_id
    WHERE s.company_cost_id IS NOT NULL AND n.company_cost_id IS NULL
    UNION ALL
    SELECT n.cost_id, NULL, 0, NULL, NULL, CASE WHEN n.direction='uscita' THEN n.amount ELSE -n.amount END, 1
    FROM public.prima_nota_entries n
    WHERE n.company_id=$1 AND n.entry_date<=$2 AND n.cost_id IS NOT NULL
    UNION ALL
    -- La stessa registrazione vale anche per il costo della sua scadenza, una volta sola.
    SELECT s.cost_id, NULL, 0, NULL, NULL, CASE WHEN n.direction='uscita' THEN n.amount ELSE -n.amount END, 1
    FROM public.prima_nota_entries n
    JOIN public.scadenze s ON s.id=n.scadenza_id AND s.company_id=$1
    WHERE n.company_id=$1 AND n.entry_date<=$2 AND s.cost_id IS NOT NULL AND s.cost_id IS DISTINCT FROM n.cost_id
    UNION ALL
    -- Movimenti di banca legati al costo e non ancora in prima nota.
    SELECT t.linked_cost_id, NULL, 0, NULL, NULL, abs(coalesce(t.amount_eur,t.amount)), 1
    FROM public.bank_transactions t
    WHERE t.company_id=$1 AND t.linked_cost_id IS NOT NULL
      AND t.transaction_type='debit' AND coalesce(t.status,'booked')='booked'
      AND coalesce(t.value_date,t.booking_date)<=$2
      AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=$1 AND n.bank_transaction_id=t.id)
    UNION ALL
    -- Compensazioni con gli anticipi: riducono il debito ma non sono un pagamento.
    SELECT a.costo_id, NULL, 0, NULL, NULL, a.importo, 0
    FROM private.anticipi_compensazioni_al($1,$2) a
  ), somme AS MATERIALIZED (
    SELECT l.costo_id, sum(l.fatturato) lordo, sum(l.fatture) numero, min(l.data_fattura) data,
      coalesce(sum(l.stornato),0) stornato, coalesce(sum(l.versato),0) versato, sum(l.pagamenti) fonti_pagamento
    FROM legati l GROUP BY l.costo_id
  ), costi AS MATERIALIZED (
    SELECT c.id, c.is_paid, c.paid_date,
      coalesce(c.mese_competenza,c.documento_data,m.data,c.due_date,c.created_at::date) data,
      greatest(coalesce(m.lordo,c.amount*(1+coalesce(c.vat_rate,0)/100))-coalesce(m.stornato,0),0) lordo,
      coalesce(m.versato,0) versato,
      coalesce(m.fonti_pagamento,0) fonti_pagamento
    FROM public.company_costs c
    LEFT JOIN somme m ON m.costo_id=c.id
    WHERE c.company_id=$1 AND c.amount IS NOT NULL AND (c.annullato_il IS NULL OR c.annullato_il::date>$2)
      AND (m.numero>0 OR c.supplier_id IS NOT NULL)
  )
  SELECT coalesce((
    SELECT sum(CASE WHEN c.fonti_pagamento=0 AND c.versato=0 AND c.is_paid AND c.paid_date<=$2 THEN 0
      ELSE greatest(c.lordo-c.versato,0) END)
    FROM costi c WHERE c.data<=$2
  ),0) + coalesce((
    SELECT sum(greatest(s.amount-CASE WHEN s.paid_date>$2 THEN 0
      WHEN s.status='pagata' THEN s.amount ELSE coalesce(s.paid_amount,0) END,0))
    FROM public.scadenze s WHERE s.company_id=$1 AND s.direction='uscita' AND NOT coalesce(s.is_previsionale,false)
      AND s.status NOT IN ('annullata','cancelled') AND s.invoice_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM costi c WHERE c.id=s.cost_id)
      AND (s.due_date<=$2 OR s.created_at::date<=$2)
      AND (s.tipo='pagamento_fornitore' OR (s.tipo='costo_aziendale' AND s.due_date<=$2))
  ),0)
$function$;

-- Le altre funzioni si correggono dove serve: il resto del testo resta quello che c'è, anche se altrove è stato
-- ritoccato. Un pezzo che non si trova, o si trova un numero di volte diverso da quello atteso, ferma tutto.
create or replace function pg_temp.correggi_testo(p_firma regprocedure, p_vecchio text, p_nuovo text, p_volte integer)
 returns void language plpgsql as $correggi$
declare
  v_testo text; v_nuovo text; v_trovati integer;
begin
  select p.prosrc into strict v_testo from pg_catalog.pg_proc p where p.oid = p_firma;
  v_trovati := (length(v_testo) - length(replace(v_testo, p_nuovo, ''))) / length(p_nuovo);
  if v_trovati = p_volte then return; end if;
  if v_trovati > 0 then raise exception 'Correzione a metà in %', p_firma using errcode = '55000'; end if;
  v_trovati := (length(v_testo) - length(replace(v_testo, p_vecchio, ''))) / length(p_vecchio);
  if v_trovati <> p_volte then
    raise exception 'Testo inatteso di %: pezzo trovato % volte invece di %', p_firma, v_trovati, p_volte using errcode = '55000';
  end if;
  v_nuovo := replace(v_testo, p_vecchio, p_nuovo);
  execute replace(pg_catalog.pg_get_functiondef(p_firma), v_testo, v_nuovo);
  if (select p.prosrc from pg_catalog.pg_proc p where p.oid = p_firma) is distinct from v_nuovo then
    raise exception 'Correzione non registrata in %', p_firma using errcode = '55000';
  end if;
end
$correggi$;

-- 2. I cedolini dalla loro tabella.

do $cedolini$
begin
  perform pg_temp.correggi_testo('private.cg_personale_da_cedolini(uuid,integer,integer,integer)'::regprocedure, 'public.cedolini ', 'public.hr_cedolini ', 1);
  perform pg_temp.correggi_testo('private.cg_tfr_mesi_cedolini(uuid,integer,integer)'::regprocedure, 'public.cedolini ', 'public.hr_cedolini ', 1);
  perform pg_temp.correggi_testo('private.cg_tfr_rivalutazione_anni(uuid,integer)'::regprocedure, 'public.cedolini ', 'public.hr_cedolini ', 2);
  perform pg_temp.correggi_testo('private.cg_tfr_movimenti_al(uuid,integer,date)'::regprocedure, 'public.cedolini ', 'public.hr_cedolini ', 1);
end
$cedolini$;

-- 3. Date dell'IVA.
-- Senza search_path di proposito: non nominano tabelle, e con quell'impostazione Postgres non può metterle in linea.

alter function public.ricezione_iva_il(timestamptz, date) reset search_path;
alter function public.iva_competenza_il(date, date) reset search_path;
alter function public.iva_registrazione_il(date, date, timestamptz, date) reset search_path;
alter function public.iva_ha_riepilogo(jsonb) reset search_path;
alter function public.iva_ricevuta_e_integrazione(text) reset search_path;
alter function public.iva_imposta_versata_dal_cessionario(text) reset search_path;
alter function public.iva_detrazione_scadenza(integer) reset search_path;

create or replace function public.data_detrazione_iva(p_competenza date, p_ricevuta_il timestamp with time zone, p_registrata_il date)
 returns date
 language sql
 immutable
as $function$
  -- La detrazione resta nel mese dell'operazione se la fattura è arrivata (o è stata
  -- registrata) entro il 15 del mese dopo, ma non oltre il 31 dicembre dello stesso anno.
  -- Oltre quel giorno vale la data in cui è arrivata.
  -- Una sola espressione, con la data di arrivo e di registrazione scritte una volta: così
  -- Postgres la mette in linea invece di chiamarla per ogni fattura di ogni mese.
  SELECT CASE WHEN p_competenza IS NOT NULL THEN coalesce(
    nullif(
      greatest((p_ricevuta_il AT TIME ZONE 'Europe/Rome')::date, p_registrata_il,
        least((date_trunc('month', p_competenza::timestamp) + interval '1 month 14 days')::date,
              (date_trunc('year', p_competenza::timestamp) + interval '1 year -1 day')::date)),
      least((date_trunc('month', p_competenza::timestamp) + interval '1 month 14 days')::date,
            (date_trunc('year', p_competenza::timestamp) + interval '1 year -1 day')::date)),
    p_competenza) END
$function$;

-- 4. Marginalità: i conti solo delle commesse che servono.

create or replace function private.office_order_economics_by_ids(p_ids uuid[])
 returns table (id uuid, company_id uuid, order_code text, description text, cliente_nome text, work_start_date date, work_end_date date,
   preventivo_contratto numeric, preventivo_totale numeric, variazioni_approvate numeric, consuntivo numeric, costo_acquisti numeric,
   costo_errori numeric, costo_manodopera numeric, margine numeric, margine_perc numeric)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  -- Solo le colonne che la marginalità mostra: chiedendole tutte si pagano anche conti che nessuno legge, come il
  -- controllo, scarico per scarico, dei materiali senza un costo certo.
  v_colonne constant text := 'select c.id, c.company_id, c.order_code, c.description, c.cliente_nome, c.work_start_date, c.work_end_date,
    c.preventivo_contratto, c.preventivo_totale, c.variazioni_approvate, c.consuntivo, c.costo_acquisti,
    c.costo_errori, c.costo_manodopera, c.margine, c.margine_perc from ';
  v_testo text;
  v_da_sola boolean;
  v_uscite integer := 0;
begin
  -- Le stesse righe, gli stessi conti e gli stessi permessi di private.office_order_economics_projection(), ma solo per
  -- le commesse chieste. Quella funzione non ha parametri: controlla ogni volta le commesse di tutte le aziende. Qui si
  -- esegue il suo testo con il filtro dentro, così Postgres parte dalle commesse chieste. Il testo si legge dal catalogo
  -- apposta: la formula resta scritta una volta sola, e chi la cambia là la cambia anche qui.
  select case when l.lanname = 'sql' and p.prosqlbody is null then rtrim(p.prosrc, E' ;\n\r\t') end, p.prosecdef
    into v_testo, v_da_sola
    from pg_catalog.pg_proc p
    join pg_catalog.pg_language l on l.oid = p.prolang
   where p.oid = pg_catalog.to_regprocedure('private.office_order_economics_projection()');
  if not v_da_sola then
    -- Qui si legge da proprietario, come in quella. Se quella passasse alle regole di accesso di chi la chiama, qui quelle
    -- regole non varrebbero: meglio fermarsi che mostrare troppo.
    raise exception 'private.office_order_economics_projection() non controlla più da sola chi legge: rivedere private.office_order_economics_by_ids()'
      using errcode = '42501';
  end if;
  if v_testo is not null then
    begin
      for id, company_id, order_code, description, cliente_nome, work_start_date, work_end_date, preventivo_contratto,
          preventivo_totale, variazioni_approvate, consuntivo, costo_acquisti, costo_errori, costo_manodopera, margine, margine_perc
      in execute v_colonne || '(' || v_testo || E'\n) c where c.id = any($1)' using p_ids loop
        v_uscite := v_uscite + 1;
        return next;
      end loop;
      return;
    exception when syntax_error_or_access_rule_violation then
      -- Se un giorno quel testo non si potesse più eseguire così, decide la funzione intera: più lenta ma giusta. Se però
      -- qualche commessa è già uscita l'errore resta: ricominciare da capo la conterebbe due volte.
      if v_uscite > 0 then raise; end if;
    end;
  end if;
  return query execute v_colonne || 'private.office_order_economics_projection() c where c.id = any($1)' using p_ids;
end
$function$;
revoke all on function private.office_order_economics_by_ids(uuid[]) from public, anon;
grant execute on function private.office_order_economics_by_ids(uuid[]) to authenticated, service_role;
comment on function private.office_order_economics_by_ids(uuid[]) is
  'Costi e margini delle sole commesse chieste: stessi conti e stessi permessi di office_order_economics_projection(), senza passare dalle commesse di tutte le aziende.';


-- 5. Controlli per commessa.

create or replace function private.office_order_rights(p_order uuid)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_azienda uuid;
begin
  -- Stessa regola di prima, passo per passo: niente diritti su una commessa che non si vede.
  -- In plpgsql il controllo di visibilità si prepara una volta per transazione; dentro una
  -- funzione SQL Postgres lo preparava da capo per ogni commessa, ed era quasi tutto il tempo.
  select o.company_id into v_azienda from public.orders o where o.id = p_order;
  if not found or private.office_visible_order(p_order) is not true then
    return null;
  end if;
  if public.utente_e_cliente_esterno() then
    return pg_catalog.jsonb_build_object('amounts',true,'payments',true,'costs',false,'margins',false,'personal',false);
  end if;
  return coalesce(private.office_company_rights(v_azienda), '{}'::jsonb);
end
$function$;

-- Senza search_path di proposito: ogni tabella è scritta col suo schema, e così entrano nella query che le usa invece di
-- farsi preparare da capo a ogni commessa.
alter function private.ce_incarichi_sal(uuid) reset search_path;
alter function private.commercial_storage_source_table(text) reset search_path;

-- La marginalità e il costo degli ordini d'acquisto stanno dietro il controllo commerciale: il testo è in due copie, quella
-- per chi ha i permessi pieni e quella per chi ha regole commerciali sue. Il numero è diverso in ogni database.
do $correzione$
declare
  v_passo record; v_numero text; v_copia text; v_corpo text;
begin
  for v_passo in select * from (values
    -- Prima le commesse che servono, poi i conti.
    (1, 'cg_get_marginalita_commesse(uuid,integer,text)', '(uuid,integer,text)',
$vecchio$    WHERE o.company_id=v_company_id AND o.deleted_at IS NULL
  ), base AS ($vecchio$,
$nuovo$    WHERE o.company_id=v_company_id AND o.deleted_at IS NULL
  ), scelte AS MATERIALIZED (
    -- Prima le commesse che servono, poi i conti solo di quelle: v_ordine_marginalita
    -- controlla ogni volta le commesse di tutte le aziende e rifà i conti di tutte le visibili.
    SELECT o.* FROM lifecycle o
    WHERE o.order_type <> 'interna'
      AND (p_status_filter IS NULL
           OR (p_status_filter IN ('in_corso','open') AND o.work_state='open')
           OR (p_status_filter IN ('completato','completed') AND o.work_state='completed')
           OR (p_status_filter IN ('assistenza','support') AND o.work_state='support')
           OR (p_status_filter NOT IN ('in_corso','open','completato','completed','assistenza','support') AND o.status=p_status_filter))
      AND (p_anno IS NULL OR extract(year from o.created_at)::int=p_anno
           OR (extract(year from o.created_at)::int<p_anno AND (
             o.work_state IN ('open','support') OR EXISTS (
               SELECT 1 FROM public.order_installments i WHERE i.order_id=o.id AND i.is_paid=false AND i.amount>0
             )
           )))
  ), base AS ($nuovo$),
    (2, 'cg_get_marginalita_commesse(uuid,integer,text)', '(uuid,integer,text)',
$vecchio$    FROM public.v_ordine_marginalita v
    JOIN lifecycle o ON o.id = v.id
    WHERE v.company_id = v_company_id AND o.order_type <> 'interna'
      AND (p_status_filter IS NULL
           OR (p_status_filter IN ('in_corso','open') AND o.work_state='open')
           OR (p_status_filter IN ('completato','completed') AND o.work_state='completed')
           OR (p_status_filter IN ('assistenza','support') AND o.work_state='support')
           OR (p_status_filter NOT IN ('in_corso','open','completato','completed','assistenza','support') AND o.status=p_status_filter))
      AND (p_anno IS NULL OR extract(year from o.created_at)::int=p_anno
           OR (extract(year from o.created_at)::int<p_anno AND (
             o.work_state IN ('open','support') OR EXISTS (
               SELECT 1 FROM public.order_installments i WHERE i.order_id=o.id AND i.is_paid=false AND i.amount>0
             )
           )))
  ),$vecchio$,
$nuovo$    FROM private.office_order_economics_by_ids(ARRAY(SELECT s.id FROM scelte s)) v
    JOIN scelte o ON o.id = v.id
    WHERE v.company_id = v_company_id
  ),$nuovo$),
    -- Costi e note di credito dei soli ordini della commessa.
    (3, 'marginalita_costo_oda(uuid)', '(uuid)',
$vecchio$                 from public.company_costs c
                where c.purchase_order_id is not null and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) cc$vecchio$,
$nuovo$                 from public.company_costs c
                 join public.purchase_orders p1 on p1.id = c.purchase_order_id and p1.company_id = c.company_id
                where p1.order_id = p_order_id and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) cc$nuovo$),
    (4, 'marginalita_costo_oda(uuid)', '(uuid)',
$vecchio$                where c.purchase_order_id is not null and c.annullato_il is null
                  and public.e_nota_credito_ricevuta(fr.tipo_documento)
                group by c.purchase_order_id, c.company_id) nc$vecchio$,
$nuovo$                 join public.purchase_orders p1 on p1.id = c.purchase_order_id and p1.company_id = c.company_id
                where p1.order_id = p_order_id and c.annullato_il is null
                  and public.e_nota_credito_ricevuta(fr.tipo_documento)
                group by c.purchase_order_id, c.company_id) nc$nuovo$)
  ) as x(ordine, api, argomenti, vecchio, nuovo) order by ordine loop
    select substring(p.prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into strict v_numero
      from pg_catalog.pg_proc p where p.oid = ('public.' || v_passo.api)::regprocedure;
    if v_numero is null then
      -- Database senza controllo commerciale davanti: il testo è nella funzione stessa.
      perform pg_temp.correggi_testo(('public.' || v_passo.api)::regprocedure, v_passo.vecchio, v_passo.nuovo, 1);
      continue;
    end if;
    foreach v_copia in array array['raw', 'rls'] loop
      perform pg_temp.correggi_testo(format('private.commercial_%s_rpc_%s%s', v_copia, v_numero, v_passo.argomenti)::regprocedure, v_passo.vecchio, v_passo.nuovo, 1);
    end loop;
    -- Il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo corretto.
    if to_regclass('private.commercial_rpc_versions') is not null then
      select p.prosrc into strict v_corpo from pg_catalog.pg_proc p
       where p.oid = format('private.commercial_raw_rpc_%s%s', v_numero, v_passo.argomenti)::regprocedure;
      update private.commercial_rpc_versions v
         set original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12) || v_corpo || E'$function$\n'
       where v.signature = v_passo.api and strpos(v.original_definition, 'AS $function$') > 0;
    end if;
  end loop;
end
$correzione$;

drop function pg_temp.correggi_testo(regprocedure, text, text, integer);
