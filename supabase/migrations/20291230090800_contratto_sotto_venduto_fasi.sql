-- Il contratto non scende sotto il venduto delle fasi senza un motivo (22/12/2026, N03).
--
-- 20291230090200 ferma le fasi che superano il contratto, ma non il contrario: un contratto da
-- 85.000 € portato a 1.000 € con le fasi già vendute a 85.000 € passava in silenzio.
--
-- * Si controlla alla FINE della transazione, sul risultato: chi abbassa contratto e fasi insieme passa.
-- * Si guarda solo una riduzione. Chi è già oltre salva il resto della commessa senza domande.
-- * Da Modifica Commessa si conferma col motivo (commessa_salva_sotto_fasi), nello stesso registro.
-- * Il prezzo che arriva da un'altra pagina (unità immobiliari, elenco prezzi del contratto generale)
--   non si ferma: lì il contratto è una conseguenza. Resta scritto nel registro.
--
-- Nessun dato esistente viene toccato. Per tornare indietro:
--   drop trigger if exists contratto_sotto_fasi on public.orders;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.order_venduto_eccezioni drop constraint if exists order_venduto_eccezioni_tipo_check;
-- contratto: il contratto è sceso sotto il venduto delle fasi (importo_prima e importo_dopo sono i suoi).
alter table public.order_venduto_eccezioni add constraint order_venduto_eccezioni_tipo_check
  check (tipo in ('conferma', 'creazione', 'contratto'));

-- Scrive nel registro se il contratto di adesso non copre le fasi. Risponde con l'eccedenza.
create or replace function private.contratto_sotto_fasi_registra(p_order uuid, p_prima numeric, p_motivo text)
returns numeric language plpgsql security definer set search_path = '' as $f$
declare
  v_totale numeric;
  v_limite numeric := private.commessa_limite_venduto(p_order);
