-- Configurazioni con decorrenza mensile. Nessuna conversione retroattiva implicita.
create table if not exists private.paghe_fonti (
 versione bigint generated always as identity primary key,
 azienda uuid not null references public.companies(id), dal date not null,
 fonte text not null check(fonte in ('cedolini','consulente','archivio')),
 autore uuid not null, creato timestamptz not null default now()
);
create index if not exists paghe_fonti_periodo on private.paghe_fonti(azienda,dal desc,versione desc);
create table if not exists private.paghe_revisioni (
 versione bigint generated always as identity primary key,
 azienda uuid not null references public.companies(id), periodo date not null,
 dati jsonb not null, autore uuid not null, creato timestamptz not null default now(),
 scrittura uuid, precedente uuid, impronta text not null
);
create index if not exists paghe_revisioni_periodo on private.paghe_revisioni(azienda,periodo desc,versione desc);
alter table private.paghe_fonti enable row level security;
alter table private.paghe_revisioni enable row level security;
revoke all on private.paghe_fonti,private.paghe_revisioni from public,anon,authenticated;

create or replace function private.paghe_fonte_automatica(c uuid,d date)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select fonte='cedolini' from private.paghe_fonti where azienda=c and dal<=d order by dal desc,versione desc limit 1),true)
 and not exists(select from private.paghe_revisioni where azienda=c and periodo=date_trunc('month',d)::date and scrittura is not null)
$$;
revoke all on function private.paghe_fonte_automatica(uuid,date) from public,anon;
grant execute on function private.paghe_fonte_automatica(uuid,date) to authenticated,service_role;

create table if not exists private.paghe_originali(
 azienda uuid not null references public.companies(id), impronta text not null, pdf bytea not null,
 primary key(azienda,impronta));
alter table private.paghe_originali enable row level security;
revoke all on private.paghe_originali from public,anon,authenticated;

