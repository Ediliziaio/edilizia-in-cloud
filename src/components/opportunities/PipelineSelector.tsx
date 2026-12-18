import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCount } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Pipeline {
  id: string;
  name: string;
}

/** Le aperte di ogni pipeline, contate dal database solo quando si apre la tendina. */
function useAperteDellePipeline(pipelines: Pipeline[], attivo: boolean) {
  const ids = pipelines.map((p) => p.id);
  return useQuery({
    queryKey: ["opportunities", "aperte-per-pipeline", ids],
    enabled: attivo && ids.length > 1,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const righe = await Promise.all(ids.map(async (id) => {
        const { count, error } = await supabase
          .from("marketing_opportunities")
          .select("id", { count: "exact", head: true })
          .eq("pipeline_id", id)
          .eq("status", "open")
          .is("deleted_at", null)
          .abortSignal(signal);
        if (error) throw error;
        return [id, count ?? 0] as const;
      }));
      return Object.fromEntries(righe) as Record<string, number>;
    },
  });
}

export function PipelineSelector({ pipelines, value, onChange }: {
  pipelines: Pipeline[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const { data: aperte } = useAperteDellePipeline(pipelines, aperta);
  return (
    <Select value={value || ""} onValueChange={onChange} onOpenChange={setAperta}>
      <SelectTrigger aria-label={t("Pipeline commerciale")} className="h-11 w-full min-w-0 text-base md:h-8 md:w-[220px] md:text-xs">
        <SelectValue placeholder={t("Seleziona pipeline")} />
      </SelectTrigger>
      <SelectContent>
        {pipelines.map((p) => {
          const n = aperte?.[p.id];
          return (
            // Il numero sta in un ::after: dentro il testo della voce finirebbe
            // anche nel campo chiuso e nella ricerca.
            <SelectItem
              key={p.id}
              value={p.id}
              title={n == null ? undefined : `${formatCount(n)} ${t("Aperte")}`}
              data-aperte={n == null ? undefined : formatCount(n)}
              className={n == null ? undefined
                : `after:ml-auto after:pl-4 after:text-xs after:tabular-nums after:text-muted-foreground after:content-[attr(data-aperte)] ${n === 0 ? "text-muted-foreground" : ""}`}
            >
              {p.name}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
