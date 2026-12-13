-- Origine dell'ultimo costo confermato. Nessuna modifica alle giacenze o ai documenti.
set local lock_timeout = '3s';
alter table public.article_families add column if not exists acquisto_origine jsonb;

-- Le quote sono private. Si espone esclusivamente l'idoneità del materiale,
-- senza misure o prezzi. Il lettore delle quote verifica anche l'accesso al deposito.
create or replace function private.listino_materiale_standard(
  p_company uuid, p_fattura uuid, p_riga text, p_quota uuid
) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_user_company_id(auth.uid())
     or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
     or public.has_permission_for_company(auth.uid(),'can_edit_settings_pricing',p_company) is not true
     or public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is not true then
    return false;
  end if;
  return exists(
    select 1 from public.fattura_ricezione_autonoma_quote q
    join public.warehouse_oda_scan_receipts_v3 s on s.id=q.ricezione_id and s.company_id=q.company_id
    join public.purchase_order_items p on p.id=s.purchase_order_item_id and p.company_id=s.company_id
      and p.purchase_order_id=s.purchase_order_id
    left join public.order_items i on i.id=p.order_item_id
    where q.company_id=p_company and q.fattura_id=p_fattura and q.fattura_riga=p_riga and q.id=p_quota
      and public.warehouse_location_allowed_v3(p_company,s.warehouse_id)
      and p.misura_tipo is null and p.misure_testo is null and p.misure is null
      and (p.order_item_id is null or (i.id is not null and exists (
        select 1 from public.orders o where o.id=i.order_id and o.company_id=p_company)))
      and i.gruppo_id is null and i.misure_da_ordinare is null and i.misure_preventivo is null
      and i.misura_tipo is null and coalesce(i.categoria,'') !~* 'servizi|attrezzatur|manodopera|noleggi'
  );
end $$;
revoke all on function private.listino_materiale_standard(uuid,uuid,text,uuid) from public,anon;
grant execute on function private.listino_materiale_standard(uuid,uuid,text,uuid) to authenticated;

