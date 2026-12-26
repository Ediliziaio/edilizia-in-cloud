import { costiPerDestinazione, quotaAllocata } from "@/lib/orders/quoteCostoCommessa";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { costiPersonale } from "@/lib/authorization/consultazioniAccess";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { useVociCantiereAzienda } from "@/hooks/useVociCantiereAzienda";
import { partiPerVoce, type MappaContoVoce, type ParteVoce, type VoceParte } from "@/lib/orders/vociCantierePerConto";

// suppliers.tipo non è ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface CostoRiga {
  id: string;
  order_work_phase_id?: string | null;
  mese_competenza?: string | null;
  category?: string | null;
  ripartizione_categorie?: unknown;
  conto_generale_id?: string | null;
  order_id: string | null;
  amount: number | null;
  allocations: unknown;
  purchase_order_id: string | null;
  order_external_team_id: string | null;
  suppliers: { tipo: string | null } | null;
}

/**
 * La parte di un costo che appartiene alla commessa, con la regola di
 * v_ordine_marginalita (costo_diretto): ripartito → la percentuale della
 * commessa; non ripartito → tutto, se il costo è della commessa. Ordini
 * d'acquisto e ditte hanno la loro voce: qui 0.
 */
export function quotaCostoDiretto(c: Pick<CostoRiga, "order_id" | "amount" | "allocations" | "purchase_order_id" | "order_external_team_id">, orderId: string): number {
  if (c.purchase_order_id || c.order_external_team_id) return 0;
  const importo = Number(c.amount) || 0;
  if (Array.isArray(c.allocations) && c.allocations.length > 0) {
    return quotaAllocata(c,orderId);
  }
  return c.order_id === orderId ? importo : 0;
}

/** Le colonne che servono a dividere i costi diretti, per tipo del fornitore e per voce. */
export const CAMPI_COSTO_DIRETTO = "id, order_id, order_work_phase_id, mese_competenza, amount, allocations, purchase_order_id, order_external_team_id, category, ripartizione_categorie, conto_generale_id, suppliers(tipo)";

/** Costi diretti per tipo del fornitore; «nessuno» senza fornitore o senza tipo. */
export function direttiPerTipo(costi: Iterable<CostoRiga>, orderId: string): Record<string, number> {
  const perTipo: Record<string, number> = {};
  for (const c of costi) {
    const q = quotaCostoDiretto(c, orderId);
    if (q === 0) continue;
    const tipo = c.suppliers?.tipo ?? "nessuno";
    perTipo[tipo] = (perTipo[tipo] ?? 0) + q;
  }
  return perTipo;
}

/**
 * Le parti dei costi diretti per voce del conto economico del cantiere: per ogni costo la quota
 * della commessa, divisa per conto di costo (vociCantierePerConto). Con `mappa` vuota vale la
 * mappa di serie. La somma delle parti è la somma delle quote: il totale non si sposta.
 */
export function partiDirettePerVoce(costi: Iterable<CostoRiga>, orderId: string, mappa?: MappaContoVoce | null): Array<ParteVoce & { costoId: string }> {
  const out: Array<ParteVoce & { costoId: string }> = [];
  for (const c of costi) {
    const q = quotaCostoDiretto(c, orderId);
    if (q === 0) continue;
    for (const p of partiPerVoce(c, { mappa, tipoFornitore: c.suppliers?.tipo ?? null, importo: q })) out.push({ ...p, costoId: c.id });
  }
  return out;
}

export function direttiPerVoce(costi: Iterable<CostoRiga>, orderId: string, mappa?: MappaContoVoce | null): Partial<Record<VoceParte, number>> {
  return sommaParti(partiDirettePerVoce(costi, orderId, mappa));
}

function sommaParti(parti: ParteVoce[]) {
  const per: Partial<Record<VoceParte, number>> = {};
  for (const p of parti) per[p.voce] = (Math.round((per[p.voce] ?? 0) * 100) + Math.round(p.importo * 100)) / 100;
  return per;
}

