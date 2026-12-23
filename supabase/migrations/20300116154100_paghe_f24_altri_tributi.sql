-- L'F24 del mese contiene spesso anche tributi che non sono del personale: IVA, ritenute dei professionisti, IRES,
-- imposta sostitutiva sul TFR (1712 e 1713), INAIL. La prima nota paghe pretendeva un F24 con soli tributi del
-- prospetto e si fermava. Adesso si confrontano col prospetto le righe del personale di quel mese, codice per codice;
-- il resto si mostra a parte e si registra quando l'F24 si paga. Il totale deve sempre tornare col saldo.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- I tributi trattenuti ai dipendenti e ai collaboratori: se ci sono nell'F24 devono esserci anche nel prospetto.
create or replace function private.paghe_tributo_del_personale(p_sezione text, p_codice text, p_causale text)
returns boolean language sql immutable set search_path to ''
as $f$
  select case when p_sezione = 'inps' then coalesce(p_causale, '') in ('DM10', 'CXX', 'C10')
    else coalesce(p_codice, '') in (
      '1001', '1002', '1012', '1066', '1075', '4201',                          -- ritenute
      '1655', '1701', '1702', '1703', '1704',                                  -- crediti per somme anticipate in busta
      '3802', '3847', '3848',                                                  -- addizionali
      '1630', '1631', '1633', '1634', '1845', '1846', '3796', '3797', '3803', '3845', '3846', '4730', '4731') -- 730
  end
$f$;

-- Divide le righe di un F24 fra quelle da confrontare col prospetto del mese e gli altri tributi. Importi in centesimi.
create or replace function private.paghe_f24_del_mese(p_company uuid, p_f24 uuid, p_attesi jsonb)
returns jsonb language sql stable set search_path to ''
as $f$
  with righe as (
    select l.sezione, l.codice, nullif(l.causale, '') as causale, l.mese, l.anno, f.mese as f_mese, f.anno as f_anno, f.saldo, l.id,
           round((l.debito - l.credito) * 100)::bigint as cent,
           -- C10 e CXX sono la stessa contribuzione dei collaboratori, con aliquote diverse.
           case when l.sezione = 'inps' then case when l.causale = 'C10' then 'CXX' else coalesce(nullif(l.causale, ''), l.codice) end else l.codice end as cod
      from public.f24_versamenti f join public.f24_versamenti_righe l on l.versamento_id = f.id and l.company_id = f.company_id
     where f.company_id = p_company and f.id = p_f24
  ), scelte as (
    select r.*, private.paghe_tributo_del_personale(r.sezione, r.codice, r.causale) or coalesce(p_attesi, '{}') ? r.cod as confronta,
           case
             -- L'imposta sul TFR porta sempre il mese 12: l'acconto dell'anno in corso, il saldo di quello prima.
             when r.cod in ('1712', '1713') then r.anno in (r.f_anno, r.f_anno - 1)
             -- Rimborsi ed eccedenze: nel modello c'è solo l'anno d'imposta.
             when r.cod in ('1627', '1628', '1631', '1633', '1634', '1669', '1671', '3796', '3797', '6781', '6782')
               then coalesce(r.mese, r.f_mese) = r.f_mese and r.anno <= r.f_anno
             when r.sezione = 'inps' or r.cod in ('1001', '1002', '1012', '1075', '1655', '1701', '1702', '1703', '1704', '3847', '4730')
               then r.mese = r.f_mese and r.anno = r.f_anno
             -- Addizionali e saldi: l'anno può essere quello d'imposta precedente.
             else r.mese = r.f_mese and r.anno in (r.f_anno, r.f_anno - 1) end as nel_periodo
      from righe r
  ), paghe as (
    select cod, sum(cent) as cent from scelte where confronta and coalesce(nel_periodo, false) group by cod
  ), diverse as (
    select coalesce(p.cod, a.key) as cod from paghe p
      full join jsonb_each_text(coalesce(p_attesi, '{}')) a on a.key = p.cod
     where coalesce(p.cent, 0)::numeric is distinct from coalesce(a.value, '0')::numeric
  )
  select jsonb_build_object(
    'paghe', (select jsonb_object_agg(cod, cent) from paghe),
    'altri', coalesce((select jsonb_agg(jsonb_build_object('sezione', sezione, 'codice', codice, 'causale', causale, 'mese', mese, 'anno', anno,
                                'cent', cent, 'altroPeriodo', confronta) order by sezione, codice, id)
                         from scelte where not (confronta and coalesce(nel_periodo, false))), '[]'),
    'diverse', coalesce((select jsonb_agg(cod order by cod) from diverse), '[]'),
    -- Rimborsi del 730 ed eccedenze: compensati nell'F24, riducono il debito per ritenute.
    'eccedenze', coalesce((select -sum(cent) from scelte where cent < 0 and cod in ('1627', '1628', '1631', '1669', '1671', '3796', '3797', '6781', '6782')), 0),
    'quadra', coalesce((select sum(cent) = round(max(saldo) * 100) from righe), false))
