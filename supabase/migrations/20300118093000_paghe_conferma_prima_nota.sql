-- La conferma della prima nota paghe dal prospetto del consulente si bloccava in due modi.
--
-- 1. Per un centesimo. I contributi del datore si dividevano fra le buste arrotondando busta per busta: 100,00 € su tre
--    buste uguali facevano 99,99, e la conferma, che vuole la cifra esatta dell'F24, rispondeva «Cedolini incompleti o
--    incompatibili». Adesso la somma delle quote è sempre il totale. Il controllo della conferma resta quello di prima.
-- 2. Dopo uno storno, con «query returned no rows». Adesso dice che il mese è fuori dal giornale e dove si riprende; da sola
--    non lo riprende. Una volta ripreso si conferma anche un prospetto corretto: prima contava ancora quello stornato.
--
-- Con l'occasione, un F24 corretto che non porta più i contributi INPS lasciava nelle buste quelli del vecchio: adesso
-- tornano sconosciuti, con la stessa regola di quando l'F24 si toglie.
--
-- Qui non si toccano dati: un mese già caricato con qualche centesimo fuori posto si sistema da sé alla conferma.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Quando un F24 se ne va, tolto o sostituito, i contributi INPS del mese li porta un altro F24 oppure tornano sconosciuti.
create or replace function private.stipendio_contributi_datore_riallinea(p_company uuid, p_anno integer, p_mese integer)
returns integer
language plpgsql security definer set search_path to ''
as $function$
declare v_buste integer;
begin
  v_buste := private.stipendio_contributi_datore_ripartisci(p_company, p_anno, p_mese);
  if v_buste = 0 then
    update public.hr_cedolini c set contributi_datore = null
     where c.company_id = p_company and c.anno = p_anno and c.mese = p_mese and c.generation_method = 'imported'
       and c.stato <> 'bozza' and c.contributi_dipendente is not null and c.lordo is not null and c.contributi_datore is not null;
  end if;
  return v_buste;
end $function$;

revoke all on function private.stipendio_contributi_datore_riallinea(uuid, integer, integer) from public, anon, authenticated;

