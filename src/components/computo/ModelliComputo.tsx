import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import ModelliLavoroDialog from "@/components/quotes/ModelliLavoroDialog";
import { daComputo, vociDaModello } from "@/lib/computo/modelliLavoro";
import type { BozzaComputo, VoceEditor } from "@/lib/computo/editorNativo";
import { toast } from "sonner";
export default function ModelliComputo({
  company,
  bozza,
  lordo,
  sicurezza,
  chiudi,
  inserisci,
}: {
  company: string;
  bozza: BozzaComputo;
  lordo: number;
  sicurezza: number;
  chiudi: () => void;
  inserisci: (v: VoceEditor[]) => void;
}) {
  const permessi = usePermissions();
  const { effectiveCompany } = useAuth();
  const consentito =
    effectiveCompany?.id === company &&
    permessi.canViewEmployees &&
    permessi.canViewControlloGestione &&
    permessi.canViewCosts &&
    permessi.canViewMargins;
  const struttura = useCompanyStructure(consentito);
  const profilo = useQuery({
    queryKey: ["profilo-modelli-computo", company],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("preventivo_impostazioni")
        .select(
          "margine_minimo_percentuale,margine_target_default,overhead_percentuale",
        )
        .eq("company_id", company)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    retry: false,
  });
  if (profilo.isLoading)
    return <p role="status">Carico le soglie aziendali…</p>;
  if (profilo.isError)
    return (
      <button type="button" onClick={() => void profilo.refetch()}>
        Impostazioni non disponibili. Riprova
      </button>
    );
  const p = profilo.data;
  return (
    <ModelliLavoroDialog
      company={company}
      struttura={consentito && !struttura.isError ? struttura.data : undefined}
      erroreStruttura={consentito && struttura.isError}
      items={daComputo(bozza.voci)}
      iva={0}
      politica={{
        minimo: p?.margine_minimo_percentuale ?? 15,
        obiettivo: p?.margine_target_default ?? 25,
        struttura: p?.overhead_percentuale ?? 0,
        riserva: 0,
        sconto: 0,
      }}
      documento={{ lordo, sicurezza, sconto: bozza.sconto }}
      chiudi={chiudi}
      aggiungi={(righe) => {
        try {
          if (bozza.voci.length + righe.length > 5000)
            throw new Error("Il computo supererebbe le 5000 lavorazioni.");
          inserisci(vociDaModello(righe));
        } catch (e) {
          toast.error(
            e instanceof Error ? e.message : "Inserimento non riuscito",
          );
          return false;
        }
      }}
    />
  );
}
