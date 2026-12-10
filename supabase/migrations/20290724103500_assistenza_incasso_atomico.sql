-- La spunta manuale non crea un movimento bancario: rende atomica la scelta
-- alternativa rispetto a fattura e scadenza già collegate al ticket.
create or replace function public.assistenza_segna_incassato(p_ticket uuid, p_importo numeric)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_ticket public.tickets%rowtype;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if p_importo is null or p_importo::text in ('NaN','Infinity','-Infinity') or round(p_importo,2) <= 0 or p_importo > 100000000 then
    raise exception 'Inserisci un importo valido e positivo';
  end if;
  select * into v_ticket from public.tickets where id = p_ticket for update;
  if not found then raise exception 'Intervento non disponibile' using errcode = '42501'; end if;
  if v_ticket.documento_fiscale_id is not null or v_ticket.scadenza_id is not null then
    raise exception 'Registra l’incasso sulla fattura o sulla scadenza collegata';
  end if;
  if v_ticket.a_pagamento is distinct from true or round(coalesce(v_ticket.importo_finale,v_ticket.importo_preventivato,0),2) <> round(p_importo,2) then
    raise exception 'Salva prima le condizioni e l’importo dell’intervento';
  end if;
  if v_ticket.pagato is true then return v_ticket.id; end if;
  update public.tickets set pagato = true, data_pagamento = (now() at time zone 'Europe/Rome')::date,
    importo_finale = coalesce(importo_finale, round(p_importo,2))
  where id = v_ticket.id and company_id = v_ticket.company_id;
  if not found then raise exception 'Non è stato possibile aggiornare l’intervento' using errcode = '42501'; end if;
  return v_ticket.id;
end $$;
revoke all on function public.assistenza_segna_incassato(uuid,numeric) from public, anon;
grant execute on function public.assistenza_segna_incassato(uuid,numeric) to authenticated;
notify pgrst, 'reload schema';