-- Ogni funzione si corregge a partire dal testo che ha adesso nel database: se un punto non si riconosce, ci si ferma.
do $patch$
declare v_def text; c record; v_quante int;
begin
  for c in select * from (values
    ('private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)', 1,
     $a$  select coalesce(sum(r.debito), 0) into v_dm10
$a$,
     $b$  -- Le buste si prendono sempre nello stesso ordine: due caricamenti nello stesso momento si aspettano invece di bloccarsi.
  perform 1 from public.hr_cedolini c where c.company_id = p_company and c.anno = p_anno and c.mese = p_mese order by c.id for no key update;
  -- Al netto dei crediti dello stesso codice, come li contano la conferma e la schermata.
  select coalesce(sum(r.debito - r.credito), 0) into v_dm10
$b$),
    ('private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)', 2,
     $a$  select count(*), coalesce(sum(c.lordo), 0),
$a$,
     $b$  select count(*), coalesce(sum(greatest(c.lordo, 0)), 0),
$b$),
    -- Una busta ripetuta nello stesso PDF ha due documenti validi: contava due volte.
    ('private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)', 3,
     $a$    left join public.hr_paghe_documenti d on d.cedolino_id = c.id and d.sostituito_da is null and d.tipo = 'cedolino'
$a$,
     $b$    left join lateral (select x.dati from public.hr_paghe_documenti x
                        where x.company_id = c.company_id and x.cedolino_id = c.id and x.sostituito_da is null and x.tipo = 'cedolino'
                        order by x.id = c.documento_id desc nulls last, x.created_at desc, x.id limit 1) d on true
$b$),
    ('private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)', 4,
     $a$  update public.hr_cedolini c set contributi_datore = round(v_datore * c.lordo / v_lordo, 2)
   where c.company_id = p_company and c.anno = p_anno and c.mese = p_mese
     and c.generation_method = 'imported' and c.stato <> 'bozza' and c.contributi_dipendente is not null and c.lordo > 0;
$a$,
     $b$  -- Ogni quota si taglia al centesimo. I centesimi che avanzano vanno uno per busta, a partire da quelle a cui il taglio
  -- toglie di più; a parità, dal lordo più alto e poi sempre nello stesso ordine. Così la somma è il totale, e non cambia
  -- da un ricalcolo all'altro.
  update public.hr_cedolini c set contributi_datore = q.quota
    from (select x.id, trunc(x.parte, 2)
                 + case when row_number() over (order by x.parte - trunc(x.parte, 2) desc, x.lordo desc, x.employee_id, x.mensilita)
                             <= (v_datore - sum(trunc(x.parte, 2)) over ()) * 100 then 0.01 else 0 end as quota
            from (select b.id, b.lordo, b.employee_id, b.mensilita, v_datore * greatest(b.lordo, 0) / v_lordo as parte
                    from public.hr_cedolini b
                   where b.company_id = p_company and b.anno = p_anno and b.mese = p_mese and b.lordo is not null
                     and b.generation_method = 'imported' and b.stato <> 'bozza' and b.contributi_dipendente is not null) x) q
   where c.id = q.id and c.contributi_datore is distinct from q.quota;
$b$),
    ('public.paghe_registra_f24(uuid,text,jsonb)', 1,
     $a$declare v_ris jsonb; v_anno int; v_mese int;
begin
  v_ris := public.paghe_registra_f24_corpo(p_company, p_file_path, p_f24);
$a$,
     $b$declare v_ris jsonb; v_anno int; v_mese int; v_inps jsonb; v_uscito record;
begin
  -- Gli F24 che adesso portano nelle buste i contributi INPS del loro mese.
  select jsonb_agg(jsonb_build_object('id', v.id, 'anno', v.anno, 'mese', v.mese)) into v_inps
    from public.f24_versamenti v
   where v.company_id = p_company
     and exists (select from public.f24_versamenti_righe r
                  where r.versamento_id = v.id and r.sezione = 'inps' and r.causale = 'DM10'
                    and coalesce(r.mese, v.mese) = v.mese and coalesce(r.anno, v.anno) = v.anno);
  v_ris := public.paghe_registra_f24_corpo(p_company, p_file_path, p_f24);
  -- Se il nuovo ha preso il posto di uno di questi, le quote di quel mese si rifanno con gli F24 rimasti.
  for v_uscito in select distinct x.anno, x.mese from jsonb_to_recordset(v_inps) as x(id uuid, anno int, mese int)
                   where not exists (select from public.f24_versamenti v where v.id = x.id) loop
    perform private.stipendio_contributi_datore_riallinea(p_company, v_uscito.anno, v_uscito.mese);
  end loop;
$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 1,
     $a$ SELECT * INTO STRICT f FROM public.f24_versamenti WHERE company_id=p_company AND id=p_f24 AND quadra_letto FOR UPDATE;
$a$,
     $b$ SELECT * INTO f FROM public.f24_versamenti WHERE company_id=p_company AND id=p_f24 FOR UPDATE;
 IF f.id IS NULL THEN RAISE EXCEPTION 'Questo F24 non c''è più: ricarica la pagina'; END IF;
 IF f.quadra_letto IS NOT TRUE THEN RAISE EXCEPTION 'Le righe lette di questo F24 non tornano coi totali del modello: controlla il PDF e caricalo di nuovo'; END IF;
$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 2,
     $a$ PERFORM 1 FROM public.hr_cedolini WHERE company_id=p_company AND anno=f.anno AND hr_cedolini.mese=f.mese FOR UPDATE;
$a$,
     $b$ PERFORM 1 FROM public.hr_cedolini WHERE company_id=p_company AND anno=f.anno AND hr_cedolini.mese=f.mese ORDER BY id FOR UPDATE;
 -- Un mese caricato quando si arrotondava busta per busta può avere ancora qualche centesimo fuori posto: le quote si rifanno.
 -- Il controllo qui sotto resta alla cifra esatta.
 IF (SELECT count(contributi_datore)<count(*) OR abs((sum(contributi_dipendente)+sum(contributi_datore))*100-h.dip-(totali->>'DM10')::numeric) BETWEEN 1 AND count(*)
     FROM public.hr_cedolini WHERE company_id=p_company AND anno=f.anno AND hr_cedolini.mese=f.mese AND stato IN ('emesso','pagato')) THEN
  PERFORM private.stipendio_contributi_datore_ripartisci(p_company,f.anno,f.mese); END IF;
$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 3,
     $a$ IF p_conferma IS NOT TRUE THEN RETURN risposta; END IF;
$a$,
     $b$ -- Stornata o eliminata da una persona, la scrittura del mese resta fuori dal giornale finché una persona non la riprende.
 -- Lo si dice già all'anteprima, quando il resto è a posto: ripreso il mese, manca solo la conferma.
 IF EXISTS(SELECT FROM public.contabilita_escluse WHERE company_id=p_company AND origine='cedolini' AND origine_id=v_origine) THEN
  RAISE EXCEPTION 'La scrittura delle paghe di % è stata stornata o eliminata, quindi il mese è fuori dal giornale. In Contabilità generale premi «Riprendi» accanto ai cedolini di quel mese, poi torna qui e conferma.',
   to_char(mese,'MM/YYYY') USING DETAIL='mese_escluso'; END IF;
 IF p_conferma IS NOT TRUE THEN RETURN risposta; END IF;
$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 4,
     $a$ SELECT * INTO esistente FROM public.paghe_prospetti WHERE company_id=p_company AND origine_id=v_origine;
$a$,
     $b$ -- Il prospetto di una registrazione annullata dopo la conferma non vale più e lascia il posto a questo, anche se dopo
 -- «Riprendi» l'aggiornamento automatico l'ha già rimesso nel giornale.
 DELETE FROM public.paghe_prospetti p WHERE p.company_id=p_company AND p.origine_id=v_origine AND (
  NOT EXISTS(SELECT FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='cedolini' AND s.origine_id=v_origine
    AND NOT EXISTS(SELECT FROM public.contabilita_scritture t WHERE t.storno_di=s.id))
  OR EXISTS(SELECT FROM public.contabilita_scritture s JOIN public.contabilita_scritture t ON t.storno_di=s.id
    WHERE s.company_id=p_company AND s.origine='cedolini' AND s.origine_id=v_origine AND t.created_at>p.creato)
  OR EXISTS(SELECT FROM public.contabilita_revisioni r WHERE r.company_id=p_company AND r.operazione='eliminazione'
    AND r.prima->>'origine'='cedolini' AND r.prima->>'origine_id'=v_origine::text AND r.created_at>p.creato));
 SELECT * INTO esistente FROM public.paghe_prospetti WHERE company_id=p_company AND origine_id=v_origine;
$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 5,
     $a$ PERFORM public.contabilita_genera_da_documenti(p_company,f.anno,v_origine);
$a$,
     $b$ v:=public.contabilita_genera_da_documenti(p_company,f.anno,v_origine);
 -- Il motivo per cui il giornale non l'ha presa lo sa chi ha provato a scriverla.
 IF NOT EXISTS(SELECT FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='cedolini' AND s.origine_id=v_origine
   AND NOT EXISTS(SELECT FROM public.contabilita_scritture t WHERE t.storno_di=s.id)) THEN
  RAISE EXCEPTION 'La scrittura non è entrata nel giornale: %',coalesce(regexp_replace(v#>>'{errori,0}','^cedolini \S+ del \S+: ',''),'riprova fra qualche minuto'); END IF;
$b$)
  ) z(funzione, n, prima, dopo) order by funzione, n loop
    v_def := pg_get_functiondef(c.funzione::regprocedure);
    -- Già corretta, anche se nel frattempo le hanno tolto i commenti.
    if strpos(regexp_replace(v_def, '^ *--.*\n', '', 'gn'), regexp_replace(c.dopo, '^ *--.*\n', '', 'gn')) > 0 then continue; end if;
    v_quante := (length(v_def) - length(replace(v_def, c.prima, ''))) / length(c.prima);
    if v_quante <> 1 then raise exception '%: il punto % c''è % volte invece di una', c.funzione, c.n, v_quante; end if;
    execute replace(v_def, c.prima, c.dopo);
  end loop;
end $patch$;

-- «Togli questo F24» usa la stessa regola, invece di una copia. Il commento in mezzo al pezzo può mancare: in produzione
-- le funzioni sono a volte senza.
do $patch$
declare
  v_def text := pg_get_functiondef('public.paghe_togli_f24(uuid,uuid,boolean)'::regprocedure);
  v_nuova text;
begin
  if strpos(v_def, 'private.stipendio_contributi_datore_riallinea(') > 0 then return; end if;
  v_nuova := regexp_replace(v_def,
    'if private\.stipendio_contributi_datore_ripartisci\(p_company, v\.anno, v\.mese\) = 0 then\n.*?\n    end if;\n',
    E'perform private.stipendio_contributi_datore_riallinea(p_company, v.anno, v.mese);\n');
  if v_nuova = v_def or strpos(v_nuova, 'stipendio_contributi_datore_ripartisci') > 0 then
    raise exception 'paghe_togli_f24: il pezzo che rifà i contributi del datore non si riconosce';
  end if;
  execute v_nuova;
end $patch$;
