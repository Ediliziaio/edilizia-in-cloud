/**
 * Il preventivo dietro al computo: le righe nate da una voce del computo (`computo_voce_id`)
 * hanno ancora la quantità della voce? Se la pianta o il computo sono cambiati dopo, il
 * preventivo è vecchio: si aggiorna (bozza) o se ne fa una revisione aggiornata (già inviato
 * o firmato: il documento mandato al cliente non si tocca).
 * Si confronta solo la quantità: il prezzo del preventivo l'impresa lo può aver cambiato apposta.
 */
import { pagineArchivio } from "@/lib/computo/pagineArchivio";
import { arrotondaDecimale } from "@/lib/computo/editorNativo";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface RigaPreventivo {
  id: string;
  name: string | null;
  quantity: number;
  unit_price: number;
  discount_percent: number | null;
  computo_voce_id: string | null;
}

export interface VoceAttuale { id: string; quantita: number | null; descrizione_breve: string | null }

export interface RigaVecchia {
  riga: RigaPreventivo;
  nuova: number;
  differenzaImporto: number;
}

export function righeVecchie(righe: readonly RigaPreventivo[], voci: readonly VoceAttuale[]): RigaVecchia[] {
  const perId = new Map(voci.map((v) => [v.id, v]));
  const out: RigaVecchia[] = [];
  for (const r of righe) {
    const v = r.computo_voce_id ? perId.get(r.computo_voce_id) : undefined;
    if (!v || v.quantita == null) continue;
    if (r.quantity == null || !Number.isFinite(Number(v.quantita))) continue;
    const nuova = arrotondaDecimale(Number(v.quantita));
    if (nuova === Number(r.quantity)) continue;
    const prezzo = Number(r.unit_price) * (1 - Number(r.discount_percent ?? 0) / 100);
    out.push({ riga: r, nuova, differenzaImporto: arrotondaDecimale(arrotondaDecimale(nuova * prezzo) - arrotondaDecimale(Number(r.quantity) * prezzo)) });
  }
  return out;
}

export function usePreventivoEComputo(quoteId: string | undefined, companyId: string | undefined) {
  return useQuery({
    queryKey: ["preventivo-e-computo", quoteId, companyId],
    enabled: !!quoteId && !!companyId,
    staleTime: 30_000,
    queryFn: async () => {
      const righe = await pagineArchivio((da, a) => supabase.from("quote_items")
        .select("id, name, quantity, unit_price, discount_percent, computo_voce_id")
        .eq("quote_id", quoteId!).eq("company_id", companyId!).not("computo_voce_id", "is", null)
        .order("id").range(da, a));
      const ids = [...new Set((righe ?? []).map((r) => r.computo_voce_id!).filter(Boolean))];
      if (!ids.length) return { righe: [] as RigaPreventivo[], vecchie: [] as RigaVecchia[] };
      const voci: VoceAttuale[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error: e2 } = await supabase.from("computo_voci_estratte")
          .select("id, quantita, descrizione_breve").eq("company_id", companyId!).in("id", ids.slice(i, i + 200));
        if (e2) throw new Error("Voci del computo non disponibili.");
        voci.push(...((data ?? []) as VoceAttuale[]));
      }
      const r = (righe ?? []) as RigaPreventivo[];
      return { righe: r, vecchie: righeVecchie(r, voci) };
    },
  });
}

/** Aggiorna le quantità delle righe di un preventivo (i totali li ricalcola il database). */
export async function aggiornaQuantita(quoteId: string, companyId: string, righe: readonly RigaVecchia[]) {
  const variazioni = righe.map(({riga, nuova}) => ({
    voce: riga.computo_voce_id, prima: riga.quantity, dopo: nuova,
    prezzo: riga.unit_price, sconto: riga.discount_percent,
  }));
  const { data, error } = await supabase.rpc("aggiorna_quantita_da_computo", {
    p_quote_id: quoteId, p_company_id: companyId, p_variazioni: variazioni,
  });
  if (error || data !== righe.length) throw new Error("Aggiornamento non confermato. Ricarica il preventivo e verifica le quantità.");
}
