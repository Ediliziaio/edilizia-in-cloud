-- Paghe: costo o debito si decide un mese alla volta.
--
-- 1. Il generatore considerava l'azienda «con cedolini» per tutto l'anno. Dal primo mese di cedolini in
--    contabilità, stipendi e F24 dei mesi prima uscivano dai costi e finivano su debiti mai registrati.
--    Ora un pagamento chiude un debito solo se il costo di QUEL mese è in una scrittura; altrimenti è un costo.
-- 2. «Registrato altrove» chiede dove: in una scrittura di contabilità (i pagamenti chiudono i debiti) oppure
--    nei pagamenti stessi (i pagamenti sono il costo). Prima i costi del mese si contavano due volte.
-- Si può rilanciare. Nessun dato aziendale viene riscritto: le scritture si riallineano al primo giro del generatore.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────────── Dove sta il costo di un mese ─────────────────────────────

ALTER TABLE private.paghe_mesi_altrove ADD COLUMN IF NOT EXISTS dove text;
UPDATE private.paghe_mesi_altrove SET dove = 'scrittura' WHERE dove IS NULL;
ALTER TABLE private.paghe_mesi_altrove ALTER COLUMN dove SET NOT NULL;
ALTER TABLE private.paghe_mesi_altrove DROP CONSTRAINT IF EXISTS paghe_mesi_altrove_dove_check;
ALTER TABLE private.paghe_mesi_altrove ADD CONSTRAINT paghe_mesi_altrove_dove_check CHECK (dove IN ('scrittura', 'pagamenti'));

