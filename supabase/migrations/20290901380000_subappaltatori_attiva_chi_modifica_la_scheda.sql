-- Subappaltatori: attiva e disattiva chi può modificare la scheda della ditta, non solo il titolare (10/12/2026).
--
-- Il difetto: in Manodopera e Mezzi → Subappaltatori, «Attiva»/«Disattiva» scrivono `subappaltatori.is_active`
-- (l'anagrafica), che si poteva modificare solo con il ruolo company_admin o super_admin. Chi ha il permesso
-- di modificare la scheda (`subappaltatori_sicurezza`, regola `commercial_ancestor_access … 'edit'`) poteva
-- cambiarla ed eliminarla, ma non disattivarla: «Nessun subappaltatore aggiornato: non hai il permesso»
-- (Impresa Vulcano, utente staff).
--
-- Ora l'anagrafica si modifica anche da chi può modificare la scheda che la cita, nella stessa azienda.
-- Inserimento ed eliminazione restano come prima.

DROP POLICY IF EXISTS subappaltatori_modifica_da_scheda ON public.subappaltatori;
CREATE POLICY subappaltatori_modifica_da_scheda ON public.subappaltatori
  FOR UPDATE TO authenticated
  USING (
    company_id = (SELECT public.get_user_company_id((SELECT auth.uid())))
    AND NOT (SELECT public.utente_e_cliente_esterno())
    AND EXISTS (SELECT 1 FROM public.subappaltatori_sicurezza s
                 WHERE s.campo_subappaltatore_id = subappaltatori.id
                   AND s.company_id = subappaltatori.company_id
                   AND public.commercial_ancestor_access(s.company_id, to_jsonb(s.*), 'edit'))
  )
  WITH CHECK (
    company_id = (SELECT public.get_user_company_id((SELECT auth.uid())))
    AND NOT (SELECT public.utente_e_cliente_esterno())
  );
