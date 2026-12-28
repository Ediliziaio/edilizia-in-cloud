-- NON ANCORA APPLICATA: serve il sì del titolare. Applicarla con apply_migration, riallineare la versione e
-- spostare il file in supabase/migrations/.
--
-- Aprire un'assistenza sposta la commessa in «Assistenza»; chiuderla la lasciava lì per sempre.
-- Ora si ricorda lo stato di prima e, chiusa l'ultima assistenza aperta, la commessa ci torna.
-- Il ritorno è automatico e non manda niente al cliente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS private.commessa_stato_prima_assistenza (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  status_id uuid NOT NULL REFERENCES public.order_statuses(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.commessa_stato_prima_assistenza ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commessa_stato_prima_assistenza FROM PUBLIC, anon, authenticated;

-- Prima dello spostamento: il nome ordina i due trigger AFTER INSERT su tickets.
CREATE OR REPLACE FUNCTION private.ricorda_stato_prima_assistenza()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
begin
  if new.order_id is null or new.fonte = 'campo' then return new; end if;
  insert into private.commessa_stato_prima_assistenza (order_id, status_id)
  select o.id, o.current_status_id
    from public.orders o
    join public.order_statuses s on s.company_id = o.company_id and s.is_support_phase
   where o.id = new.order_id and o.company_id = new.company_id
     and o.current_status_id is not null and o.current_status_id <> s.id
  on conflict (order_id) do update set status_id = excluded.status_id, created_at = now();
  return new;
end $function$;
REVOKE ALL ON FUNCTION private.ricorda_stato_prima_assistenza() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_ticket_aa_ricorda_stato ON public.tickets;
CREATE TRIGGER trg_ticket_aa_ricorda_stato AFTER INSERT ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.ricorda_stato_prima_assistenza();

CREATE OR REPLACE FUNCTION private.commessa_torna_da_assistenza()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare v_prima uuid; v_company uuid; v_chi uuid; v_ordine uuid := old.order_id;
begin
  if v_ordine is null then return null; end if;
  -- Scatta solo quando un'assistenza aperta smette di esserlo (chiusa, eliminata o spostata altrove).
  if old.status in ('risolto', 'chiuso') then return null; end if;
  if tg_op = 'UPDATE' and new.order_id is not distinct from old.order_id and new.status not in ('risolto', 'chiuso') then
    return null;
  end if;
  if exists (select 1 from public.tickets t where t.order_id = v_ordine and t.fonte is distinct from 'campo'
               and t.status not in ('risolto', 'chiuso')) then
    return null;
  end if;
  -- Se intanto qualcuno ha cambiato stato a mano, vale il suo.
  select m.status_id, o.company_id into v_prima, v_company
    from private.commessa_stato_prima_assistenza m
    join public.orders o on o.id = m.order_id
    join public.order_statuses s on s.id = o.current_status_id and s.is_support_phase
    join public.order_statuses p on p.id = m.status_id and p.company_id = o.company_id
   where m.order_id = v_ordine;
  delete from private.commessa_stato_prima_assistenza where order_id = v_ordine;
  if v_prima is null then return null; end if;

  perform set_config('eic.spostamento_automatico', '1', true);
  update public.orders set current_status_id = v_prima, updated_at = now()
   where id = v_ordine and company_id = v_company;
  perform set_config('eic.spostamento_automatico', '', true);

  v_chi := coalesce(auth.uid(), old.assigned_to, old.created_by, old.customer_id);
  if v_chi is not null then
    insert into public.order_status_history (order_id, status_id, changed_by, changed_at)
    values (v_ordine, v_prima, v_chi, now());
  end if;
  return null;
end $function$;
REVOKE ALL ON FUNCTION private.commessa_torna_da_assistenza() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_ticket_commessa_torna ON public.tickets;
CREATE TRIGGER trg_ticket_commessa_torna AFTER UPDATE OF status, order_id OR DELETE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.commessa_torna_da_assistenza();

-- L'avviso al cliente non parte per il ritorno automatico.
CREATE OR REPLACE FUNCTION public.trg_fn_cliente_stato_commessa()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF coalesce(current_setting('eic.spostamento_automatico', true), '') = '1' THEN RETURN NEW; END IF;
  IF NEW.customer_id IS NULL OR NEW.current_status_id IS NULL THEN RETURN NEW; END IF;
  IF OLD.current_status_id IS NOT DISTINCT FROM NEW.current_status_id THEN RETURN NEW; END IF;
  IF NOT COALESCE((SELECT c.avvisa_cliente_cambio_fase FROM public.companies c WHERE c.id = NEW.company_id), true) THEN
    RETURN NEW;
  END IF;
  PERFORM public.cliente_notifica_invia('stato_commessa', NEW.customer_id, NEW.id, NEW.current_status_id::text, '{}'::jsonb);
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.trg_fn_cliente_stato_commessa() FROM PUBLIC, anon, authenticated;