begin
  select coalesce(sum(importo_venduto), 0) into v_totale from public.order_work_phases where order_id = p_order;
  if v_totale <= v_limite + 0.01 then return 0; end if;
  insert into public.order_venduto_eccezioni
    (company_id, order_id, tipo, importo_prima, importo_dopo, venduto_totale, limite, eccedenza, motivo, autore, autore_nome)
  select o.company_id, o.id, 'contratto', p_prima, o.total_amount, v_totale, v_limite, v_totale - v_limite, p_motivo, (select auth.uid()),
         (select nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') from public.profiles p where p.id = (select auth.uid()))
    from public.orders o where o.id = p_order;
  return v_totale - v_limite;
end
$f$;

create or replace function private.tg_contratto_sotto_fasi()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare
  v_ora numeric;
  v_totale numeric;
  v_limite numeric;
begin
  -- Il risultato finale: una modifica poi annullata nella stessa transazione non conta.
  select coalesce(total_amount, 0) into v_ora from public.orders where id = new.id;
  if not found or v_ora >= coalesce(old.total_amount, 0) or new.created_at = transaction_timestamp() then return null; end if;
  select coalesce(sum(importo_venduto), 0) into v_totale from public.order_work_phases where order_id = new.id;
  v_limite := private.commessa_limite_venduto(new.id);
  if v_totale <= v_limite + 0.01 then return null; end if;
  -- Già scritto nel registro in questa transazione, per almeno questa eccedenza.
  if exists (select 1 from public.order_venduto_eccezioni e
              where e.order_id = new.id and e.tipo = 'contratto'
                and e.created_at = transaction_timestamp() and e.eccedenza >= v_totale - v_limite) then
    return null;
  end if;
  if exists (select 1 from public.unita_immobiliari u where u.order_id = new.id) then
    perform private.contratto_sotto_fasi_registra(new.id, old.total_amount, 'Prezzo dell''unità aggiornato.');
    return null;
  end if;
  if exists (select 1 from public.generale_computo k where k.figlia_id = new.id) then
    perform private.contratto_sotto_fasi_registra(new.id, old.total_amount, 'Importo ricalcolato dall''elenco prezzi.');
    return null;
  end if;
  if (select auth.uid()) is null
     or public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', new.company_id) then
    raise exception using errcode = 'EC001',
      message = format('Con questo importo contratto e varianti approvate (%s €) non coprono il venduto delle fasi (%s €): mancano %s €. Riduci il venduto delle fasi, oppure cambia l''importo da Modifica Commessa e conferma il motivo.',
        private.importo_italiano(v_limite), private.importo_italiano(v_totale), private.importo_italiano(v_totale - v_limite)),
      detail = jsonb_build_object('venduto', v_totale, 'limite', v_limite, 'eccedenza', v_totale - v_limite)::text;
  end if;
  raise exception 'Il contratto non copre il venduto delle fasi. Chiedi a chi gestisce gli importi della commessa.' using errcode = 'EC001';
end
$f$;

drop trigger if exists contratto_sotto_fasi on public.orders;
create constraint trigger contratto_sotto_fasi after update on public.orders
  deferrable initially deferred for each row
  when (coalesce(new.total_amount, 0) < coalesce(old.total_amount, 0))
  execute function private.tg_contratto_sotto_fasi();

-- Chi conferma deve poter modificare la commessa e vederne gli importi. Restituisce il contratto di prima.
create or replace function private.contratto_sotto_fasi_permesso(p_order uuid)
returns numeric language plpgsql security definer set search_path = '' as $f$
declare
  v_utente uuid := (select auth.uid());
  o record;
begin
  select id, company_id, total_amount into o from public.orders where id = p_order;
  if v_utente is null or o.id is null or public.utente_bloccato()
     or not public.has_permission_for_company(v_utente, 'can_edit_orders', o.company_id)
     or not public.has_permission_for_company(v_utente, 'can_view_order_amounts', o.company_id) then
    raise exception 'Il contratto sotto il venduto delle fasi lo conferma solo chi ha i permessi «Ordini e Commesse» e «Venduto e importi».' using errcode = '42501';
  end if;
  return o.total_amount;
end
$f$;

-- La conferma si scrive solo per un contratto appena ridotto da chi chiama: i permessi si ricontrollano qui.
create or replace function private.contratto_sotto_fasi_conferma(p_order uuid, p_prima numeric, p_motivo text)
returns numeric language plpgsql security definer set search_path = '' as $f$
begin
  perform private.contratto_sotto_fasi_permesso(p_order);
  return private.contratto_sotto_fasi_registra(p_order, p_prima, p_motivo);
end
$f$;

-- Coi permessi di chi chiama: il salvataggio è quello di sempre (commessa_salva).
create or replace function public.commessa_salva_sotto_fasi(
  p_motivo text, p_commessa uuid, p_campi jsonb default null, p_rate jsonb default null, p_bonus jsonb default null,
  p_voci jsonb default null, p_venditore jsonb default null, p_versione integer default null)
returns jsonb language plpgsql set search_path = '' as $f$
declare
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
  v_prima numeric;
  v_esito jsonb;
begin
  if length(v_motivo) < 3 then
    raise exception 'Scrivi il motivo del superamento.' using errcode = '22023';
  end if;
  v_prima := private.contratto_sotto_fasi_permesso(p_commessa);
  v_esito := public.commessa_salva(p_commessa, p_campi, p_rate, p_bonus, p_voci, p_venditore, p_versione);
  perform private.contratto_sotto_fasi_conferma(p_commessa, v_prima, v_motivo);
  return v_esito;
end
$f$;

revoke all on function private.contratto_sotto_fasi_registra(uuid, numeric, text) from public, anon, authenticated;
revoke all on function private.tg_contratto_sotto_fasi() from public, anon, authenticated;
revoke all on function private.contratto_sotto_fasi_permesso(uuid) from public, anon;
revoke all on function private.contratto_sotto_fasi_conferma(uuid, numeric, text) from public, anon;
revoke all on function public.commessa_salva_sotto_fasi(text, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, integer) from public, anon;
grant execute on function private.contratto_sotto_fasi_permesso(uuid) to authenticated;
grant execute on function private.contratto_sotto_fasi_conferma(uuid, numeric, text) to authenticated;
grant execute on function public.commessa_salva_sotto_fasi(text, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, integer) to authenticated;

notify pgrst, 'reload schema';
