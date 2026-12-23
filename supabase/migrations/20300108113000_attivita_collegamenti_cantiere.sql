-- Un'attività si collega anche a mezzi, subappaltatori, richieste d'offerta, piani di sicurezza e documenti emessi.
-- Stessa funzione di 20291229185600: cambia solo l'elenco dei tipi. Le righe le filtrano le regole delle tabelle.
create or replace function public.attivita_collegamenti(p_company uuid,p_kind text,p_id uuid default null,p_search text default '')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare perm text; caption text; parent_col text; predicate text; result jsonb;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege; end if;
 -- Espressioni fisse. Solo i valori della ricerca vengono passati dal chiamante.
 select v.p,v.c,v.parent,v.cond into perm,caption,parent_col,predicate from (values
 ('quotes','can_view_preventivi',null,null,null),
 ('purchase_orders','can_view_orders',null,null,null),
 ('invoices','can_manage_payments',null,null,null),
 ('tickets','can_view_tickets',null,null,null),
 ('ddt_ricezione','can_view_orders',null,null,null),
 ('campo_rapportini','can_view_orders',null,null,null),
 ('suppliers','can_view_settings_suppliers','d.name',null,'d.is_active is not false'),
 ('fatture_ricevute','can_view_billing','d.numero_fattura',null,null),
 ('invoice_payments','can_manage_payments','concat_ws('' · '',d.payment_date,d.reference)','d.invoice_id',null),
 ('scadenze','can_view_scadenzario','concat_ws('' · '',d.due_date,d.description)',null,null),
 ('appointments','can_view_marketing_appointments','concat_ws('' · '',d.appointment_date,d.title)',null,null),
 ('surveys','can_view_sopralluoghi','concat_ws('' · '',d.code,d.address)',null,'d.deleted_at is null'),
 ('signature_requests','can_view_orders','concat_ws('' · '',d.created_at::date,d.status)','d.order_id','d.categoria=''verbale_consegna'''),
 ('ai_fish_calls','can_view_marketing_ai_agent','concat_ws('' · '',d.created_at::timestamp(0),d.direction)',null,null),
 ('whatsapp_messages','can_view_marketing_whatsapp','concat_ws('' · '',d.created_at::timestamp(0),d.direction)',null,null),
 ('mezzi','can_view_mezzi','concat_ws('' · '',d.nome,d.targa)',null,'d.deleted_at is null'),
 ('subappaltatori_sicurezza','can_view_subappaltatori','concat_ws('' · '',d.ragione_sociale,d.tipo_lavori)',null,null),
 ('supplier_rfqs','can_view_orders','concat_ws('' · '',d.rfq_number,d.titolo)',null,null),
 ('documenti_fiscali','can_view_billing','concat_ws('' · '',replace(d.tipo,''_'','' ''),d.numero,d.cliente_snapshot->>''ragione_sociale'')',null,'d.deleted_at is null'),
 ('pos_documents','can_view_sicurezza_cantiere','concat_ws('' · '',d.indirizzo_cantiere,d.created_at::date)',null,null)
 ) as v(k,p,c,parent,cond) where v.k=p_kind;
 if perm is null then raise invalid_parameter_value; end if;
 if public.e_amministratore_di(p_company) is not true then
   if public.has_permission_for_company(auth.uid(),perm,p_company) is not true then raise insufficient_privilege; end if;
   if p_kind='appointments' and public.has_permission_for_company(auth.uid(),'can_view_all_team_calendar',p_company) is not true then
     predicate:='d.assigned_to=auth.uid()';
   end if;
   if p_kind='whatsapp_messages' and (
     public.has_permission_for_company(auth.uid(),'only_assigned',p_company) or
     public.has_permission_for_company(auth.uid(),'only_my_warehouse',p_company) or
     (public.has_permission_for_company(auth.uid(),'can_view_marketing_contacts',p_company) or
      public.has_permission_for_company(auth.uid(),'can_view_marketing',p_company)) is not true
   ) then raise insufficient_privilege; end if;
 end if;
 if caption is null then return public.attivita_fonti(p_company,p_kind,p_id,p_search); end if;
 execute format('select coalesce(jsonb_agg(r),''[]''::jsonb) from (
   select d.id,left(coalesce(nullif((%1$s)::text,''''),d.id::text),120) as label,%2$s as parent
   from public.%3$I d where d.company_id=$1 and (%4$s) and ($2 is null or d.id=$2)
   and ($2 is not null or strpos(lower(coalesce((%1$s)::text,'''')), lower($3))>0)
   order by d.created_at desc,d.id limit 35) r',caption,coalesce(parent_col,'null::uuid'),p_kind,coalesce(predicate,'true'))
 into result using p_company,p_id,left(coalesce(p_search,''),90);
 return result;
end $$;
revoke all on function public.attivita_collegamenti(uuid,text,uuid,text) from public,anon;
grant execute on function public.attivita_collegamenti(uuid,text,uuid,text) to authenticated;