/** I costi diretti della commessa, letti una volta: tipo e voce ne fanno due letture diverse. */
function useCostiDirettiCommessa<T>(orderId: string, abilitato: boolean, select: (costi: CostoRiga[]) => T) {
  const companyId = useEffectiveCompanyId();
  const p = costiPersonale(usePermissions());
  const attivo = abilitato && !!orderId && !!companyId && p.canViewCosts && !p.isLoading && !p.loadError && !p.actionPolicyInvalid;
  return useQuery({
    queryKey: ["company-costs", "commessa-diretti", orderId, companyId, p.actionPermissionsRevision, attivo],
    enabled: attivo,
    staleTime: 60_000,
    select,
    queryFn: async (): Promise<CostoRiga[]> => {
      if (!attivo) throw new Error("Accesso negato");
      const campi = CAMPI_COSTO_DIRETTO;
      const [diretti, ripartiti] = await Promise.all([
        allPaymentRows<CostoRiga>((da, a) => db.from("company_costs").select(campi).eq("company_id", companyId).eq("order_id", orderId).is("annullato_il",null).order("id").range(da, a)),
        allPaymentRows<CostoRiga>((da, a) => db.from("company_costs").select(campi).eq("company_id", companyId)
          .contains("allocations", JSON.stringify([{ order_id: orderId }])).is("annullato_il",null).order("id").range(da, a)),
      ]);
      return costiPerDestinazione(db, [...new Map([...diretti, ...ripartiti].map((c) => [c.id, c])).values()], orderId);
    },
  });
}

/** Costi diretti della commessa (imponibile) per tipo di fornitore; «nessuno» senza fornitore o senza tipo. */
export function useCostiDirettiPerTipo(orderId: string, abilitato: boolean) {
  return useCostiDirettiCommessa(orderId, abilitato, (costi) => direttiPerTipo(costi, orderId));
}

/**
 * Costi diretti della commessa per voce del conto economico, con le scelte dell'azienda.
 * Senza tabella delle scelte (migrazione non applicata) vale la mappa di serie.
 */
export function useCostiDirettiPerVoce(orderId: string, abilitato: boolean) {
  const voci = useVociCantiereAzienda();
  const q = useCostiDirettiCommessa(orderId, abilitato, (costi) => costi);
  const lettura = useMemo(() => {
    if (!q.data) return undefined;
    const parti = partiDirettePerVoce(q.data, orderId, voci.mappa);
    const fonti = new Map(q.data.map(c => [c.id, c]));
    const personale = parti.filter(p => p.voce === "manodopera" && p.importo !== 0).map(p => {
      const costo = fonti.get(p.costoId);
      return { id: p.costoId, conto: p.conto, importo: p.importo,
        fase: costo?.order_work_phase_id ?? null, mese: costo?.mese_competenza?.slice(0,7) ?? null };
    });
    return { data: sommaParti(parti), personale };
  }, [q.data, orderId, voci.mappa]);
  return { data: lettura?.data, personale: lettura?.personale, isLoading: q.isLoading || voci.isLoading, isError: q.isError || voci.isError };
}

/** Il maturato non documentato è già compreso nei costi diretti della vista.
 * Lo riclassifichiamo solo se la differenza è riconciliata esattamente. */
export function scartoDiretti(totale: number, voci?: Partial<Record<VoceParte, number>>) {
  if (!voci) return 0;
  return Math.round((totale - Object.values(voci).reduce<number>((s, v) => s + (v ?? 0), 0)) * 100) / 100;
}

export async function leggiSalIncluso(orderId: string, scarto: number): Promise<number> {
  if (scarto <= 0) return 0;
  const { data, error } = await db.rpc("commessa_sal_sub_incluso", { p_ordine: orderId });
  if (error) throw error;
  return Number(data) === scarto ? scarto : 0;
}
