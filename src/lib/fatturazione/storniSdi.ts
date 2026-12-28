import { supabase } from "@/integrations/supabase/client";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { faseSdi, type StornoSdi } from "./sdiCassetto";

/** L'elenco la aspetta: se tarda si va avanti con gli avvisi di sempre. */
const ATTESA_MS = 6_000;

/**
 * Le fatture mai inviate allo SDI e stornate per intero (28/12/2026). Decide il database
 * (`fatture_stornate_non_inviate`), così scheda, elenchi, commessa e Silvio dicono la stessa cosa.
 * Se la lettura non riesce non si toglie nessun avviso: resta «Da inviare SDI», com'è sempre stato.
 */
export async function storniSdi(companyId: string, documenti?: string[]): Promise<Map<string, StornoSdi>> {
  try {
    const { data, error } = await withAbortableClientTimeout(
      () => supabase.rpc("fatture_stornate_non_inviate" as never, { p_company_id: companyId, p_documenti: documenti ?? null } as never),
      "Lettura degli storni", ATTESA_MS);
    if (error) throw error;
    return new Map(((data ?? []) as unknown as { documento_id: string; esito: StornoSdi }[]).map((r) => [r.documento_id, r.esito]));
  } catch (e) {
    console.warn("[storniSdi] lettura non riuscita: gli avvisi restano", e);
    return new Map();
  }
}

/** Si chiede solo per chi può esserlo: una nota di credito, o una fattura già stornata, ancora da inviare. */
const daChiedere = (d: DocumentoFiscale) =>
  d.origine !== "importata" && (d.tipo === "nota_credito" || d.stato === "stornata" || (d.stornato ?? 0) > 0) && faseSdi(d)?.fase === "da_inviare";

export async function conStornoSdi(companyId: string, documenti: DocumentoFiscale[]): Promise<DocumentoFiscale[]> {
  const ids = documenti.filter(daChiedere).map((d) => d.id);
  if (!ids.length) return documenti;
  const storni = await storniSdi(companyId, ids);
  return storni.size ? documenti.map((d) => (storni.has(d.id) ? { ...d, storno_sdi: storni.get(d.id) } : d)) : documenti;
}