-- Anteprima senza scritture. Per applicare, l'ufficio restituisce l'impronta appena vista.
-- I dati economici sono riletti con RLS. Nessun prezzo viene accettato dal client.
create or replace function public.listino_da_ricezione(
  p_company uuid, p_tipo text, p_documento uuid, p_fonte uuid,
  p_riga text default null, p_dopo uuid default null, p_impronta text default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  fornitore uuid; nome_fornitore text; prodotto text; codice_f text; um text; prezzo numeric;
  giorno date; speciale boolean; pagina jsonb; esito jsonb; fonte jsonb; firma text;
  famiglia public.article_families%rowtype; corrispondenze uuid[]; azione text;
  prezzo_fattura numeric; prezzi int; quantita_valorizzata numeric; quantita_riga numeric;
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_user_company_id(auth.uid())
     or public.has_permission_for_company(auth.uid(),'can_edit_settings_pricing',p_company) is not true
     or public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is not true then
    raise exception 'Servono i permessi Listino e Costi' using errcode='42501';
  end if;
  if p_impronta is not null then
    perform pg_advisory_xact_lock(hashtextextended('listino-ricezione:'||p_company::text,0));
  end if;
  if p_tipo='ddt' then
    select d.supplier_id, d.data_ricezione::date, btrim(r.descrizione), nullif(btrim(r.codice_articolo),''),
           lower(nullif(btrim(r.unita_misura),'')), r.prezzo_unitario, r.quantita,
           (i.gruppo_id is not null or i.misure_da_ordinare is not null or i.misure_preventivo is not null
            or i.misura_tipo is not null or i.categoria ~* 'servizi|attrezzatur|manodopera|noleggi'
            or pi.misura_tipo is not null or pi.misure_testo is not null or pi.misure is not null
            or (coalesce(c.purchase_order_item_id,r.purchase_order_item_id) is not null and pi.id is null)
            or (coalesce(c.order_item_id,r.order_item_id) is not null and i.id is null))
      into fornitore,giorno,prodotto,codice_f,um,prezzo,quantita_riga,speciale
    from public.ddt_consegne c
    join public.ddt_ricezione d on d.id=c.ddt_id and d.company_id=c.company_id
    join public.ddt_righe r on r.id=c.riga_id and r.company_id=c.company_id and r.ddt_ricezione_id=d.id
    left join public.order_items i on i.id=coalesce(c.order_item_id,r.order_item_id)
    left join public.purchase_order_items pi on pi.id=coalesce(c.purchase_order_item_id,r.purchase_order_item_id) and pi.company_id=c.company_id
    where c.company_id=p_company and c.id=p_fonte and d.id=p_documento and c.tipo='ingresso'
      and public.ddt_unita(r.unita_misura)=public.ddt_unita(c.unita_misura)
      and c.quantita>coalesce((select sum(z.quantita) from public.ddt_consegne z
        where z.company_id=p_company and z.consegna_origine_id=c.id and z.tipo='reso'),0);
    select count(distinct v.prezzo_unitario), min(v.prezzo_unitario),sum(v.quantita)
      into prezzi,prezzo_fattura,quantita_valorizzata
    from public.ddt_valorizzazioni v join public.ddt_consegne c on c.riga_id=v.riga_id and c.company_id=v.company_id
    where c.id=p_fonte and v.ddt_id=p_documento and v.company_id=p_company;
    if prezzi>1 or (prezzi=1 and quantita_valorizzata is distinct from quantita_riga) then
      raise exception 'Prezzi discordanti o fatturazione parziale. Verifica le righe prima di aggiornare il listino.';
    end if;
    prezzo:=coalesce(prezzo_fattura,prezzo);
  elsif p_tipo='fattura' then
    select f.fornitore_id,f.data_fattura::date into fornitore,giorno
      from public.fatture_ricevute f where f.company_id=p_company and f.id=p_documento;
    if not found then raise exception 'Fattura non disponibile'; end if;
    -- Riusa la lettura autorizzata che verifica movimento fisico, fornitore e rettifiche.
    pagina:=public.fattura_ricezioni_autonome_candidati(p_documento,p_riga,p_dopo);
    select btrim(c->>'description'), nullif(btrim(c->>'sku'),''),lower(nullif(btrim(c->>'unit_of_measure'),'')),
           (q->>'prezzo_unitario')::numeric
    into prodotto,codice_f,um,prezzo
    from jsonb_array_elements(pagina->'candidati') c
    cross join lateral jsonb_array_elements(c->'quote') q
    where q->>'quota_id'=p_fonte::text and (q->>'residuo')::numeric>0
      and c->>'compatibile'='true' and c->>'unita_da_verificare'='false'
      and pagina->>'documento_compatibile'='true';
    if found then
      speciale:=not private.listino_materiale_standard(p_company,p_documento,p_riga,p_fonte);
    end if;
    prezzo_fattura:=prezzo;
  else raise exception 'Origine non prevista'; end if;

  select s.name into nome_fornitore from public.suppliers s where s.company_id=p_company and s.id=fornitore;
  if not found or nullif(prodotto,'') is null or um is null or giorno is null then
    raise exception 'Verifica ricezione, fornitore, descrizione e unità prima di aggiornare il listino.';
  end if;
  if speciale or prodotto ~* '(su misura|serrament|infiss|finestr|portafinestr|persian|avvolgibil|zanzarier|portoncino|vetrat|noleggi|manodopera|trasporto|smaltimento|posa in opera|servizio|attrezzatura)'
      or um in ('h','ora','ore','a corpo','a_corpo') then
    raise exception 'Questa voce richiede una verifica specifica. Usa il configuratore per i beni su misura.';
  end if;
  if prezzo is not null and (prezzo<=0 or prezzo>=1000000000 or round(prezzo,4)=0) then
    raise exception 'Costo unitario non utilizzabile';
  end if;
  prezzo:=round(prezzo,4);
  select array_agg(a.id) into corrispondenze from public.article_families a
    where a.company_id=p_company and a.deleted_at is null and
      (lower(btrim(a.nome))=lower(prodotto) or (codice_f is not null and lower(btrim(a.codice))=lower(codice_f)));
  if cardinality(corrispondenze)>1 then raise exception 'Più prodotti compatibili. Verifica il listino.'; end if;
  if corrispondenze is not null then
    if p_impronta is not null then
      perform 1 from public.article_families where company_id=p_company and id=corrispondenze[1] for update;
    end if;
    select * into strict famiglia from public.article_families where company_id=p_company and id=corrispondenze[1] and deleted_at is null;
    if famiglia.attivo is not true or famiglia.supplier_id is distinct from fornitore
       or public.ddt_unita(famiglia.unit_of_measure) is distinct from public.ddt_unita(um)
       or lower(btrim(famiglia.nome)) is distinct from lower(prodotto)
       or lower(nullif(btrim(famiglia.codice),'')) is distinct from lower(codice_f)
       or famiglia.vertical not in ('edile','generico') or famiglia.modalita_prezzo_base<>'pz'
       or famiglia.prezzo_base_mode<>'vendita' or famiglia.sconto_fornitore_1<>0 or famiglia.sconto_fornitore_2<>0
       or exists(select 1 from public.article_family_axes ax where ax.company_id=p_company and ax.family_id=famiglia.id) then
      raise exception 'Prodotto già presente con dati diversi, varianti o sconti. Verifica la scheda.';
    end if;
    if prezzo is null or famiglia.prezzo_base_acquisto=prezzo then
      return jsonb_build_object('azione','presente','id',famiglia.id,'nome',prodotto);
    end if;
    if prezzo_fattura is null and famiglia.prezzo_base_acquisto>0 then
      raise exception 'Conservato il costo già presente. Per sostituirlo serve la fattura riconciliata.';
    end if;
    if (famiglia.acquisto_origine->>'data')::date>giorno then raise exception 'Esiste già un acquisto più recente'; end if;
    azione:='aggiorna';
  else azione:='crea'; end if;
  fonte:=jsonb_build_object('tipo',p_tipo,'data',giorno,'fatturato',prezzo_fattura is not null,
    'riferimento',md5(jsonb_build_array(p_company,p_tipo,p_documento,p_fonte,p_riga)::text));
  esito:=jsonb_build_object('azione',azione,'id',famiglia.id,'nome',prodotto,'codice',codice_f,'unita',um,
    'fornitore',nome_fornitore,'supplier_id',fornitore,'prezzo',prezzo,'precedente',famiglia.prezzo_base_acquisto,
    'origine',fonte,'versione',famiglia.updated_at);
  firma:=md5(esito::text);
  if p_impronta is null then return esito||jsonb_build_object('impronta',firma); end if;
  if p_impronta<>firma then raise exception 'Dati cambiati. Riapri la proposta.' using errcode='PT409'; end if;
  if azione='crea' then
    insert into public.article_families(company_id,nome,codice,unit_of_measure,supplier_id,vertical,
      modalita_prezzo_base,prezzo_base_acquisto,mostra_preventivo,attivo,acquisto_origine)
    values(p_company,prodotto,codice_f,um,fornitore,'edile','pz',prezzo,false,true,fonte)
    returning id into famiglia.id;
  else
    update public.article_families set prezzo_base_acquisto=prezzo,acquisto_origine=fonte,updated_at=now()
      where id=famiglia.id and company_id=p_company;
    if not found then raise exception 'Aggiornamento non autorizzato'; end if;
  end if;
  return jsonb_build_object('azione','salvato','id',famiglia.id,'nome',prodotto);
end $$;
revoke all on function public.listino_da_ricezione(uuid,text,uuid,uuid,text,uuid,text) from public,anon;
grant execute on function public.listino_da_ricezione(uuid,text,uuid,uuid,text,uuid,text) to authenticated;
