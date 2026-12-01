-- Proposta locale: righe di note di credito compatibili con una quota, lette
-- soltanto nell'azienda e nel deposito autorizzati, 25 risultati per pagina.
create or replace function public.fattura_ricezione_note_candidati(p_quota uuid,p_dopo_nota uuid default null,p_dopo_posizione integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q public.fattura_ricezione_autonoma_quote%rowtype; f public.fatture_ricevute%rowtype;
 rec public.warehouse_oda_scan_receipts_v3%rowtype; pi public.purchase_order_items%rowtype;
 r record; lista jsonb:='[]'::jsonb; n integer:=0; ultima uuid; ultima_posizione integer; altra boolean:=false;
begin
 if (p_dopo_nota is null)<>(p_dopo_posizione is null) or (p_dopo_posizione is not null and p_dopo_posizione<=0) then
  raise exception 'Cursore non valido.' using errcode='22023'; end if;
 select * into q from public.fattura_ricezione_autonoma_quote where id=p_quota;
 if not found or auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(q.company_id)
  or not coalesce(public.user_can_access_company(q.company_id),false)
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_manage_purchasing',q.company_id) or public.e_super_admin_dentro(q.company_id),false) then
  raise exception 'Non puoi consultare queste note.' using errcode='42501'; end if;
 select * into rec from public.warehouse_oda_scan_receipts_v3 where id=q.ricezione_id and company_id=q.company_id;
 if not found then raise exception 'Ricezione non disponibile.' using errcode='42501'; end if;
 perform public.warehouse_access_v2(q.company_id,'can_edit_warehouse');
 perform public.warehouse_location_access_v3(q.company_id,rec.warehouse_id);
 select * into f from public.fatture_ricevute where id=q.fattura_id and company_id=q.company_id;
 select * into pi from public.purchase_order_items where id=rec.purchase_order_item_id and company_id=q.company_id and purchase_order_id=rec.purchase_order_id;
 if f.id is null or f.fornitore_id is null or pi.id is null then raise exception 'Dati della quota non disponibili.' using errcode='42501'; end if;
 for r in
  with voci as (
   select nota.id nota_id,nota.numero_fattura,nota.data_fattura,t.i::integer posizione,coalesce(t.z->>'numero_linea',t.i::text) riga,
     t.z->>'descrizione' descrizione,t.z->>'codice_articolo' codice,
     abs(public.fattura_numero(t.z->>'quantita')) quantita,abs(public.fattura_numero(t.z->>'imponibile')) imponibile,
     public.fattura_unita(coalesce(t.z->>'unita_misura',t.z->>'unita',t.z->>'um')) unita,
     count(*) over(partition by nota.id,coalesce(t.z->>'numero_linea',t.i::text)) volte
   from public.fatture_ricevute nota
   cross join lateral jsonb_array_elements(case when jsonb_typeof(nota.righe)='array' then nota.righe else '[]'::jsonb end) with ordinality t(z,i)
   where nota.company_id=q.company_id and nota.fornitore_id=f.fornitore_id and public.e_nota_credito_ricevuta(nota.tipo_documento)
    and coalesce(nota.stato not in ('rifiutata','scartata','annullata','eliminata'),true)
    and not exists(select 1 from public.fattura_ddt x where x.company_id=q.company_id and x.fattura_ricevuta_id=nota.id)
    and not exists(select 1 from public.fattura_ddt_quantita x where x.company_id=q.company_id and x.fattura_id=nota.id)
    and not exists(select 1 from public.ddt_valorizzazioni x where x.company_id=q.company_id and x.fattura_id=nota.id)
  ), disponibili as (
   select v.*,v.quantita-coalesce((select sum(z.quantita) from public.fattura_ricezione_autonoma_rettifiche z where z.company_id=q.company_id and z.nota_credito_id=v.nota_id and z.nota_credito_riga=v.riga),0) residuo
   from voci v where v.volte=1 and v.quantita>0 and v.imponibile is not null
    and abs(v.imponibile/nullif(v.quantita,0)-q.prezzo_unitario)<=0.0001 and v.unita<>'' and v.unita=public.fattura_unita(pi.unit_of_measure)
  )
  select nota_id,numero_fattura,data_fattura,posizione,riga,descrizione,codice,unita,residuo
  from disponibili where residuo>0 and (p_dopo_nota is null or (nota_id,posizione)>(p_dopo_nota,p_dopo_posizione))
  order by nota_id,posizione limit 26
 loop
  if n=25 then altra:=true;exit; end if;
  lista:=lista||jsonb_build_array(to_jsonb(r)); n:=n+1; ultima:=r.nota_id; ultima_posizione:=r.posizione;
 end loop;
 return jsonb_build_object('candidati',lista,'altra_pagina',altra,'dopo_nota',ultima,'dopo_posizione',ultima_posizione);
end $$;
revoke all on function public.fattura_ricezione_note_candidati(uuid,uuid,integer) from public,anon;
grant execute on function public.fattura_ricezione_note_candidati(uuid,uuid,integer) to authenticated;