-- Un mese segnato «altrove» non lo scrive il generatore: il costo c'è già.
CREATE OR REPLACE FUNCTION private.paghe_fonte_automatica(c uuid, d date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 select coalesce((select fonte='cedolini' from private.paghe_fonti where azienda=c and dal<=d order by dal desc,versione desc limit 1),false)
 and not exists(select from private.paghe_revisioni where azienda=c and periodo=date_trunc('month',d)::date and scrittura is not null)
 and not exists(select from private.paghe_mesi_altrove where azienda=c and periodo=date_trunc('month',d)::date)
$$;

-- Vero se il costo del personale del mese è in una scrittura (prima nota paghe, cedolini, o una scrittura del
-- giornale indicata dall'azienda): stipendi, F24 e Cassa Edile di quel mese chiudono debiti.
CREATE OR REPLACE FUNCTION private.paghe_mese_a_debito(p_company uuid, p_mese date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 select case
  when p_company is null or p_mese is null then false
  when exists(select from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini'
     and s.origine_id=md5('cedolini:'||p_company||':'||extract(year from p_mese)::int||':'||extract(month from p_mese)::int)::uuid
     and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)) then true
  when exists(select from private.paghe_mesi_altrove a where a.azienda=p_company and a.periodo=date_trunc('month',p_mese)::date)
   then exists(select from private.paghe_mesi_altrove a where a.azienda=p_company and a.periodo=date_trunc('month',p_mese)::date and a.dove='scrittura')
  else private.paghe_fonte_automatica(p_company,p_mese)
   and exists(select from public.hr_cedolini h where h.company_id=p_company and h.anno=extract(year from p_mese)::int
     and h.mese=extract(month from p_mese)::int and h.stato in ('emesso','pagato'))
 end
$$;

-- L'azienda ha almeno un mese di paghe in contabilità, in quest'anno o in quello prima.
CREATE OR REPLACE FUNCTION private.paghe_in_contabilita(p_company uuid, p_anno integer)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 select exists(select from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini' and s.esercizio between p_anno-1 and p_anno
    and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
  or exists(select from private.paghe_mesi_altrove a where a.azienda=p_company and a.dove='scrittura'
    and a.periodo between make_date(p_anno-1,1,1) and make_date(p_anno,12,1))
  or exists(select from (select distinct h.anno,h.mese from public.hr_cedolini h where h.company_id=p_company and h.anno between p_anno-1 and p_anno
      and h.stato in ('emesso','pagato')) m where private.paghe_fonte_automatica(p_company,make_date(m.anno,m.mese,1)))
$$;

-- ───────────────────────────── A quale mese si riferisce un pagamento ─────────────────────────────

-- Il mese scritto nella descrizione: «11/2026», «settembre 2026», «sett. 2026», «settembre», «tredicesima».
-- Le date («10/11/2026», «10 settembre») non contano: di solito sono il giorno del bonifico.
CREATE OR REPLACE FUNCTION private.paghe_mese_nel_testo(p_testo text, p_data date)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $$
declare
 t text := lower(coalesce(p_testo,'')); v_mese int; v_anno int; v_nome text;
 nomi constant text[] := '{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}';
begin
 select z.m[1]::int, z.m[2]::int into v_mese, v_anno
  from regexp_matches(t,'(?<![0-9/.-])(0?[1-9]|1[0-2])[/.-](20[0-9]{2})(?![0-9])','g') with ordinality z(m,n) order by z.n desc limit 1;
 if v_mese is null then
  select z.m[1], z.m[2]::int into v_nome, v_anno
   from regexp_matches(t,'(?<![0-9]{1,2}[°º]? )\m(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\M(?:[ -]+(?:del |dell''anno )?(20[0-9]{2}))?','g')
        with ordinality z(m,n) order by z.n desc limit 1;
  v_mese := array_position(nomi,v_nome);
 end if;
 if v_mese is null then
  select left(z.m[1],3), z.m[2]::int into v_nome, v_anno
   from regexp_matches(t,'\m(gen|feb|mar|apr|mag|giu|lug|ago|sett?|ott|nov|dic)[.]?[ -]?(20[0-9]{2})\M','g') with ordinality z(m,n) order by z.n desc limit 1;
  v_mese := array_position('{gen,feb,mar,apr,mag,giu,lug,ago,set,ott,nov,dic}'::text[],v_nome);
 end if;
 if v_mese is null and t ~ '(tredicesim|\m13[ .°º^]*(a|ma)?[ .]*mensilit|gratifica natalizia)' then v_mese := 12; end if;
 if v_mese is null then return null; end if;
 if v_anno is null then
  if p_data is null then return null; end if;
  -- Senza anno: quello del pagamento, o l'anno prima se il mese deve ancora venire.
  v_anno := extract(year from p_data)::int - case when v_mese > extract(month from p_data)::int + 1 then 1 else 0 end;
 end if;
 return make_date(v_anno,v_mese,1);
end $$;

-- Il mese di un tributo dell'F24: quello scritto sulla riga, altrimenti quello dell'F24, altrimenti il mese prima
-- del versamento. Addizionali (38xx) e conguagli da 730 (4731, 1846) portano l'anno d'imposta, i crediti (16xx, 379x)
-- non hanno mese: per questi vale il mese dell'F24.
CREATE OR REPLACE FUNCTION private.paghe_mese_del_tributo(p_codice text, p_anno integer, p_mese integer, p_anno_riga integer, p_mese_riga integer, p_versato date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$
 select case
  when p_mese_riga between 1 and 12 and p_anno_riga between 2000 and 2200 and coalesce(p_codice,'') !~ '^(38|4731$|1846$|16(27|28|31|32|33|34|69|71)$|379[67]$)' then make_date(p_anno_riga,p_mese_riga,1)
  when p_mese between 1 and 12 and p_anno between 2000 and 2200 then make_date(p_anno,p_mese,1)
  else (date_trunc('month',p_versato) - interval '1 month')::date end
$$;

-- Il mese a cui si riferisce uno stipendio pagato. Se è scritto (cedolino, scadenza, costo, descrizione) vale quello.
-- Altrimenti: entro il 20 si paga il mese prima, dopo il 20 quello in corso.
CREATE OR REPLACE FUNCTION private.paghe_mese_dello_stipendio(p_company uuid, p_movimento uuid)
RETURNS date LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
declare r record; v_corrente date; v_prima date; v_da_pagare numeric; v_gia numeric;
begin
 select pn.entry_date, pn.cedolino_id, pn.scadenza_id, concat_ws(' ',pn.description,c.name) as testo, c.mese_competenza into r
  from public.prima_nota_entries pn left join public.company_costs c on c.id=pn.cost_id and c.company_id=pn.company_id
  where pn.id=p_movimento and pn.company_id=p_company;
 if not found then return null; end if;
 if r.cedolino_id is not null or r.scadenza_id is not null then
  select make_date(h.anno,h.mese,1) into v_corrente from public.hr_cedolini h
   where h.company_id=p_company and (h.id=r.cedolino_id or h.scadenza_id=r.scadenza_id) order by (h.id=r.cedolino_id) desc nulls last limit 1;
  if v_corrente is not null then return v_corrente; end if;
 end if;
 if r.mese_competenza is not null then return date_trunc('month',r.mese_competenza)::date; end if;
 v_corrente := private.paghe_mese_nel_testo(r.testo,r.entry_date);
 if v_corrente is not null then return v_corrente; end if;

 v_corrente := date_trunc('month',r.entry_date)::date;
 v_prima := (v_corrente - interval '1 month')::date;
 -- Un acconto si dà sul mese in corso, la quattordicesima si paga nel suo mese.
 if r.testo ~* '(\macconto|\macconti\M|\manticip|quattordicesim)' then return v_corrente; end if;
 if extract(day from r.entry_date) <= 20 then return v_prima; end if;
 -- Dopo il 20, col mese in corso ancora senza paghe registrate: se quelle del mese prima sono ancora da pagare,
 -- il pagamento chiude quelle. Finché bastano: i pagamenti già fatti dal 21 del mese prima si contano.
 if private.paghe_mese_a_debito(p_company,v_corrente) or not private.paghe_mese_a_debito(p_company,v_prima) then return v_corrente; end if;
 select coalesce(sum(h.netto),0) into v_da_pagare from public.hr_cedolini h
  where h.company_id=p_company and h.anno=extract(year from v_prima)::int and h.mese=extract(month from v_prima)::int and h.stato='emesso';
 select coalesce(sum(x.amount),0) into v_gia from public.prima_nota_entries x
  where x.company_id=p_company and x.direction='uscita' and x.scadenza_id is null and x.cedolino_id is null
   and lower(coalesce(x.category,'')) ~ '(stipend|salari|retribuz)'
   and x.entry_date between v_prima+20 and r.entry_date and (x.entry_date,x.id) <= (r.entry_date,p_movimento);
 return case when v_gia <= v_da_pagare + 0.01 then v_prima else v_corrente end;
end $$;

-- Il conto del netto pagato con la scadenza di un cedolino: il debito verso i dipendenti, o il costo se l'azienda
-- ha detto che il costo di quel mese sono i pagamenti. Nullo se la scadenza non è di un cedolino.
CREATE OR REPLACE FUNCTION private.paghe_conto_netto(p_company uuid, p_scadenza uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 select case when exists(select from private.paghe_mesi_altrove a where a.azienda=p_company and a.periodo=make_date(h.anno,h.mese,1) and a.dove='pagamenti')
   and not private.paghe_mese_a_debito(p_company,make_date(h.anno,h.mese,1)) then '30.10' else '13.30' end
 from public.hr_cedolini h where p_scadenza is not null and h.company_id=p_company and h.scadenza_id=p_scadenza and h.stato in ('emesso','pagato') limit 1
$$;

-- Una riga nell'elenco «da guardare»: gli stipendi dell'anno che restano fra i costi perché il loro mese non ha la prima nota.
CREATE OR REPLACE FUNCTION private.paghe_avviso_a_costo(p_company uuid, p_anno integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 select case when z.n=0 then '[]'::jsonb else jsonb_build_array(format('Stipendi pagati per mesi senza prima nota paghe: %s per %s € restano fra i costi.',
   case when z.n=1 then '1 movimento' else z.n||' movimenti' end,
   translate(to_char(z.tot,'FM999,999,999,990.00'),',.','.,'))) end
 from (select count(*) n, coalesce(sum(pn.amount),0) tot from public.prima_nota_entries pn
  where pn.company_id=p_company and pn.direction='uscita' and pn.amount<>0 and pn.entry_date between make_date(p_anno,1,1) and make_date(p_anno,12,31)
   and pn.documento_fiscale_id is null and pn.invoice_id is null and lower(coalesce(pn.category,'')) ~ '(stipend|salari|retribuz)'
   and private.paghe_conto_netto(p_company,pn.scadenza_id) is null
   and not private.paghe_mese_a_debito(p_company,private.paghe_mese_dello_stipendio(p_company,pn.id))) z
$$;

REVOKE ALL ON FUNCTION private.paghe_mese_a_debito(uuid, date), private.paghe_in_contabilita(uuid, integer), private.paghe_mese_nel_testo(text, date),
  private.paghe_mese_del_tributo(text, integer, integer, integer, integer, date), private.paghe_mese_dello_stipendio(uuid, uuid),
  private.paghe_conto_netto(uuid, uuid), private.paghe_avviso_a_costo(uuid, integer) FROM PUBLIC, anon;
-- Le chiama il generatore, che ha anche una copia eseguita coi diritti di chi lo lancia.
GRANT EXECUTE ON FUNCTION private.paghe_mese_a_debito(uuid, date), private.paghe_in_contabilita(uuid, integer), private.paghe_mese_nel_testo(text, date),
  private.paghe_mese_del_tributo(text, integer, integer, integer, integer, date), private.paghe_mese_dello_stipendio(uuid, uuid),
  private.paghe_conto_netto(uuid, uuid), private.paghe_avviso_a_costo(uuid, integer) TO authenticated, service_role;

-- ───────────────────────────── «Registrato altrove»: dove ─────────────────────────────

DROP FUNCTION IF EXISTS public.paghe_altrove(uuid, integer, integer[], text);
CREATE OR REPLACE FUNCTION public.paghe_altrove(p_company uuid, p_anno integer, p_mesi integer[], p_motivo text DEFAULT NULL, p_dove text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
declare v_motivo text := nullif(btrim(coalesce(p_motivo,'')),''); n int; v_gia text;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.contabilita_puo_scrivere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_anno is null or p_anno not between 2000 and 2200 or coalesce(cardinality(p_mesi),0)=0 or array_position(p_mesi,null) is not null
  or exists(select from unnest(p_mesi) m where m not between 1 and 12) then raise exception 'Indica i mesi' using errcode='22023';end if;
 if v_motivo is not null and length(v_motivo) not between 5 and 500 then
  raise exception 'Indica dove è registrato il costo del personale del mese' using errcode='22023';end if;
 if v_motivo is not null and coalesce(p_dove,'') not in ('scrittura','pagamenti') then
  raise exception 'Indica se il costo del mese è in una scrittura di contabilità o nei pagamenti di stipendi e F24' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 if exists(select from public.contabilita_esercizi where company_id=p_company and anno=p_anno and chiuso_il is not null) then
  raise exception 'L''esercizio % è chiuso: riaprilo per cambiare questi mesi',p_anno;end if;
 if v_motivo is null then
  delete from private.paghe_mesi_altrove where azienda=p_company and periodo in (select make_date(p_anno,m,1) from unnest(p_mesi) m);
  get diagnostics n = row_count;
 else
  select string_agg(lpad(z.m::text,2,'0')||'/'||p_anno,', ' order by z.m) into v_gia from (select distinct m from unnest(p_mesi) m) z
   where exists(select from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini'
     and s.origine_id=md5('cedolini:'||p_company||':'||p_anno||':'||z.m)::uuid
     and not exists(select from public.contabilita_scritture t where t.storno_di=s.id));
  if v_gia is not null then raise exception 'Il costo del personale di % è già nella prima nota paghe',v_gia;end if;
  insert into private.paghe_mesi_altrove(azienda,periodo,motivo,autore,dove)
   select distinct p_company,make_date(p_anno,m,1),v_motivo,auth.uid(),p_dove from unnest(p_mesi) m
   on conflict (azienda,periodo) do update set motivo=excluded.motivo,autore=excluded.autore,dove=excluded.dove,creato=now();
  get diagnostics n = row_count;
 end if;
 insert into private.paghe_accessi(azienda,periodo,autore,azione) select distinct p_company,make_date(p_anno,m,1),auth.uid(),'altrove' from unnest(p_mesi) m;
 return n;
end $$;
REVOKE ALL ON FUNCTION public.paghe_altrove(uuid, integer, integer[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paghe_altrove(uuid, integer, integer[], text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.paghe_scoperti(p_company uuid, p_anno integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.contabilita_puo_leggere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 return jsonb_build_object(
  'scoperti',(select coalesce(jsonb_agg(e-'netti'),'[]'::jsonb) from jsonb_array_elements(private.paghe_mesi_scoperti(p_company,p_anno)) e),
  'altrove',(select coalesce(jsonb_agg(jsonb_build_object('mese',extract(month from a.periodo)::int,'motivo',a.motivo,'dove',a.dove) order by a.periodo),'[]'::jsonb)
   from private.paghe_mesi_altrove a where a.azienda=p_company and extract(year from a.periodo)=p_anno),
  'puoScrivere',public.contabilita_puo_scrivere(p_company));
end $$;
REVOKE ALL ON FUNCTION public.paghe_scoperti(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paghe_scoperti(uuid, integer) TO authenticated, service_role;

-- La Cassa Edile di un mese il cui costo è in una scrittura del giornale chiude il debito, non è un altro costo.
CREATE OR REPLACE FUNCTION private.paghe_righe_cassa_edile(p_company uuid, k jsonb, p_scadenza uuid, p_importo numeric, p_descrizione text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
declare v public.cassa_edile_versamenti; debito uuid; quota numeric := 0; costo text;
begin
 if p_scadenza is null or p_importo is null then return null; end if;
 select * into v from public.cassa_edile_versamenti where company_id=p_company and scadenza_id=p_scadenza;
 if v.id is null then return null; end if;
 -- Il conto del debito è quello scelto nella prima nota del mese, se quella scrittura l'ha usato.
 select r.conto_id into debito
  from public.contabilita_scritture s
  join private.paghe_revisioni p on p.azienda=s.company_id and p.scrittura=s.id
  join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id and r.avere>0
   and r.conto_id::text=p.dati#>>'{mappa,debitoEdile}'
  where s.company_id=p_company and s.origine='cedolini'
   and s.origine_id=md5('cedolini:'||p_company||':'||v.anno||':'||v.mese)::uuid
   and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
  order by p.versione desc limit 1;
 if debito is null and exists(select from private.paghe_mesi_altrove a where a.azienda=p_company and a.periodo=make_date(v.anno,v.mese,1) and a.dove='scrittura')
 then debito := coalesce(k->>'13.21',k->>'13.31',k->>'13.20')::uuid; end if;
 if debito is not null then return public.contabilita_riga(debito::text,'dare',p_importo,p_descrizione); end if;
 costo := case when k ? '30.14' then k->>'30.14' when k ? '30.11' then k->>'30.11' end;
 if costo is null then return null; end if;
 -- Dai cedolini la trattenuta agli operai sta su 13.31: il versamento la chiude, il resto è dell'azienda.
 if k ? '13.31' and p_importo=v.importo and private.paghe_fonte_automatica(p_company,make_date(v.anno,v.mese,1))
  and exists(select from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini'
   and s.origine_id=md5('cedolini:'||p_company||':'||v.anno||':'||v.mese)::uuid
   and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
 then quota := least(greatest(coalesce(v.quota_lavoratori,0),0),p_importo); end if;
 return public.contabilita_riga(k->>'13.31','dare',quota,'trattenuta agli operai')
     || public.contabilita_riga(costo,'dare',p_importo-quota,p_descrizione);
end $$;

-- La prima nota del mese: dice dove sta il costo e non si registra sopra un mese segnato altrove.
DO $mese$
DECLARE v_def text; x record;
BEGIN
 v_def := pg_get_functiondef('public.paghe_mese(uuid,integer,integer,text,jsonb)'::regprocedure);
 IF strpos(v_def,'paghe_altrove(') > 0 THEN RETURN; END IF;
 FOR x IN SELECT * FROM (VALUES
  ($a$jsonb_build_object('motivo',motivo,'data',creato) from private.paghe_mesi_altrove$a$,
   $b$jsonb_build_object('motivo',motivo,'data',creato,'dove',dove) from private.paghe_mesi_altrove$b$),
  ($a$  if length(trim(coalesce(p_input->>'motivo','')))<5 then raise exception 'Indica dove è registrato il costo del personale del mese';end if;
  insert into private.paghe_mesi_altrove(azienda,periodo,motivo,autore) values(p_company,d,trim(p_input->>'motivo'),auth.uid())
   on conflict (azienda,periodo) do update set motivo=excluded.motivo,autore=excluded.autore,creato=now();$a$,
   $b$  if length(trim(coalesce(p_input->>'motivo','')))<5 then raise exception 'Indica dove è registrato il costo del personale del mese';end if;
  perform public.paghe_altrove(p_company,p_anno,array[p_mese],p_input->>'motivo',p_input->>'dove');$b$),
  ($a$ if p_azione='conferma' then
  if public.contabilita_data_utile$a$,
   $b$ if p_azione='conferma' then
  if exists(select from private.paghe_mesi_altrove where azienda=p_company and periodo=d) then
   raise exception 'Il costo di questo mese è segnato come registrato altrove: togli il segno, poi registra la prima nota';end if;
  if public.contabilita_data_utile$b$)
 ) t(prima,dopo) LOOP
  IF (length(v_def)-length(replace(v_def,x.prima,'')))/length(x.prima) <> 1 THEN
   RAISE EXCEPTION 'paghe_mese: il punto «%» non c''è una volta sola',left(x.prima,60); END IF;
  v_def := replace(v_def,x.prima,x.dopo);
 END LOOP;
 EXECUTE v_def;
END $mese$;

-- ───────────────────────────── Il generatore, nelle sue due copie ─────────────────────────────

-- Il generatore riscritto da 20300115093000 guarda già i cedolini mese per mese: qui riceve la stessa regola di tutto
-- il resto (compreso «registrato altrove»), il mese vero di ogni stipendio e di ogni riga dell'F24, e l'avviso.
DO $generatore$
DECLARE v_def text; v_n text; v_dove text; x record; v_quante int; v_riscritto boolean;
BEGIN
 IF to_regprocedure('private.contabilita_paghe_del_mese(uuid,date)') IS NOT NULL THEN
  EXECUTE $f$CREATE OR REPLACE FUNCTION private.contabilita_paghe_del_mese(p_company uuid, p_mese date)
   RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
   AS $regola$ SELECT private.paghe_mese_a_debito(p_company, p_mese) $regola$ $f$;
 END IF;
 -- Il numero delle copie interne cambia da un database all'altro: si legge dalla funzione pubblica.
 v_n := substring(pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure) from 'commercial_[a-z]+_rpc_([0-9]+)');
 FOREACH v_dove IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.contabilita_genera_da_documenti(uuid,integer,uuid)']
   ELSE ARRAY[format('private.commercial_raw_rpc_%s(uuid,integer,uuid)',v_n),format('private.commercial_rls_rpc_%s(uuid,integer,uuid)',v_n)] END LOOP
  v_def := pg_get_functiondef(v_dove::regprocedure);
  IF strpos(v_def,'paghe_mese_a_debito') > 0 THEN CONTINUE; END IF;
  v_riscritto := strpos(v_def,'contabilita_generatore_2212') > 0;
  IF (SELECT count(*) FROM regexp_matches(v_def,'v_cedolini := EXISTS [^;]+;','g')) <> 1 THEN RAISE EXCEPTION 'Generatore: «v_cedolini» non riconosciuto in %',v_dove; END IF;
  v_def := regexp_replace(v_def,'v_cedolini := EXISTS [^;]+;','v_cedolini := private.paghe_in_contabilita(p_company, p_anno);');
  FOR x IN SELECT * FROM (VALUES
   -- Uscita con un conto di costo scelto a mano: cede il passo al debito solo se il mese è in contabilità.
   (false,1,$a$~ '(stipend|salari|retribuz)' AND k ? '13.30') THEN$a$,
    $b$~ '(stipend|salari|retribuz)' AND k ? '13.30'
               AND private.paghe_mese_a_debito(p_company, private.paghe_mese_dello_stipendio(p_company, r.id))) THEN$b$),
   -- Netto pagato con la scadenza del cedolino.
   (NULL,1,$a$            WHEN r.scadenza_id IS NOT NULL AND k ? '13.30' AND EXISTS (
              SELECT 1 FROM public.hr_cedolini paga
              WHERE paga.company_id = p_company AND paga.scadenza_id = r.scadenza_id
                AND paga.stato IN ('emesso','pagato')
            ) THEN '13.30' /* netto da scadenza cedolino */$a$,
    $b$            WHEN r.scadenza_id IS NOT NULL AND k ? coalesce(private.paghe_conto_netto(p_company, r.scadenza_id), '')
              THEN private.paghe_conto_netto(p_company, r.scadenza_id) /* netto da scadenza cedolino */$b$),
   -- Stipendio senza scadenza: chiude il debito del suo mese, se quel mese è in contabilità.
   (false,1,$a$~ '(stipend|salari|retribuz)' AND k ? '13.30' THEN '13.30'$a$,
    $b$~ '(stipend|salari|retribuz)' AND k ? '13.30'
              AND private.paghe_mese_a_debito(p_company, private.paghe_mese_dello_stipendio(p_company, r.id)) THEN '13.30'$b$),
   (false,1,$a$~ '(inps|contribut|dm10)' AND v_cedolini AND k ? '13.20' THEN '13.20'$a$,
    $b$~ '(inps|contribut|dm10)' AND v_cedolini AND k ? '13.20'
                     AND private.paghe_mese_a_debito(p_company, coalesce(private.paghe_mese_nel_testo(r.description, r.entry_date),
                       private.paghe_mese_del_tributo(NULL, NULL, NULL, NULL, NULL, r.entry_date))) THEN '13.20'$b$),
   -- F24: ogni tributo porta con sé il suo mese.
   (false,1,$a$'d', g.tributo_descrizione, 'i', g.importo)$a$,
    $b$'d', g.tributo_descrizione, 'i', g.importo,
                       'm', private.paghe_mese_del_tributo(g.tributo_code, g.anno, g.mese, NULL, NULL, r.entry_date))$b$),
   (false,1,$a$'t', x.t, 'd', x.d, 'i', x.i)$a$,$b$'t', x.t, 'd', x.d, 'i', x.i, 'm', x.m)$b$),
   (false,1,$a$round(l.debito - l.credito, 2) AS i, l.sezione$a$,
    $b$round(l.debito - l.credito, 2) AS i, private.paghe_mese_del_tributo(l.codice, v.anno, v.mese, l.anno, l.mese, r.entry_date) AS m, l.sezione$b$),
   (false,2,$a$contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini)$a$,
    $b$contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini AND private.paghe_mese_a_debito(p_company, (v_trib.t->>'m')::date))$b$),
   (false,1,$a$contabilita_ruolo_tributo(k, r.tributo_code, v_cedolini)$a$,
    $b$contabilita_ruolo_tributo(k, r.tributo_code, v_cedolini
          AND private.paghe_mese_a_debito(p_company, private.paghe_mese_del_tributo(r.tributo_code, r.anno, r.mese, NULL, NULL, r.data_pagamento)))$b$),
   (false,1,$a$  RETURN jsonb_build_object(
    'fatture_emesse', n_em,$a$,
    $b$  IF v_cedolini AND p_solo IS NULL THEN v_avvisi := v_avvisi || private.paghe_avviso_a_costo(p_company, p_anno); END IF;
  RETURN jsonb_build_object(
    'fatture_emesse', n_em,$b$),
   -- Il generatore riscritto: il mese dello stipendio lo dicono cedolino, scadenza e costo prima della data.
   (true,1,$a$        v_ced_mov := v_cedolini AND private.contabilita_paghe_del_mese(p_company, private.contabilita_mese_paga(concat_ws(' ', r.costo_nome, r.description), r.entry_date));$a$,
    $b$        v_ced_mov := v_cedolini AND private.contabilita_e_stipendio(coalesce(r.costo_categoria, r.category), r.costo_nome)
          AND private.paghe_mese_a_debito(p_company, private.paghe_mese_dello_stipendio(p_company, r.id));$b$),
   (true,1,$a$        v_ced_prec := v_cedolini AND private.contabilita_paghe_del_mese(p_company, (date_trunc('month', r.entry_date) - interval '1 month')::date);$a$,
    $b$        v_ced_prec := v_cedolini AND private.paghe_mese_a_debito(p_company, coalesce(private.paghe_mese_nel_testo(r.description, r.entry_date),
          private.paghe_mese_del_tributo(NULL, NULL, NULL, NULL, NULL, r.entry_date)));$b$),
   (true,1,$a$private.contabilita_paghe_del_mese(p_company, make_date(v.anno, v.mese, 1)) AS c$a$,
    $b$private.paghe_mese_a_debito(p_company, private.paghe_mese_del_tributo(l.codice, v.anno, v.mese, l.anno, l.mese, r.entry_date)) AS c$b$),
   (true,1,$a$  v_giro := jsonb_build_object(
    'fatture_emesse', n_em,$a$,
    $b$  IF v_cedolini AND p_solo IS NULL THEN v_avvisi := v_avvisi || private.paghe_avviso_a_costo(p_company, p_anno); END IF;
  v_giro := jsonb_build_object(
    'fatture_emesse', n_em,$b$)
  ) t(riscritto,volte,prima,dopo) WHERE riscritto IS NULL OR riscritto = v_riscritto LOOP
   v_quante := (length(v_def)-length(replace(v_def,x.prima,'')))/length(x.prima);
   IF v_quante <> x.volte THEN RAISE EXCEPTION 'Generatore: il punto «%» c''è % volte invece di % in %',left(x.prima,70),v_quante,x.volte,v_dove; END IF;
   v_def := replace(v_def,x.prima,x.dopo);
  END LOOP;
  EXECUTE v_def;
 END LOOP;
 -- Anche il testo da cui il controllo commerciale ricostruirebbe la funzione prende il corpo appena corretto.
 IF v_n IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
  SELECT p.prosrc INTO v_def FROM pg_proc p WHERE p.oid = to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,integer,uuid)',v_n));
  UPDATE private.commercial_rpc_versions v
     SET original_definition = left(v.original_definition,strpos(v.original_definition,'AS $function$')+12)||v_def||E'$function$\n'
   WHERE v_def IS NOT NULL AND v.signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)' AND strpos(v.original_definition,'AS $function$') > 0;
 END IF;
END $generatore$;
