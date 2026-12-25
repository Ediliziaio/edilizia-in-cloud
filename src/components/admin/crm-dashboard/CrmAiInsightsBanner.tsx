/**
 * Banner "Riepilogo AI" della Dashboard commerciale.
 *
 * Riceve dalla pagina lo snapshot delle metriche già calcolate (`metrics`) e,
 * SU RICHIESTA (bottone — niente chiamate AI automatiche ad ogni caricamento),
 * invoca l'edge function crm-ai-insights che restituisce 3-5 insight azionabili.
 * Best-effort: errori/funzione non deployata → messaggio neutro, niente crash.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Sparkles, Loader2, RefreshCw, Lightbulb } from "lucide-react";
import { Riquadro } from "./Riquadro";

export function CrmAiInsightsBanner({ metrics }: { metrics: Record<string, unknown> }) {
  const [insights, setInsights] = useState<string[] | null>(null);
  const [errored, setErrored] = useState(false);

  const m = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke<{ insights?: string[] }>("crm-ai-insights", {
        body: { metrics },
      });
      if (error) throw error;
      return Array.isArray(data?.insights) ? data.insights : [];
    },
    onSuccess: (d) => {
      setInsights(d);
      setErrored(false);
    },
    onError: () => setErrored(true),
  });

  return (
    <Riquadro titolo="Riepilogo AI del periodo" icona={Sparkles}
      nota={!insights && !m.isPending && (errored ? "Riepilogo AI non disponibile al momento." : "I numeri della pagina letti dall'AI: rischi, opportunità e prossime mosse, in 3-5 frasi.")}
      destra={
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => m.mutate()} disabled={m.isPending}>
          {m.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : insights ? <RefreshCw aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          {insights ? "Rigenera" : "Genera"}
        </Button>
      }>
      {m.isPending ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> L'AI sta leggendo i tuoi numeri…</p>
      ) : insights && insights.length > 0 ? (
        <ul className="space-y-1.5 text-sm">
          {insights.map((s, i) => (
            <li key={i} className="flex gap-2"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" /><span>{s}</span></li>
          ))}
        </ul>
      ) : insights ? (
        <p className="text-sm text-muted-foreground">Non ci sono ancora abbastanza dati per un riepilogo utile.</p>
      ) : null}
    </Riquadro>
  );
}
