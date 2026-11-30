-- Correzione dentro 20290712100000: disfare una registrazione non deve cancellare un costo che
-- esisteva PRIMA della fattura. Quel costo l'ha creato l'arrivo della merce e contabilizzare l'ha
-- solo aggiornato (esito «costo_aggiornato»): cancellarlo butterebbe via il lavoro di chi ha
-- caricato la bolla. Lì si scollega la fattura dall'ordine, non si cancella il costo.
--
-- La migrazione 20290712100000 era già stata applicata quando il controllo è stato aggiunto: il
-- suo file contiene la versione corretta, questa la porta sul database.

set local lock_timeout = '3s';

create or replace function public.fattura_registrazione_disfa(p_fattura uuid, p_motivo text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare f record; v_costo uuid; v_altre integer; v_prima boolean;
begin
  select fr.id, fr.company_id, fr.company_cost_id, fr.stato, fr.created_at into f
    from public.fatture_ricevute fr where fr.id = p_fattura for update;
  if not found then raise exception 'Fattura non trovata.' using errcode = 'P0002'; end if;
  if not public.puo_registrare_costi(f.company_id) then
    raise exception 'Disfare una registrazione lo fa chi registra i costi.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_motivo, '')) = '' then
    raise exception 'Scrivi perché la disfi: resta nella storia del collegamento.' using errcode = '22023';
  end if;
  v_costo := f.company_cost_id;
  if v_costo is null then
    return jsonb_build_object('esito', 'niente_da_disfare', 'motivo', 'questa fattura non ha un costo registrato');
  end if;

  -- Il costo era già lì prima che la fattura arrivasse: l'ha creato l'arrivo della merce, e
  -- contabilizzare l'ha solo aggiornato (esito «costo_aggiornato»). Cancellarlo butterebbe via il
  -- lavoro di una persona: si scollega la fattura dall'ordine, non si cancella il costo.
  select c.created_at < f.created_at - interval '1 second' into v_prima
    from public.company_costs c where c.id = v_costo;
  if coalesce(v_prima, false) then
    raise exception 'Questo costo esisteva prima della fattura (l''ha creato l''arrivo della merce): contabilizzare l''ha solo aggiornato. Sistemalo dai costi dell''ordine.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.company_costs c where c.id = v_costo and coalesce(c.is_paid, false)) then
    raise exception 'Il costo è segnato pagato: togli prima il pagamento.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rate_fornitori r
              where r.company_cost_id = v_costo and (r.stato = 'pagata' or r.pagata_il is not null)) then
    raise exception 'Una rata di questo costo è già pagata: togli prima il pagamento.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.prima_nota_entries p where p.cost_id = v_costo)
     or exists (select 1 from public.effetti_pagamento e where e.company_cost_id = v_costo) then
    raise exception 'Su questo costo c''è già un movimento registrato: sistemalo prima.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.note_credito_storni s where s.company_cost_id = v_costo) then
    raise exception 'Una nota di credito ha già ridotto questo costo: sistemala prima.' using errcode = 'P0001';
  end if;
  select count(*) into v_altre from public.fatture_ricevute fr
   where fr.company_cost_id = v_costo and fr.id <> f.id;
  if v_altre > 0 then
    raise exception 'Il costo è di più fatture: non si disfa da qui.' using errcode = 'P0001';
  end if;

  -- La traccia prima: annullata da una persona, col motivo. Dopo, il giro non la rifà più.
  perform set_config('acquisti.motivo', p_motivo, true);
  update public.acquisti_collegamenti
     set stato = 'annullato', updated_at = now()
   where company_id = f.company_id and da_tipo = 'fattura_ricevuta' and da_id = f.id
     and regola = 'registrazione_automatica' and stato not in ('annullato', 'rifiutato');

  update public.fatture_ricevute
     set stato = case when stato = 'contabilizzata' then 'letta' else stato end,
         company_cost_id = null,
         note_interne = concat_ws(E'\n', note_interne,
                                  'Registrazione disfatta il ' || to_char(now(), 'DD/MM/YYYY') || ': ' || p_motivo),
         updated_at = now()
   where id = f.id;

  delete from public.company_costs where id = v_costo and company_id = f.company_id;

  return jsonb_build_object('esito', 'disfatta', 'company_cost_id', v_costo, 'motivo', p_motivo);
end $$;
revoke all on function public.fattura_registrazione_disfa(uuid, text) from public, anon;
grant execute on function public.fattura_registrazione_disfa(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
