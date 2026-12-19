-- Previsione a fine lavori: le stime «ancora da spendere» per voce di costo, salvate.
--
-- Fino a oggi le stime scritte in Economia → Margini e costi restavano sul browser di chi le
-- scriveva (localStorage): i colleghi non le vedevano e non c'era traccia di chi aveva stimato
-- cosa e quando. Una riga per ogni stima, mai sovrascritta: vale l'ultima per (commessa, voce),
-- le precedenti sono lo storico.
--
-- Solo aggiunte: nessuna tabella esistente viene toccata, nessuna riga scritta.
-- Backup: la tabella ha company_id, admin_catalogo_backup() la prende da sé.
-- Purga: ON DELETE CASCADE su companies e orders.

CREATE TABLE IF NOT EXISTS public.order_stime_a_finire (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  order_id    uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  -- Le voci del conto economico della commessa (contoEconomicoCommessa.ts → VoceConto).
  voce        text NOT NULL CHECK (voce IN ('materiali','manodopera','subappalti','professionisti','noleggi','cantiere','struttura','da_classificare','provvigioni','rimborsi','errori')),
  -- Quanto resta da spendere oltre il maturato e oltre ordini e contratti già firmati. Senza IVA.
  -- NULL = stima tolta: la voce torna «da stimare» (o al residuo del budget).
  importo     numeric(14,2) CHECK (importo IS NULL OR importo >= 0),
  motivo      text,
  -- Senza chiave esterna su auth.users: togliere un utente non deve essere bloccato dalle sue stime.
  creato_da   uuid NOT NULL DEFAULT auth.uid(),
  creato_il   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.order_stime_a_finire IS
  'Previsione a fine lavori: stime «ancora da spendere» per voce di costo. Una riga per stima, mai modificata: vale l''ultima per (order_id, voce), le altre sono lo storico.';

CREATE INDEX IF NOT EXISTS order_stime_a_finire_ultima ON public.order_stime_a_finire (order_id, voce, creato_il DESC);
CREATE INDEX IF NOT EXISTS order_stime_a_finire_azienda ON public.order_stime_a_finire (company_id);

ALTER TABLE public.order_stime_a_finire ENABLE ROW LEVEL SECURITY;

-- Le regole guardano solo company_id, una colonna della riga: nessuna funzione rilegge la riga
-- per id, quindi la RETURNING dell'INSERT passa («La riga appena creata non esiste ancora»).
DROP POLICY IF EXISTS order_stime_a_finire_lettura ON public.order_stime_a_finire;
CREATE POLICY order_stime_a_finire_lettura ON public.order_stime_a_finire
  FOR SELECT TO authenticated
  USING (public.puo_vedere_costi(company_id));

DROP POLICY IF EXISTS order_stime_a_finire_scrittura ON public.order_stime_a_finire;
CREATE POLICY order_stime_a_finire_scrittura ON public.order_stime_a_finire
  FOR INSERT TO authenticated
  WITH CHECK (
    creato_da = (SELECT auth.uid())
    AND public.puo_vedere_costi(company_id)
    AND public.has_permission_for_company((SELECT auth.uid()), 'can_edit_orders', company_id)
    -- la commessa è di quell'azienda: non si scrive una stima sulla commessa di un altro
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.company_id = order_stime_a_finire.company_id)
  );
-- Niente UPDATE e niente DELETE: una stima sbagliata si corregge scrivendone un'altra.

REVOKE ALL ON public.order_stime_a_finire FROM PUBLIC, anon;
-- Le tabelle nuove nascono con tutti i permessi ad authenticated: UPDATE e DELETE si tolgono
-- apertamente, non basta che nessuna regola li consenta.
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.order_stime_a_finire FROM authenticated;
GRANT SELECT, INSERT ON public.order_stime_a_finire TO authenticated;
GRANT ALL ON public.order_stime_a_finire TO service_role;
