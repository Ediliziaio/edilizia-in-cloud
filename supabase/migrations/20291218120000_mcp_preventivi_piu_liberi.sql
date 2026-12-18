-- I preventivi fatti dall'assistente AI (Claude, ChatGPT) con più libertà. 18/12/2026.
--
-- Chi collega l'assistente si fermava su regole che nell'app non ha:
--  · fotovoltaico: il prezzo doveva coincidere al centesimo col catalogo, niente prezzo
--    a corpo, quantità solo intere, consumi obbligatori anche per una manutenzione,
--    nessun componente fuori catalogo;
--  · serramenti: ogni riga doveva essere un infisso con tipologia e misure, quindi niente
--    posa, smaltimento o trasporto;
--  · permessi: un solo messaggio («non disponibile») per otto cause diverse;
--  · limiti: stesso messaggio per il minuto, il giorno e le azioni sensibili.
--
-- I requisiti di accesso NON cambiano: stessi permessi, stesso modulo, stessa azienda.
-- Le funzioni restano security invoker: valgono le regole sulle righe di chi chiama.
set local lock_timeout = '3s';

create or replace function public.mcp_bozza_fotovoltaico(p_company_id uuid, p_dati jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  intervento text:=p_dati#>>'{modello_snapshot,modelId}';
  progetto public.fv_progetti%rowtype;
  articolo public.articoli_native%rowtype;
  r jsonb; righe jsonb := '[]'; q numeric; prezzo numeric; pannelli integer := 0;
  manca text; corpo numeric := (p_dati->>'prezzo_finale')::numeric; leggero boolean;
  watt numeric := 0; accumulo numeric := 0; inverter boolean := false;
  iva numeric := (p_dati->>'iva')::numeric / 100;
begin
  -- Stessi requisiti di prima, ma ognuno col suo messaggio: «Modulo fotovoltaico non
  -- disponibile» copriva otto cause diverse e l'assistente non sapeva cosa dire.
  if auth.uid() is null or p_company_id is distinct from public.get_effective_company_id() then
    raise exception 'Accesso all''azienda non valido: ricollega l''assistente dalle Impostazioni' using errcode='42501'; end if;
  if not exists(select 1 from public.resolve_company_feature(p_company_id,'modulo_fotovoltaico_attivo') f where f.access_level='enabled') then
    raise exception 'Il modulo Fotovoltaico non è attivo per questa azienda' using errcode='42501'; end if;
  if public.utente_sola_lettura(p_company_id) is not false then
    raise exception 'Il tuo accesso è in sola lettura: non puoi creare preventivi' using errcode='42501'; end if;
  select string_agg(x.nome, ', ') into manca from (values
    ('can_view_preventivi','vedere i preventivi'),('can_edit_preventivi','modificare i preventivi'),
    ('can_view_marketing_opportunities','vedere le opportunità'),('can_edit_marketing_opportunities','modificare le opportunità'),
    ('can_view_settings_pricing','vedere i listini')) as x(chiave,nome)
   where public.has_permission_for_company(auth.uid(),x.chiave,p_company_id) is not true;
  if manca is not null then
    raise exception 'Per il preventivo fotovoltaico ti manca il permesso di: %. Chiedilo all''amministratore', manca using errcode='42501'; end if;
  if coalesce(intervento,'') not in ('nuovo','aziendale','aziendale-noleggio','accumulo','ampliamento','componenti','manutenzione')
    or (p_dati#>>'{modello_snapshot,companyId}') is distinct from p_company_id::text then raise exception 'Modello non valido per questa azienda'; end if;
  -- Manutenzione e sola fornitura di componenti non hanno un risparmio da calcolare:
  -- consumi, costo dell'energia e ore di sole lì sono facoltativi.
  leggero := intervento in ('componenti','manutenzione');
  if (not leggero or p_dati->>'ore_sole_annue' is not null) and coalesce((p_dati->>'ore_sole_annue')::numeric,0) not between 1 and 8760 then
    raise exception 'Indica le ore di sole annue (tra 1 e 8760)'; end if;
  if (not leggero or p_dati->>'consumo_annuo_kwh' is not null) and coalesce((p_dati->>'consumo_annuo_kwh')::numeric,0) <= 0 then
    raise exception 'Indica il consumo annuo in kWh'; end if;
  if (not leggero or p_dati->>'costo_kwh' is not null) and coalesce((p_dati->>'costo_kwh')::numeric,0) <= 0 then
    raise exception 'Indica il costo dell''energia al kWh'; end if;
  if corpo is not null and corpo not between 0.01 and 100000000 then raise exception 'Il prezzo finale a corpo non è valido'; end if;
  if (intervento in ('aziendale','aziendale-noleggio')) is distinct from (p_dati->>'archetipo' in ('pmi','industriale_grande')) then
    raise exception 'Il modello deve corrispondere al tipo di cliente';
  end if;
  if jsonb_array_length(p_dati->'componenti') > 200 then raise exception 'Troppi componenti'; end if;
  for r in select value from jsonb_array_elements(coalesce(p_dati->'componenti','[]'::jsonb)) loop
    q := (r->>'quantita')::numeric;
    if q is null or q <= 0 or q > 10000 then raise exception 'Quantità non valida'; end if;
    if nullif(r->>'articolo_id','') is null then
      -- Componente libero, fuori catalogo: cavi, struttura, accessori. Pannelli, inverter e
      -- accumuli restano del catalogo, perché da lì vengono potenza e capacità dell'impianto.
      prezzo := (r->>'prezzo_unitario')::numeric;
      if nullif(btrim(r->>'descrizione'),'') is null or prezzo is null or prezzo not between 0 and 10000000
        or coalesce((r->>'costo_unitario')::numeric,0) not between 0 and 10000000
        or coalesce(r->>'categoria','altro') not in ('wallbox','ottimizzatore','struttura','cavi','altro') then
        raise exception 'Componente libero non valido: servono descrizione e prezzo. Pannelli, inverter e accumuli si prendono dal catalogo FV'; end if;
      righe := righe || jsonb_build_array(jsonb_build_object(
        'articolo_id',null,'categoria',coalesce(r->>'categoria','altro'),'descrizione',btrim(r->>'descrizione'),
        'marca',null,'modello',null,'quantita',q,'unita_misura',coalesce(nullif(btrim(r->>'unita'),''),'pz'),
        'prezzo_unitario_netto',coalesce((r->>'costo_unitario')::numeric,0),'prezzo_unitario_vendita',prezzo,
        'potenza_unitaria_w',null,'potenza_unitaria_kw',null,'capacita_kwh',null,'garanzia_anni',null,'ordinamento',jsonb_array_length(righe)+1));
      continue;
    end if;
    select * into articolo from public.articoli_native where company_id=p_company_id
      and id=(r->>'articolo_id')::uuid and attivo and categoria_fv is not null;
    if not found then raise exception 'Componente non disponibile. Rileggi il catalogo FV'; end if;
    if coalesce((r->>'prezzo_libero')::boolean,false) then
      -- Prezzo deciso dall'utente per questo preventivo: il catalogo non cambia.
      prezzo := (r->>'prezzo_unitario')::numeric;
      if prezzo is null or prezzo not between 0.01 and 10000000 then raise exception 'Prezzo del componente non valido'; end if;
    else
      prezzo := articolo.prezzo_vendita;
      if prezzo is null or prezzo <= 0 or prezzo is distinct from (r->>'prezzo_unitario')::numeric then
        raise exception 'Prezzo diverso dal catalogo FV: rileggi il catalogo, oppure indica prezzo_libero se è un prezzo deciso per questo cliente'; end if;
    end if;
    if articolo.categoria_fv in ('pannello','inverter','accumulo') and q <> trunc(q) then
      raise exception 'Pannelli, inverter e accumuli si contano a pezzi interi'; end if;
    if articolo.categoria_fv='pannello' then
      if coalesce(articolo.potenza_w,0)<=0 then raise exception 'Potenza pannello mancante'; end if;
      pannelli := pannelli + q::int; watt := watt + q * articolo.potenza_w;
    elsif articolo.categoria_fv='accumulo' then
      if coalesce(articolo.capacita_kwh,0)<=0 then raise exception 'Capacità accumulo mancante'; end if;
      accumulo := accumulo + q * articolo.capacita_kwh;
    elsif articolo.categoria_fv='inverter' then inverter := true;
    end if;
    righe := righe || jsonb_build_array(jsonb_build_object(
      'articolo_id',articolo.id,'categoria',articolo.categoria_fv,'descrizione',articolo.descrizione,
      'marca',articolo.marca_fv,'modello',articolo.modello_fv,'quantita',q,'unita_misura',coalesce(articolo.unita_misura,'pz'),
      'prezzo_unitario_netto',coalesce(articolo.prezzo_acquisto,0),'prezzo_unitario_vendita',prezzo,
      'potenza_unitaria_w',articolo.potenza_w,'potenza_unitaria_kw',articolo.potenza_kw,
      'capacita_kwh',articolo.capacita_kwh,'garanzia_anni',articolo.garanzia_anni,'ordinamento',jsonb_array_length(righe)+1));
  end loop;
  if intervento='accumulo' and accumulo<=0 then raise exception 'Seleziona un accumulo'; end if;
  if intervento='ampliamento' and pannelli=0 then raise exception 'Seleziona i pannelli aggiuntivi'; end if;
  if intervento='componenti' and jsonb_array_length(righe)=0 then raise exception 'Seleziona i componenti'; end if;
  if intervento='manutenzione' and coalesce(jsonb_array_length(p_dati->'servizi'),0)=0 then raise exception 'Indica i servizi di manutenzione'; end if;
  if intervento in ('nuovo','aziendale','aziendale-noleggio') and (not inverter or pannelli=0) then raise exception 'Seleziona pannelli e inverter'; end if;
  if intervento in ('accumulo','ampliamento','componenti','manutenzione') then
    -- La configurazione dell'impianto non coincide con i soli pezzi della fornitura.
    if coalesce((p_dati->>'pannelli_finali')::int,0) not between greatest(pannelli,1) and 100000
      or coalesce((p_dati->>'potenza_finale_kwp')::numeric,0) not between greatest(watt/1000,0.01) and 100000
      then raise exception 'Indica numero pannelli e potenza complessivi dopo i lavori'; end if;
    pannelli:=(p_dati->>'pannelli_finali')::int;
    watt:=1000*(p_dati->>'potenza_finale_kwp')::numeric;
  end if;
  insert into public.fv_progetti(company_id,numero,titolo,cliente_nome,cliente_tipo,cliente_ragione_sociale,indirizzo,archetipo,stato,created_by,modello_snapshot,ore_sole_annue,prima_casa)
  values(p_company_id,public.fv_genera_numero_progetto(p_company_id),'Fotovoltaico · '||(p_dati->>'cliente_nome'),
    p_dati->>'cliente_nome',
    case when intervento in ('aziendale','aziendale-noleggio') then 'azienda' else 'privato' end,
    case when intervento in ('aziendale','aziendale-noleggio') then p_dati->>'cliente_nome' end,
    p_dati->>'indirizzo',p_dati->>'archetipo','bozza',auth.uid(),p_dati->'modello_snapshot',(p_dati->>'ore_sole_annue')::numeric,p_dati->>'archetipo'='privato_prima')
  returning * into progetto;
  if intervento='manutenzione' and jsonb_array_length(righe)=0 then
    -- Solo servizi su un progetto appena inserito. La RPC configuratore richiede materiale.
    if iva is null or iva not between 0 and 1 or jsonb_array_length(p_dati->'servizi')>100 or exists(
      select from jsonb_array_elements(p_dati->'servizi') v where nullif(btrim(v->>'descrizione'),'') is null
      or coalesce((v->>'quantita')::numeric,0) not between 0.01 and 999999
      or coalesce((v->>'prezzo_unitario')::numeric,-1) not between 0 and 10000000
      or coalesce((v->>'costo_unitario')::numeric,0) not between 0 and 10000000)
      then raise exception 'Controlla IVA e servizi di manutenzione'; end if;
    update public.fv_progetti set numero_pannelli_scelti=pannelli,potenza_kwp=round(watt/1000,2),
      consumo_annuo_kwh=(p_dati->>'consumo_annuo_kwh')::numeric,costo_kwh_attuale=(p_dati->>'costo_kwh')::numeric,iva_aliquota=iva,
      prezzo_vendita_manuale=corpo
      where company_id=p_company_id and id=progetto.id;
    if not found then raise exception 'Progetto non modificabile'; end if;
    insert into public.fv_servizi_progetto(progetto_id,tipo,descrizione,quantita,prezzo_netto,prezzo_vendita,ordinamento)
      select progetto.id,'altro',v->>'descrizione',(v->>'quantita')::numeric,coalesce((v->>'costo_unitario')::numeric,0),
        (v->>'prezzo_unitario')::numeric,ord from jsonb_array_elements(p_dati->'servizi') with ordinality as x(v,ord);
  else
  perform public.fv_save_configuration_atomic(p_project_id => progetto.id,p_company_id => p_company_id,p_expected_updated_at => progetto.updated_at,
    p_project => jsonb_build_object('numero_pannelli_scelti',pannelli,'potenza_kwp',round(watt/1000,2),
      'con_accumulo',accumulo>0,'capacita_accumulo_kwh',accumulo,'con_wallbox',righe @> '[{"categoria":"wallbox"}]',
      'con_ottimizzatori',righe @> '[{"categoria":"ottimizzatore"}]','kit_bundle_id',null,'kit_nome',null,
      'kit_prezzo',null,'prezzo_vendita_manuale',corpo,'iva_aliquota',iva,'layout_overlay',null,
      'consumo_annuo_kwh',(p_dati->>'consumo_annuo_kwh')::numeric,'costo_kwh_attuale',(p_dati->>'costo_kwh')::numeric),
    p_components => righe,p_labour => '[]'::jsonb,p_services => (
      select coalesce(jsonb_agg(jsonb_build_object('tipo','altro','descrizione',servizio->>'descrizione',
        'ordinamento',ord,'quantita',(servizio->>'quantita')::numeric,
        'prezzo_netto',coalesce((servizio->>'costo_unitario')::numeric,0),
        'prezzo_vendita',(servizio->>'prezzo_unitario')::numeric) order by ord),'[]'::jsonb)
      from jsonb_array_elements(p_dati->'servizi') with ordinality as x(servizio,ord)
    ));
  end if;
  return jsonb_build_object('progetto_id',progetto.id,'numero',progetto.numero,'potenza_kwp',round(watt/1000,2),'stato','bozza');
end $$;
revoke all on function public.mcp_bozza_fotovoltaico(uuid,jsonb) from public,anon;
grant execute on function public.mcp_bozza_fotovoltaico(uuid,jsonb) to authenticated;

create or replace function public.mcp_bozza_intervento(p_company uuid,p_modulo text,p_snapshot jsonb,p_tipo text,p_cliente text,p_indirizzo text,p_iva numeric,p_voci jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  pref text := case p_modulo when 'bagni' then 'bgn' when 'tetti' then 'tet' when 'ristrutturazione' then 'rst'
    when 'elettrico' then 'ele' when 'climatizzazione' then 'clm' when 'pavimenti' then 'pav'
    when 'termoidraulico' then 'idr' when 'piscine' then 'pis' when 'serramenti' then 'sr' end;
  progetto uuid; codice text; v jsonb; righe jsonb := '[]'; t jsonb:=p_snapshot->'template';
  q numeric; prezzo numeric; netto numeric:=0; importo numeric; totale numeric; famiglia uuid; manca text;
begin
  -- Stessi requisiti di prima, ognuno col suo messaggio.
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id() then
    raise exception 'Accesso all''azienda non valido: ricollega l''assistente dalle Impostazioni' using errcode='42501'; end if;
  if pref is null then raise exception 'Preventivatore sconosciuto' using errcode='42501'; end if;
  if not exists(select from public.resolve_company_feature(p_company,'modulo_'||p_modulo||'_attivo') f where f.access_level='enabled') then
    raise exception 'Il preventivatore «%» non è attivo per questa azienda', p_modulo using errcode='42501'; end if;
  if public.utente_sola_lettura(p_company) is not false
    or exists(select from public.staff_permissions where company_id=p_company and user_id=auth.uid() and sola_lettura) then
    raise exception 'Il tuo accesso è in sola lettura: non puoi creare preventivi' using errcode='42501'; end if;
  if exists(select from public.staff_permissions where company_id=p_company and user_id=auth.uid() and only_assigned) then
    raise exception 'Il tuo accesso è limitato a ciò che ti è assegnato: crea il preventivo dall''app' using errcode='42501'; end if;
  select string_agg(x.nome, ', ') into manca from (values
    ('can_view_preventivi','vedere i preventivi'),('can_edit_preventivi','modificare i preventivi'),
    ('can_view_marketing_opportunities','vedere le opportunità'),('can_edit_marketing_opportunities','modificare le opportunità')) as x(chiave,nome)
   where public.has_permission_for_company(auth.uid(),x.chiave,p_company) is not true;
  if manca is not null then
    raise exception 'Per questo preventivo ti manca il permesso di: %. Chiedilo all''amministratore', manca using errcode='42501'; end if;
  if (p_snapshot->>'companyId') is distinct from p_company::text or (t->>'company_id') is distinct from p_company::text
    or (p_snapshot->>'modulo') is distinct from p_modulo or nullif(p_snapshot->>'modelId','') is null
    or (p_snapshot->>'modelId') is distinct from (t#>>'{pdf_blocchi,modulo_intervento}')
    or (p_snapshot->>'version') is distinct from '1' or (pref<>'sr' and nullif(p_tipo,'') is null)
    then raise exception 'Modello non valido per azienda e intervento'; end if;
  if nullif(trim(p_cliente),'') is null or nullif(trim(p_indirizzo),'') is null or p_iva is null or p_iva not between 0 and 100
    or jsonb_typeof(p_voci) is distinct from 'array' or jsonb_array_length(p_voci) not between 1 and 200
    then raise exception 'Controlla cliente, indirizzo, IVA e voci'; end if;
  for v in select value from jsonb_array_elements(p_voci) loop
    q:=(v->>'quantita')::numeric; prezzo:=(v->>'prezzo_unitario')::numeric; famiglia:=(v->>'famiglia_id')::uuid;
    if q is null or q<=0 or prezzo is null or prezzo<0 or nullif(trim(v->>'descrizione'),'') is null
      or nullif(trim(v->>'unita'),'') is null then raise exception 'Voce incompleta'; end if;
    if famiglia is not null and (public.has_permission_for_company(auth.uid(),'can_view_settings_pricing',p_company) is not true
      or not exists(select from public.article_families where company_id=p_company and id=famiglia))
      then raise exception 'Controlla la voce nel listino aziendale'; end if;
    importo:=round(q*prezzo,2); netto:=netto+importo;
    -- Serramenti: una voce CON tipologia è un infisso (pezzi interi e misure); una voce SENZA
    -- è una voce libera (posa, smaltimento, trasporto, opere murarie) e va tra i servizi.
    if pref='sr' and prezzo<>round(prezzo,2) then raise exception 'Nei serramenti i prezzi hanno al massimo due decimali'; end if;
    if pref='sr' and nullif(trim(v->>'tipologia'),'') is not null and (q<>trunc(q) or lower(v->>'unita') not in ('pz','cad')
      or coalesce((v->>'larghezza_mm')::int,0)<=0 or coalesce((v->>'altezza_mm')::int,0)<=0)
      then raise exception 'Per un infisso servono pezzi interi e misure in mm. Una voce libera (posa, smaltimento…) va senza tipologia'; end if;
    righe:=righe||jsonb_build_array(jsonb_build_object('descrizione',v->>'descrizione','capitolo_nome',coalesce(nullif(v->>'capitolo',''),'Generale'),
      'unita_misura',v->>'unita','quantita',q,'prezzo_unitario',prezzo,'importo',importo,'famiglia_id',famiglia,'ordine',jsonb_array_length(righe)));
  end loop;
  totale:=round(netto*(1+p_iva/100),2);
  if pref='sr' then
    insert into public.sr_progetti(company_id,created_by,consulente_id,stato,cliente_nome,cantiere_indirizzo,iva_percentuale,iva_inclusa,modello_snapshot,
      esigenze,soluzione,perche_noi,incluso_investimento,prossimi_passi,valido_fino_giorni)
    select p_company,auth.uid(),auth.uid(),'bozza',p_cliente,p_indirizzo,p_iva,false,p_snapshot,d.esigenze,d.soluzione,d.perche_noi,d.incluso_investimento,d.prossimi_passi,d.valido_fino_giorni
    from jsonb_populate_record(null::public.sr_progetti,jsonb_build_object('esigenze',coalesce(t->'esigenze_default','[]'),
      'soluzione',coalesce(t->'soluzione_default','[]'),'perche_noi',coalesce(t->'perche_noi_default','[]'),
      'incluso_investimento',coalesce(t->'incluso_default','[]'),'prossimi_passi',coalesce(t->'prossimi_passi_default','[]'),
      'valido_fino_giorni',coalesce((t->>'valido_giorni_default')::int,30))) d returning id,code into progetto,codice;
    insert into public.sr_serramenti_progetto(company_id,progetto_id,position,tipologia,tipologia_label,larghezza_mm,altezza_mm,quantita,prezzo_unitario,prezzo_totale,family_id)
    select p_company,progetto,ord-1,r->>'tipologia',r->>'descrizione',(r->>'larghezza_mm')::int,(r->>'altezza_mm')::int,
      (r->>'quantita')::int,(r->>'prezzo_unitario')::numeric,round((r->>'quantita')::numeric*(r->>'prezzo_unitario')::numeric,2),(r->>'famiglia_id')::uuid
    from jsonb_array_elements(p_voci) with ordinality as x(r,ord)
    where nullif(trim(r->>'tipologia'),'') is not null;
    insert into public.sr_servizi_progetto(company_id,progetto_id,position,descrizione,unita,quantita,prezzo_unitario_vendita,prezzo_totale_vendita)
    select p_company,progetto,ord-1,r->>'descrizione',r->>'unita',(r->>'quantita')::numeric,(r->>'prezzo_unitario')::numeric,
      round((r->>'quantita')::numeric*(r->>'prezzo_unitario')::numeric,2)
    from jsonb_array_elements(p_voci) with ordinality as x(r,ord)
    where nullif(trim(r->>'tipologia'),'') is null;
  else
    codice:=public.genera_codice_progetto(p_company_id=>p_company,p_modulo=>p_modulo);
    execute format('insert into public.%I(company_id,created_by,code,stato,cliente_nome,cantiere_indirizzo,tipo_intervento,iva_pct,detrazione_pct,modello_snapshot)
      values($1,auth.uid(),$2,''bozza'',$3,$4,$5,$6,0,$7) returning id',pref||'_progetti')
    into progetto using p_company,codice,p_cliente,p_indirizzo,p_tipo,p_iva,p_snapshot;
    perform public.computo_salva_atomico(pref,progetto,righe,jsonb_build_object('totale_imponibile',netto,'totale',totale));
  end if;
  if progetto is null then raise exception 'Bozza non salvata'; end if;
  return jsonb_build_object('progetto_id',progetto,'numero',codice,'imponibile',netto,'totale',totale,'stato','bozza');
end $$;
revoke all on function public.mcp_bozza_intervento(uuid,text,jsonb,text,text,text,numeric,jsonb) from public,anon;
grant execute on function public.mcp_bozza_intervento(uuid,text,jsonb,text,text,text,numeric,jsonb) to authenticated;

-- Limiti di chiamate: tre messaggi invece di uno. Si ritocca la definizione che c'è
-- adesso nel database, senza riscriverla da un file che potrebbe essere indietro.
do $patch$
declare v_oid oid := 'public.mcp_reserve_tool_call(text,uuid,uuid,text,boolean,text,uuid,uuid,text,text)'::regprocedure;
  v_def text := pg_get_functiondef(v_oid);
  v_vecchio text := $v$  if (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '1 minute') >= coalesce(v_min, 60)
    or (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '24 hours') >= coalesce(v_day, 5000)
    or (p_sensitive and (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and sensitive and created_at > now() - interval '24 hours') >= coalesce(v_sensitive, 100)) then
    return jsonb_build_object('ok', false, 'error', 'Limite di chiamate raggiunto. Riprova più tardi.');
  end if;$v$;
  v_nuovo text := $n$  if (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '1 minute') >= coalesce(v_min, 60) then
    return jsonb_build_object('ok', false, 'error', 'Troppe chiamate in un minuto: aspetta un minuto e riprova con lo stesso request_id.');
  end if;
  if (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and created_at > now() - interval '24 hours') >= coalesce(v_day, 5000) then
    return jsonb_build_object('ok', false, 'error', 'Limite giornaliero di chiamate raggiunto: riprova domani, oppure chiedi all''amministratore di alzarlo dalle Impostazioni.');
  end if;
  if p_sensitive and (select count(*) from public.mcp_tool_requests where kind = p_kind and principal_id = p_id
        and sensitive and created_at > now() - interval '24 hours') >= coalesce(v_sensitive, 100) then
    return jsonb_build_object('ok', false, 'error', 'Limite giornaliero di azioni con conferma raggiunto: le letture funzionano ancora, le azioni tornano domani.');
  end if;$n$;
begin
  if position('Troppe chiamate in un minuto' in v_def) > 0 then return; end if;  -- già fatto
  if position(v_vecchio in v_def) = 0 then raise exception 'mcp_reserve_tool_call è cambiata: ritocco non applicabile'; end if;
  execute replace(v_def, v_vecchio, v_nuovo);
end $patch$;

notify pgrst, 'reload schema';
