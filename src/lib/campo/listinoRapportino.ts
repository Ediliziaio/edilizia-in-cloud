import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { rapportinoMaterialUnit } from "./rapportinoMaterials";

export type ProdottoCampo = { id: string; nome: string; codice?: string | null; unit_of_measure: string | null };

export function useListinoRapportino(companyId: string | null | undefined, abilitato: boolean) {
  return useQuery({
    queryKey: ["campo-prodotti-listino-rapportino", companyId],
    enabled: !!companyId && abilitato,
    staleTime: 300_000,
    retry: false,
    queryFn: () => loadCatalogPages<ProdottoCampo>((da, a) => supabase.from("article_families")
      .select("id, nome, codice, unit_of_measure")
      .eq("company_id", companyId!).is("deleted_at", null).eq("attivo", true)
      .order("nome").order("id").range(da, a)),
  });
}

export const etichettaProdottoCampo = (p: ProdottoCampo) => p.codice?.trim() ? p.nome + " · " + p.codice.trim() : p.nome;

export function materialeDaTesto(testo: string, prodotti: ProdottoCampo[]) {
  const chiave = testo.trim().toLowerCase();
  const candidati = prodotti.filter(p => [p.nome, p.codice, etichettaProdottoCampo(p)]
    .some(valore => valore?.trim().toLowerCase() === chiave));
  const unico = candidati.length === 1 ? candidati[0] : undefined;
  return {
    nome: unico?.nome ?? testo.trim(),
    unita: rapportinoMaterialUnit(unico?.unit_of_measure),
    ...(unico ? { article_family_id: unico.id } : {}),
  };
}
