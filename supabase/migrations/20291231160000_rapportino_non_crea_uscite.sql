-- Il rapportino non crea più uscite in contabilità (22/12/2026).
--
-- Approvando un rapportino, ogni voce scritta a mano (tegole, chiodi, ore di una ditta) veniva
-- copiata in company_costs come uscita senza fattura, già pagata alla data del lavoro, con conto
-- «Rapportino». Il pagamento non era mai avvenuto e, all'arrivo della fattura del fornitore, la
-- stessa spesa contava due volte sulla commessa.
--
-- Il rapportino dice cosa si è usato in cantiere: il suo costo resta nella voce, nel quadro
-- economico del rapportino e nel costo interno del rendiconto. In contabilità la spesa nasce dalla
-- fattura, dalla banca o da un'uscita inserita da una persona.
--
-- Cambia solo la funzione, identica a 20290629100000 tranne la creazione del costo. Le copie già
-- nate non si toccano qui: seguono la loro voce e spariscono se il rapportino torna da approvare.
create or replace function public.rapportino_voce_applica(p_voce_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v public.rapportino_voci_libere%rowtype; v_r record; v_costo numeric; v_ric numeric;
begin
  select * into v from public.rapportino_voci_libere where id = p_voce_id;
  if not found then return; end if;
  select cr.approvato, cr.data_lavoro into v_r from public.campo_rapportini cr where cr.id = v.rapportino_id;
  if not coalesce(v_r.approvato, false) then
    perform public.rapportino_voce_ritira(v);
    update public.rapportino_voci_libere set company_cost_id = null where id = v.id and company_cost_id is not null;
    return;
  end if;

  v_costo := round(v.quantita * coalesce(v.costo_unitario, 0), 2);
  if v.company_cost_id is not null then
    -- Solo le copie nate prima di questa versione: seguono la voce finché non vengono tolte.
    if v_costo > 0 then
      update public.company_costs set name = v.descrizione, amount = v_costo, due_date = v_r.data_lavoro where id = v.company_cost_id;
    else
      delete from public.company_costs where id = v.company_cost_id;
      update public.rapportino_voci_libere set company_cost_id = null where id = v.id;
    end if;
  end if;

  if not private.rendiconto_dai_rapportini() then return; end if;

  v_ric := coalesce(v.vendita_unitaria, 0);
  if v_ric <= 0 then
    delete from public.appalto_rendiconto_righe where voce_libera_id = v.id and stato = 'bozza';
    return;
  end if;
  if exists (select 1 from public.appalto_rendiconto_righe r where r.voce_libera_id = v.id and r.stato <> 'bozza') then
    raise exception 'La voce «%» e'' gia'' in un rendiconto confermato', v.descrizione using errcode = '23514';
  end if;
  delete from public.appalto_rendiconto_righe where voce_libera_id = v.id;
  insert into public.appalto_rendiconto_righe (
    order_id, data, tariffa_id, quantita, employee_id, fase_id, origine, rapportino_id,
    stato, descrizione, unita_misura, prezzo_unitario, costo_interno, note, voce_libera_id, extra_contratto)
  values (
    v.order_id, v_r.data_lavoro, v.appalto_tariffa_id, v.quantita, null, null,
    'rapportino', v.rapportino_id,
    'bozza', v.descrizione, v.unita, v_ric, nullif(v_costo, 0),
    case when v.appalto_tariffa_id is not null then 'Voce del rapportino, dal listino concordato' else 'Voce del rapportino' end,
    v.id,
    false);
end; $function$;

revoke all on function public.rapportino_voce_applica(uuid) from public, anon, authenticated;
