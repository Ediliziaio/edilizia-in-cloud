-- Mantiene calcolo e autorizzazione della bozza standard. Modello e legami
-- vengono salvati nella stessa transazione anche se un articolo è stato ritirato.
create or replace function public.mcp_bozza_con_modello(p_company_id uuid, p_user_id uuid, p_modello uuid, p_dati jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare risultato jsonb; preventivo uuid; r record;
begin
  if p_modello is not null then
    perform 1 from public.quote_templates where company_id=p_company_id and id=p_modello
      and is_active and kind='offerta' for share;
    if not found then raise exception 'Modello offerta non disponibile'; end if;
  end if;
  risultato := public.silvio_create_quote_draft(p_company_id,p_user_id,p_dati->>'p_client_name',
    p_dati->>'p_client_email',p_dati->>'p_client_phone',p_dati->>'p_client_address',p_dati->>'p_title',
    p_dati->>'p_description',p_dati->>'p_tipo_lavoro',p_dati->>'p_indirizzo_lavori',p_dati->'p_items',
    (p_dati->>'p_validity_days')::int,(p_dati->>'p_default_vat_rate')::numeric,p_dati->>'p_internal_notes');
  preventivo := (risultato->>'quote_id')::uuid;
  if preventivo is null then raise exception 'Bozza non creata'; end if;
  if p_modello is not null then
    update public.quotes set template_id=p_modello where company_id=p_company_id and id=preventivo;
    if not found then raise exception 'Bozza non disponibile'; end if;
  end if;
  for r in select (v->>'family_id')::uuid as famiglia, ord-1 as posizione
    from jsonb_array_elements(p_dati->'p_items') with ordinality as x(v,ord) where v->>'family_id' is not null
  loop
    perform 1 from public.article_families where company_id=p_company_id and id=r.famiglia for share;
    if not found then raise exception 'Articolo non disponibile nel listino aziendale'; end if;
    update public.quote_items set family_id=r.famiglia where company_id=p_company_id and quote_id=preventivo and sort_order=r.posizione;
    if not found then raise exception 'Riga preventivo non trovata'; end if;
  end loop;
  return risultato;
end $$;
revoke all on function public.mcp_bozza_con_modello(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_bozza_con_modello(uuid,uuid,uuid,jsonb) to service_role;

-- Usa la sessione personale, le policy delle tabelle e la stessa RPC del wizard.
create or replace function public.mcp_bozza_fotovoltaico(p_company_id uuid, p_dati jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  progetto public.fv_progetti%rowtype;
  articolo public.articoli_native%rowtype;
  r jsonb; righe jsonb := '[]'; q integer; pannelli integer := 0;
  watt numeric := 0; accumulo numeric := 0; inverter boolean := false;
  iva numeric := (p_dati->>'iva')::numeric / 100;
begin
  if auth.uid() is null or p_company_id is distinct from public.get_effective_company_id()
    or not exists(select 1 from public.resolve_company_feature(p_company_id,'modulo_fotovoltaico_attivo') f where f.access_level='enabled')
    or public.has_permission_for_company(auth.uid(),'can_edit_marketing_opportunities',p_company_id) is not true
    or public.has_permission_for_company(auth.uid(),'can_edit_preventivi',p_company_id) is not true
    then raise exception 'Modulo fotovoltaico non disponibile' using errcode='42501'; end if;
  if coalesce(p_dati#>>'{modello_snapshot,modelId}','') not in ('nuovo','aziendale')
    or (p_dati#>>'{modello_snapshot,companyId}') is distinct from p_company_id::text
    or coalesce((p_dati->>'ore_sole_annue')::numeric,0) not between 1 and 8760
    or coalesce((p_dati->>'consumo_annuo_kwh')::numeric,0) <= 0
    or coalesce((p_dati->>'costo_kwh')::numeric,0) <= 0 then raise exception 'Modello o dati di consumo non validi'; end if;
  if (p_dati#>>'{modello_snapshot,modelId}'='aziendale') is distinct from (p_dati->>'archetipo' in ('pmi','industriale_grande')) then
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
  if not inverter or pannelli=0 then raise exception 'Seleziona pannelli e inverter'; end if;
  insert into public.fv_progetti(company_id,numero,titolo,cliente_nome,cliente_tipo,cliente_ragione_sociale,indirizzo,archetipo,stato,created_by,modello_snapshot,ore_sole_annue,prima_casa)
  values(p_company_id,public.fv_genera_numero_progetto(p_company_id),'Fotovoltaico · '||(p_dati->>'cliente_nome'),
    p_dati->>'cliente_nome',
    case when p_dati#>>'{modello_snapshot,modelId}'='aziendale' then 'azienda' else 'privato' end,
    case when p_dati#>>'{modello_snapshot,modelId}'='aziendale' then p_dati->>'cliente_nome' end,
    p_dati->>'indirizzo',p_dati->>'archetipo','bozza',auth.uid(),p_dati->'modello_snapshot',(p_dati->>'ore_sole_annue')::numeric,p_dati->>'archetipo'='privato_prima')
  returning * into progetto;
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
  return jsonb_build_object('progetto_id',progetto.id,'numero',progetto.numero,'potenza_kwp',round(watt/1000,2),'stato','bozza');
end $$;
revoke all on function public.mcp_bozza_fotovoltaico(uuid,jsonb) from public,anon;
grant execute on function public.mcp_bozza_fotovoltaico(uuid,jsonb) to authenticated;

-- Stessi controlli della scheda admin. Nessun aggiornamento arbitrario della riga.
create or replace function public.mcp_modifica_anagrafica_azienda(
  p_company_id uuid, p_versione timestamptz, p_nome text, p_email text, p_telefono text, p_comune text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare prima public.companies%rowtype; dopo public.companies%rowtype;
begin
  if auth.uid() is null or public.has_role(auth.uid(),'super_admin'::public.app_role) is not true
    or public.admin_ha_uno_di(array['can_manage_companies']) is not true
    or public.admin_azienda_consentita(p_company_id) is not true
    or p_company_id='00000000-0000-0000-0000-000000000001' then
    raise exception 'Modifica azienda non autorizzata' using errcode='42501';
  end if;
  if coalesce(p_nome,p_email,p_telefono,p_comune) is null or length(trim(p_nome)) not between 2 and 200
    or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or length(p_email)>254 or length(p_telefono)>50 or length(p_comune)>120 then
    raise exception 'Controlla i dati aziendali';
  end if;
  select * into prima from public.companies where id=p_company_id and deleted_at is null for update;
  if not found or p_versione is null or prima.updated_at is distinct from p_versione then
    raise exception 'Scheda non disponibile o cambiata. Rileggila prima di confermare';
  end if;
  update public.companies set name=coalesce(trim(p_nome),name), email=coalesce(trim(p_email),email),
    phone=coalesce(trim(p_telefono),phone), legal_city=coalesce(trim(p_comune),legal_city), updated_at=clock_timestamp()
    where id=p_company_id returning * into dopo;
  insert into public.admin_audit_log(user_id,action,target_type,target_id,details)
    values(auth.uid(),'mcp_modifica_azienda','company',p_company_id::text,
      jsonb_build_object('nome',prima.name is distinct from dopo.name,'email',prima.email is distinct from dopo.email,
       'telefono',prima.phone is distinct from dopo.phone,'comune',prima.legal_city is distinct from dopo.legal_city));
  return jsonb_build_object('id',dopo.id,'name',dopo.name,'email',dopo.email,'phone',dopo.phone,
    'legal_city',dopo.legal_city,'updated_at',dopo.updated_at);
end $$;
revoke all on function public.mcp_modifica_anagrafica_azienda(uuid,timestamptz,text,text,text,text) from public,anon;
grant execute on function public.mcp_modifica_anagrafica_azienda(uuid,timestamptz,text,text,text,text) to authenticated;

-- L'elenco personale dell'app può comprendere più aziende. Il consenso MCP
-- ne seleziona una sola prima di raggruppare i messaggi in conversazioni.
create or replace function public.mcp_email_conversazioni(p_company_id uuid, p_cerca text, p_non_lette boolean, p_limite int)
returns table(thread_id text, last_subject text, from_name text, from_email text, last_received_at timestamptz, is_read boolean)
language sql stable security invoker set search_path='' as $$
  select * from (
    select distinct on (i.thread_id) i.thread_id::text, i.subject::text, i.from_name::text, i.from_email::text, i.received_at, i.is_read
    from public.email_inbox i
    where i.company_id=p_company_id and i.user_id=auth.uid() and i.thread_id is not null
      and i.mailbox_folder='inbox' and i.is_archived is not true and i.is_trashed is not true
      and i.status is distinct from 'spam' and (not p_non_lette or i.is_read is false)
      and (p_cerca is null or i.subject ilike '%'||p_cerca||'%' or i.from_name ilike '%'||p_cerca||'%'
        or i.from_email ilike '%'||p_cerca||'%' or i.raw_text ilike '%'||p_cerca||'%')
    order by i.thread_id,i.received_at desc,i.id
  ) t order by t.received_at desc limit least(greatest(p_limite,1),100)
$$;
revoke all on function public.mcp_email_conversazioni(uuid,text,boolean,int) from public,anon;
grant execute on function public.mcp_email_conversazioni(uuid,text,boolean,int) to authenticated;
