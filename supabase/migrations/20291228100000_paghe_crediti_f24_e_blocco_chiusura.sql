-- Paghe: crediti dell'F24, Cassa Edile, F24 a costo, TFR e blocco della chiusura.
--
-- 1. F24 letto dal PDF: i crediti 1701/1704 andavano sempre in diminuzione di 13.12. È giusto quando il
--    mese nasce dai cedolini (05.12 non si apre); quando la prima nota del consulente ha aperto 05.12,
--    il credito compensato chiude 05.12. Se il pagamento è già stato corretto con la rettifica guidata,
--    non si tocca: verrebbe corretto due volte.
-- 2. Cassa Edile pagata: chiude il debito aperto dalla prima nota del mese (il conto scelto lì). Senza quel
--    debito è un contributo dell'azienda (30.14, o 30.11), e la quota trattenuta agli operai chiude 13.31.
-- 3. Gli F24 registrati a mano si ricalcolano come gli altri fatti: con la prima nota arrivata dopo
--    restavano a costo.
-- 4. TFR di fine anno: la quota del consulente sostituisce la stima solo per la persona e il mese a cui si
--    riferisce, e si toglie quanto le prime note del mese hanno già accantonato.
-- 5. Mesi con cedolini senza prima nota: la fonte «archivio» è una scelta e non blocca; «registrato
--    altrove» vale per più mesi insieme, si toglie, e chiede solo l'esercizio aperto.

-- ── Conti che dipendono dalla prima nota del mese ──────────────────────────────────────────────

