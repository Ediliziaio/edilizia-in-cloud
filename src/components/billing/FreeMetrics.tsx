import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function FreeMetrics() {
  const { data, isError } = useQuery({
    queryKey: ["free-metrics"],
    staleTime: 60000,
    queryFn: async () => {
      const result = await supabase.rpc("free_metrics" as never);
      if (result.error) throw result.error;
      return result.data as unknown as {
        signups: number;
        converted: number;
        grants: number;
      };
    },
  });
  if (!data) {
    return (
      <p>
        {isError ? "Metriche Free non disponibili." : "Caricamento metriche…"}
      </p>
    );
  }
  return (
    <section className="rounded-xl border p-4">
      <h2 className="font-semibold">Dal piano Free al primo acquisto</h2>
      <p className="text-sm">
        {data.signups} aziende registrate · {data.converted}{" "}
        conversioni ({data.signups
          ? (100 * data.converted / data.signups).toFixed(1)
          : "0"}%) · {data.grants} € di credito AI assegnato
      </p>
    </section>
  );
}
