import { useQuery } from "@tanstack/react-query";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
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
  if (!data) return <p className="text-xs text-muted-foreground">{isError ? "Metriche Free non disponibili." : "Caricamento metriche…"}</p>;
  return (
    <NumeriPagina titolo="Dal piano Free al primo acquisto" numeri={[
      { nome: "Aziende registrate", valore: data.signups },
      { nome: "Conversioni", valore: data.converted, dettaglio: `${data.signups ? (100 * data.converted / data.signups).toFixed(1) : "0"}%` },
      { nome: "Credito AI assegnato", valore: `${data.grants} €` },
    ]} />
  );
}
