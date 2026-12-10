-- Personale & HR: il permesso di modifica
--
-- Fino a oggi «Personale & HR» (can_view_persone) apriva la pagina, ma nel
-- database quasi tutto il modulo (hr_profili in testa) era riservato agli
-- amministratori: lo staff con il permesso vedeva solo la propria scheda e a
-- ogni salvataggio leggeva «non hai i permessi per questa operazione».
-- Segnalato il 30/11/2026 da un'utente di un'azienda cliente.
--
-- Qui nasce la colonna `can_edit_persone`, gemella delle altre coppie
-- vista/modifica (ordini, magazzino, mezzi, operai, clienti, ticket, giornale,
-- contatti, opportunità, preventivi): chi vede il Personale lo gestisce, salvo
-- «Sola lettura» o permessi dettagliati. Le policy che la usano stanno nella
-- migrazione successiva (20290708200000).

alter table public.staff_permissions
  add column if not exists can_edit_persone boolean not null default false;

comment on column public.staff_permissions.can_edit_persone is
  'Crea e modifica schede del personale, presenze, assenze, timbrature, documenti e attività HR. Segue «Personale & HR» come le altre coppie vista/modifica.';

-- Il trigger che deriva le colonne di modifica dalla visibilità: stessa riga
-- delle altre coppie, così la casella «Modifica» appare e si comporta come le
-- altre in Persone & Accessi.
create or replace function public.permessi_modifica_segue_visibilita()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  scrive boolean := not coalesce(new.sola_lettura, false);
begin
  new.can_edit_orders                  := coalesce(new.can_view_orders, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_orders, false));
  new.can_edit_warehouse               := coalesce(new.can_view_warehouse, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_warehouse, false));
  new.can_edit_mezzi                   := coalesce(new.can_view_mezzi, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_mezzi, false));
  new.can_edit_operai                  := coalesce(new.can_view_operai, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_operai, false));
  new.can_edit_customers               := coalesce(new.can_view_customers, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_customers, false));
  new.can_edit_tickets                 := coalesce(new.can_view_tickets, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_tickets, false));
  new.can_edit_giornale_lavori         := coalesce(new.can_view_giornale_lavori, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_giornale_lavori, false));
  new.can_edit_persone                 := coalesce(new.can_view_persone, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_persone, false));
  new.can_edit_marketing_contacts      := coalesce(new.can_view_marketing_contacts, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_marketing_contacts, false));
  new.can_edit_marketing_opportunities := coalesce(new.can_view_marketing_opportunities, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_marketing_opportunities, false));
  new.can_edit_preventivi              := coalesce(new.can_view_preventivi, false) and scrive and (not new.permessi_dettagliati or coalesce(new.can_edit_preventivi, false));
  new.can_edit_marketing               := new.can_edit_marketing_contacts or new.can_edit_marketing_opportunities;

  if not scrive then
    new.can_edit_settings                := false;
    new.can_edit_settings_profile        := false;
    new.can_edit_settings_orders         := false;
    new.can_edit_settings_customization  := false;
    new.can_edit_settings_people         := false;
    new.can_edit_settings_pricing        := false;
    new.can_edit_settings_scontistica    := false;
    new.can_edit_settings_finanziamenti  := false;
    new.can_edit_settings_bundle         := false;
    new.can_edit_settings_suppliers      := false;
    new.can_edit_settings_integrations   := false;
    new.can_manage_payments              := false;
    new.can_manage_suppliers             := false;
    new.can_manage_warehouse_items       := false;
    new.can_manage_portal                := false;
    new.can_approve_orders               := false;
    new.can_approve_discounts            := false;
    new.can_delete_orders                := false;
    new.can_approve_variations            := false;
    new.can_manage_condizioni             := false;
    new.can_riscrivere_condizioni          := false;
    new.can_validate_bom                 := false;
    new.can_manage_purchasing            := false;
  end if;

  return new;
end;
$function$;

-- Chi ha già «Personale & HR» senza permessi dettagliati lo gestisce da subito,
-- come accade per magazzino, mezzi e operai: è la stessa derivazione che il
-- trigger applicherebbe al primo salvataggio. In sola lettura resta spento, e
-- chi ha scelto i permessi dettagliati decide a mano.
update public.staff_permissions
   set can_edit_persone = true
 where can_view_persone
   and not coalesce(sola_lettura, false)
   and not coalesce(permessi_dettagliati, false)
   and not can_edit_persone;

-- ── Chi può vedere e chi può gestire il Personale ─────────────────────────
-- `has_permission_for_company` dice già di sì a super admin e amministratori
-- (anche multi-azienda), quindi queste due funzioni non li ripetono.

create or replace function public.puo_vedere_persone(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_company is not null
     and not public.utente_e_cliente_esterno()
     and not public.utente_bloccato()
     and coalesce(public.has_permission_for_company((select auth.uid()), 'can_view_persone', p_company), false);
$function$;

create or replace function public.puo_modificare_persone(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select p_company is not null
     and not public.utente_e_cliente_esterno()
     and not public.utente_bloccato()
     and not public.utente_sola_lettura(p_company)
     and coalesce(public.has_permission_for_company((select auth.uid()), 'can_edit_persone', p_company), false);
$function$;

comment on function public.puo_vedere_persone(uuid) is
  'Vero per chi ha «Personale & HR» su quell''azienda (amministratori compresi).';
comment on function public.puo_modificare_persone(uuid) is
  'Vero per chi ha «Personale & HR → Modifica» su quell''azienda, salvo sola lettura (amministratori compresi).';

revoke all on function public.puo_vedere_persone(uuid) from public, anon;
revoke all on function public.puo_modificare_persone(uuid) from public, anon;
grant execute on function public.puo_vedere_persone(uuid) to authenticated, service_role;
grant execute on function public.puo_modificare_persone(uuid) to authenticated, service_role;
