-- Paghe, Lotto 3 (piano-correzione-paghe.md).
--
-- 3.1  Busta senza codice fiscale sul profilo. Il prefisso del CF letto (cognome+nome) era solo un
--      indizio: per abbinare serviva il codice completo sul profilo, da scrivere a mano nella scheda.
--      `paghe_completa_cf_da_busta` lo copia dalla busta al profilo, con le stesse cautele
--      dell'indizio rifatte sul server: un solo profilo dell'azienda con quel prefisso (e col nome
--      letto, se c'è), profilo senza CF, nessun altro profilo con quel codice. L'abbinamento resta
--      un passo a parte (`paghe_associa_archivio`, invariata).
--
-- 3.2  Rettifica guidata del pagamento F24. Quando la scrittura del pagamento ha messo in Avere su
--      13.12 i crediti compensati (1655, 1701, 1704), la prima nota del mese si ferma: il credito
--      sta su 05.12 (prima nota del consulente) e il debito IRPEF risulta pagato due volte.
--      `paghe_rettifica_f24` propone un giroconto Dare 13.12 / Avere 05.12 per l'importo dei
--      crediti e lo registra solo con p_conferma, da amministratore e a periodo aperto. Non tocca la
--      scrittura del pagamento (che può essere stata fatta a mano) e si ripete senza doppioni.
--      Il controllo di `paghe_mese` sottrae la parte già rettificata.

-- ── 3.1 ────────────────────────────────────────────────────────────────────────────────────────

-- Prime sei lettere del codice fiscale da cognome e nome (stessa regola di src/lib/paghe/profiloBusta.ts).
create or replace function private.cf_prefisso_persona(p_cognome text, p_nome text)
returns text language sql immutable set search_path='' as $$
 with l as (
  select regexp_replace(normalize(upper(coalesce(p_cognome,'')),NFD),'[^A-Z]','','g') c,
         regexp_replace(normalize(upper(coalesce(p_nome,'')),NFD),'[^A-Z]','','g') n
 ), k as (
  select c, n, regexp_replace(c,'[AEIOU]','','g') cc, regexp_replace(c,'[^AEIOU]','','g') cv,
         regexp_replace(n,'[AEIOU]','','g') nc, regexp_replace(n,'[^AEIOU]','','g') nv from l
 )
 select case when c='' or n='' then null else
  left(cc||cv||'XXX',3) ||
  case when length(nc)>=4 then substr(nc,1,1)||substr(nc,3,1)||substr(nc,4,1) else left(nc||nv||'XXX',3) end end
 from k
$$;
revoke all on function private.cf_prefisso_persona(text,text) from public, anon, authenticated;

create or replace function public.paghe_completa_cf_da_busta(p_company uuid, p_documento uuid, p_profilo uuid)
returns text language plpgsql security definer set search_path='' as $$
declare d public.hr_paghe_documenti; p public.hr_profili; cf text; lettere_nome text; candidati int;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.is_super_admin(auth.uid()) is not false
 or public.get_effective_company_id() is distinct from p_company
 or public.e_amministratore_di(p_company) is not true or public.contabilita_puo_scrivere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 select * into p from public.hr_profili where id=p_profilo and company_id=p_company for update;
 if not found or p.employee_id is null or not exists(select from public.employees e where e.id=p.employee_id and e.company_id=p_company)
 then raise exception 'Verifica il collegamento del profilo alla persona.';end if;
 if nullif(trim(p.codice_fiscale),'') is not null then raise exception 'Il profilo ha già un codice fiscale: correggilo dalla scheda.';end if;
 select * into d from public.hr_paghe_documenti where id=p_documento and company_id=p_company and tipo='cedolino'
  and sostituito_da is null and pubblicato_at is null and visto_at is null and cedolino_id is null and employee_id is null and hr_profilo_id is null;
 if not found then raise exception 'Documento non disponibile o già associato.';end if;
 cf:=upper(trim(coalesce(d.codice_fiscale_letto,'')));
 if cf !~ '^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$'
 then raise exception 'Sulla busta non c''è un codice fiscale completo leggibile.';end if;
 if private.cf_prefisso_persona(p.cognome,p.nome) is distinct from left(cf,6)
 then raise exception 'Il codice fiscale della busta non corrisponde a cognome e nome del profilo.';end if;
 lettere_nome:=regexp_replace(normalize(upper(coalesce(d.nome_letto,'')),NFD),'[^A-Z]','','g');
 if lettere_nome<>'' and lettere_nome not in (
   regexp_replace(normalize(upper(coalesce(p.nome,'')||coalesce(p.cognome,'')),NFD),'[^A-Z]','','g'),
   regexp_replace(normalize(upper(coalesce(p.cognome,'')||coalesce(p.nome,'')),NFD),'[^A-Z]','','g'))
 then raise exception 'Il nome sulla busta è diverso da quello del profilo.';end if;
 if exists(select from public.hr_profili h where h.company_id=p_company and upper(trim(h.codice_fiscale))=cf)
 then raise exception 'Il codice fiscale della busta è già su un altro profilo.';end if;
 select count(*) into candidati from public.hr_profili h where h.company_id=p_company
  and private.cf_prefisso_persona(h.cognome,h.nome)=left(cf,6);
 if candidati<>1 then raise exception 'Più profili hanno lo stesso cognome e nome: completa il codice dalla scheda giusta.';end if;
 update public.hr_profili set codice_fiscale=cf where id=p.id and company_id=p_company;
 return cf;
end $$;
revoke all on function public.paghe_completa_cf_da_busta(uuid,uuid,uuid) from public, anon;
grant execute on function public.paghe_completa_cf_da_busta(uuid,uuid,uuid) to authenticated;

-- ── 3.2 ────────────────────────────────────────────────────────────────────────────────────────

-- Quanto è già stato spostato da 13.12 a 05.12 per la scrittura di pagamento della scadenza.
create or replace function private.paghe_f24_rettificato(p_company uuid, p_scadenza uuid)
returns numeric language sql stable set search_path='' as $$
 select coalesce(sum(r.dare),0)
 from public.scadenze sc
 join public.contabilita_scritture s on s.company_id=sc.company_id and s.origine='prima_nota' and s.origine_id=sc.prima_nota_entry_id
 join public.contabilita_scritture x on x.company_id=s.company_id and x.origine='rettifica_f24' and x.origine_id=md5('rettifica-f24:'||s.id)::uuid
 join public.contabilita_righe r on r.scrittura_id=x.id and r.company_id=x.company_id
 join public.contabilita_conti c on c.id=r.conto_id and c.company_id=x.company_id
 where sc.company_id=p_company and sc.id=p_scadenza and coalesce(c.codice_standard,c.codice)='13.12'
  and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
  and not exists(select from public.contabilita_scritture t where t.storno_di=x.id)
$$;
revoke all on function private.paghe_f24_rettificato(uuid,uuid) from public, anon, authenticated;

create or replace function public.paghe_rettifica_f24(p_company uuid, p_f24 uuid, p_conferma boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.f24_versamenti; s public.contabilita_scritture; crediti numeric; in_avere numeric; fatto numeric;
 importo numeric; c1312 uuid; c0512 uuid; righe jsonb; nuovo uuid; v_origine uuid; o public.contabilita_scritture; orfane int;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.is_super_admin(auth.uid()) is not false
 or public.get_effective_company_id() is distinct from p_company
 or public.e_amministratore_di(p_company) is not true or public.contabilita_puo_scrivere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 select * into f from public.f24_versamenti where id=p_f24 and company_id=p_company and quadra_letto;
 if not found then raise exception 'F24 non disponibile';end if;
 -- Rettifiche rimaste vive su un pagamento poi stornato (e rifatto): con il pagamento rifatto
 -- correggerebbero due volte.
 select count(*) into orfane from public.scadenze sc
  join public.contabilita_scritture b0 on b0.company_id=sc.company_id and b0.origine='prima_nota' and b0.origine_id=sc.prima_nota_entry_id
  join public.contabilita_scritture x on x.company_id=b0.company_id and x.origine='rettifica_f24' and x.origine_id=md5('rettifica-f24:'||b0.id)::uuid
  where sc.company_id=p_company and sc.id=f.scadenza_id
   and exists(select from public.contabilita_scritture t where t.storno_di=b0.id)
   and not exists(select from public.contabilita_scritture t where t.storno_di=x.id);
 select coalesce(sum(credito-debito),0) into crediti from public.f24_versamenti_righe
  where company_id=p_company and versamento_id=f.id and codice in ('1655','1701','1704');
 select s0.* into s from public.scadenze sc join public.contabilita_scritture s0
  on s0.company_id=sc.company_id and s0.origine='prima_nota' and s0.origine_id=sc.prima_nota_entry_id
  where sc.company_id=p_company and sc.id=f.scadenza_id
   and not exists(select from public.contabilita_scritture t where t.storno_di=s0.id)
  order by s0.created_at desc limit 1;
 if s.id is null then
  return jsonb_build_object('importo',0,'orfane',orfane,'motivo','Il pagamento di questo F24 non ha una scrittura viva in contabilità.');end if;
 select coalesce(sum(r.avere),0) into in_avere from public.contabilita_righe r
  join public.contabilita_conti c on c.id=r.conto_id and c.company_id=p_company
  where r.company_id=p_company and r.scrittura_id=s.id and coalesce(c.codice_standard,c.codice)='13.12';
 fatto:=private.paghe_f24_rettificato(p_company,f.scadenza_id);
 importo:=greatest(least(crediti,in_avere)-fatto,0);
 select id into c1312 from public.contabilita_conti where company_id=p_company and attivo and coalesce(codice_standard,codice)='13.12' order by codice limit 1;
 select id into c0512 from public.contabilita_conti where company_id=p_company and attivo and coalesce(codice_standard,codice)='05.12' order by codice limit 1;
 righe:=jsonb_build_array(
  jsonb_build_object('conto_id',c1312,'dare',importo,'avere',0,'descrizione','crediti F24 compensati, tolti dal debito IRPEF'),
  jsonb_build_object('conto_id',c0512,'dare',0,'avere',importo,'descrizione','crediti F24 compensati (1655, 1701, 1704)'));
 if not p_conferma or (importo=0 and orfane=0) then
  return jsonb_build_object('importo',importo,'orfane',orfane,'crediti',crediti,'inAvere',in_avere,'giaRettificato',fatto,
   'scrittura',jsonb_build_object('id',s.id,'numero',s.numero,'data',s.data_registrazione),
   'contoCrediti',c0512 is not null,
   'periodoAperto',public.contabilita_data_utile(p_company,s.data_registrazione)=s.data_registrazione);
 end if;
 if public.contabilita_data_utile(p_company,s.data_registrazione) is distinct from s.data_registrazione then
  raise exception 'Periodo chiuso: la rettifica va concordata con il consulente';end if;
 for o in select x.* from public.scadenze sc
  join public.contabilita_scritture b0 on b0.company_id=sc.company_id and b0.origine='prima_nota' and b0.origine_id=sc.prima_nota_entry_id
  join public.contabilita_scritture x on x.company_id=b0.company_id and x.origine='rettifica_f24' and x.origine_id=md5('rettifica-f24:'||b0.id)::uuid
  where sc.company_id=p_company and sc.id=f.scadenza_id
   and exists(select from public.contabilita_scritture t where t.storno_di=b0.id)
   and not exists(select from public.contabilita_scritture t where t.storno_di=x.id)
 loop
  perform public.contabilita_inserisci_scrittura(p_company,public.contabilita_data_utile(p_company,o.data_registrazione),
   'Storno n. '||o.numero||'/'||o.esercizio,'Il pagamento F24 rettificato è stato stornato',null,null,
   (select jsonb_agg(jsonb_build_object('conto_id',conto_id,'dare',avere,'avere',dare,'descrizione',descrizione) order by riga)
      from public.contabilita_righe where scrittura_id=o.id),'storno',o.id,o.id);
 end loop;
 if importo=0 then return jsonb_build_object('importo',0,'orfaneStornate',orfane);end if;
 if c1312 is null or c0512 is null then
  raise exception 'Servono i conti 13.12 (Erario c/ritenute) e 05.12 (Crediti d''imposta e acconti) attivi';end if;
 v_origine:=md5('rettifica-f24:'||s.id)::uuid;
 nuovo:=public.contabilita_inserisci_scrittura(p_company,s.data_registrazione,'Rettifica crediti F24',
  'Crediti compensati nell''F24 spostati da 13.12 a 05.12 · pagamento n. '||s.numero,null,null,righe,'rettifica_f24',v_origine,null);
 return jsonb_build_object('importo',importo,'id',nuovo,'orfaneStornate',orfane);
end $$;
revoke all on function public.paghe_rettifica_f24(uuid,uuid,boolean) from public, anon;
grant execute on function public.paghe_rettifica_f24(uuid,uuid,boolean) to authenticated;

-- Il controllo della prima nota sottrae la parte già rettificata.
do $patch$
declare src text; vecchio text; nuovo text;
begin
 src:=pg_get_functiondef('public.paghe_mese(uuid,integer,integer,text,jsonb)'::regprocedure);
 nuovo:=$n$ accrediti:=accrediti-private.paghe_f24_rettificato(p_company,f.scadenza_id)*100;
 if scarto<>0 and (diagnosi->>'totale')::int>0 then$n$;
 vecchio:=$o$ if scarto<>0 and (diagnosi->>'totale')::int>0 then$o$;
 if position(nuovo in src)>0 then return; end if;
 if (length(src)-length(replace(src,vecchio,'')))/length(vecchio)<>1 then
  raise exception 'paghe_mese: versione inattesa, correzione 3.2 non applicata';end if;
 execute replace(src,vecchio,nuovo);
end $patch$;
