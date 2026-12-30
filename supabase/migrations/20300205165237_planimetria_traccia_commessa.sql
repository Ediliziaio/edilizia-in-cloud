set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- I salvataggi del preventivo possono rigenerare gli id di riga.
-- Conserviamo separatamente le misure di origine, senza prezzi o costi.
create table if not exists public.planimetria_origini_offerta (
  company_id uuid not null,
  planimetria_id uuid not null references public.planimetrie(id) on delete cascade,
  versione integer not null check (versione>0),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  riga_iniziale uuid not null,
  variante text check (length(variante)<=120),
  chiave text not null check (length(chiave) between 1 and 1024),
  gruppo text check (length(gruppo)<=1024),
  nome text not null,
  quantita numeric not null check(quantita>0),
  unita text not null,
  primary key(quote_id,riga_iniziale)
);
create index if not exists planimetria_origini_versione on public.planimetria_origini_offerta(planimetria_id,versione);
alter table public.planimetria_origini_offerta enable row level security;
revoke all on public.planimetria_origini_offerta from public,anon,authenticated;
grant select,insert on public.planimetria_origini_offerta to authenticated;
drop policy if exists origine_visibile on public.planimetria_origini_offerta;
create policy origine_visibile on public.planimetria_origini_offerta for select to authenticated using (
 company_id=(select public.get_my_company_id())
 and exists(select from public.planimetrie p where p.id=planimetria_id and p.company_id=planimetria_origini_offerta.company_id and p.deleted_at is null)
 and exists(select from public.quotes q where q.id=quote_id and q.company_id=planimetria_origini_offerta.company_id and q.deleted_at is null)
);
drop policy if exists origine_scrivibile on public.planimetria_origini_offerta;
create policy origine_scrivibile on public.planimetria_origini_offerta for insert to authenticated with check (
 company_id=(select public.get_my_company_id())
 and exists(select from public.planimetrie p where p.id=planimetria_id and p.company_id=planimetria_origini_offerta.company_id
  and p.versione_corrente=versione and p.deleted_at is null and not public.utente_sola_lettura(p.company_id)
  and public.commercial_ancestor_access(p.company_id,to_jsonb(p),'edit'))
 and exists(select from public.quotes q join public.quote_items i on i.quote_id=q.id and i.company_id=q.company_id
   where q.id=planimetria_origini_offerta.quote_id and q.company_id=planimetria_origini_offerta.company_id
   and q.created_by=(select auth.uid()) and q.deleted_at is null and q.signed_at is null and q.status::text in ('bozza','draft')
   and i.id=riga_iniziale and i.name=nome and i.quantity=quantita and i.unit_of_measure=unita)
);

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
  if exists(select from jsonb_array_elements(p_items) x where x ? 'origine_pianta') then
    insert into public.planimetria_origini_offerta
      (company_id,planimetria_id,versione,quote_id,riga_iniziale,variante,chiave,gruppo,nome,quantita,unita)
    select p_company_id,p_pianta_id,p_versione,p_quote_id,i.id,
      x.v#>>'{origine_pianta,variante}',x.v#>>'{origine_pianta,chiave}',x.v#>>'{origine_pianta,gruppo}',i.name,i.quantity,i.unit_of_measure
    from jsonb_array_elements(p_items) with ordinality x(v,n)
    join public.quote_items i on i.company_id=p_company_id and i.quote_id=p_quote_id and i.sort_order=x.n-1
      and i.name=x.v->>'name' and i.quantity=(x.v->>'quantity')::numeric and i.unit_of_measure=x.v->>'unit_of_measure';
    if (select count(*) from public.planimetria_origini_offerta where quote_id=p_quote_id)<>jsonb_array_length(p_items)
      then raise exception 'Origini incomplete.' using errcode='PT409'; end if;
  end if;
  if pianta.quote_id is null then
    update public.planimetrie set quote_id=p_quote_id where id=p_pianta_id and company_id=p_company_id and quote_id is null;
    if not found then raise exception 'Collegamento non riuscito.' using errcode='PT409'; end if;
  end if;
  return jsonb_build_object('id',p_quote_id,'collegato',pianta.quote_id is null,'recuperato',false);
end;
$$;

-- Il collegamento storico viene calcolato solo se univoco in entrambe le direzioni.
-- Non attribuire a una riga di commessa una versione della pianta solo dalla testata.
create or replace function public.planimetria_traccia_commessa(p_commessa uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with righe as (
 select i.id,i.name,i.quantity,i.unita_misura,i.unit_price,i.purchase_price,i.computo_voce_id,i.position,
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
   'rigaPreventivo',c.voce,'preventivo',case when c.voce is not null then r.quote_id end,
   'computo',coalesce(r.computo_voce_id,c.computo_voce_id),
   'metodo',case when c.voce is null then 'da_verificare' when r.computo_voce_id is not null then 'computo' else 'confronto' end,
   'origine',coalesce((select jsonb_build_object('pianta',a.planimetria_id,'versione',a.versione,'variante',a.variante,
         'chiave',a.chiave,'gruppo',a.gruppo,'originale',a.riga_iniziale=c.voce)
      from public.planimetria_origini_offerta a where a.quote_id=r.quote_id and a.company_id=r.company_id
       and a.nome=c.name and a.quantita=c.quantity and a.unita=c.unit_of_measure
       and (a.riga_iniziale=c.voce or (select count(*) from public.planimetria_origini_offerta b
          where b.quote_id=a.quote_id and b.nome=a.nome and b.quantita=a.quantita and b.unita=a.unita)=1)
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
