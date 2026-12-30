-- Il collegamento storico viene calcolato solo se univoco in entrambe le direzioni.
-- Non attribuire a una riga di commessa una versione della pianta solo dalla testata.
create or replace function public.planimetria_traccia_commessa(p_commessa uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with righe as (
 select i.id,i.name,i.quantity,i.unita_misura,i.unit_price,i.purchase_price,i.computo_voce_id,i.position,i.planimetria_documento_id,i.origini,
        o.company_id,o.quote_id
 from public.orders o join public.order_items i on i.order_id=o.id
 where o.id=p_commessa and o.company_id=public.get_my_company_id()
), candidate as (
 select r.id,q.id as voce,q.name,q.quantity,q.unit_of_measure,q.computo_voce_id,
    count(*) over(partition by r.id) nr,count(*) over(partition by q.id) nq
 from righe r join public.quote_items q on q.company_id=r.company_id and q.quote_id=r.quote_id
 join public.quotes h on h.id=q.quote_id and h.company_id=q.company_id and h.deleted_at is null
 where (r.computo_voce_id is not null and r.computo_voce_id=q.computo_voce_id)
    or (r.computo_voce_id is null and q.name=r.name and q.quantity=r.quantity
      and q.unit_price=r.unit_price and q.prezzo_acquisto=r.purchase_price
      and (q.unit_of_measure=r.unita_misura or (q.unit_of_measure='corpo' and r.unita_misura='a corpo')))
), dettagli as (
 select r.position,r.id,jsonb_build_object(
   'id',r.id,'nome',r.name,'quantita',r.quantity,'unita',r.unita_misura,
   'tavola',(select jsonb_build_object('id',t.id,'nome',t.file_name,'revisione',t.revisione)
     from public.order_attachments t where t.order_id=p_commessa and t.id=r.planimetria_documento_id),
   'conteggi',(select coalesce(jsonb_agg(jsonb_build_object('id',x->>'conteggio_id','versione',x->>'conteggio_versione',
      'simbolo',x->>'simbolo','quantita',x->>'quantita_simbolo','locale',x->>'locale','pagina',x->>'pagina','ruolo',x->>'ruolo')),'[]')
     from jsonb_array_elements(case when jsonb_typeof(r.origini)='array' then r.origini else '[]'::jsonb end) x
     where x->>'tipo'='planimetria' and x->>'conteggio_id'<>''),
   'cronologia',(select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'data',w.created_at,
      'tipo',w.movement_type,'quantita',w.quantity,'rientro',w.rientro_commessa) order by w.created_at,w.id),'[]')
     from public.warehouse_movements w where w.order_item_id=r.id and w.company_id=r.company_id and w.order_id=p_commessa),
   'rigaPreventivo',c.voce,'preventivo',case when c.voce is not null then r.quote_id end,
   'computo',coalesce(r.computo_voce_id,c.computo_voce_id),
   'metodo',case when c.voce is null then 'da_verificare' when r.computo_voce_id is not null then 'computo' else 'confronto' end,
   'origine',coalesce((select jsonb_build_object('pianta',a.planimetria_id,'versione',a.versione,'variante',a.variante,
         'chiave',a.chiave,'gruppo',a.gruppo,'originale',a.riga_iniziale=c.voce)
      from public.planimetria_origini_offerta a where a.quote_id=r.quote_id and a.company_id=r.company_id
       and a.nome=c.name and a.quantita=c.quantity and a.unita=c.unit_of_measure
       and (a.riga_iniziale=c.voce or (
          (select count(*) from public.quote_items v where v.company_id=a.company_id and v.quote_id=a.quote_id
            and v.name=a.nome and v.quantity=a.quantita and v.unit_of_measure=a.unita)=1
          and (select count(*) from public.planimetria_origini_offerta b
          where b.quote_id=a.quote_id and b.nome=a.nome and b.quantita=a.quantita and b.unita=a.unita)=1))
       order by (a.riga_iniziale=c.voce) desc limit 1),null),
   'misure',(select coalesce(jsonb_agg(distinct jsonb_build_object('pianta',m.planimetria_id,'versione',m.planimetria_versione,'chiavi',m.planimetria_chiavi)),'[]')
     from public.computo_voci_misure m join public.planimetrie p on p.id=m.planimetria_id and p.company_id=m.company_id and p.deleted_at is null
     where m.company_id=r.company_id and m.voce_id=coalesce(r.computo_voce_id,c.computo_voce_id)),
   'acquisti',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'numero',a.oda_number,'stato',a.status,
      'quantita',i.quantity,'ricevuta',i.quantity_received,'unita',i.unit_of_measure) order by a.id,i.id),'[]')
     from public.purchase_order_items i join public.purchase_orders a on a.id=i.purchase_order_id and a.company_id=i.company_id
     where i.order_item_id=r.id and a.company_id=r.company_id and a.order_id=p_commessa),
   'movimenti',(select count(*) from public.warehouse_movements w where w.order_item_id=r.id and w.company_id=r.company_id and w.order_id=p_commessa)
 ) as dato from righe r left join candidate c on c.id=r.id and c.nr=1 and c.nq=1
)
select coalesce(jsonb_agg(dato order by position,id),'[]') from dettagli
$$;
revoke all on function public.planimetria_traccia_commessa(uuid) from public,anon;
grant execute on function public.planimetria_traccia_commessa(uuid) to authenticated;