-- La prima nota viva del mese ha aperto 05.12 e questo pagamento non è già stato rettificato?
create or replace function private.paghe_credito_su_0512(p_company uuid, p_anno int, p_mese int, p_movimento uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select from public.contabilita_scritture s
   join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id and r.dare>0
   join public.contabilita_conti c on c.id=r.conto_id and c.company_id=s.company_id
   where s.company_id=p_company and s.origine='cedolini'
    and s.origine_id=md5('cedolini:'||p_company||':'||p_anno||':'||p_mese)::uuid
    and coalesce(c.codice_standard,c.codice)='05.12'
    and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
  and not exists(
   select from public.contabilita_scritture b
   join public.contabilita_scritture x on x.company_id=b.company_id and x.origine='rettifica_f24' and x.origine_id=md5('rettifica-f24:'||b.id)::uuid
   where b.company_id=p_company and b.origine='prima_nota' and b.origine_id=p_movimento
    and not exists(select from public.contabilita_scritture t where t.storno_di=b.id)
    and not exists(select from public.contabilita_scritture t where t.storno_di=x.id))
$$;
revoke all on function private.paghe_credito_su_0512(uuid,int,int,uuid) from public, anon, authenticated;
grant execute on function private.paghe_credito_su_0512(uuid,int,int,uuid) to authenticated, service_role;

-- Le righe in dare del pagamento di un versamento Cassa Edile; null se la scadenza non è quella di un versamento.
create or replace function private.paghe_righe_cassa_edile(p_company uuid, k jsonb, p_scadenza uuid, p_importo numeric, p_descrizione text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
revoke all on function private.paghe_righe_cassa_edile(uuid,jsonb,uuid,numeric,text) from public, anon, authenticated;
grant execute on function private.paghe_righe_cassa_edile(uuid,jsonb,uuid,numeric,text) to authenticated, service_role;

-- Il TFR che le prime note mensili hanno già accantonato nell'anno.
create or replace function private.contabilita_tfr_mensile(p_company uuid, p_anno int)
returns numeric language sql stable security definer set search_path='' as $$
 select coalesce(sum(r.dare-r.avere),0) from public.contabilita_scritture s
 join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id
 join public.contabilita_conti k on k.id=r.conto_id and k.company_id=s.company_id
 where s.company_id=p_company and s.esercizio=p_anno and s.origine='cedolini' and coalesce(k.codice_standard,k.codice)='30.12'
  and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
$$;
revoke all on function private.contabilita_tfr_mensile(uuid,int) from public, anon, authenticated;
grant execute on function private.contabilita_tfr_mensile(uuid,int) to authenticated, service_role;

-- Il TFR dell'anno ancora da accantonare: quote del consulente dove ci sono, stima dove mancano,
-- meno quanto le prime note mensili hanno già messo su 30.12.
create or replace function private.contabilita_tfr_da_accantonare(p_company uuid, p_anno int)
returns numeric language sql stable security definer set search_path='' as $$
 with quote as (
  select p.employee_id, extract(month from m.data)::int mese, sum(m.importo) importo,
   -- Una quota di dicembre scritta a mano, non presa dal cedolino, vale per tutto l'anno della persona.
   bool_or(extract(month from m.data)=12 and m.riferimento !~ '^Cedolino ') annuale
  from public.hr_paghe_movimenti m left join public.hr_profili p on p.id=m.profilo_id and p.company_id=m.company_id
  where m.company_id=p_company and m.tipo='tfr_quota' and m.storno_di is null and extract(year from m.data)=p_anno
   and not exists(select from public.hr_paghe_movimenti s where s.storno_di=m.id)
  group by 1,2)
 select greatest(
  coalesce((select sum(importo) from quote),0)
  + round(coalesce((select sum(c.lordo) from public.hr_cedolini c where c.company_id=p_company and c.anno=p_anno
     and c.stato in ('emesso','pagato')
     and not exists(select from quote q where q.employee_id=c.employee_id and (q.mese=c.mese or q.annuale))),0)/13.5,2)
  - private.contabilita_tfr_mensile(p_company,p_anno), 0)
$$;
revoke all on function private.contabilita_tfr_da_accantonare(uuid,int) from public, anon, authenticated;
grant execute on function private.contabilita_tfr_da_accantonare(uuid,int) to authenticated, service_role;

-- ── Modifiche puntuali alle funzioni esistenti ─────────────────────────────────────────────────
-- Le copie dei guardiani hanno nomi numerici diversi in ogni ambiente: si cercano dal contenuto. Ogni
-- sostituzione deve trovare il suo testo una volta, oppure essere già applicata; altrimenti si ferma tutto.
-- Con p_facoltativa, se il testo di partenza non c'è in nessuna funzione si prosegue con un avviso: sono le modifiche
-- di 20290901190000, 20290901220000 e 20291214173501, che su un database nuovo non si applicano (vedi lì).
create or replace function pg_temp.paghe_applica(p_marca text, p_da text, p_a text, p_attese int, p_facoltativa boolean default false) returns void
language plpgsql as $$
declare f record; def text; n int := 0;
begin
 for f in select p.oid, p.oid::regprocedure::text nome from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid=p.pronamespace
  where s.nspname in ('private','public') and p.prokind='f' and position(p_marca in p.prosrc)>0 loop
  n := n+1; def := pg_catalog.pg_get_functiondef(f.oid);
  if position(p_a in def)>0 then continue; end if;
  if (length(def)-length(replace(def,p_da,'')))/length(p_da)<>1 then raise exception 'Testo atteso non trovato in %', f.nome; end if;
  execute replace(def,p_da,p_a);
 end loop;
 if n=0 and p_facoltativa then raise notice 'Niente da correggere per «%»', left(p_marca,60); return; end if;
 if n<p_attese then raise exception 'Trovate % funzioni su % per «%»', n, p_attese, left(p_marca,60); end if;
end $$;

-- Difetto 1.
select pg_temp.paghe_applica('F24 caricato dal PDF: una riga per codice tributo',
 $q$CASE WHEN l.codice IN ('1701', '1704') THEN '1001'
                                  WHEN$q$,
 $q$CASE WHEN l.codice IN ('1701', '1704') AND NOT private.paghe_credito_su_0512(p_company, v.anno, v.mese, r.id) THEN '1001'
                                  WHEN$q$, 2, true);

-- Cassa Edile: solo dove il conto non l'ha scelto una persona (ramo generale della prima nota).
select pg_temp.paghe_applica('F24 caricato dal PDF: una riga per codice tributo',
 $q$          v_righe := public.contabilita_riga(k->>v_conto, 'dare', tot, v_contro)
                  || public.contabilita_riga(k->>v_banca, 'avere', tot, NULL);
          -- Il movimento paga un F24 registrato$q$,
 $q$          v_righe := coalesce(CASE WHEN r.direction = 'uscita' THEN private.paghe_righe_cassa_edile(p_company, k, r.scadenza_id, tot, v_contro) END,
                    public.contabilita_riga(k->>v_conto, 'dare', tot, v_contro))
                  || public.contabilita_riga(k->>v_banca, 'avere', tot, NULL);
          -- Il movimento paga un F24 registrato$q$, 2, true);

-- F24 registrati a mano: si ricalcolano.
select pg_temp.paghe_applica('F24 caricato dal PDF: una riga per codice tributo',
 $q$'sparita', 'prima_nota', 'pagamento_banca') AND$q$, $q$'sparita', 'prima_nota', 'pagamento_banca', 'f24') AND$q$, 2, true);
