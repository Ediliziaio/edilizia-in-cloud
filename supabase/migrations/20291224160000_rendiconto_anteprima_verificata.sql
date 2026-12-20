-- Da applicare prima del frontend. Nessuna riscrittura dei SAL esistenti.
-- L'invoker mantiene i GRANT di colonna e la visibilità dell'operatore.
create or replace function public.appalto_sal_anteprima(
  p_committente_id uuid, p_order_id uuid, p_dal date, p_al date, p_sal_id uuid default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with ordini as materialized (
    select o.id, o.company_id, o.appalto_contratto_id
    from public.orders o
    where o.customer_id = p_committente_id and o.deleted_at is null
      and (p_order_id is null or o.id = p_order_id)
      and public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', o.company_id)
      and public.puo_modificare_commessa(o.id)
  ), righe as materialized (
    select r.id, r.order_id, r.data, r.stato, r.importo, r.categoria,
      r.prezzo_unitario, r.prezzo_a_mano, r.quantita, r.maggiorazione_pct,
      r.descrizione, r.unita_misura, r.rendiconto_giornaliero_id, o.appalto_contratto_id
    from public.appalto_rendiconto_righe r join ordini o on o.id=r.order_id and o.company_id=r.company_id
    where ((p_sal_id is null and r.sal_id is null and r.stato in ('confermata','bozza'))
       or (p_sal_id is not null and r.sal_id=p_sal_id and r.stato='in_sal'))
      and (p_dal is null or r.data >= p_dal) and (p_al is null or r.data <= p_al)
  ), valide as materialized (select * from righe where stato <> 'bozza')
  select jsonb_build_object(
    'prima', min(data), 'ultima', max(data), 'confermate', count(*),
    'commesse', count(distinct order_id), 'importo', coalesce(sum(importo),0),
    'bozze', (select count(*) from righe where stato='bozza'),
    'senzaPrezzo', count(*) filter (where prezzo_unitario is null or (prezzo_unitario=0 and prezzo_a_mano is not true)),
    'categorie', coalesce((select jsonb_agg(to_jsonb(c) order by c.categoria)
      from (select coalesce(categoria,'voce') categoria, sum(importo) importo from valide group by 1) c),'[]'::jsonb),
    -- La transizione confermata -> in_sal cambia stato e updated_at, non i valori della lavorazione.
    'versione', case when p_dal is not null and p_al is not null then
      encode(sha256(convert_to(jsonb_build_array(p_committente_id,p_order_id,p_dal,p_al,
        jsonb_agg(to_jsonb(v) - 'stato' order by id))::text,'UTF8')),'hex') end
  ) from valide v
$$;

create or replace function public.appalto_sal_crea_verificato(
  p_committente_id uuid, p_dal date, p_al date, p_order_id uuid, p_note text, p_versione text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  prima jsonb;
  dopo jsonb;
  documento uuid;
begin
  if auth.uid() is null or p_versione is null or p_dal is null or p_al is null or p_al < p_dal then
    raise exception 'Anteprima non valida';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_committente_id::text,0));
  prima := public.appalto_sal_anteprima(p_committente_id,p_order_id,p_dal,p_al);
  if prima->>'versione' is distinct from p_versione or (prima->>'confermate')::int=0 then
    raise exception 'Le lavorazioni sono cambiate. Rivedi l’anteprima.' using errcode='P2001';
  end if;
  if (prima->>'senzaPrezzo')::int>0 then
    raise exception 'Completa i prezzi prima di comporre.' using errcode='P2002';
  end if;
  -- Conserva i controlli commerciali e la numerazione della RPC esistente.
  documento := public.appalto_sal_crea(p_committente_id,p_dal,p_al,p_order_id,p_note);
  -- Le righe assegnate sono bloccate dall'UPDATE fino al commit. Ogni differenza
  -- comporta il rollback anche della testata, senza lasciare un SAL parziale.
  dopo := public.appalto_sal_anteprima(p_committente_id,p_order_id,p_dal,p_al,documento);
  if dopo->>'versione' is distinct from p_versione or not exists (
    select 1 from public.appalto_sal s where s.id=documento
      and s.righe_contate=(prima->>'confermate')::int and s.totale=(prima->>'importo')::numeric
  ) then
    raise exception 'Le lavorazioni sono cambiate. Rivedi l’anteprima.' using errcode='P2001';
  end if;
  return documento;
end $$;

-- Protegge anche gli inserimenti da client precedenti. Non blocca lo sgancio
-- né gli aggiornamenti di righe storiche che restano nello stesso SAL.
create or replace function private.rendiconto_verifica_assegnazione()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.sal_id is not null then
    if old.sal_id=new.sal_id then return new; end if;
    raise exception 'Riga già assegnata a un altro rendiconto';
  end if;
  if new.prezzo_unitario is null or (new.prezzo_unitario=0 and new.prezzo_a_mano is not true) then
    raise exception 'Completa i prezzi prima di comporre.' using errcode='P2002';
  end if;
  return new;
end $$;
revoke all on function private.rendiconto_verifica_assegnazione() from public,anon,authenticated;
drop trigger if exists rendiconto_verifica_assegnazione on public.appalto_rendiconto_righe;
create trigger rendiconto_verifica_assegnazione after insert or update of sal_id on public.appalto_rendiconto_righe
for each row when (new.sal_id is not null) execute function private.rendiconto_verifica_assegnazione();

revoke all on function public.appalto_sal_anteprima(uuid,uuid,date,date,uuid),
  public.appalto_sal_crea_verificato(uuid,date,date,uuid,text,text) from public,anon;
grant execute on function public.appalto_sal_anteprima(uuid,uuid,date,date,uuid),
  public.appalto_sal_crea_verificato(uuid,date,date,uuid,text,text) to authenticated;
notify pgrst,'reload schema';
