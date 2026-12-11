/**
 * Prezzi "Il mio listino" per l'abbinamento nel computo Ristrutturazione — equivalente di
 * `src/lib/computo/listinoPrezziAzienda.ts`, ma legge `rst_listino_voci`
 * (il listino lavorazioni di Ristrutturazione) invece di `rst_listino_voci`.
 */
import { supabase } from "@/integrations/supabase/client";
import { rankCatalogueReferences } from "../../../supabase/functions/_shared/quoteCatalogue";
import type { QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";
import { propostaAbbinamentoRst } from "./abbinaPrezziRst";
import type { RstComputoVoce } from "@/types/ristrutturazione";

export async function leggiPrezziAziendaRst(companyId: string, voce: RstComputoVoce, signal: AbortSignal): Promise<QuoteChatReference[]> {
  const parole = propostaAbbinamentoRst(voce).title
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !/^(?:per|con|del|della|delle|dei|degli|una|uno|nuov[oaie]|esistent[ei])$/i.test(p))
    .slice(0, 2);
  if (!companyId || !parole.length) throw new Error("Descrizione o azienda mancante");
  const pattern = `%${parole.map((p) => (p.length >= 5 ? p.replace(/[aeio]$/i, "") : p)).join("%")}%`;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const { data, error } = await supabase
    .from("rst_listino_voci")
    .select("id,company_id,codice,descrizione,unita_misura,prezzo_unitario")
    .eq("company_id", companyId)
    .ilike("descrizione", pattern)
    .order("id")
    .limit(40)
    .abortSignal(deadline);
  signal.throwIfAborted();
  if (error) throw new Error("Listino aziendale non disponibile");
  const refs: QuoteChatReference[] = (data ?? []).filter((r) => r.company_id === companyId).map((r) => ({
    id: r.id,
    sourceId: companyId,
    code: r.codice || r.id,
    description: r.descrizione,
    unit: r.unita_misura ?? "",
    price: r.prezzo_unitario == null ? null : Number(r.prezzo_unitario),
    sourceName: "Il mio listino",
    edition: null as null,
  }));
  return rankCatalogueReferences(refs, [propostaAbbinamentoRst(voce)]).slice(0, 6);
}
