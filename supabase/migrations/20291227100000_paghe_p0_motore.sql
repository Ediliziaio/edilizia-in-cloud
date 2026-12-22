-- Paghe, correzioni urgenti del motore (audit del 21/12/2026).
--
-- 1. Residuo CXX: il debito collaboratori del consulente comprende la quota INAIL (che non passa
--    dall'F24) e il CXX dell'F24 è arrotondato all'euro. Il residuo «debito − CXX» quindi non è mai
--    zero: il blocco «Separare quota INAIL…» non si toglieva più. Ora si blocca solo se il residuo
--    non è spiegato da quota INAIL + arrotondamento (entro 1 €). Nessuna riga aggiunta alla prima nota.
-- 2. Altre trattenute: l'arrotondamento netto era «accantonamento Cassa Edile − altre trattenute»
--    senza limite: una cessione del quinto diventava un ricavo. Oltre 5 € la differenza è una voce
--    «Altre trattenute da classificare» (debito), con conto scelto dall'utente.
-- 3. Crediti dei sostituti d'imposta usati in compensazione (1655, 1701, 1704): con i cedolini in
--    contabilità chiudono il credito 05.12 aperto dalla prima nota paghe, non imposte o oneri.
-- 4. Mesi con cedolini e senza scrittura paghe: elencati nella scheda paghe; l'esercizio non si
--    chiude finché ce n'è uno, salvo dichiarare dove è registrato il costo (azione «altrove»).
--
-- Solo definizioni: nessuna riga di dati modificata.

-- 2. ------------------------------------------------------------------------------------------
create or replace function private.paghe_voci(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare h jsonb:=p->'contabilita'; v jsonb:=p->'dettaglio'; a jsonb:=p->'attesi';
 b bigint; r bigint; t bigint; x bigint; outp jsonb; k text;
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
 select sum(value::bigint) into t from jsonb_each_text(a) where key not in ('1701','1704','DM10','CXX');
 if exists (select from jsonb_each_text(a) where value is null or (key in ('1701','1704') and value::bigint>0) or (key not in ('1701','1704') and value::bigint<0)) then raise exception 'Segno del tributo non previsto'; end if;
 if t is distinct from (v->>'ritenute')::bigint or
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
end $$;
revoke all on function private.paghe_voci(jsonb) from public, anon, authenticated;

-- 4. ------------------------------------------------------------------------------------------
create table if not exists private.paghe_mesi_altrove(
  azienda uuid not null references public.companies(id) on delete cascade,
  periodo date not null check (periodo = date_trunc('month', periodo)::date),
  motivo text not null check (length(trim(motivo)) >= 5),
  autore uuid not null,
  creato timestamptz not null default now(),
  primary key (azienda, periodo)
);
revoke all on private.paghe_mesi_altrove from public, anon, authenticated;

-- Mesi con cedolini emessi o pagati, senza scrittura paghe viva e senza dichiarazione «altrove».
create or replace function private.paghe_mesi_scoperti(c uuid, p_anno int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('anno',m.anno,'mese',m.mese,'cedolini',m.n,'netti',m.netti) order by m.anno,m.mese),'[]'::jsonb)
  from (select h.anno,h.mese,count(*) n,sum(h.netto) netti from public.hr_cedolini h
        where h.company_id=c and h.stato in ('emesso','pagato') and (p_anno is null or h.anno=p_anno)
        group by h.anno,h.mese) m
  where not exists(select from public.contabilita_scritture s where s.company_id=c and s.origine='cedolini'
          and s.origine_id=md5('cedolini:'||c||':'||m.anno||':'||m.mese)::uuid
          and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
    and not exists(select from private.paghe_mesi_altrove a where a.azienda=c and a.periodo=make_date(m.anno,m.mese,1));
$$;
revoke all on function private.paghe_mesi_scoperti(uuid,int) from public, anon, authenticated;

create or replace function private.paghe_esercizio_senza_scoperti()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb;
begin
  -- La chiusura è un INSERT … ON CONFLICT DO UPDATE: se la riga dell'anno non c'è ancora, chiude inserendola.
  if new.chiuso_il is not null and (tg_op='INSERT' or old.chiuso_il is null) then
    s := private.paghe_mesi_scoperti(new.company_id, new.anno);
    if jsonb_array_length(s) > 0 then
      raise exception 'Mesi con cedolini senza prima nota paghe: %. Registrali o indica dove è registrato il costo del personale',
        (select string_agg(lpad(e->>'mese',2,'0')||'/'||(e->>'anno'),', ') from jsonb_array_elements(s) e)
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.paghe_esercizio_senza_scoperti() from public, anon, authenticated;
drop trigger if exists paghe_esercizio_senza_scoperti on public.contabilita_esercizi;
create trigger paghe_esercizio_senza_scoperti before insert or update of chiuso_il on public.contabilita_esercizi
  for each row execute function private.paghe_esercizio_senza_scoperti();

-- 1 e 4: paghe_mese ----------------------------------------------------------------------------
-- Sostituzioni puntuali sul corpo vivo: se il testo atteso manca e la correzione non c'è già, ci si ferma.
create or replace function pg_temp.sostituisci(src text, vecchio text, nuovo text, n int) returns text language plpgsql as $f$
begin
  -- Prima il testo nuovo: in alcune sostituzioni comincia con il vecchio, e rilanciando la
  -- migrazione lo si duplicherebbe.
  if strpos(src, nuovo) > 0 then return src; end if;
  if strpos(src, vecchio) > 0 then return replace(src, vecchio, nuovo); end if;
  raise exception 'paghe_mese: versione inattesa (sostituzione %)', n;
end $f$;
do $patch$
declare src text := pg_get_functiondef('public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure);
begin
  src := pg_temp.sostituisci(src,
    $o1$if residuo<>0 then blocchi:=array_append(blocchi,'Separare quota INAIL e arrotondamento dal debito CXX prima di registrare');end if;$o1$,
    $n1$if residuo<>coalesce((nota#>>'{contabilita,quotaInail}')::bigint,0)+coalesce((nota#>>'{dettaglio,cxx}')::bigint,0)+coalesce((nota#>>'{contabilita,quotaCxx}')::bigint,0)-coalesce((controllo->>'CXX')::numeric,0)
  or abs(coalesce((nota#>>'{dettaglio,cxx}')::bigint,0)+coalesce((nota#>>'{contabilita,quotaCxx}')::bigint,0)-coalesce((controllo->>'CXX')::numeric,0))>100
  then blocchi:=array_append(blocchi,'Debito collaboratori non spiegato da CXX dell''F24, quota INAIL e arrotondamento');end if;$n1$, 1);
  src := pg_temp.sostituisci(src,
    $o2$'residuoCxx',residuo,$o2$,
    $n2$'residuoCxx',residuo,'quotaInailCxx',coalesce((nota#>>'{contabilita,quotaInail}')::bigint,0),
 'arrotondamentoCxx',coalesce((controllo->>'CXX')::numeric,0)-coalesce((nota#>>'{dettaglio,cxx}')::bigint,0)-coalesce((nota#>>'{contabilita,quotaCxx}')::bigint,0),$n2$, 2);
  src := pg_temp.sostituisci(src,
    $o3$'mappa',coalesce(mappa,'{}'),'bozza',parziale,$o3$,
    $n3$'mappa',coalesce(mappa,'{}'),'bozza',parziale,'scoperti',private.paghe_mesi_scoperti(p_company),
 'altrove',(select jsonb_build_object('motivo',motivo,'data',creato) from private.paghe_mesi_altrove where azienda=p_company and periodo=d),$n3$, 3);
  src := pg_temp.sostituisci(src,
    $o4$if p_azione in ('leggi','originale','bozza','conferma','fonte') then$o4$,
    $n4$if p_azione in ('leggi','originale','bozza','conferma','fonte','altrove') then$n4$, 4);
  src := pg_temp.sostituisci(src,
    $o5$  insert into private.paghe_fonti(azienda,dal,fonte,autore) values(p_company,d,p_input->>'fonte',auth.uid());
  return jsonb_build_object('ok',true);
 end if;$o5$,
    $n5$  insert into private.paghe_fonti(azienda,dal,fonte,autore) values(p_company,d,p_input->>'fonte',auth.uid());
  return jsonb_build_object('ok',true);
 end if;
 if p_azione='altrove' then
  if public.contabilita_data_utile(p_company,fine) is distinct from fine then raise exception 'Periodo chiuso';end if;
  if length(trim(coalesce(p_input->>'motivo','')))<5 then raise exception 'Indica dove è registrato il costo del personale del mese';end if;
  insert into private.paghe_mesi_altrove(azienda,periodo,motivo,autore) values(p_company,d,trim(p_input->>'motivo'),auth.uid())
   on conflict (azienda,periodo) do update set motivo=excluded.motivo,autore=excluded.autore,creato=now();
  return jsonb_build_object('ok',true);
 end if;$n5$, 5);
  execute src;
end $patch$;

-- 3. ------------------------------------------------------------------------------------------
do $patch$
declare
  src text := pg_get_functiondef('public.contabilita_ruolo_tributo(jsonb,text,boolean)'::regprocedure);
  prima text := $o$      WHEN p_tributo IN ('1038', '1040') THEN '13.12'$o$;
  dopo text := $n$      -- Crediti dei sostituti d'imposta (trattamento integrativo, somma L. 207/2024, ex bonus):
      -- la prima nota paghe li apre su 05.12, la compensazione nell'F24 li chiude lì.
      WHEN p_cedolini AND p_tributo IN ('1655', '1701', '1704') THEN '05.12'
      WHEN p_tributo IN ('1038', '1040') THEN '13.12'$n$;
begin
  if strpos(src, $x$p_tributo IN ('1655', '1701', '1704') THEN '05.12'$x$) > 0 then return; end if;
  if strpos(src, prima) = 0 then raise exception 'contabilita_ruolo_tributo: versione inattesa'; end if;
  execute replace(src, prima, dopo);
end $patch$;
-- Imposte del 730 trattenute ai dipendenti (4730 acconto e 4731 saldo IRPEF, 4201 tassazione separata, 1845 e
-- 1846 cedolare secca):
-- la prima nota paghe le apre su 13.12 con le altre ritenute; pagate, chiudono quel debito, non sono un costo.
do $patch$
declare
  src text := pg_get_functiondef('public.contabilita_ruolo_tributo(jsonb,text,boolean)'::regprocedure);
  prima text := $o$      WHEN p_tributo IN ('1038', '1040') THEN '13.12'$o$;
  dopo text := $n$      WHEN p_cedolini AND p_tributo IN ('4730', '4731', '4201', '1845', '1846') THEN '13.12'
      WHEN p_tributo IN ('1038', '1040') THEN '13.12'$n$;
begin
  if strpos(src, dopo) > 0 then return; end if;
  if strpos(src, prima) = 0 then raise exception 'contabilita_ruolo_tributo: versione inattesa'; end if;
  execute replace(src, prima, dopo);
end $patch$;
