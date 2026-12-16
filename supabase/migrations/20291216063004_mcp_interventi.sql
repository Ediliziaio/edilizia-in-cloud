-- Il modello è preparato dall'edge, le righe e i totali sono salvati insieme alla bozza.
create or replace function public.mcp_bozza_intervento(p_company uuid,p_modulo text,p_snapshot jsonb,p_tipo text,p_cliente text,p_indirizzo text,p_iva numeric,p_voci jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  pref text := case p_modulo when 'bagni' then 'bgn' when 'tetti' then 'tet' when 'ristrutturazione' then 'rst'
    when 'elettrico' then 'ele' when 'climatizzazione' then 'clm' when 'pavimenti' then 'pav'
    when 'termoidraulico' then 'idr' when 'piscine' then 'pis' when 'serramenti' then 'sr' end;
  progetto uuid; codice text; v jsonb; righe jsonb := '[]'; t jsonb:=p_snapshot->'template';
  q numeric; prezzo numeric; netto numeric:=0; importo numeric; totale numeric; famiglia uuid;
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or pref is null or public.utente_sola_lettura(p_company) is not false
    or exists(select from public.staff_permissions where company_id=p_company and user_id=auth.uid() and (only_assigned or sola_lettura))
    or exists(select from unnest(array['can_view_preventivi','can_edit_preventivi','can_view_marketing_opportunities','can_edit_marketing_opportunities']) k
      where public.has_permission_for_company(auth.uid(),k,p_company) is not true)
    or not exists(select from public.resolve_company_feature(p_company,'modulo_'||p_modulo||'_attivo') f where f.access_level='enabled')
    then raise exception 'Preventivatore non disponibile' using errcode='42501'; end if;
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
    if pref='sr' and (prezzo<>round(prezzo,2) or q<>trunc(q) or lower(v->>'unita') not in ('pz','cad') or nullif(trim(v->>'tipologia'),'') is null
      or coalesce((v->>'larghezza_mm')::int,0)<=0 or coalesce((v->>'altezza_mm')::int,0)<=0)
      then raise exception 'Per i serramenti servono pezzi interi, tipologia e misure in mm'; end if;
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
    from jsonb_array_elements(p_voci) with ordinality as x(r,ord);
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
notify pgrst,'reload schema';