-- Le scadenze già collegate conservano tutte le protezioni sugli acconti.
do $patch$
declare f record; src text; tag text:='ELSIF e.tipo = ''cedolini'' THEN';
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('private','public') and p.prosrc like '%paghe_righe_confermate(%' and strpos(p.prosrc,tag)>0 loop
   src:=pg_get_functiondef(f.oid);
   if strpos(src,'paghe_fonte_automatica')=0 then
    src:=replace(src,tag,tag||' IF NOT private.paghe_fonte_automatica(p_company,e.data::date) THEN CONTINUE; END IF;');
    src:=regexp_replace(src,'(v_cedolini := EXISTS [^;]+)\);',E'\\1 AND private.paghe_fonte_automatica(p_company,make_date(h.anno,h.mese,1))) OR EXISTS (SELECT FROM public.contabilita_scritture ps WHERE ps.company_id=p_company AND ps.origine=''cedolini'' AND ps.esercizio BETWEEN p_anno-1 AND p_anno AND NOT EXISTS(SELECT FROM public.contabilita_scritture st WHERE st.storno_di=ps.id));');
    execute src;
   end if;
 end loop;
 if not found then raise exception 'Generatore cedolini non riconosciuto'; end if;
 src:=pg_get_functiondef('private.stipendio_scadenza_allinea()'::regprocedure);
 if strpos(src,'paghe_fonte_automatica')=0 then
  if strpos(src,'if tg_op = ''UPDATE''')=0 then raise exception 'Verificare il collegamento scadenze';end if;
  execute regexp_replace(src,'if tg_op = ''UPDATE''','if new.scadenza_id is null and not private.paghe_fonte_automatica(new.company_id,make_date(new.anno,new.mese,1)) then return null; end if;
  if tg_op = ''UPDATE''');
 end if;
 src:=pg_get_functiondef('public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean)'::regprocedure);
 if strpos(src,'paghe_fonte_automatica')=0 then
  if strpos(src,'v_origine:=md5')=0 then raise exception 'Verificare il percorso STPRIM';end if;
  execute replace(src,'v_origine:=md5','IF NOT private.paghe_fonte_automatica(p_company,mese) THEN RAISE EXCEPTION ''Usa la scheda Prima nota paghe per questo mese''; END IF; v_origine:=md5');
 end if;
end $patch$;

-- Valori in centesimi. Non accetta righe contabili o segni arbitrari dal browser.
create or replace function private.paghe_voci(p jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare h jsonb:=p->'contabilita'; v jsonb:=p->'dettaglio'; a jsonb:=p->'attesi';
 b bigint; r bigint; t bigint; x bigint; outp jsonb; k text;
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
 (17,'arrNetto','Arrotondamento netto',case when b<0 then 'ricavo' else 'costo' end,null,b)
 ) s(n,id,nome,natura,codice,val) where val<>0;
 select sum((j->>'cent')::bigint) into x from jsonb_array_elements(outp) j;
 if x is distinct from 0 or (p->>'netto')::bigint<=0 then raise exception 'Scrittura non quadrata. Controlla le voci del prospetto';end if;
 return outp;
end $$;
revoke all on function private.paghe_voci(jsonb) from public,anon,authenticated;

create or replace function public.paghe_mese(p_company uuid,p_anno int,p_mese int,p_azione text default 'leggi',p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d date:=make_date(p_anno,p_mese,1); fine date:=(d+interval '1 month - 1 day')::date;
 v_origine uuid:=md5('cedolini:'||p_company||':'||p_anno||':'||p_mese)::uuid;
 fonte_attuale text; ver bigint; rev bigint; vec public.contabilita_scritture;
 cur jsonb; nota jsonb:=p_input->'nota'; impr text:=p_input->>'hash'; voci jsonb;
 f public.f24_versamenti; controllo jsonb; conto uuid; j jsonb; righe jsonb:='[]'; nuovo uuid;
 documento bytea; netti numeric; parziale jsonb; mappa jsonb; precedente jsonb; risposta jsonb;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.e_amministratore_di(p_company) is not true
 or public.contabilita_puo_scrivere(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_input is null or jsonb_typeof(p_input)<>'object' or d is null or p_anno not between 2000 and 2200 or octet_length((p_input-'pdf')::text)>50000 or octet_length(p_input->>'pdf')>13981016 then raise exception 'Richiesta non valida';end if;
 if p_azione='originale' then
  return (select to_jsonb(encode(o.pdf,'base64')) from private.paghe_originali o where o.azienda=p_company and o.impronta=impr
   and exists(select from private.paghe_revisioni r where r.azienda=p_company and r.periodo=d and r.impronta=impr));
 end if;
 perform pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 select z.fonte,z.versione into fonte_attuale,ver from private.paghe_fonti z where z.azienda=p_company and z.dal<=d order by dal desc,versione desc limit 1;
 fonte_attuale:=coalesce(fonte_attuale,'cedolini');
 select versione,dati into rev,parziale from private.paghe_revisioni where azienda=p_company and periodo=d order by versione desc limit 1;
 select dati->'mappa' into mappa from private.paghe_revisioni where azienda=p_company and periodo<=d order by periodo desc,versione desc limit 1;
 select s.* into vec from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini' and s.origine_id=v_origine
 and not exists(select from public.contabilita_scritture t where t.storno_di=s.id) order by s.numero desc limit 1 for update;
 select jsonb_agg(jsonb_build_object('conto_id',conto_id,'dare',avere,'avere',dare,'descrizione',descrizione) order by riga) into precedente
 from public.contabilita_righe where company_id=p_company and scrittura_id=vec.id;
 select coalesce(sum(netto),0)*100 into netti from public.hr_cedolini where company_id=p_company and anno=p_anno and mese=p_mese and stato in ('emesso','pagato');
 cur:=jsonb_build_object('fonte',coalesce(ver,0),'revisione',coalesce(rev,0),'id',vec.id,'stato',md5(coalesce(precedente::text,'')||netti::text));
 risposta:=jsonb_build_object('fonte',fonte_attuale,'versione',cur,'numero',vec.numero,'netti',netti,
 'esistente',(select sum((a->>'avere')::numeric) from jsonb_array_elements(precedente) a),
 'successiva',(select min(dal) from private.paghe_fonti where azienda=p_company and dal>d),
 'registrata',exists(select from private.paghe_revisioni where azienda=p_company and scrittura=vec.id),
 'storico',(select jsonb_agg(jsonb_build_object('hash',impronta,'data',creato,'registrata',scrittura is not null,'motivo',dati->>'motivo') order by versione desc) from private.paghe_revisioni where azienda=p_company and periodo=d),
 'invertite',precedente,
 'mappa',coalesce(mappa,'{}'),'bozza',parziale,
 'f24',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'saldo',saldo,'ok',quadra_letto)),'[]') from public.f24_versamenti where company_id=p_company and anno=p_anno and mese=p_mese));
 if p_azione='leggi' then return risposta; end if;
 if p_input->'versione' is distinct from cur then raise exception 'Il mese è cambiato. Ricarica prima di continuare'; end if;
 if p_azione='fonte' then
  if public.contabilita_data_utile(p_company,fine) is distinct from fine then raise exception 'Periodo chiuso';end if;
  if p_input->>'fonte'<>'consulente' and exists(select from private.paghe_revisioni where azienda=p_company and periodo>=d and scrittura is not null
     and periodo<coalesce((risposta->>'successiva')::date,'infinity'::date)) then raise exception 'Prima nota già registrata nel periodo. Verifica la decorrenza';end if;
  insert into private.paghe_fonti(azienda,dal,fonte,autore) values(p_company,d,p_input->>'fonte',auth.uid());
  return jsonb_build_object('ok',true);
 end if;
 if fonte_attuale<>'consulente' or impr is null or impr!~'^[0-9a-f]{64}$' or nota->>'anno' is distinct from p_anno::text
 or nota->>'mese' is distinct from p_mese::text then raise exception 'Controlla fonte, documento e mese';end if;
 voci:=private.paghe_voci(nota);
 select * into f from public.f24_versamenti where company_id=p_company and id=(p_input->>'f24')::uuid and anno=p_anno and mese=p_mese and quadra_letto for update;
 if f.id is not null then
  perform 1 from public.f24_versamenti_righe where company_id=p_company and versamento_id=f.id for update;
  select jsonb_object_agg(cod,amt) into controllo from (
   select case when sezione='inps' then causale else codice end cod,sum((debito-credito)*100) amt
   from public.f24_versamenti_righe where company_id=p_company and versamento_id=f.id group by 1
  ) a;
 end if;
 if p_azione='anteprima' then return jsonb_build_object('voci',voci,'tributi',controllo,'attesi',nota->'attesi',
 'coerente',coalesce(controllo=nota->'attesi' and f.saldo*100=(select sum(value::numeric) from jsonb_each_text(controllo)),false));end if;
 if p_input->>'pdf' is not null then
  documento:=decode(p_input->>'pdf','base64');
  if substring(documento from 1 for 5)<>convert_to('%PDF-','UTF8') or encode(sha256(documento),'hex')<>impr or octet_length(documento)>10485760 then raise exception 'Originale PDF non valido';end if;
  insert into private.paghe_originali values(p_company,impr,documento) on conflict do nothing;
 elsif not exists(select from private.paghe_originali where azienda=p_company and impronta=impr) then raise exception 'Allega il PDF originale';end if;
 if p_azione='conferma' then
  if public.contabilita_data_utile(p_company,fine) is distinct from fine then raise exception 'Periodo chiuso';end if;
  if f.id is null or controllo is null or controllo is distinct from nota->'attesi' or
    f.saldo*100 is distinct from (select sum(value::numeric) from jsonb_each_text(controllo))
    or exists(select from jsonb_object_keys(controllo) a(k) where k not in ('1001','1075','1701','1704','3802','3847','3848','DM10','CXX'))
    or exists(select from public.f24_versamenti_righe where company_id=p_company and versamento_id=f.id and
     (mese is distinct from p_mese or (anno is distinct from p_anno and (anno is distinct from p_anno-1 or codice not in ('3802','3848')))))
  then raise exception 'F24 assente o non riconciliato';end if;
  if p_input->>'verificato' is distinct from 'true' or length(trim(coalesce(p_input->>'motivo','')))<5 then raise exception 'Documenta le verifiche';end if;
  if vec.a_mano or (vec.id is not null and precedente is null) or (vec.id is not null and vec.data_registrazione<>fine) or exists(select from public.paghe_prospetti where company_id=p_company and origine_id=v_origine)
  then raise exception 'Registrazione protetta. Verifica la scrittura precedente';end if;
  if exists(select from private.paghe_revisioni where azienda=p_company and impronta=impr and periodo<>d) then raise exception 'Documento già usato';end if;
  for j in select value from jsonb_array_elements(voci) loop
    select id into conto from public.contabilita_conti where company_id=p_company and attivo and movimentabile
    and natura::text=j->>'natura' and id=(p_input->'mappa'->>(j->>'key'))::uuid for share;
    if conto is null then raise exception 'Conto mancante o incompatibile per %',j->>'nome';end if;
    righe:=righe||public.contabilita_riga(conto::text,'dare',(j->>'cent')::numeric/100,j->>'nome');
  end loop;
  if vec.id is not null then
   if exists(select from private.paghe_revisioni r where r.azienda=p_company and r.scrittura=vec.id and r.impronta=impr and r.dati->'mappa'=p_input->'mappa') then return jsonb_build_object('id',vec.id);end if;
   if p_input->>'sostituisci' is distinct from vec.id::text then raise exception 'Conferma la sostituzione';end if;
   perform public.contabilita_inserisci_scrittura(p_company,fine,'Storno paghe n. '||vec.numero,p_input->>'motivo',null,null,precedente,'storno',vec.id,vec.id);
  end if;
  nuovo:=public.contabilita_inserisci_scrittura(p_company,fine,'Prima nota paghe',to_char(d,'MM/YYYY')||' · consulente',null,null,righe,'cedolini',v_origine,null);
  if nuovo is null or (select count(*) from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini' and s.origine_id=v_origine and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))<>1 then raise exception 'Scrittura non univoca'; end if;
 elsif p_azione is distinct from 'bozza' then raise exception 'Azione sconosciuta';end if;
 insert into private.paghe_revisioni(azienda,periodo,dati,autore,scrittura,precedente,impronta)
 values(p_company,d,p_input-'pdf'-'versione'-'sostituisci'-'verificato',auth.uid(),nuovo,vec.id,impr);
 return jsonb_build_object('id',nuovo);
end $$;
revoke all on function public.paghe_mese(uuid,int,int,text,jsonb) from public,anon;
grant execute on function public.paghe_mese(uuid,int,int,text,jsonb) to authenticated;