select pg_temp.paghe_applica('F24 caricato dal PDF: una riga per codice tributo',
 $q$                || public.contabilita_riga(k->>'06.01', 'avere', r.importo, NULL);
$q$,
 $q$                || public.contabilita_riga(k->>'06.01', 'avere', r.importo, NULL);
        -- La prima nota paghe arrivata dopo cambia il conto: si rivede o si rifà, come i movimenti.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          IF public.contabilita_rivedi_provvisoria(v_viva.id, v_righe, 'F24 ricalcolato: è cambiato il conto del tributo') THEN
            n_rif := n_rif + 1; CONTINUE;
          END IF;
          PERFORM private.contabilita_storna_viva(p_company, v_origine, e.id, 'F24 ricalcolato: è cambiato il conto del tributo');
          n_rif := n_rif + 1;
        END IF;
$q$, 2, true);

-- TFR di fine anno. Su un database nuovo il testo è ancora la sola stima (20290901220000 non si applica): si parte da lì.
select pg_temp.paghe_applica('v_tfr := round(v_lordo / 13.5, 2);', 'v_tfr := round(v_lordo / 13.5, 2);',
 'v_tfr := private.contabilita_tfr_da_accantonare(p_company, p_anno);', 2, true);
select pg_temp.paghe_applica('Il TFR registrato e quello di oggi',
 $q$v_tfr := coalesce(nullif((SELECT sum(m.importo) FROM public.hr_paghe_movimenti m WHERE m.company_id = p_company AND m.tipo = 'tfr_quota' AND m.storno_di IS NULL AND extract(year FROM m.data) = p_anno AND NOT EXISTS (SELECT 1 FROM public.hr_paghe_movimenti s WHERE s.storno_di = m.id)), 0), round(v_lordo / 13.5, 2));$q$,
 $q$v_tfr := private.contabilita_tfr_da_accantonare(p_company, p_anno);$q$, 2);
select pg_temp.paghe_applica('Il TFR registrato e quello di oggi',
 $q$'retribuzioni', v_lordo, 'tfr', v_tfr,$q$,
 $q$'retribuzioni', v_lordo, 'tfr', v_tfr, 'tfr_mensile', private.contabilita_tfr_mensile(p_company, p_anno),$q$, 2);

-- ── Mesi con cedolini senza prima nota ─────────────────────────────────────────────────────────

