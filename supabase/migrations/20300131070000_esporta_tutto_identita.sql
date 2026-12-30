-- Mantiene firme e permessi esistenti. Anche una vecchia istanza Edge non
-- deve poter fermare o sostituire alla cieca il lavoro di un altro operatore.
-- La scadenza naturale del giro di pulizia resta indipendente dal comando.
create or replace function private.esporta_tutto_verifica_passaggio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if ((old.stato = 'in_corso' and new.stato = 'annullata')
      or (old.stato = 'pronta' and new.stato = 'scaduta'
          and (old.scade_il is null or old.scade_il >= now())))
     and current_setting('eic.archivio_atteso', true) is distinct from old.id::text then
    raise exception 'Archivio cambiato. Aggiorna la pagina e riprova.';
  end if;
  return new;
end $$;

revoke all on function private.esporta_tutto_verifica_passaggio() from public, anon, authenticated;
drop trigger if exists esporta_tutto_verifica_passaggio on public.esportazioni_azienda;
create trigger esporta_tutto_verifica_passaggio before update of stato on public.esportazioni_azienda
for each row execute function private.esporta_tutto_verifica_passaggio();

-- NULL come id atteso significa che non si vuole sostituire nessuna copia.
-- NULL come risultato segnala un conflitto, senza modifiche o notifiche.
create or replace function public.esporta_tutto_comando(
  p_azienda uuid, p_utente uuid, p_azione text, p_atteso uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  attuale uuid;
  fase text;
  esito uuid;
begin
  if not private.esporta_tutto_amministra(p_utente, p_azienda) then
    raise exception 'Solo un amministratore dell''azienda può gestire l''archivio completo' using errcode = '42501';
  end if;
  -- Stesso blocco dell'avvio originale. FOR UPDATE serializza anche rispetto
  -- al completamento del lavoro e al giro che fa scadere gli archivi.
  perform pg_advisory_xact_lock(hashtextextended('esporta-tutto:' || p_azienda::text, 0));
  select e.id, e.stato into attuale, fase
    from public.esportazioni_azienda e
   where e.company_id = p_azienda and e.stato in ('pronta', 'in_corso')
   order by e.creata_il desc limit 1 for update;
  if attuale is distinct from p_atteso then return null; end if;
  if p_azione = 'annulla' and fase = 'in_corso' then
    perform set_config('eic.archivio_atteso', p_atteso::text, true);
    update public.esportazioni_azienda set stato = 'annullata', finita_il = now()
     where company_id = p_azienda and id = p_atteso and stato = 'in_corso'
     returning id into esito;
  elsif p_azione = 'avvia' and (attuale is null or fase = 'pronta') then
    perform set_config('eic.archivio_atteso', coalesce(p_atteso::text, ''), true);
    esito := public.esporta_tutto_avvia(p_azienda, p_utente);
  else
    return null;
  end if;
  perform set_config('eic.archivio_atteso', '', true);
  return esito;
end $$;

revoke all on function public.esporta_tutto_comando(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.esporta_tutto_comando(uuid, uuid, text, uuid) to service_role;
