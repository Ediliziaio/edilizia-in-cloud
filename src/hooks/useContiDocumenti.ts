import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ContoGenerale } from "@/hooks/useContoGeneraleFattura";

export interface ContoDocumento {
  tipo: "ricevuta" | "emessa"; id: string; costo_id?: string | null;
  conto?: ContoGenerale | null; conti?: ContoGenerale[]; categoria_storica?: string | null; per_riga?: boolean;
}
export interface FontiConti { ricevute?: string[]; emesse?: string[]; costi?: string[] }
export const etichettaContoDocumento = (d: ContoDocumento, t: (s: string) => string = s => s): string => {
  const conti = d.conti ?? (d.conto ? [d.conto] : []);
  const label = conti.map(c => `${c.codice} · ${c.descrizione}`).join("; ");
  return d.per_riga ? `${t("Conti per riga")}${label ? ` · ${t("generale")} ${label}` : ""}` : label || (d.categoria_storica ? `${d.categoria_storica} · ${t("categoria storica")}` : t("Da classificare"));
};
const rpc = supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> & { abortSignal?: (signal: AbortSignal) => PromiseLike<{ data: unknown; error: unknown }> } };
export async function leggiContiDocumenti(companyId: string, fonti: FontiConti, signal?: AbortSignal): Promise<ContoDocumento[]> {
  const refs = (["ricevute", "emesse", "costi"] as const).flatMap(tipo => [...new Set(fonti[tipo] ?? [])].sort().map(id => ({ tipo, id })));
  const result: ContoDocumento[] = [];
  for (let i = 0; i < refs.length; i += 100) {
    signal?.throwIfAborted();
    const lotto = refs.slice(i, i + 100);
    const richiesta = rpc.rpc("documenti_conti_elenco", {
      p_company: companyId, p_ricevute: lotto.filter(r => r.tipo === "ricevute").map(r => r.id),
      p_emesse: lotto.filter(r => r.tipo === "emesse").map(r => r.id), p_costi: lotto.filter(r => r.tipo === "costi").map(r => r.id),
    });
    const { data, error } = await (signal && richiesta.abortSignal ? richiesta.abortSignal(signal) : richiesta);
    signal?.throwIfAborted();
    if (error) throw error;
    if (!Array.isArray(data) || data.some(d => !d || typeof d.id !== "string" || !["ricevuta", "emessa"].includes(d.tipo))) throw new Error("Conti dei documenti non disponibili");
    result.push(...data as ContoDocumento[]);
  }
  return [...new Map(result.map(d => [`${d.tipo}:${d.id}`, d])).values()];
}
export function useContiDocumenti(companyId: string | null | undefined, fonti: FontiConti, enabled = true) {
  const ricevute = [...new Set(fonti.ricevute ?? [])].sort(); const emesse = [...new Set(fonti.emesse ?? [])].sort(); const costi = [...new Set(fonti.costi ?? [])].sort();
  return useQuery({ queryKey: ["contabilita-generale", companyId, "conti-documenti", ricevute, emesse, costi],
    enabled: !!companyId && enabled && ricevute.length + emesse.length + costi.length > 0,
    queryFn: ({ signal }) => leggiContiDocumenti(companyId!, { ricevute, emesse, costi }, signal), staleTime: 60_000,
  });
}
