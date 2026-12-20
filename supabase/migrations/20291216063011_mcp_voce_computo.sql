-- Operazione singola per l'editor di commessa. NULL come versione produce solo l'anteprima.
create or replace function public.mcp_voce_computo(
 p_company uuid, p_commessa uuid, p_computo uuid, p_voce uuid,
 p_descrizione text, p_unita text, p_quantita numeric, p_prezzo numeric,
 p_motivo text, p_versione text, p_richiesta uuid
) returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout='3s'
as $$
declare
 c public.computo_uploads;
 v public.computo_voci_estratte;
 versione text;
 prima jsonb;
 piano jsonb;
 nota text;
 posizione integer;
 esito uuid;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is not true
    or public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_order_amounts',p_company) is not true
 then raise exception 'Accesso negato' using errcode='42501'; end if;
 perform public.assert_company_access(p_company);
 select * into c from public.computo_uploads where id=p_computo and company_id=p_company and order_id=p_commessa for update;
 if not found or public.puo_modificare_computo(p_computo) is not true
   or c.stato is distinct from 'bozza' or c.ripartizione_origine_id is not null or c.ripartito is true
   or c.extraction_status not in ('review','completed') or c.extraction_status is null
 then raise exception 'Bozza non modificabile' using errcode='42501'; end if;
 if nullif(btrim(p_descrizione),'') is null or length(p_descrizione)>500
   or nullif(btrim(p_unita),'') is null or length(p_unita)>24
   or nullif(btrim(p_motivo),'') is null or length(p_motivo)>500
   or p_quantita is null or p_quantita not between 0 and 9999999999.9999 or round(p_quantita,4)<>p_quantita
   or p_prezzo is null or p_prezzo not between 0 and 99999999.9999 or round(p_prezzo,4)<>p_prezzo
   or round(p_prezzo*p_quantita,2)>=1000000000000
 then raise exception 'Dati non validi' using errcode='22023'; end if;
 if p_voce is not null then
   select * into v from public.computo_voci_estratte
    where id=p_voce and company_id=p_company and computo_upload_id=c.id for update;
   if not found or v.is_detrazione or v.a_corpo or v.is_sicurezza or v.is_included is not true
   then raise exception 'Voce non modificabile' using errcode='42501'; end if;
   if row(v.descrizione_breve,v.unita_misura,v.quantita,v.prezzo_unitario_computo)
      is not distinct from row(btrim(p_descrizione),btrim(p_unita),p_quantita,p_prezzo)
   then raise exception 'Voce invariata' using errcode='22023'; end if;
   prima:=jsonb_build_object('descrizione',v.descrizione_breve,'unita',v.unita_misura,'quantita',v.quantita,'prezzo',v.prezzo_unitario_computo,'importo',v.importo_computo);
   posizione:=v.ordine;
 else
   select greatest(0,max(ordine))+1 into posizione from public.computo_voci_estratte where company_id=p_company and computo_upload_id=c.id;
 end if;
 piano:=jsonb_build_object('commessa_id',p_commessa,'computo_id',c.id,'titolo',c.titolo,'voce_id',p_voce,'ordine',posizione,
   'prima',prima,'motivo',btrim(p_motivo),'dopo',jsonb_build_object('descrizione',btrim(p_descrizione),'unita',btrim(p_unita),
   'quantita',p_quantita,'prezzo',p_prezzo,'importo',round(p_quantita*p_prezzo,2)));
 versione:=md5(jsonb_build_array(auth.uid(),p_company,c.updated_at,v,piano)::text);
 if p_versione is null then return piano||jsonb_build_object('versione',versione); end if;
 if versione<>p_versione or p_richiesta is null then raise exception 'Ripetere anteprima' using errcode='PT409'; end if;
 nota:='Revisione manuale MCP. '||btrim(p_motivo)||' '||coalesce('Valori precedenti '||prima::text||'. Misure originali conservate.','Voce aggiunta a mano.');
 if p_voce is null then
   insert into public.computo_voci_estratte(id,company_id,computo_upload_id,ordine,numero_ordine,descrizione_breve,unita_misura,
     quantita,prezzo_unitario_computo,importo_computo,is_modified,is_included,confidence,warnings)
   values(p_richiesta,p_company,c.id,posizione,posizione::text,btrim(p_descrizione),btrim(p_unita),p_quantita,p_prezzo,round(p_quantita*p_prezzo,2),true,true,1,array[nota])
   returning id into strict esito;
 else
   update public.computo_voci_estratte set descrizione_breve=btrim(p_descrizione),unita_misura=btrim(p_unita),
     quantita=p_quantita,prezzo_unitario_computo=p_prezzo,importo_computo=round(p_quantita*p_prezzo,2),
     is_modified=true,warnings=array_append(warnings,nota)
   where company_id=p_company and computo_upload_id=c.id and id=v.id returning id into strict esito;
 end if;
 update public.computo_uploads set updated_at=clock_timestamp() where company_id=p_company and id=c.id;
 if not found then raise exception 'Bozza non modificabile' using errcode='42501'; end if;
 return piano||jsonb_build_object('voce_id',esito,'salvata',true);
end $$;
revoke all on function public.mcp_voce_computo(uuid,uuid,uuid,uuid,text,text,numeric,numeric,text,text,uuid) from public,anon;
grant execute on function public.mcp_voce_computo(uuid,uuid,uuid,uuid,text,text,numeric,numeric,text,text,uuid) to authenticated;
