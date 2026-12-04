/** Controlled native report RLS for payload tests; no new write authority. */
export const authorizationFieldReportFixture = `
CREATE TABLE public.campo_rapportini(id uuid PRIMARY KEY,company_id uuid,user_id uuid,order_id uuid,fasi_lavorate jsonb,materiali_usati jsonb,campi_extra jsonb,invio_operazione_id uuid,updated_at timestamptz DEFAULT now(),stato text DEFAULT 'bozza',pdf_url text,annullato_at timestamptz,role_type text,data_lavoro date,descrizione_lavori text,ore_lavorate numeric,percentuale_avanzamento integer DEFAULT 0);
 ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS percentuale_avanzamento integer DEFAULT 0;
 ALTER TABLE public.campo_rapportini ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE ON public.campo_rapportini TO authenticated;
 CREATE POLICY native_report ON public.campo_rapportini FOR ALL TO authenticated USING(user_id=auth.uid() AND company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND coalesce(nullif(current_setting('authorization.test_native_report',true),''),'true')::boolean) WITH CHECK(user_id=auth.uid() AND company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND coalesce(nullif(current_setting('authorization.test_native_report',true),''),'true')::boolean);
`;
