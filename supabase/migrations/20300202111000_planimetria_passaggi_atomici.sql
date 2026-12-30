-- Eseguire ogni passaggio con le policy dell'utente, senza scritture compensative.
create or replace function public.planimetria_inserisci_misure(
  p_company_id uuid, p_upload_id uuid, p_voce_id uuid, p_pianta_id uuid,
  p_versione integer, p_attesa jsonb, p_righe jsonb
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v public.computo_voci_estratte%rowtype;
  mappa jsonb;
  r record;
  posizione integer;
  delta numeric := 0;
  q numeric;
  unita text;
  n integer;
begin
  if auth.uid() is null or public.puo_modificare_computo(p_upload_id) is not true then
    raise exception 'Serve il permesso di modificare il computo.' using errcode='42501';
  end if;
  n := jsonb_array_length(p_righe);
  if n is null or n not between 1 and 500 or
    (select count(distinct x->>'chiave') from jsonb_array_elements(p_righe) x) <> n then
    raise exception 'Seleziona da 1 a 500 misure diverse.' using errcode='22023';
  end if;
  perform 1 from public.computo_uploads where id=p_upload_id and company_id=p_company_id
    and stato in ('bozza','verificato') for update;
  if not found then raise exception 'Computo non modificabile.' using errcode='PT409'; end if;
  select * into v from public.computo_voci_estratte where id=p_voce_id
    and company_id=p_company_id and computo_upload_id=p_upload_id for update;
  if not found or p_attesa is distinct from jsonb_build_object('quantita',v.quantita,
      'prezzo',v.prezzo_unitario_computo,'unita',v.unita_misura,'detrazione',coalesce(v.is_detrazione,false)) then
    raise exception 'Voce modificata. Riapri il computo.' using errcode='PT409';
  end if;
  select ver.quantita into mappa from public.planimetrie p
    join public.planimetrie_versioni ver on ver.planimetria_id=p.id and ver.company_id=p.company_id and ver.numero=p.versione_corrente
    where p.id=p_pianta_id and p.company_id=p_company_id and p.versione_corrente=p_versione
      and p.deleted_at is null for share of p;
  if not found or mappa is null then
    raise exception 'Pianta cambiata o senza misure. Salva e riapri la versione corrente.' using errcode='PT409';
  end if;
  unita := translate(lower(regexp_replace(v.unita_misura,'[[:space:].^]','','g')),'²³','23');
  unita := case
    when unita in ('mq','m2','metriquadri','metroquadro','metriquadrati','metroquadrato') then 'mq'
    when unita in ('mc','m3','metricubi','metrocubo','metricubici','metrocubico') then 'mc'
    when unita in ('m','ml','mt','metro','metri','metrolineare','metrilineari') then 'ml'
    when unita in ('n','n°','nº','nr','num','cad','cadauno','pz','pezzo','pezzi') then 'n'
  end;
  if unita is null then raise exception 'Scegli una voce in metri, metri quadrati, metri cubi o pezzi.' using errcode='22023'; end if;
  select greatest(coalesce(max(ordine),0),0) into posizione from public.computo_voci_misure
    where company_id=p_company_id and voce_id=v.id;
  for r in select * from jsonb_to_recordset(p_righe) as x(chiave text, descrizione text, quantita numeric) loop
    q := round((mappa->r.chiave->>'valore')::numeric,2) * case when v.is_detrazione then -1 else 1 end;
    if q is null or q::text in ('NaN','Infinity','-Infinity') or q is distinct from r.quantita
      or mappa->r.chiave->>'unita' is distinct from unita then
      raise exception 'Misura o unità diversa dalla pianta. Riapri il confronto.' using errcode='PT409';
    end if;
    if exists(select from public.computo_voci_misure where voce_id=v.id and company_id=p_company_id
      and planimetria_id=p_pianta_id and r.chiave=any(planimetria_chiavi)) then
      raise exception 'Misura già presente. Aggiorna la riga esistente.' using errcode='PT409';
    end if;
    posizione := posizione+1;
    insert into public.computo_voci_misure(company_id,voce_id,ordine,descrizione,quantita,
      planimetria_id,planimetria_versione,planimetria_chiavi)
      values(p_company_id,v.id,posizione,r.descrizione,q,p_pianta_id,p_versione,array[r.chiave]);
    if not found then raise exception 'Misura non inserita'; end if;
    delta := delta+q;
  end loop;
  q := round(coalesce(v.quantita,0)+delta,2);
  if q<0 and not coalesce(v.is_detrazione,false) then raise exception 'Quantità negativa non consentita'; end if;
  update public.computo_voci_estratte set quantita=q, importo_computo=round(q*v.prezzo_unitario_computo,2),
    is_modified=true where id=v.id and company_id=p_company_id;
  if not found then raise exception 'Voce non aggiornata'; end if;
  update public.computo_uploads set totale_calcolato=(select round(coalesce(sum(importo_computo),0),2)
    from public.computo_voci_estratte where computo_upload_id=p_upload_id and company_id=p_company_id)
    where id=p_upload_id and company_id=p_company_id;
  if not found then raise exception 'Totale non aggiornato'; end if;
  return n;
end;
$$;

-- Un UUID per tentativo logico. Se la risposta si perde, recuperiamo la
-- bozza senza ripetere la numerazione né riscrivere le righe già salvate.
create or replace function public.planimetria_crea_preventivo(
  p_company_id uuid, p_pianta_id uuid, p_versione integer, p_quote_id uuid,
  p_titolo text, p_contatto uuid, p_items jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  pianta public.planimetrie%rowtype;
  esito jsonb;
  numero text;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode='42501'; end if;
  select * into pianta from public.planimetrie where id=p_pianta_id and company_id=p_company_id
    and deleted_at is null for update;
  if not found then raise exception 'Pianta non disponibile.' using errcode='PT409'; end if;
  if exists(select from public.quotes where id=p_quote_id and company_id=p_company_id
      and created_by=auth.uid() and deleted_at is null and status::text in ('bozza','draft') and signed_at is null) then
    return jsonb_build_object('id',p_quote_id,'collegato',coalesce(pianta.quote_id=p_quote_id,false),'recuperato',true);
  end if;
  if pianta.versione_corrente is distinct from p_versione or pianta.contact_id is distinct from p_contatto then
    raise exception 'Versione o cliente cambiati. Riapri la pianta.' using errcode='PT409';
  end if;
  if coalesce(jsonb_array_length(p_items),0)=0 or exists(
    select from jsonb_array_elements(p_items) x where jsonb_typeof(x->'quantity') is distinct from 'number'
    or jsonb_typeof(x->'unit_price') is distinct from 'number' or (x->>'quantity')::numeric<=0
    or (x->>'unit_price')::numeric<=0) then raise exception 'Controlla quantità e prezzi.' using errcode='22023'; end if;
  numero := public.generate_quote_number(p_company_id);
  if nullif(btrim(numero),'') is null then raise exception 'Numerazione non disponibile.' using errcode='PT409'; end if;
  insert into public.quotes(id,company_id,quote_number,status,title,contact_id,created_by)
    values(p_quote_id,p_company_id,numero,'bozza',p_titolo,p_contatto,auth.uid());
  esito := public.save_quote_items_atomic(p_quote_id,p_company_id,p_items);
  if esito->>'ok' is distinct from 'true' or (esito->>'inserted')::integer is distinct from jsonb_array_length(p_items)
    then raise exception 'Salvataggio incompleto.' using errcode='PT409'; end if;
  if pianta.quote_id is null then
    update public.planimetrie set quote_id=p_quote_id where id=p_pianta_id and company_id=p_company_id and quote_id is null;
    if not found then raise exception 'Collegamento non riuscito.' using errcode='PT409'; end if;
  end if;
  return jsonb_build_object('id',p_quote_id,'collegato',pianta.quote_id is null,'recuperato',false);
end;
$$;
revoke all on function public.planimetria_inserisci_misure(uuid,uuid,uuid,uuid,integer,jsonb,jsonb),
  public.planimetria_crea_preventivo(uuid,uuid,integer,uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.planimetria_inserisci_misure(uuid,uuid,uuid,uuid,integer,jsonb,jsonb),
  public.planimetria_crea_preventivo(uuid,uuid,integer,uuid,text,uuid,jsonb) to authenticated;
