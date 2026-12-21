-- Solo su richiesta esplicita dell'amministratore. Non registra scritture.
create or replace function public.paghe_crea_conti_standard(p_company uuid,p_codici text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  padre uuid;
  conto uuid;
  esito jsonb := '{}';
begin
  if auth.uid() is null or public.utente_bloccato() is not false
    or public.e_amministratore_di(p_company) is not true
    or public.contabilita_puo_scrivere(p_company) is not true then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_codici),0) not between 1 and 5
    or cardinality(p_codici) <> (select count(distinct x) from unnest(p_codici) x)
    then raise exception 'Selezione dei conti non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paghe-conti:'||p_company::text,0));
  for r in select * from (values
    ('30.15','Compensi amministratori','costo','CE','B.7'),
    ('30.14','Contributi Cassa Edile','costo','CE','B.9.b'),
    ('13.21','Debiti verso Cassa Edile','passivo','SPP','D.13'),
    ('20.06','Arrotondamenti attivi','ricavo','CE','A.5'),
    ('30.41','Arrotondamenti passivi','costo','CE','B.14')
  ) v(codice,nome,natura,sezione,voce) where codice=any(p_codici) loop
    select id into padre from public.contabilita_conti
      where company_id=p_company and attivo and not movimentabile
      and codice=split_part(r.codice,'.',1) and natura=r.natura and sezione_cee=r.sezione for share;
    if padre is null then raise exception 'Mastro mancante o incompatibile per %',r.codice; end if;
    if exists(select from public.contabilita_conti where company_id=p_company and codice<>r.codice
      and (codice_standard=r.codice or lower(trim(descrizione))=lower(r.nome))) then
      raise exception 'Conto equivalente già presente per %. Sceglilo dal piano aziendale',r.codice;
    end if;
    select id into conto from public.contabilita_conti where company_id=p_company and codice=r.codice
      and attivo and movimentabile and natura=r.natura and mastro_id=padre and sezione_cee=r.sezione
      and coalesce(codice_standard,codice)=r.codice and lower(trim(descrizione))=lower(r.nome)
      and upper(replace(voce_cee,'.',''))=upper(replace(r.voce,'.','')) for share;
    if conto is null then
      if exists(select from public.contabilita_conti where company_id=p_company and codice=r.codice)
        then raise exception 'Codice % già occupato. Verifica il piano aziendale',r.codice; end if;
      conto := public.contabilita_crea_conto(p_company,r.codice,r.nome,r.natura,r.sezione,r.voce,padre);
    end if;
    esito := esito || jsonb_build_object(r.codice,conto);
  end loop;
  if (select count(*) from jsonb_object_keys(esito)) <> cardinality(p_codici)
    then raise exception 'Conto fuori modello'; end if;
  return esito;
end $$;
revoke all on function public.paghe_crea_conti_standard(uuid,text[]) from public,anon;
grant execute on function public.paghe_crea_conti_standard(uuid,text[]) to authenticated;

-- Conserva l'ultima scelta per voce anche quando una mensilità intermedia la omette.
-- Un valore vuoto esplicito nel mese corrente resta da assegnare.
do $patch$
declare
  src text := pg_get_functiondef('public.paghe_mese(uuid,int,int,text,jsonb)'::regprocedure);
  prima text := $old$select dati->'mappa' into mappa from private.paghe_revisioni where azienda=p_company and periodo<=d order by periodo desc,versione desc limit 1;$old$;
  dopo text := $new$select jsonb_object_agg(scelte.k,scelte.val) into mappa from (
    select distinct on (e.k) e.k,e.val from private.paghe_revisioni pr
    cross join lateral jsonb_each_text(case when jsonb_typeof(pr.dati->'mappa')='object' then pr.dati->'mappa' else '{}'::jsonb end) e(k,val)
    where pr.azienda=p_company and pr.periodo<=d and (pr.periodo=d or nullif(e.val,'') is not null)
    order by e.k,pr.periodo desc,pr.versione desc
  ) scelte;$new$;
begin
  if strpos(src,prima)>0 then execute replace(src,prima,dopo);
  elsif strpos(src,dopo)=0 then raise exception 'Verificare la versione della funzione paghe_mese';
  end if;
end $patch$;
