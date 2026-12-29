-- Difetto 106: a gennaio fatture, note di credito, preventivi e pro forma ripartono da 1, le bolle no
-- (la prima del 2027 sarebbe stata DDT-2027-0016). Ora anche le bolle hanno l'anno della serie.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Il valore iniziale vale anche per le aziende che ci sono già: il contatore di oggi è di quest'anno.
ALTER TABLE public.anagrafica_azienda
  ADD COLUMN IF NOT EXISTS anno_corrente_ddt integer DEFAULT (extract(year from (now() at time zone 'Europe/Rome')))::integer;

CREATE OR REPLACE FUNCTION public.genera_numero_documento_native(p_company_id uuid, p_tipo text, p_anno integer DEFAULT (EXTRACT(year FROM now()))::integer)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_prefisso text; v_contatore integer; v_ana public.anagrafica_azienda%rowtype; v_condivisa boolean; v_formato text;
begin
  select * into v_ana from public.anagrafica_azienda where company_id = p_company_id for update;
  if not found then raise exception 'Anagrafica azienda non trovata per company_id: %', p_company_id; end if;
  v_condivisa := (p_tipo = 'nota_credito' and coalesce(v_ana.nc_serie_condivisa, false));
  case p_tipo
    when 'fattura', 'fattura_pa', 'autofattura', 'nota_debito', 'fattura_riepilogativa',
         'reverse_charge_interno','integrazione_servizi_estero', 'integrazione_beni_ue', 'integrazione_beni_extra_ue' then
      v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
      if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_fattura = 1, anno_corrente_fattura = p_anno where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
      end if;
    when 'nota_credito' then
      if v_condivisa then
        v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
        if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
          update public.anagrafica_azienda set ultimo_numero_fattura = 1, anno_corrente_fattura = p_anno where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
        else
          update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
        end if;
      else
        v_prefisso := coalesce(v_ana.prefisso_nc, 'NC');
        -- come le fatture: a inizio anno la serie delle note riparte da 1
        if p_anno < coalesce(v_ana.anno_corrente_nc, p_anno) then
          -- Datata a un anno già chiuso: il numero seguente di quell'anno, senza toccare il contatore.
          select coalesce(max(d.numero_progressivo), 0) + 1 into v_contatore from public.documenti_fiscali d
           where d.company_id = p_company_id and d.tipo = 'nota_credito' and d.anno = p_anno and d.numero not like 'Bozza %';
        elsif coalesce(v_ana.anno_corrente_nc, 0) < p_anno then
          update public.anagrafica_azienda set ultimo_numero_nc = 1, anno_corrente_nc = p_anno where company_id = p_company_id returning ultimo_numero_nc into v_contatore;
        else
          update public.anagrafica_azienda set ultimo_numero_nc = coalesce(ultimo_numero_nc, 0) + 1 where company_id = p_company_id returning ultimo_numero_nc into v_contatore;
        end if;
      end if;
    when 'ddt' then
      v_prefisso := coalesce(v_ana.prefisso_ddt, 'DDT');
      -- Come le altre serie: a inizio anno riparte da 1. Senza anno della serie si prosegue, per non ripetere numeri.
      if p_anno < coalesce(v_ana.anno_corrente_ddt, p_anno) then
        select coalesce(max(d.numero_progressivo), 0) + 1 into v_contatore from public.documenti_fiscali d
         where d.company_id = p_company_id and d.tipo = 'ddt' and d.anno = p_anno;
      elsif coalesce(v_ana.anno_corrente_ddt, p_anno) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_ddt = 1, anno_corrente_ddt = p_anno where company_id = p_company_id returning ultimo_numero_ddt into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_ddt = coalesce(ultimo_numero_ddt, 0) + 1, anno_corrente_ddt = p_anno where company_id = p_company_id returning ultimo_numero_ddt into v_contatore;
      end if;
    when 'preventivo' then
      v_prefisso := coalesce(v_ana.prefisso_preventivo, 'PRV');
      if coalesce(v_ana.anno_corrente_preventivo, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_preventivo = 1, anno_corrente_preventivo = p_anno where company_id = p_company_id returning ultimo_numero_preventivo into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_preventivo = ultimo_numero_preventivo + 1 where company_id = p_company_id returning ultimo_numero_preventivo into v_contatore;
      end if;
    when 'proforma' then
      v_prefisso := coalesce(v_ana.prefisso_proforma, 'PF');
      if coalesce(v_ana.anno_corrente_proforma, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_proforma = 1, anno_corrente_proforma = p_anno where company_id = p_company_id returning ultimo_numero_proforma into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_proforma = ultimo_numero_proforma + 1 where company_id = p_company_id returning ultimo_numero_proforma into v_contatore;
      end if;
    else
      v_prefisso := 'DOC';
      update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
  end case;
  -- Il modello vale per la serie delle fatture E per quella delle note di credito
  -- (sia condivisa sia propria). DDT, preventivi e proforma restano al predefinito.
  if p_tipo in ('fattura','fattura_pa','autofattura','nota_debito','fattura_riepilogativa',
                'reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue',
                'nota_credito') then
    v_formato := v_ana.formato_numero;
  end if;
  return public.formatta_numero_documento(v_formato, v_prefisso, v_contatore, p_anno);
end;
$function$;

-- Cancellare a gennaio una bozza di bolla dell'anno prima non deve scalare il contatore nuovo.
DO $$
DECLARE
  f regprocedure; def text; nuova text;
  -- Il suffisso delle copie private è l'OID della funzione pubblica, diverso in ogni database.
  v_oid oid := to_regprocedure('public.rilascia_numero_documento(uuid)')::oid;
  copie regprocedure[];
BEGIN
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Funzione rilascia_numero_documento non trovata'; END IF;
  SELECT array_agg(p.oid::regprocedure) INTO copie FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'private' AND p.proname IN ('commercial_raw_rpc_' || v_oid, 'commercial_rls_rpc_' || v_oid);
  FOREACH f IN ARRAY coalesce(copie, ARRAY[v_oid::regprocedure])
  LOOP
    def := pg_get_functiondef(f);
    CONTINUE WHEN def LIKE '%anno_corrente_ddt%';
    nuova := regexp_replace(def,
      '(SET ultimo_numero_ddt = ultimo_numero_ddt - 1\s+WHERE company_id = v_company_id)(\s+)(AND ultimo_numero_ddt = v_progressivo)',
      '\1\2AND coalesce(anno_corrente_ddt, v_anno) = v_anno\2\3');
    IF nuova = def THEN RAISE EXCEPTION '%: punto da correggere non trovato', f; END IF;
    EXECUTE nuova;
  END LOOP;
END $$;