$f$;

revoke all on function private.paghe_tributo_del_personale(text, text, text), private.paghe_f24_del_mese(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.paghe_tributo_del_personale(text, text, text), private.paghe_f24_del_mese(uuid, uuid, jsonb) to service_role;

-- La riga dell'INAIL (sezione «altri enti previdenziali e assicurativi») si legge e si conserva come le altre.
alter table public.f24_versamenti_righe drop constraint if exists f24_versamenti_righe_sezione_check;
alter table public.f24_versamenti_righe add constraint f24_versamenti_righe_sezione_check
  check (sezione = any (array['erario', 'inps', 'regioni', 'locali', 'inail']));

-- ── Le voci della prima nota ────────────────────────────────────────────────────────────────────────────────
-- Rimborsi del 730 ed eccedenze di ritenute riducono il debito verso l'Erario. L'imposta sostitutiva sul TFR non è una
-- voce del mese: la paga l'azienda dal fondo, e si registra quando si paga l'F24.

create or replace function private.paghe_voci(p jsonb)
returns jsonb language plpgsql immutable set search_path to ''
as $function$
declare h jsonb:=p->'contabilita'; v jsonb:=p->'dettaglio'; a jsonb:=p->'attesi';
 b bigint; r bigint; t bigint; debiti bigint; x bigint; outp jsonb; k text;
 soglia constant bigint := 500; -- 5,00 €: oltre non è un arrotondamento
 arr bigint; altre bigint;
begin
 if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(h) is distinct from 'object' or jsonb_typeof(v) is distinct from 'object' then raise exception 'Sezioni mancanti';end if;
 foreach k in array array['stipendi','competenze','compensi','inps','trattenute','erogazioni','quotaCxx','quotaInail'] loop
  if coalesce(h->>k,'') !~ '^[0-9]{1,11}$' then raise exception 'Importo non valido %',k;end if;
 end loop;
 if coalesce(p->>'netto','') !~ '^[1-9][0-9]{0,10}$' or a->>'DM10' is null then raise exception 'Dettaglio STPRIM incompleto';end if;
 foreach k in array array['azienda','solidarieta','incentivi','rettifica','collaboratori','cxx','ritenute'] loop
  if coalesce(v->>k,'') !~ '^-?[0-9]{1,11}$' then raise exception 'Importo mancante o fuori limite %',k;end if;
 end loop;
 b:=(p->>'accantonamento')::bigint-(h->>'trattenute')::bigint;
 b:=coalesce(b,-(h->>'trattenute')::bigint);
 -- Le altre trattenute oltre l'accantonamento della Cassa Edile: fino a 5 € arrotondamento del netto,
 -- oltre un debito da classificare (cessioni, sindacati, pignoramenti…). Mai un costo o un ricavo.
 if abs(b)<=soglia then arr:=b; altre:=0;
 elsif b<0 then arr:=0; altre:=b;
 else raise exception 'Altre trattenute inferiori all''accantonamento Cassa Edile di oltre 5 €. Verifica il prospetto';
 end if;
 r:=(v->>'rettifica')::bigint;
 -- I crediti si riconoscono dal codice: un importo col segno sbagliato, o un credito mai visto, si ferma qui.
 select string_agg(key,', ' order by key) into k from jsonb_each_text(a) where value is null
  or (key in ('1701','1704') and value::bigint>0)
  or (key in ('1627','1628','1631','1669','1671','3796','3797','6781','6782') and value::bigint>0)
  or (key not in ('1701','1704','1627','1628','1631','1669','1671','3796','3797','6781','6782') and value::bigint<0);
 if k is not null then raise exception 'Segno del tributo non previsto: %',k; end if;
 -- «ritenute» è il totale a debito del prospetto; il debito verso l'Erario è al netto dei rimborsi e senza l'imposta sul TFR.
 select coalesce(sum(value::bigint) filter (where value::bigint>0),0), coalesce(sum(value::bigint) filter (where key not in ('1712','1713')),0) into debiti,t
  from jsonb_each_text(a) where key not in ('1701','1704','DM10','CXX');
 if debiti is distinct from (v->>'ritenute')::bigint or
 coalesce((p->>'cassa')::bigint,0)<>coalesce((p->>'cassaAzienda')::bigint,0)+coalesce((p->>'cassaDipendenti')::bigint,0)+coalesce((p->>'accantonamento')::bigint,0)
 or (v->>'cxx')::bigint+(h->>'quotaCxx')::bigint+(h->>'quotaInail')::bigint<>(v->>'collaboratori')::bigint
 or round(((v->>'cxx')::numeric+(h->>'quotaCxx')::numeric)/100)*100<>coalesce((a->>'CXX')::numeric,0)
 or (v->>'azienda')::bigint+(v->>'solidarieta')::bigint+(h->>'inps')::bigint-(h->>'erogazioni')::bigint-(v->>'incentivi')::bigint+r<>(a->>'DM10')::bigint
 then raise exception 'Dettaglio contributivo incoerente'; end if;
 select jsonb_agg(jsonb_build_object('key',id,'nome',nome,'natura',natura,'codice',codice,'cent',val) order by n) into outp
 from (values
 (1,'salari','Salari e stipendi','costo','30.10',(h->>'stipendi')::bigint),
 (2,'inps','INPS azienda','costo','30.11',(v->>'azienda')::bigint),
 (3,'compensi','Compenso amministratore / collaboratori','costo',null,(h->>'compensi')::bigint),
 (4,'cxx','INPS collaboratori','costo','30.11',(v->>'cxx')::bigint),
 (5,'altre','Altre competenze','costo','30.10',(h->>'competenze')::bigint),
 (6,'edile','Contributi Cassa Edile','costo',null,(p->>'cassaAzienda')::bigint),
 (7,'solidarieta','Solidarietà INPS','costo','30.11',(v->>'solidarieta')::bigint),
 (8,'incentivi','Incentivi assunzione','costo','30.11',-(v->>'incentivi')::bigint),
 (9,'1704','Crediti di imposta 1704','attivo','05.12',-(a->>'1704')::bigint),
 (10,'1701','Crediti di imposta 1701','attivo','05.12',-(a->>'1701')::bigint),
 (11,'erario','Erario per ritenute','passivo','13.12',-t),
 (12,'dm10','Debiti INPS','passivo','13.20',-(a->>'DM10')::bigint),
 (13,'collab','Debiti collaboratori inclusa quota INAIL','passivo','13.20',-(v->>'collaboratori')::bigint),
 (14,'debitoEdile','Debiti verso Cassa Edile','passivo',null,-(p->>'cassa')::bigint),
 (15,'netto','Debiti verso dipendenti','passivo','13.30',-(p->>'netto')::bigint),
 (16,'arrInps','Arrotondamento INPS',case when r<0 then 'ricavo' else 'costo' end,null,r),
 (17,'arrNetto','Arrotondamento netto',case when arr<0 then 'ricavo' else 'costo' end,null,arr),
 (18,'altreTrattenute','Altre trattenute da classificare','passivo',null,altre)
 ) s(n,id,nome,natura,codice,val) where val<>0;
 select sum((j->>'cent')::bigint) into x from jsonb_array_elements(outp) j;
 if x is distinct from 0 or (p->>'netto')::bigint<=0 then raise exception 'Scrittura non quadrata. Controlla le voci del prospetto';end if;
 return outp;
end $function$;

-- ── Anteprima, conferma e registrazione automatica usano la stessa divisione ─────────────────────────────────

do $patch$
declare v_def text; c record; v_quante int;
begin
  for c in select * from (values
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 1,
     $a$ fonte_attuale text; ver bigint; rev bigint;$a$,
     $b$ fonte_attuale text; ver bigint; rev bigint; lettura jsonb;$b$),
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 2,
     $a$  select jsonb_object_agg(cod,amt) into controllo from (
   select case when sezione='inps' then causale else codice end cod,sum((debito-credito)*100) amt
   from public.f24_versamenti_righe where company_id=p_company and versamento_id=f.id group by 1
  ) a;
$a$,
     $b$  lettura:=private.paghe_f24_del_mese(p_company,f.id,nota->'attesi'); controllo:=nullif(lettura->'paghe','null'::jsonb);
$b$),
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 3,
     $a$ accrediti:=accrediti-private.paghe_f24_rettificato(p_company,f.scadenza_id)*100;$a$,
     $b$ -- I rimborsi del 730 e le eccedenze stanno bene in Avere su 13.12: non sono crediti contati due volte.
 accrediti:=greatest(accrediti-private.paghe_f24_rettificato(p_company,f.scadenza_id)*100-coalesce((lettura->>'eccedenze')::numeric,0),0);$b$),
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 4,
     $a$'tributi',controllo,'attesi',nota->'attesi',
 'coerente',coalesce(controllo=nota->'attesi' and f.saldo*100=(select sum(value::numeric) from jsonb_each_text(controllo)),false));end if;$a$,
     $b$'tributi',controllo,'attesi',nota->'attesi','altri',coalesce(lettura->'altri','[]'::jsonb),'diverse',coalesce(lettura->'diverse','[]'::jsonb),
 'coerente',coalesce(controllo is not null and lettura->'diverse'='[]'::jsonb and (lettura->>'quadra')::boolean,false));end if;$b$),
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 5,
     $a$  if f.id is null or controllo is null or controllo is distinct from nota->'attesi' or
    f.saldo*100 is distinct from (select sum(value::numeric) from jsonb_each_text(controllo))
    or exists(select from jsonb_object_keys(controllo) a(k) where k not in ('1001','1075','1701','1704','3802','3847','3848','DM10','CXX'))
    or exists(select from public.f24_versamenti_righe where company_id=p_company and versamento_id=f.id and
     (mese is distinct from p_mese or (anno is distinct from p_anno and (anno is distinct from p_anno-1 or codice not in ('3802','3848')))))
  then raise exception 'F24 assente o non riconciliato';end if;$a$,
     $b$  if f.id is null or controllo is null or (lettura->>'quadra')::boolean is not true then raise exception 'F24 assente o non riconciliato';end if;
  if lettura->'diverse'<>'[]'::jsonb then
   raise exception 'F24 diverso dal prospetto: %',(select string_agg(value,', ') from jsonb_array_elements_text(lettura->'diverse'));end if;$b$),
    -- Con più F24 nel mese, quello delle paghe si riconosce dai suoi tributi.
    ('public.paghe_mese(uuid,integer,integer,text,jsonb)', 6,
     $a$jsonb_agg(jsonb_build_object('id',id,'saldo',saldo,'ok',quadra_letto)),'[]') from public.f24_versamenti where$a$,
     $b$jsonb_agg(jsonb_build_object('id',id,'saldo',saldo,'ok',quadra_letto,'personale',
  exists(select from public.f24_versamenti_righe l where l.versamento_id=f24_versamenti.id and private.paghe_tributo_del_personale(l.sezione,l.codice,l.causale)))),'[]') from public.f24_versamenti where$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 1,
     $a$ totali jsonb; chiave text;$a$,
     $b$ totali jsonb; lettura jsonb; chiave text;$b$),
    ('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)', 2,
     $a$ SELECT jsonb_object_agg(cod,amt) INTO totali FROM (
   SELECT CASE WHEN sezione='inps' THEN causale ELSE codice END cod,sum((debito-credito)*100) amt
   FROM public.f24_versamenti_righe WHERE company_id=p_company AND versamento_id=f.id GROUP BY 1
 ) a;
 IF totali IS NULL OR totali IS DISTINCT FROM p_dati->'attesi' OR NOT (totali ? 'DM10')
    OR EXISTS (SELECT FROM public.f24_versamenti_righe WHERE company_id=p_company AND versamento_id=f.id
       AND (f24_versamenti_righe.mese IS DISTINCT FROM f.mese OR (anno IS DISTINCT FROM f.anno AND (anno IS DISTINCT FROM f.anno-1 OR codice NOT IN ('3802','3848')))))
    OR (SELECT sum(value::numeric) FROM jsonb_each_text(totali)) IS DISTINCT FROM f.saldo*100
 THEN RAISE EXCEPTION 'F24 non riconciliato'; END IF;$a$,
     $b$ lettura:=private.paghe_f24_del_mese(p_company,f.id,p_dati->'attesi'); totali:=nullif(lettura->'paghe','null'::jsonb);
 IF totali IS NULL OR NOT (totali ? 'DM10') OR (lettura->>'quadra')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'F24 non riconciliato'; END IF;
 IF lettura->'diverse'<>'[]'::jsonb THEN
  RAISE EXCEPTION 'F24 diverso dal prospetto: %',(SELECT string_agg(value,', ') FROM jsonb_array_elements_text(lettura->'diverse')); END IF;$b$),
    -- La rettifica sposta su 05.12 solo i crediti anticipati in busta, non i rimborsi del 730 e le eccedenze.
    ('public.paghe_rettifica_f24(uuid,uuid,boolean)', 1,
     $a$ fatto:=private.paghe_f24_rettificato(p_company,f.scadenza_id);
$a$,
     $b$ in_avere:=greatest(in_avere-round((private.paghe_f24_del_mese(p_company,f.id,null)->>'eccedenze')::numeric/100,2),0);
 fatto:=private.paghe_f24_rettificato(p_company,f.scadenza_id);
$b$),
    -- Quello che il 730 trattiene al dipendente (interessi delle rate compresi) chiude le ritenute del mese o, se quel mese non è in contabilità, è retribuzione come il 1001;
    -- rimborsi ed eccedenze fanno il contrario, sugli stessi conti. Le eccedenze dei professionisti (1628, 6782) riducono sempre le loro ritenute. L'INAIL è un costo del
    -- personale quando si versa, come i contributi di artigiani, commercianti e professionisti: nessuna busta li ha messi prima fra i debiti INPS.
    ('public.contabilita_ruolo_tributo(jsonb,text,boolean)', 1,
     $a$      WHEN p_cedolini AND p_tributo IN ('4730', '4731', '4201', '1845', '1846') THEN '13.12'$a$,
     $b$      WHEN p_tributo IN ('4730', '4731', '4201', '1845', '1846', '1630', '1627', '1631', '1669', '1671', '3796', '3797', '6781') THEN CASE WHEN p_cedolini THEN '13.12' ELSE '30.10' END
      WHEN p_tributo IN ('1628', '6782') THEN '13.12'
      WHEN p_tributo = 'INAIL' THEN CASE WHEN k ? '30.16' THEN '30.16' ELSE '30.11' END
      WHEN p_tributo ~ '^((AF|AP|CF|CP)[PIR]?|P10R?|PXXR?|PPX)$' THEN '30.11'$b$),
    -- La stessa scelta fatta guardando anche il segno, dove c'è: rimborsi ed eccedenze seguono la regola qui sopra.
    ('private.contabilita_ruolo_tributo_segno(jsonb,text,numeric,boolean)', 1,
     $a$'3796', '3797', '6781', '6782') AND k ? '13.12' THEN '13.12'$a$,
     $b$'3796', '3797', '6781', '6782') THEN r$b$)
  ) z(funzione, n, prima, dopo) order by funzione, n loop
    if c.funzione like 'private.contabilita_ruolo_tributo_segno(%' and to_regprocedure(c.funzione) is null then continue; end if;
    v_def := pg_get_functiondef(c.funzione::regprocedure);
    if strpos(v_def, c.dopo) > 0 then continue; end if;
    v_quante := (length(v_def) - length(replace(v_def, c.prima, ''))) / length(c.prima);
    if v_quante <> 1 then raise exception '%: il punto % c''è % volte invece di una', c.funzione, c.n, v_quante; end if;
    execute replace(v_def, c.prima, c.dopo);
  end loop;
end $patch$;
