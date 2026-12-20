import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import type {
  DatiConfronto,
  BaseSub,
} from "@/lib/subappaltatori/confrontoCommessa";

export interface DestinazioneSub {
  companyId: string;
  orderId: string;
  contrattoId: string;
}

export async function carica({
  companyId,
  orderId,
  contrattoId,
}: DestinazioneSub): Promise<DatiConfronto> {
  const [contratto, sal, fatture, ritenute, varianti, quadri, misure, storico] =
    await Promise.all([
      supabase
        .from("contratti_subappalto")
        .select(
          "importo_contrattuale,oneri_sicurezza,acconto_importo,elenco_lavori",
        )
        .eq("company_id", companyId)
        .eq("order_id", orderId)
        .eq("id", contrattoId)
        .single(),
      loadCatalogPages((a, b) =>
        supabase
          .from("sal_subappaltatori")
          .select(
            "id,numero_sal,data_emissione,importo_lordo,oneri_quota,acconto_recuperato,pagato_registrato,ritenuta_importo,importo_netto,stato",
          )
          .eq("company_id", companyId)
          .eq("order_id", orderId)
          .eq("contratto_id", contrattoId)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages((a, b) =>
        supabase
          .from("fatture_ricevute")
          .select(
            "id,numero_fattura,stato,imponibile_totale,totale_documento,tipo_documento,sal_subappaltatore_id,subappalto_acconto",
          )
          .eq("company_id", companyId)
          .eq("contratto_subappalto_id", contrattoId)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages((a, b) =>
        supabase
          .from("ritenute_garanzia")
          .select("id,importo,stato")
          .eq("company_id", companyId)
          .eq("contratto_id", contrattoId)
          .order("id")
          .range(a, b),
      ),
      loadCatalogPages((a, b) =>
        supabase
          .from("subappalto_varianti_contratto")
          .select(
            "id,importo_prima,oneri_prima,importo_dopo,oneri_dopo,motivo,created_at",
          )
          .eq("company_id", companyId)
          .eq("contratto_id", contrattoId)
          .order("created_at")
          .order("id")
          .range(a, b),
      ),
      supabase
        .from("subappalto_quadri_lavori")
        .select("id,revisione,voci,importo_lavori")
        .eq("company_id", companyId)
        .eq("contratto_id", contrattoId)
        .order("revisione", { ascending: false })
        .limit(1),
      loadCatalogPages((a, b) =>
        supabase
          .from("subappalto_misure")
          .select(
            "id,quadro_id,voce_id,quantita_dichiarata,quantita_riconosciuta,importo_riconosciuto,stato,sal_id,data_rilievo,riferimento",
          )
          .eq("company_id", companyId)
          .eq("contratto_id", contrattoId)
          .order("id")
          .range(a, b),
      ),
      supabase
        .from("subappalto_confronti" as never)
        .select("versione,budget,offerta,motivo,inserito_il")
        .eq("company_id", companyId)
        .eq("order_id", orderId)
        .eq("contratto_id", contrattoId)
        .order("versione", { ascending: false })
        .limit(50),
    ]);
  if (contratto.error || quadri.error || storico.error)
    throw contratto.error ?? quadri.error ?? storico.error;
  return {
    contratto: contratto.data,
    sal,
    fatture,
    ritenute,
    varianti,
    quadri: quadri.data,
    misure,
    storico: storico.data,
  } as unknown as DatiConfronto;
}

export function useConfrontoSubappalto(d: DestinazioneSub) {
  const client = useQueryClient();
  const queryKey = [
    "order-supplier-payments",
    "confronto",
    d.companyId,
    d.orderId,
    d.contrattoId,
  ];
  const query = useQuery({ queryKey, queryFn: () => carica(d), retry: 1 });
  const salva = useMutation({
    mutationFn: async (r: Omit<BaseSub, "inserito_il">) => {
      const { error } = await supabase
        .from("subappalto_confronti" as never)
        .insert({
          company_id: d.companyId,
          order_id: d.orderId,
          contratto_id: d.contrattoId,
          ...r,
        } as never);
      if (error)
        throw new Error(
          error.code === "23505"
            ? "Versione già salvata. Ricarica e confronta le modifiche."
            : "Salvataggio non riuscito. Controlla i permessi e riprova.",
        );
    },
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({queryKey:["order-supplier-payments","lotti-ce",d.companyId,d.orderId]}),
    ]),
  });
  return { query, salva };
}
