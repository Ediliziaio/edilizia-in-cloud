-- Nessuna riscrittura dello storico. Accessi al prospetto mensile, senza contenuto dei PDF.
create table if not exists private.paghe_accessi(
 azienda uuid not null, periodo date not null, autore uuid not null,
 azione text not null, istante timestamptz not null default clock_timestamp()
);
alter table private.paghe_accessi enable row level security;
revoke all on private.paghe_accessi from public,anon,authenticated;
create index if not exists paghe_accessi_mese on private.paghe_accessi(azienda,periodo,istante desc);
create or replace function public.paghe_mese(p_company uuid,p_anno int,p_mese int,p_azione text default 'leggi',p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d date:=make_date(p_anno,p_mese,1); fine date:=(d+interval '1 month - 1 day')::date;
 v_origine uuid:=md5('cedolini:'||p_company||':'||p_anno||':'||p_mese)::uuid;
 fonte_attuale text; ver bigint; rev bigint; vec public.contabilita_scritture;
 cur jsonb; nota jsonb:=p_input->'nota'; impr text:=p_input->>'hash'; voci jsonb;
 f public.f24_versamenti; controllo jsonb; conto uuid; j jsonb; righe jsonb:='[]'; nuovo uuid;
 diagnosi jsonb; scarto bigint; accrediti bigint; residuo bigint; blocchi text[]:='{}'; documento bytea; netti numeric; parziale jsonb; mappa jsonb; precedente jsonb; risposta jsonb;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.e_amministratore_di(p_company) is not true
 or public.contabilita_puo_scrivere(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_input is null or jsonb_typeof(p_input)<>'object' or d is null or p_anno not between 2000 and 2200 or octet_length((p_input-'pdf')::text)>50000 or octet_length(p_input->>'pdf')>13981016 then raise exception 'Richiesta non valida';end if;
 if p_azione in ('leggi','originale','bozza','conferma','fonte') then
  insert into private.paghe_accessi(azienda,periodo,autore,azione) values(p_company,d,auth.uid(),p_azione);
 end if;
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
 select jsonb_build_object('totale',count(*),'aperte',count(*) filter(where sc.status is distinct from 'pagata'),
 'mancanti',count(*) filter(where sc.id is null),'pagato',coalesce(sum(sc.paid_amount),0),
 'irpef',sum(h.ritenute_irpef),'difformi',count(*) filter(where sc.amount is distinct from h.netto))
 into diagnosi from public.hr_cedolini h left join public.scadenze sc on sc.id=h.scadenza_id and sc.company_id=h.company_id
 where h.company_id=p_company and h.anno=p_anno and h.mese=p_mese and h.stato in ('emesso','pagato');
 risposta:=jsonb_build_object('diagnosi',diagnosi,'accessi',(select jsonb_agg(z) from
 (select autore,azione,istante from private.paghe_accessi where azienda=p_company and periodo=d order by istante desc limit 20) z),'fonte',fonte_attuale,'versione',cur,'numero',vec.numero,'netti',netti,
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
 if (fonte_attuale<>'consulente' and p_azione is distinct from 'anteprima') or impr is null or impr!~'^[0-9a-f]{64}$' or nota->>'anno' is distinct from p_anno::text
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
 scarto:=(nota->>'netto')::bigint-netti;
 residuo:=coalesce((nota#>>'{dettaglio,collaboratori}')::bigint,0)-coalesce((controllo->>'CXX')::numeric,0);
 select coalesce(sum(r.avere)*100,0) into accrediti
 from public.scadenze sc join public.contabilita_scritture s on s.company_id=sc.company_id and s.origine_id=sc.prima_nota_entry_id and s.origine='prima_nota'
 join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=p_company
 join public.contabilita_conti c on c.id=r.conto_id and c.company_id=p_company
 where sc.company_id=p_company and sc.id=f.scadenza_id and coalesce(c.codice_standard,c.codice)='13.12'
 and not exists(select from public.contabilita_scritture t where t.storno_di=s.id);
 if scarto<>0 and (diagnosi->>'totale')::int>0 then blocchi:=array_append(blocchi,'Netti dei cedolini diversi dal prospetto');end if;
 if accrediti>0 and (coalesce((controllo->>'1701')::numeric,0)+coalesce((controllo->>'1704')::numeric,0))<0 then
  blocchi:=array_append(blocchi,'Crediti F24 già movimentati in Avere su 13.12. Verifica la compensazione con i conti attivi');end if;
 if residuo<>0 then blocchi:=array_append(blocchi,'Separare quota INAIL e arrotondamento dal debito CXX prima di registrare');end if;
 if p_azione='anteprima' then return jsonb_build_object('blocchi',blocchi,'creditiErario',accrediti,'residuoCxx',residuo,'scarto',scarto,
 'pagamento',(select jsonb_build_object('stato',status,'pagato',paid_amount,'collegato',prima_nota_entry_id is not null) from public.scadenze where company_id=p_company and id=f.scadenza_id),'voci',voci,'tributi',controllo,'attesi',nota->'attesi',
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
  if cardinality(blocchi)>0 then raise exception '%',array_to_string(blocchi,' · ');end if;
  if coalesce(p_input#>>'{decisioni,tfr}','') not in ('periodica','chiusura','assente')
    or coalesce(p_input#>>'{decisioni,inail}','') not in ('periodica','chiusura','assente')
    or coalesce(p_input#>>'{decisioni,compenso}','') not in ('amministratore','collaboratore','altro','assente')
    or ((nota#>>'{contabilita,compensi}')::numeric>0) is distinct from (p_input#>>'{decisioni,compenso}'<>'assente')
    or (coalesce((nota->>'ratei')::numeric,0)>0 and p_input#>>'{decisioni,tfr}'='assente')
    or (coalesce((nota->>'inail')::numeric,0)>0 and p_input#>>'{decisioni,inail}'='assente')
  then raise exception 'Completa le verifiche di competenza e qualifica del compenso';end if;
  if not coalesce(p_input->'controlli' @> '{"compenso":true,"tfr":true,"inail":true,"cassa":true,"pagamenti":true,"commesse":true}'::jsonb,false)
   or length(trim(coalesce(p_input->>'riferimento','')))<5 then raise exception 'Completa le verifiche e indica il riferimento del consulente';end if;
  if p_input->>'verificato' is distinct from 'true' or length(trim(coalesce(p_input->>'motivo','')))<5 then raise exception 'Documenta le verifiche';end if;
  if vec.a_mano or (vec.id is not null and precedente is null) or (vec.id is not null and vec.data_registrazione<>fine) or exists(select from public.paghe_prospetti where company_id=p_company and origine_id=v_origine)
  then raise exception 'Registrazione protetta. Verifica la scrittura precedente';end if;
  if exists(select from private.paghe_revisioni where azienda=p_company and impronta=impr and periodo<>d) then raise exception 'Documento già usato';end if;
  for j in select value from jsonb_array_elements(voci) loop
    select id into conto from public.contabilita_conti where company_id=p_company and attivo and movimentabile
    and natura::text=j->>'natura' and id=(p_input->'mappa'->>(j->>'key'))::uuid for share;
    if j->>'key'='compensi' and p_input#>>'{decisioni,compenso}'='amministratore' and not exists(
      select from public.contabilita_conti cc where cc.company_id=p_company and cc.id=conto and upper(replace(cc.voce_cee,'.',''))='B7')
    then raise exception 'Controlla la classificazione B7 del conto amministratore';end if;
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
