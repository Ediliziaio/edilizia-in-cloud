-- BOZZA — NON APPLICATA. Sta qui e non in supabase/migrations/ apposta: un file in quella
-- cartella va in produzione al primo push (CLAUDE.md).
--
-- Previsione a fine lavori: le stime «ancora da spendere» per voce di costo (18/12/2026).
--
-- Oggi le stime scritte in Economia → Margini e costi restano sul browser di chi le scrive
-- (localStorage): non le vedono i colleghi e non c'è traccia di chi ha stimato cosa e quando.
-- Questa tabella le salva: una riga per ogni stima, mai sovrascritta. Vale l'ultima per
-- (commessa, voce); le precedenti sono lo storico, che spiega «cosa è cambiato» nel margine.
--
-- Prima di applicarla:
--   1. verificare che la tabella non esista già:
--        select 1 from information_schema.tables where table_schema='public' and table_name='order_stime_a_finire';
--   2. scegliere la versione dal registro (ls supabase/migrations/<versione>_*.sql deve essere vuoto);
--   3. applicare con apply_migration e riallineare la riga di schema_migrations al nome del file;
--   4. provare la regola con un INSERT … RETURNING vero, da utente dell'azienda, in transazione annullata
--      (blocco in fondo), e leggere v_regole_che_pretendono_la_riga: deve restare vuota.
--
-- Solo aggiunte: nessuna tabella esistente viene toccata, nessuna riga scritta.

CREATE TABLE IF NOT EXISTS public.order_stime_a_finire (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  order_id    uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  -- Le voci del conto economico della commessa (contoEconomicoCommessa.ts → VoceConto).
  voce        text NOT NULL CHECK (voce IN ('materiali','manodopera','subappalti','professionisti','noleggi','cantiere','provvigioni','rimborsi','errori')),
  -- Quanto resta da spendere oltre il maturato e oltre ordini e contratti già firmati. Senza IVA.
  -- NULL = stima tolta: la voce torna «da stimare» (o al residuo del budget).
  importo     numeric(14,2) CHECK (importo IS NULL OR importo >= 0),
  motivo      text,
  creato_da   uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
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
GRANT SELECT, INSERT ON public.order_stime_a_finire TO authenticated;
GRANT ALL ON public.order_stime_a_finire TO service_role;

-- Da fare nella stessa migrazione, dopo averlo verificato sul database:
--   - backup: la tabella ha company_id, quindi admin_catalogo_backup() la prende da sé;
--     controllare che admin_backup_tabelle_scoperte() resti vuota;
--   - purga azienda: ON DELETE CASCADE su companies e orders.

-- PROVA (transazione annullata, utente vero di Demo Azienda 2):
-- begin;
-- set local request.jwt.claims = '{"sub":"<utente>","role":"authenticated"}';
-- set local role authenticated;
-- insert into public.order_stime_a_finire (company_id, order_id, voce, importo, motivo)
-- values ('d2000000-0000-4000-a000-000000000002', '3dcf1bef-7605-8802-9e25-8609a6a01d40', 'manodopera', 1200, 'prova')
-- returning id;                                   -- deve passare
-- select count(*) from public.order_stime_a_finire; -- deve vederla
-- rollback;