create or replace function private.paghe_mesi_scoperti(c uuid, p_anno integer default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('anno',m.anno,'mese',m.mese,'cedolini',m.n,'netti',m.netti) order by m.anno,m.mese),'[]'::jsonb)
  from (select h.anno,h.mese,count(*) n,sum(h.netto) netti from public.hr_cedolini h
        where h.company_id=c and h.stato in ('emesso','pagato') and (p_anno is null or h.anno=p_anno)
        group by h.anno,h.mese) m
  where not exists(select from public.contabilita_scritture s where s.company_id=c and s.origine='cedolini'
          and s.origine_id=md5('cedolini:'||c||':'||m.anno||':'||m.mese)::uuid
          and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
    and not exists(select from private.paghe_mesi_altrove a where a.azienda=c and a.periodo=make_date(m.anno,m.mese,1))
    -- «Solo archivio» è già la risposta: il costo lo registra qualcun altro.
    and coalesce((select z.fonte from private.paghe_fonti z where z.azienda=c and z.dal<=make_date(m.anno,m.mese,1)
          order by z.dal desc,z.versione desc limit 1),'consulente')<>'archivio';
$$;
revoke all on function private.paghe_mesi_scoperti(uuid,integer) from public, anon, authenticated;

-- L'elenco per l'anteprima di chiusura: mesi e numero di cedolini, senza importi.
create or replace function public.paghe_scoperti(p_company uuid, p_anno integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.contabilita_puo_leggere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 return jsonb_build_object(
  'scoperti',(select coalesce(jsonb_agg(e-'netti'),'[]'::jsonb) from jsonb_array_elements(private.paghe_mesi_scoperti(p_company,p_anno)) e),
  'altrove',(select coalesce(jsonb_agg(jsonb_build_object('mese',extract(month from a.periodo)::int,'motivo',a.motivo) order by a.periodo),'[]'::jsonb)
   from private.paghe_mesi_altrove a where a.azienda=p_company and extract(year from a.periodo)=p_anno),
  'puoScrivere',public.contabilita_puo_scrivere(p_company));
end $$;
revoke all on function public.paghe_scoperti(uuid,integer) from public, anon;
grant execute on function public.paghe_scoperti(uuid,integer) to authenticated;

-- Segna (o, senza motivo, toglie) più mesi come registrati altrove. Non scrive in contabilità: chiede solo
-- che l'esercizio non sia chiuso, così un giornale già stampato non lascia l'anno impossibile da chiudere.
create or replace function public.paghe_altrove(p_company uuid, p_anno integer, p_mesi integer[], p_motivo text default null)
returns integer language plpgsql security definer set search_path='' as $$
declare v_motivo text := nullif(btrim(coalesce(p_motivo,'')),''); n int;
begin
 if auth.uid() is null or public.utente_bloccato() is not false or public.contabilita_puo_scrivere(p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501';end if;
 if p_anno is null or p_anno not between 2000 and 2200 or coalesce(cardinality(p_mesi),0)=0 or array_position(p_mesi,null) is not null
  or exists(select from unnest(p_mesi) m where m not between 1 and 12) then raise exception 'Indica i mesi' using errcode='22023';end if;
 if v_motivo is not null and length(v_motivo) not between 5 and 500 then
  raise exception 'Indica dove è registrato il costo del personale del mese' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||p_company,0));
 if exists(select from public.contabilita_esercizi where company_id=p_company and anno=p_anno and chiuso_il is not null) then
  raise exception 'L''esercizio % è chiuso: riaprilo per cambiare questi mesi',p_anno;end if;
 if v_motivo is null then
  delete from private.paghe_mesi_altrove where azienda=p_company and periodo in (select make_date(p_anno,m,1) from unnest(p_mesi) m);
  get diagnostics n = row_count;
 else
  insert into private.paghe_mesi_altrove(azienda,periodo,motivo,autore)
   select distinct p_company,make_date(p_anno,m,1),v_motivo,auth.uid() from unnest(p_mesi) m
   on conflict (azienda,periodo) do update set motivo=excluded.motivo,autore=excluded.autore,creato=now();
  get diagnostics n = row_count;
 end if;
 insert into private.paghe_accessi(azienda,periodo,autore,azione) select distinct p_company,make_date(p_anno,m,1),auth.uid(),'altrove' from unnest(p_mesi) m;
 return n;
end $$;
revoke all on function public.paghe_altrove(uuid,integer,integer[],text) from public, anon;
grant execute on function public.paghe_altrove(uuid,integer,integer[],text) to authenticated;
