/**
 * Le lingue che l'azienda usa davvero: quelle scelte dalle persone dell'azienda (`profiles.lingua`, la stessa
 * scelta che fa l'operaio da Impostazioni › Lingua e che il titolare gli imposta dalla scheda del dipendente).
 *
 * Non c'è un elenco di lingue per azienda da nessuna parte: l'elenco vero è chi ci lavora. Finché nessuno ha
 * scelto una lingua si offrono tutte quelle dei dizionari, così chi assume un operaio rumeno trova il rumeno
 * prima che l'operaio entri la prima volta.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { LINGUE, linguaDa, type Lingua } from "./lingue";

export const LINGUE_TRADUCIBILI: readonly Lingua[] = LINGUE.filter(l => l.codice !== "it");

export function useLingueAzienda(companyId: string | undefined) {
  return useQuery<Lingua[]>({
    queryKey: ["lingue-azienda", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("lingua").eq("company_id", companyId!).not("lingua", "is", null);
      // Una lettura che non riesce non deve togliere le traduzioni dall'editor: si offrono tutte.
      if (error) return [...LINGUE_TRADUCIBILI];
      const scelte = new Set((data ?? []).map(r => (r as { lingua: string | null }).lingua ?? ""));
      const usate = LINGUE_TRADUCIBILI.filter(l => scelte.has(l.codice));
      // «es-AR» in azienda vuol dire anche lo spagnolo di base: chi traduce vede la radice, non solo la variante.
      for (const l of [...usate]) {
        const base = linguaDa(l.codice.split("-")[0]);
        if (base && base.codice !== "it" && !usate.some(u => u.codice === base.codice)) usate.push(base);
      }
      return usate.length ? usate : [...LINGUE_TRADUCIBILI];
    },
  });
}
