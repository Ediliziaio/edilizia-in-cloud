-- Le bozze dei lavori extra: le legge direttamente solo chi vede i costi (23/12/2026).
--
-- `order_variation_workspaces.content` contiene i nostri costi: il «costo previsto» e, dal 23/12, il costo di
-- ogni voce presa dal listino. L'app apre la bozza solo con la funzione `variante-commessa`, che i costi li dà a
-- chi può vederli. La regola della tabella però chiedeva soltanto «Modifica commesse»: chi ce l'ha, ma non ha
-- «Costi», li leggeva lo stesso interrogando il database senza passare dall'app.
--
-- Da qui la regola pretende anche il diritto sui costi, lo stesso che `generale_varianti_elenco` usa per mostrare
-- il costo previsto: `puo_vedere_costi` («Costi» o «Gestione acquisti»), oppure «Margini» e «Importi» insieme.
-- Il resto della regola è identico a prima.
--
-- Perché non un REVOKE, che chiuderebbe la tabella a tutti: il ramo ristretto di `generale_varianti_elenco`
-- (private.commercial_rls_rpc_<oid>, usato nelle aziende con le regole commerciali) la legge coi permessi di chi
-- chiama. Senza il GRANT l'elenco delle varianti della commessa generale si fermerebbe con 42501. Con questa
-- regola l'elenco resta identico per tutti, perché il costo lo mostrava già solo a quelle persone.
--
-- La lettura serviva anche a un controllo. `variation_frozen_guard` rifiuta le modifiche dirette a una variante che ha
-- una bozza, ma la bozza la cercava coi permessi di chi modifica: chi non la legge più avrebbe potuto cambiare dal
-- database titolo e importo, che oggi passano solo dall'app. Ora la cerca `private.variante_ha_bozza`, che risponde
-- solo sì o no ed è uguale per tutti, anche per chi non vede la commessa. Il resto del controllo è identico.
--
-- Nessuna riga scritta. Idempotente.
-- Cambiare una regola tiene fermi gli accessi (auth, storage, realtime) fino al COMMIT: per questo la transazione è
-- breve e, se trova traffico, rinuncia lei in pochi secondi invece di mettere in coda i login. Va applicata fuori
-- dalla fascia 07:00-09:30 UTC. Prima si prende la tabella, poi la regola: chi la sta leggendo finisce, e nessuno
-- resta incastrato a metà fra questa tabella e quelle degli accessi.
set local lock_timeout = '1s';
set local statement_timeout = '5s';

create or replace function private.variante_ha_bozza(p_variante uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (select 1 from public.order_variation_workspaces w where w.variation_id = p_variante)
$fn$;
revoke all on function private.variante_ha_bozza(uuid) from public, anon;
grant execute on function private.variante_ha_bozza(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.variation_frozen_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.status<>'bozza' AND (NEW.company_id,NEW.order_id,NEW.numero_odv,NEW.titolo,NEW.descrizione,NEW.motivazione,NEW.impatto_economico,NEW.impatto_giorni,NEW.work_phase_id,NEW.day_unit,NEW.richiesto_da,NEW.note_interne) IS DISTINCT FROM (OLD.company_id,OLD.order_id,OLD.numero_odv,OLD.titolo,OLD.descrizione,OLD.motivazione,OLD.impatto_economico,OLD.impatto_giorni,OLD.work_phase_id,OLD.day_unit,OLD.richiesto_da,OLD.note_interne) THEN RAISE EXCEPTION 'La proposta è congelata. Crea una nuova edizione'; END IF;
 IF current_user NOT IN ('service_role','postgres') THEN
  IF TG_OP='INSERT' AND (NEW.status NOT IN ('bozza','in_attesa') OR NEW.firma_cliente IS NOT NULL OR NEW.firmato_da IS NOT NULL OR NEW.firmato_il IS NOT NULL OR NEW.current_document_id IS NOT NULL OR NEW.approval_channel IS NOT NULL OR NEW.approval_evidence_id IS NOT NULL) THEN RAISE EXCEPTION 'Usa il flusso di approvazione verificato'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.status,NEW.firma_token,NEW.current_document_id,NEW.firma_cliente,NEW.firmato_da,NEW.firmato_il,NEW.approval_channel,NEW.approval_evidence_id,NEW.link_expires_at,NEW.link_revoked_at,NEW.approved_document_hash,NEW.offline_signed_on,NEW.approval_recorded_at) IS DISTINCT FROM (OLD.status,OLD.firma_token,OLD.current_document_id,OLD.firma_cliente,OLD.firmato_da,OLD.firmato_il,OLD.approval_channel,OLD.approval_evidence_id,OLD.link_expires_at,OLD.link_revoked_at,OLD.approved_document_hash,OLD.offline_signed_on,OLD.approval_recorded_at) OR private.variante_ha_bozza(OLD.id)) THEN RAISE EXCEPTION 'Usa il flusso di approvazione verificato'; END IF;
 END IF;
 RETURN NEW;
END $$;

lock table public.order_variation_workspaces in access exclusive mode;

alter policy variation_workspace_read on public.order_variation_workspaces using (
  not (select public.utente_bloccato())
  and not (select public.utente_e_cliente_esterno())
  and public.has_permission_for_company((select auth.uid()), 'can_edit_orders', company_id)
  and (
    public.puo_vedere_costi((select auth.uid()), company_id)
    or (
      public.has_permission_for_company((select auth.uid()), 'can_view_margins', company_id)
      and public.has_permission_for_company((select auth.uid()), 'can_view_order_amounts', company_id)
    )
  )
  and exists (
    select 1 from public.orders_visibili o
     where o.id = order_variation_workspaces.order_id
       and o.company_id = order_variation_workspaces.company_id
  )
);

-- Le regole permissive si sommano: ne basterebbe una seconda, più larga, per riaprire i costi. Se c'è, o se la
-- tabella non è protetta come ci si aspetta, la migrazione si annulla invece di dichiarare chiuso ciò che non lo è.
do $controllo$
declare
  v_tabella constant oid := 'public.order_variation_workspaces'::regclass;
  v_altre text;
begin
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = v_tabella) then
    raise exception 'order_variation_workspaces: le regole di riga non sono attive';
  end if;
  select string_agg(p.polname, ', ' order by p.polname) into v_altre
    from pg_catalog.pg_policy p
   where p.polrelid = v_tabella and p.polpermissive and p.polcmd in ('r', '*')
     and not (p.polname = 'variation_workspace_read'
              and position('puo_vedere_costi' in pg_catalog.pg_get_expr(p.polqual, p.polrelid)) > 0);
  if v_altre is not null then
    raise exception 'order_variation_workspaces: altre regole aprono la lettura senza guardare i costi: %', v_altre;
  end if;
  if has_table_privilege('anon', v_tabella, 'select') then
    raise exception 'order_variation_workspaces: leggibile senza accesso';
  end if;
end
$controllo$;
