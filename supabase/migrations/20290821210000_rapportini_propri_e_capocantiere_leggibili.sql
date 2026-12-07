-- 20290821210000_rapportini_propri_e_capocantiere_leggibili.sql
--
-- Simulazioni per ruolo (07/12/2026, Demo Azienda 2). L'operaio invia il rapportino dall'app di
-- campo e riceve «new row violates row-level security policy office_financial_select»: il
-- rapportino non parte. Il capocantiere non legge i rapportini della sua squadra.
--
-- Causa: la regola RESTRITTIVA office_financial_select (20290705300000) pretende per ogni riga il
-- diritto d'ufficio «personal» dell'azienda (costi o acquisti, e dipendenti o persone). Gli operai,
-- i subappaltatori e i capocantiere non l'hanno mai, quindi leggevano zero rapportini, anche i
-- propri. L'app scrive con insert(...).select("id") (src/lib/campo/rapportoInCoda.ts): la
-- RETURNING passa dalle regole di SELECT, e l'invio veniva rifiutato.
--
-- Correzione: la regola lascia passare, oltre a chi ha il diritto d'ufficio (clausola originale,
-- identica), il proprio rapportino e i rapportini dei cantieri di cui si è capocantiere. Le
-- regole permissive (cr_select, mio_rapportino_da_incarico) restano quelle di prima: la
-- restrittiva non apre niente da sola. I soldi restano protetti dal GRANT per colonna
-- (costo_manodopera, presenze_registrate, prezzi_registrati esclusi per authenticated).
--
-- Prova in transazione annullata (Demo 2): l'operaio invia e rilegge il suo rapportino, il
-- capocantiere legge quelli della squadra; il titolare vede le stesse righe di prima.
set local lock_timeout = '3s';

alter policy office_financial_select on public.campo_rapportini
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.order_campo_assignments oca
       where oca.order_id = campo_rapportini.order_id
         and oca.user_id = (select auth.uid())
         and oca.is_capocantiere
    )
    or (
      private.office_visible_order(order_id)
      and not coalesce(public.utente_e_cliente_esterno(), false)
      and coalesce((private.office_company_rights(company_id) ->> 'personal')::boolean, false)
    )
  );
