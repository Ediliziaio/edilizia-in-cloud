-- Paghe, 1.5 (piano-correzione-paghe.md): la simulazione la fa il server.
--
-- `paghe_mese(..., 'prova', input)` esegue la conferma vera — stessi controlli, stesse righe, stesso
-- storno della precedente — dentro un sottoblocco che poi si annulla, e restituisce righe, storno e
-- saldi dei conti prima e dopo. Simulazione e registrazione passano dallo stesso codice: non
-- possono divergere. I conti ancora da creare arrivano nella mappa come «simulazione:<codice del
-- catalogo>» e si creano solo dentro il sottoblocco annullato.
--
-- Le verifiche di documentazione (scelte TFR/INAIL/compenso, spunte, riferimento, motivo) si
-- compilano al passo di conferma, dopo l'anteprima: se mancano, la prova le riempie con valori
-- coerenti con il prospetto e lo dice (`documentazioneSimulata`). Quelle passate si usano così come
-- sono, e un valore incoerente ferma la prova come fermerebbe la conferma.
--
-- Inoltre: una conferma ripetuta dopo che la prima è riuscita (rete caduta, doppio clic) risponde
-- «già registrata» con il numero, invece di «Il mese è cambiato».

create or replace function private.paghe_prova(p_company uuid, p_anno integer, p_mese integer, p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d date:=make_date(p_anno,p_mese,1); fine date:=(make_date(p_anno,p_mese,1)+interval '1 month - 1 day')::date;
 v_origine uuid:=md5('cedolini:'||p_company||':'||p_anno||':'||p_mese)::uuid;
 nota jsonb:=p_input->'nota'; v jsonb:=p_input; mappa jsonb:=coalesce(p_input->'mappa','{}'); codici text[];
 creati jsonb:='{}'; vec public.contabilita_scritture; prima jsonb; dopo jsonb; esito jsonb; nuovo uuid;
 risultato jsonb; dettaglio text; simulata boolean:=false; k text; val text;
begin
 select s.* into vec from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini' and s.origine_id=v_origine
  and not exists(select from public.contabilita_scritture t where t.storno_di=s.id) order by s.numero desc limit 1;
 -- Documentazione: quella data si usa, quella mancante si riempie e si dichiara.
 if p_input#>>'{decisioni,tfr}' is null or p_input#>>'{decisioni,inail}' is null or p_input#>>'{decisioni,compenso}' is null
  or length(trim(coalesce(p_input->>'riferimento','')))<5 or length(trim(coalesce(p_input->>'motivo','')))<5 then simulata:=true; end if;
 v:=v||jsonb_build_object(
  'decisioni',jsonb_build_object(
    'tfr',coalesce(p_input#>>'{decisioni,tfr}',case when coalesce((nota->>'ratei')::numeric,0)>0 then 'chiusura' else 'assente' end),
    'inail',coalesce(p_input#>>'{decisioni,inail}',case when coalesce((nota->>'inail')::numeric,0)>0 then 'chiusura' else 'assente' end),
    'compenso',coalesce(p_input#>>'{decisioni,compenso}',case when coalesce((nota#>>'{contabilita,compensi}')::numeric,0)>0 then 'altro' else 'assente' end)),
  'controlli','{"compenso":true,"tfr":true,"inail":true,"cassa":true,"pagamenti":true,"commesse":true}'::jsonb,
  'riferimento',case when length(trim(coalesce(p_input->>'riferimento','')))<5 then 'Simulazione' else p_input->>'riferimento' end,
  'motivo',case when length(trim(coalesce(p_input->>'motivo','')))<5 then 'Simulazione' else p_input->>'motivo' end,
  'verificato','true');
 if vec.id is not null then v:=v||jsonb_build_object('sostituisci',vec.id::text); end if;
 v:=v-'pdf';
 begin
  select array_agg(distinct substr(e.value,13)) into codici from jsonb_each_text(mappa) e where e.value like 'simulazione:%';
  if codici is not null then
   creati:=public.contabilita_conti_da_catalogo(p_company,codici,coalesce(p_input->'codiciScelti','{}'));
   for k,val in select e.key,e.value from jsonb_each_text(mappa) e where e.value like 'simulazione:%' loop
    mappa:=jsonb_set(mappa,array[k],to_jsonb(creati->>substr(val,13)));
   end loop;
   v:=jsonb_set(v,'{mappa}',mappa);
  end if;
  -- Il PDF originale si allega alla conferma vera: alla prova basta l'impronta.
  insert into private.paghe_originali(azienda,impronta,pdf) values(p_company,p_input->>'hash',convert_to('%PDF-','UTF8')) on conflict do nothing;
  select coalesce(jsonb_object_agg(r.conto_id,r.s),'{}') into prima from (
   select r.conto_id,sum(r.dare-r.avere) s from public.contabilita_righe r join public.contabilita_scritture s on s.id=r.scrittura_id
   where r.company_id=p_company and s.esercizio=p_anno group by 1) r;
  esito:=public.paghe_mese(p_company,p_anno,p_mese,'conferma',v);
  nuovo:=(esito->>'id')::uuid;
  select coalesce(jsonb_object_agg(r.conto_id,r.s),'{}') into dopo from (
   select r.conto_id,sum(r.dare-r.avere) s from public.contabilita_righe r join public.contabilita_scritture s on s.id=r.scrittura_id
   where r.company_id=p_company and s.esercizio=p_anno group by 1) r;
  risultato:=jsonb_build_object(
   'ok',true,
   'giaRegistrata',nuovo is not distinct from vec.id,
   'documentazioneSimulata',simulata,
   'righe',(select coalesce(jsonb_agg(jsonb_build_object('conto',c.codice,'descrizione',c.descrizione,'voce',r.descrizione,'dare',r.dare,'avere',r.avere) order by r.riga),'[]')
     from public.contabilita_righe r join public.contabilita_conti c on c.id=r.conto_id where r.scrittura_id=nuovo and nuovo is distinct from vec.id),
   'storno',(select case when vec.id is null or nuovo is not distinct from vec.id then null else jsonb_build_object('numero',vec.numero,'righe',
     (select jsonb_agg(jsonb_build_object('conto',c.codice,'descrizione',c.descrizione,'dare',r.dare,'avere',r.avere) order by r.riga)
       from public.contabilita_scritture x join public.contabilita_righe r on r.scrittura_id=x.id join public.contabilita_conti c on c.id=r.conto_id
      where x.company_id=p_company and x.storno_di=vec.id)) end),
   'saldi',(select coalesce(jsonb_agg(jsonb_build_object('conto',c.codice,'descrizione',c.descrizione,'prima',coalesce((prima->>c.id::text)::numeric,0),
       'dopo',coalesce((dopo->>c.id::text)::numeric,0)) order by c.codice),'[]')
     from public.contabilita_conti c where c.company_id=p_company
      and coalesce((prima->>c.id::text)::numeric,0) is distinct from coalesce((dopo->>c.id::text)::numeric,0)),
   'contiSimulati',(select coalesce(jsonb_agg(jsonb_build_object('catalogo',e.key,'conto',c.codice,'descrizione',c.descrizione)),'[]')
     from jsonb_each_text(creati) e join public.contabilita_conti c on c.id=e.value::uuid));
  raise exception using errcode='PP099', message='paghe_prova', detail=risultato::text;
 exception
  when sqlstate 'PP099' then
   get stacked diagnostics dettaglio = pg_exception_detail;
   return dettaglio::jsonb;
  when insufficient_privilege then raise;
  when others then
   return jsonb_build_object('ok',false,'errore',sqlerrm,'documentazioneSimulata',simulata);
 end;
end $$;
revoke all on function private.paghe_prova(uuid,integer,integer,jsonb) from public, anon, authenticated;

create or replace function pg_temp.sostituisci(src text, vecchio text, nuovo text, n int) returns text language plpgsql as $f$
begin
  if strpos(src, nuovo) > 0 then return src; end if;
  if strpos(src, vecchio) > 0 and (length(src)-length(replace(src,vecchio,'')))/length(vecchio)=1 then return replace(src, vecchio, nuovo); end if;
  raise exception 'paghe_mese: versione inattesa (sostituzione %)', n;
end $f$;
do $patch$
declare src text := pg_get_functiondef('public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure);
begin
  -- La prova: dopo il controllo d'accesso (che per lei è quello della conferma) e la validazione.
  src := pg_temp.sostituisci(src,
    $o1$ if p_azione in ('leggi','originale','bozza','conferma','fonte','altrove') then$o1$,
    $n1$ if p_azione='prova' then
  if public.e_amministratore_di(p_company) is not true then raise exception 'Accesso negato' using errcode='42501';end if;
  insert into private.paghe_accessi(azienda,periodo,autore,azione) values(p_company,d,auth.uid(),'prova');
  return private.paghe_prova(p_company,p_anno,p_mese,p_input);
 end if;
 if p_azione in ('leggi','originale','bozza','conferma','fonte','altrove') then$n1$, 1);
  -- Conferma ripetuta dopo un successo: la risposta è il numero, non un errore.
  src := pg_temp.sostituisci(src,
    $o2$ if p_input->'versione' is distinct from cur then raise exception 'Il mese è cambiato. Ricarica prima di continuare'; end if;$o2$,
    $n2$ if p_input->'versione' is distinct from cur then
  if p_azione='conferma' and vec.id is not null and exists(select from private.paghe_revisioni r where r.azienda=p_company
     and r.scrittura=vec.id and r.impronta=impr and r.dati->'mappa'=p_input->'mappa') then
   return jsonb_build_object('id',vec.id,'numero',vec.numero,'giaRegistrata',true);
  end if;
  raise exception 'Il mese è cambiato. Ricarica prima di continuare'; end if;$n2$, 2);
  src := pg_temp.sostituisci(src,
    $o3$r.dati->'mappa'=p_input->'mappa') then return jsonb_build_object('id',vec.id);end if;$o3$,
    $n3$r.dati->'mappa'=p_input->'mappa') then return jsonb_build_object('id',vec.id,'numero',vec.numero,'giaRegistrata',true);end if;$n3$, 3);
  src := pg_temp.sostituisci(src,
    $o4$ return jsonb_build_object('id',nuovo);
end $function$$o4$,
    $n4$ return jsonb_build_object('id',nuovo,'numero',(select numero from public.contabilita_scritture where id=nuovo));
end $function$$n4$, 4);
  execute src;
end $patch$;
