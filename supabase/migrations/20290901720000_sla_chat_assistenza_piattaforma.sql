-- Migrazione PROPOSTA (non applicata da questo agente).
-- Prima: sla_response_due_at / sla_resolution_due_at / first_response_at su
-- support_conversations esistevano come colonne ma NESSUNA funzione le
-- scriveva (grep su prosrc di tutte le funzioni public/private: zero
-- risultati; zero cron). sla_response_breached/sla_resolution_breached
-- restavano quindi sempre al default (false), e lo strumento MCP
-- `assistenza_aperta` (supabase/functions/platform-mcp/platformTools.ts)
-- le leggeva credendole calcolate: bug confermato (falso negativo sempre).
--
-- Provato: in transazione annullata, con un INSERT vero (non una select) su
-- support_messages, impersonando un'azienda reale (Demo Azienda S.r.l., zero
-- dati inventati), tre casi — prima apertura, prima risposta super_admin,
-- riapertura dopo 'resolved' — prima e dopo questa migrazione. Vedi resoconto.
--
-- Chi deve continuare a funzionare (provato nello stesso blocco): l'upsert
-- dell'azienda che scrive un messaggio normale (nessuna SLA tocca lo stato
-- esistente se non è uno dei tre casi), la riapertura già esistente
-- (status 'resolved'/'closed' -> 'open' quando risponde chi non è
-- super_admin), super_admin che risponde più volte di seguito (first_response
-- non si sovrascrive).
--
-- Le colonne sla_response_breached/sla_resolution_breached NON vengono più
-- scritte da nessuna parte (restano in tabella: sono lette da
-- `assistenza_aperta` in platform-mcp, che lo strumento lato TypeScript
-- aggiornerà per calcolare "superato" al volo da first_response_at/
-- sla_*_due_at, invece di fidarsi di un booleano mai aggiornato).
--
-- Soglie 4h (prima risposta) / 48h (risoluzione): DEFAULT PROPOSTO, non
-- richiesto dal masterprompt. Cambiarle: le due costanti sono qui sotto,
-- uniche occorrenze nel trigger (SLA_RISPOSTA_ORE / SLA_RISOLUZIONE_ORE).

set local lock_timeout = '3s';
set local statement_timeout = '10s';

create or replace function public.handle_support_message_conversation()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  -- Soglie SLA di default (non configurabili per azienda in questo giro).
  SLA_RISPOSTA_ORE constant numeric := 4;
  SLA_RISOLUZIONE_ORE constant numeric := 48;
begin
  insert into public.support_conversations (
    company_id, status, updated_at,
    sla_response_due_at, sla_resolution_due_at, first_response_at
  )
  values (
    NEW.company_id, 'open', now(),
    now() + (SLA_RISPOSTA_ORE || ' hours')::interval,
    now() + (SLA_RISOLUZIONE_ORE || ' hours')::interval,
    case when NEW.sender_role = 'super_admin' then NEW.created_at else null end
  )
  on conflict (company_id) do update set
    updated_at = now(),
    status = case
      when NEW.sender_role != 'super_admin'
        and support_conversations.status in ('resolved', 'closed')
      then 'open'
      else support_conversations.status
    end,
    -- riapertura: si ricomincia daccapo (nuove scadenze, nuova attesa di prima risposta)
    sla_response_due_at = case
      when NEW.sender_role != 'super_admin'
        and support_conversations.status in ('resolved', 'closed')
      then now() + (SLA_RISPOSTA_ORE || ' hours')::interval
      else support_conversations.sla_response_due_at
    end,
    sla_resolution_due_at = case
      when NEW.sender_role != 'super_admin'
        and support_conversations.status in ('resolved', 'closed')
      then now() + (SLA_RISOLUZIONE_ORE || ' hours')::interval
      else support_conversations.sla_resolution_due_at
    end,
    first_response_at = case
      when NEW.sender_role != 'super_admin'
        and support_conversations.status in ('resolved', 'closed')
      then null
      when support_conversations.first_response_at is null
        and NEW.sender_role = 'super_admin'
      then NEW.created_at
      else support_conversations.first_response_at
    end;
  return NEW;
end;
$function$;

-- Funzione di trigger: nessun GRANT/EXECUTE nuovo richiesto (il privilegio
-- non viene controllato allo scatto del trigger). Resta SECURITY DEFINER,
-- search_path fissato, nessuna RPC nuova esposta.

-- support_tickets: colonna per la nota con cui l'azienda annota come ha
-- risolto il ticket aperto da un suo cliente. Nullable, nessun default:
-- ALTER TABLE idempotente, non un secondo CREATE TABLE.
alter table public.support_tickets
  add column if not exists note_risoluzione text;
