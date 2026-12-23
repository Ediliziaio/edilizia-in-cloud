import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { applicaAspettoATutti, leggiModelliPdf, salvaModelloPdf } from "@/lib/modelliPdf/repository";
import { aspettoDelModello, type ModelloPdf, type TipoModelloPdf } from "@/lib/modelliPdf/catalogo";
export function useDocumentPdfTemplates() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["modelli-pdf-documenti", companyId],
    enabled: !!companyId,
    queryFn: () => leggiModelliPdf(companyId!),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const save = async (
    tipo: TipoModelloPdf,
    config: ModelloPdf,
    versione: string | null,
  ) => {
    if (!companyId) throw new Error("Azienda non disponibile");
    const saved = await salvaModelloPdf(companyId, tipo, config, versione);
    await qc.invalidateQueries({
      queryKey: ["modelli-pdf-documenti", companyId],
    });
    return saved;
  };
  const applicaATutti = async (origine: TipoModelloPdf, modello: ModelloPdf) => {
    if (!companyId) throw new Error("Azienda non disponibile");
    try {
      return await applicaAspettoATutti(companyId, origine, aspettoDelModello(modello));
    } finally {
      await qc.invalidateQueries({ queryKey: ["modelli-pdf-documenti", companyId] });
    }
  };
  return { ...query, save, applicaATutti };
}
