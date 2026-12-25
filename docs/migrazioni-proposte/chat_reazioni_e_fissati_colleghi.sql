-- PROPOSTA, NON APPLICATA. Reazioni e «Fissa» sui messaggi dei colleghi nella chat del team.
--
-- Oggi `icmsg_upd` lascia modificare un messaggio solo a chi l'ha scritto: giusto per il testo, ma reazioni e «fissato» stanno
-- sulla stessa riga, quindi il pollice sul messaggio di un collega non viene salvato (0 righe, nessun errore). L'app per
-- questo mostra quei comandi solo sui propri messaggi. Con queste due funzioni si possono aprire a tutta la conversazione
-- senza allargare la regola: cambiano soltanto quei due campi, e solo per chi è membro.
--
-- Prima di applicarla: spostarla in supabase/migrations con una versione libera, provarla con utenti veri in transazione
-- annullata, e poi far usare le due funzioni all'app (togglePin e toggleReaction in src/pages/azienda/InternalChat.tsx).

create or replace function public.chat_reagisci(p_messaggio uuid, p_emoji text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_io uuid := auth.uid(); v_reazioni jsonb; v_chi jsonb;
begin
  if v_io is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  if p_emoji is null or char_length(p_emoji) not between 1 and 16 then raise exception 'Reazione non valida' using errcode = '22023'; end if;
  -- for update: due persone che reagiscono insieme non si cancellano a vicenda.
  select coalesce(m.reactions, '{}'::jsonb) into v_reazioni from public.internal_chat_messages m
   where m.id = p_messaggio and public.internal_chat_membership_allowed(m.channel_id, m.company_id, v_io) for update;
  if not found then raise exception 'Messaggio non trovato' using errcode = '42501'; end if;
  v_chi := coalesce(v_reazioni -> p_emoji, '[]'::jsonb);
  v_chi := case when v_chi ? v_io::text then v_chi - v_io::text else v_chi || to_jsonb(v_io::text) end;
  v_reazioni := case when jsonb_array_length(v_chi) = 0 then v_reazioni - p_emoji else jsonb_set(v_reazioni, array[p_emoji], v_chi) end;
  update public.internal_chat_messages set reactions = v_reazioni where id = p_messaggio;
  return v_reazioni;
end $$;

create or replace function public.chat_fissa(p_messaggio uuid, p_fissato boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  update public.internal_chat_messages m set is_pinned = coalesce(p_fissato, false)
   where m.id = p_messaggio and public.internal_chat_membership_allowed(m.channel_id, m.company_id, auth.uid());
  if not found then raise exception 'Messaggio non trovato' using errcode = '42501'; end if;
end $$;

revoke all on function public.chat_reagisci(uuid, text), public.chat_fissa(uuid, boolean) from public, anon;
grant execute on function public.chat_reagisci(uuid, text), public.chat_fissa(uuid, boolean) to authenticated;
