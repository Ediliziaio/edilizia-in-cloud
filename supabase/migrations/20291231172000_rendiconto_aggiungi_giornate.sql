-- «Aggiungi giornate» a un rendiconto in bozza (22/12/2026).
--
-- Prima, se mancava un giorno, bisognava annullare la bozza e ricomporla: il numero si perdeva. Ora le
-- giornate confermate e ancora libere entrano nella bozza che c'è già, che tiene il suo numero.
-- Valgono le stesse regole di quando si compone: stesse commesse, stesso contratto, prezzi completi.

-- Le giornate che possono entrare. Invoker: si vede solo ciò che le regole delle righe fanno vedere.
create or replace function public.appalto_sal_giornate_aggiungibili(p_id uuid, p_dal date, p_al date)
returns table (giorno date, righe integer, importo numeric, senza_prezzo integer, bozze integer, codici text[])
language sql stable security invoker set search_path = '' as $$
  select r.data,
    (count(*) filter (where r.stato = 'confermata'))::integer,
    coalesce(sum(r.importo) filter (where r.stato = 'confermata'), 0),
    (count(*) filter (where r.stato = 'confermata' and (r.prezzo_unitario is null or (r.prezzo_unitario = 0 and r.prezzo_a_mano is not true))))::integer,
    (count(*) filter (where r.stato = 'bozza'))::integer,
    array_agg(distinct coalesce(o.order_code, left(o.id::text, 8)))
  from public.appalto_sal s
  join public.orders o on o.customer_id = s.committente_id and o.company_id = s.company_id and o.deleted_at is null
    and (case when s.order_id is not null then o.id = s.order_id
              else o.appalto_contratto_id is not distinct from s.contratto_id end)
  join public.appalto_rendiconto_righe r on r.order_id = o.id and r.company_id = o.company_id
  where s.id = p_id and s.stato = 'bozza' and r.sal_id is null and r.stato in ('confermata', 'bozza')
    and r.data between p_dal and p_al and public.puo_modificare_commessa(o.id)
  group by r.data order by r.data
$$;
revoke all on function public.appalto_sal_giornate_aggiungibili(uuid, date, date) from public, anon;
grant execute on function public.appalto_sal_giornate_aggiungibili(uuid, date, date) to authenticated;

-- La scrittura, con gli stessi controlli di private.appalto_sal_crea_per_contratto: definer perché una
-- riga nata da un prelievo di magazzino non si aggiorna col ruolo del browser.
create or replace function private.appalto_sal_aggiungi_giornate(p_id uuid, p_giorni date[], p_righe integer, p_importo numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.appalto_sal%rowtype; v_ids uuid[]; v_n integer; v_tot numeric; v_senza integer;
begin
  select * into s from public.appalto_sal where id = p_id;
  if s.id is null or s.company_id is distinct from public.get_effective_company_id() or auth.uid() is null
     or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(s.company_id)
     or public.has_permission_for_company(auth.uid(), 'can_edit_orders', s.company_id) is not true
     or public.has_permission_for_company(auth.uid(), 'can_view_customers', s.company_id) is not true
     or public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', s.company_id) is not true then
    raise exception 'Non hai il permesso o il rendiconto non c''è più.' using errcode = '42501';
  end if;
  -- Con le restrizioni commerciali attive decide la strada con le regole complete, non questa.
  if private.commercial_rpc_restricted(s.company_id, array[s.committente_id]) then
    raise exception 'Con i tuoi permessi le giornate non si aggiungono da qui: annulla la bozza e componila di nuovo.' using errcode = '42501';
  end if;
  -- Lo stesso lucchetto di chi compone: due persone insieme non prendono le stesse righe.
  perform pg_advisory_xact_lock(hashtextextended(s.committente_id::text, 0));
  select * into s from public.appalto_sal where id = p_id for update;
  if s.stato is distinct from 'bozza' then
    raise exception 'Le giornate si aggiungono solo a un rendiconto in bozza.' using errcode = '23514';
  end if;

  select array_agg(t.id), count(*), coalesce(sum(t.importo), 0), count(*) filter (where t.senza)
    into v_ids, v_n, v_tot, v_senza
    from (select r.id, r.importo, (r.prezzo_unitario is null or (r.prezzo_unitario = 0 and r.prezzo_a_mano is not true)) senza
            from public.appalto_rendiconto_righe r join public.orders o on o.id = r.order_id and o.company_id = r.company_id
           where o.customer_id = s.committente_id and o.company_id = s.company_id and o.deleted_at is null
             and (case when s.order_id is not null then o.id = s.order_id
                       else o.appalto_contratto_id is not distinct from s.contratto_id end)
             and r.data = any(p_giorni) and r.stato = 'confermata' and r.sal_id is null
             and public.puo_modificare_commessa(o.id)
           for update of r) t;
  -- Si salva esattamente ciò che la persona ha visto.
  if v_n = 0 or v_n is distinct from p_righe or v_tot is distinct from p_importo then
    raise exception 'Le lavorazioni sono cambiate. Riapri la finestra e riprova.' using errcode = 'P2001';
  end if;
  if v_senza > 0 then
    raise exception 'Completa i prezzi prima di aggiungere.' using errcode = 'P2002';
  end if;

  update public.appalto_rendiconto_righe set stato = 'in_sal', sal_id = p_id where id = any(v_ids);
  select count(*), coalesce(sum(r.importo), 0) into v_n, v_tot
    from public.appalto_rendiconto_righe r where r.sal_id = p_id;
  update public.appalto_sal
     set totale = v_tot, righe_contate = v_n,
         ritenuta = round(v_tot * coalesce(s.ritenuta_pct, 0) / 100, 2),
         netto = v_tot - round(v_tot * coalesce(s.ritenuta_pct, 0) / 100, 2),
         periodo_dal = least(s.periodo_dal, (select min(g) from unnest(p_giorni) g)),
         periodo_al = greatest(s.periodo_al, (select max(g) from unnest(p_giorni) g))
   where id = p_id;
end $$;
revoke all on function private.appalto_sal_aggiungi_giornate(uuid, date[], integer, numeric) from public, anon;
grant execute on function private.appalto_sal_aggiungi_giornate(uuid, date[], integer, numeric) to authenticated;

-- Quella che chiama l'app: prima le regole vere del rendiconto, poi la scrittura.
create or replace function public.appalto_sal_aggiungi_giornate(p_id uuid, p_giorni date[], p_righe integer, p_importo numeric)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if coalesce(cardinality(p_giorni), 0) = 0 then
    raise exception 'Scegli almeno una giornata.' using errcode = '22023';
  end if;
  perform 1 from public.appalto_sal s where s.id = p_id for update;
  if not found then
    raise exception 'Non hai il permesso o il rendiconto non c''è più.' using errcode = '42501';
  end if;
  perform private.appalto_sal_aggiungi_giornate(p_id, p_giorni, p_righe, p_importo);
end $$;
revoke all on function public.appalto_sal_aggiungi_giornate(uuid, date[], integer, numeric) from public, anon;
grant execute on function public.appalto_sal_aggiungi_giornate(uuid, date[], integer, numeric) to authenticated;

notify pgrst, 'reload schema';
