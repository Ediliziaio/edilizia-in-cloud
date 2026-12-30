import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import type { AnagraficaAzienda } from "@/types/fatturazione";

function opzioniAnagrafica(companyId: ReturnType<typeof useEffectiveCompanyId>) {
  return {
    queryKey: queryKeys.anagraficaAzienda.detail(companyId ?? undefined),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("anagrafica_azienda" as never)
        .select("id,company_id,ragione_sociale,partita_iva,codice_fiscale,forma_giuridica,indirizzo_via,indirizzo_numero_civico,indirizzo_cap,indirizzo_comune,indirizzo_provincia,indirizzo_nazione,codice_sdi,pec,codice_rea,capitale_sociale,numero_iscr_registro_imprese,regime_fiscale,iban_principale,bic_swift,intestatario_conto,nome_banca,logo_url,colore_primario,font_fattura,telefono,email,sito_web,ultimo_numero_fattura,ultimo_numero_nc,ultimo_numero_ddt,ultimo_numero_preventivo,prefisso_fattura,prefisso_nc,prefisso_ddt,prefisso_preventivo,anno_corrente,reset_numeratore_annuale,note_fattura_default,condizioni_pagamento_default,sdi_provider,sdi_configurato,created_at,updated_at,ultimo_numero_proforma,sdi_progressivo_invio,sdi_firma_provider,split_payment_pa,sdi_progressivo_anno,socio_unico,durc_expiry_date,anno_corrente_proforma,prefisso_proforma,anno_corrente_preventivo,anno_corrente_fattura,bollo_virtuale_auto,iva_per_cassa,rivalsa_inps,ritenuta_acconto_default,ritenuta_aliquota_default,ritenuta_causale_default,ritenuta_tipo_default,cassa_previdenziale_default,cassa_tipo_default,cassa_aliquota_default,metodo_pagamento_default,termini_pagamento_default,testo_intro_default,testo_conclusivo_default,tipo_documento_default,rea_ufficio,stato_liquidazione,conservazione_ade_aderito_il,formato_numero,nc_serie_condivisa,anno_corrente_nc,conti_fatturazione,scala_logo,allineamento_logo,email_oggetto_default,email_messaggio_default,anno_corrente_ddt")
        .eq("company_id", companyId!)
        .maybeSingle();

      if (error) throw error;
      return data as unknown as AnagraficaAzienda | null;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  };
}

export function useAnagraficaAzienda() {
  const companyId = useEffectiveCompanyId();
  return useQuery({ ...opzioniAnagrafica(companyId), enabled: !!companyId });
}

// Per azioni occasionali come il download XML, con la stessa cache della scheda.
export function useLeggiAnagraficaAzienda() {
  const companyId = useEffectiveCompanyId();
  const client = useQueryClient();
  return () => companyId ? client.fetchQuery(opzioniAnagrafica(companyId)) : Promise.resolve(null);
}
