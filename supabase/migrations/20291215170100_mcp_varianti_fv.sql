-- Usa la sessione personale, le policy delle tabelle e la stessa RPC del wizard.
create or replace function public.mcp_bozza_fotovoltaico(p_company_id uuid, p_dati jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  intervento text:=p_dati#>>'{modello_snapshot,modelId}';
  progetto public.fv_progetti%rowtype;
  articolo public.articoli_native%rowtype;
  r jsonb; righe jsonb := '[]'; q integer; pannelli integer := 0;
  watt numeric := 0; accumulo numeric := 0; inverter boolean := false;
  iva numeric := (p_dati->>'iva')::numeric / 100;
begin
  if auth.uid() is null or p_company_id is distinct from public.get_effective_company_id()
    or not exists(select 1 from public.resolve_company_feature(p_company_id,'modulo_fotovoltaico_attivo') f where f.access_level='enabled')
    or public.utente_sola_lettura(p_company_id) is not false
    or public.has_permission_for_company(auth.uid(),'can_view_preventivi',p_company_id) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_marketing_opportunities',p_company_id) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_settings_pricing',p_company_id) is not true
    or public.has_permission_for_company(auth.uid(),'can_edit_marketing_opportunities',p_company_id) is not true
    or public.has_permission_for_company(auth.uid(),'can_edit_preventivi',p_company_id) is not true
    then raise exception 'Modulo fotovoltaico non disponibile' using errcode='42501'; end if;
  if coalesce(p_dati#>>'{modello_snapshot,modelId}','') not in ('nuovo','aziendale','aziendale-noleggio','accumulo','ampliamento','componenti','manutenzione')
    or (p_dati#>>'{modello_snapshot,companyId}') is distinct from p_company_id::text
    or coalesce((p_dati->>'ore_sole_annue')::numeric,0) not between 1 and 8760
    or coalesce((p_dati->>'consumo_annuo_kwh')::numeric,0) <= 0
    or coalesce((p_dati->>'costo_kwh')::numeric,0) <= 0 then raise exception 'Modello o dati di consumo non validi'; end if;
  if (intervento in ('aziendale','aziendale-noleggio')) is distinct from (p_dati->>'archetipo' in ('pmi','industriale_grande')) then
    raise exception 'Il modello deve corrispondere al tipo di cliente';
  end if;
  if jsonb_array_length(p_dati->'componenti') > 200 then raise exception 'Troppi componenti'; end if;
  for r in select value from jsonb_array_elements(p_dati->'componenti') loop
    select * into articolo from public.articoli_native where company_id=p_company_id
      and id=(r->>'articolo_id')::uuid and attivo and categoria_fv is not null;
    if not found or articolo.prezzo_vendita is null or articolo.prezzo_vendita <= 0
      or articolo.prezzo_vendita is distinct from (r->>'prezzo_unitario')::numeric then
      raise exception 'Componente non disponibile o prezzo cambiato. Rileggi il catalogo FV'; end if;
    q := (r->>'quantita')::int;
    if q is null or q <= 0 or q > 10000 then raise exception 'Quantità non valida'; end if;
    if articolo.categoria_fv='pannello' then
      if coalesce(articolo.potenza_w,0)<=0 then raise exception 'Potenza pannello mancante'; end if;
      pannelli := pannelli + q; watt := watt + q * articolo.potenza_w;
    elsif articolo.categoria_fv='accumulo' then
      if coalesce(articolo.capacita_kwh,0)<=0 then raise exception 'Capacità accumulo mancante'; end if;
      accumulo := accumulo + q * articolo.capacita_kwh;
    elsif articolo.categoria_fv='inverter' then inverter := true;
    end if;
    righe := righe || jsonb_build_array(jsonb_build_object(
      'articolo_id',articolo.id,'categoria',articolo.categoria_fv,'descrizione',articolo.descrizione,
      'marca',articolo.marca_fv,'modello',articolo.modello_fv,'quantita',q,'unita_misura',coalesce(articolo.unita_misura,'pz'),
      'prezzo_unitario_netto',coalesce(articolo.prezzo_acquisto,0),'prezzo_unitario_vendita',articolo.prezzo_vendita,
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
      consumo_annuo_kwh=(p_dati->>'consumo_annuo_kwh')::numeric,costo_kwh_attuale=(p_dati->>'costo_kwh')::numeric,iva_aliquota=iva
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
      'kit_prezzo',null,'prezzo_vendita_manuale',null,'iva_aliquota',iva,'layout_overlay',null,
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
