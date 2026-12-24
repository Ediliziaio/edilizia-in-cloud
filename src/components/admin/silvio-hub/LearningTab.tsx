/** Apprendimento: fonti citate, ultima analisi dei voti, esempi da verificare, storico delle esecuzioni. */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Zap } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { GroundednessCard } from "./GroundednessCard";
import { LearningReview } from "./LearningReview";

interface LearningLog {
  id: string;
  run_at: string;
  period_start: string;
  period_end: string;
  runs_analyzed: number;
  gold_added: number;
  avoid_added: number;
  promoted_to_memory: number;
  duration_ms: number;
  ok: boolean;
  errors: unknown;
}

export function LearningTab() {
  const queryClient = useQueryClient();

  const logsQuery = useQuery({
    queryKey: ["silvio-self-improvement-log"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_self_improvement_log")
        .select("*")
        .order("run_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as LearningLog[];
    },
  });

  const runMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke(
        "silvio-self-improvement",
        {
          body: { source: "manual_hub", days: 7 },
        },
      );
      if (error) throw error;
      if (data?.ok !== true || Number(data?.errors_count ?? 0) > 0) {
        throw new Error(data?.error ?? `Elaborazione incompleta (${data?.errors_count ?? 0} errori). Controlla lo storico.`);
      }
      return data;
    },
    onSuccess: (data) => {
      const d = data as {
        gold_added?: number;
        avoid_added?: number;
        promoted_to_memory?: number;
      };
      toast.success(
        `Analisi completata: +${d?.gold_added ?? 0} esempi utili, +${d?.avoid_added ?? 0} da evitare, ${d?.promoted_to_memory ?? 0} passati in memoria`,
      );
    },
    onError: (e) =>
      toast.error("Errore durante l'analisi", { description: String(e) }),
    onSettled: () => {
      // Partial runs can have saved data too: refresh on success AND failure.
      queryClient.invalidateQueries({ queryKey: ["silvio-self-improvement-log"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-persona-memory"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-learning-review"] });
    },
  });

  const logs = logsQuery.data ?? [];
  const last = logs[0];

  const errori = (l: LearningLog) => (Array.isArray(l.errors) ? l.errors : []) as { error?: string }[];

  return (
    <>
      <ComandiPagina azioni={
        <Button type="button" variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => runMutation.mutate()} disabled={runMutation.isPending}>
          <Zap aria-hidden="true" className={runMutation.isPending ? "animate-pulse" : ""} />{runMutation.isPending ? "In esecuzione…" : "Esegui ora"}
        </Button>
      } />
      {last && (
        <NumeriPagina titolo="Ultima analisi" destra={<span className="text-xs text-muted-foreground">{format(new Date(last.run_at), "d MMM HH:mm", { locale: it })}</span>} numeri={[
          { nome: "Risposte analizzate", valore: last.runs_analyzed },
          { nome: "Esempi utili", valore: `+${last.gold_added}` },
          { nome: "Da evitare", valore: `+${last.avoid_added}` },
          { nome: "Passati in memoria", valore: last.promoted_to_memory },
        ]} />
      )}
      <p className="px-1 text-xs text-muted-foreground">
        L'analisi guarda le risposte votate dagli utenti negli ultimi 7 giorni e raccoglie esempi utili o da evitare, da verificare qui sotto prima che diventino memoria.
        L'esecuzione automatica dipende dalla configurazione del server: lo storico mostra gli esiti registrati, non conferma che la pianificazione sia attiva.
      </p>

      <LearningReview />
      <GroundednessCard />
      <Riquadro titolo="Storico delle analisi" pieno>
        {logsQuery.isLoading ? (
          <Skeleton className="m-4 h-24" />
        ) : logsQuery.isError ? (
          <Avviso critico className="m-3" azioni={<Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => logsQuery.refetch()}>Riprova</Button>}>
            Impossibile caricare lo storico. Non significa che non ci siano esecuzioni.
          </Avviso>
        ) : logs.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Nessuna esecuzione registrata. Puoi avviarla con «Esegui ora».</p>
        ) : (
          <ElencoTabella
            nome="Storico delle analisi"
            righe={logs}
            chiave={(l) => l.id}
            colonne={[
              { titolo: "Data", cella: (l) => format(new Date(l.run_at), "dd MMM yyyy HH:mm", { locale: it }) },
              { titolo: "Analizzate", numero: true, cella: (l) => l.runs_analyzed },
              { titolo: "Esempi utili", numero: true, cella: (l) => `+${l.gold_added}` },
              { titolo: "Da evitare", numero: true, cella: (l) => `+${l.avoid_added}` },
              { titolo: "In memoria", numero: true, cella: (l) => l.promoted_to_memory },
              { titolo: "Durata", numero: true, cella: (l) => `${(l.duration_ms / 1000).toFixed(1).replace(".", ",")} s` },
              {
                titolo: "Esito", telefono: "destra",
                cella: (l) => l.ok ? <Stato tono="buono">Riuscita</Stato> : errori(l).length === 0 ? <Stato tono="critico">Con errori</Stato> : (
                  <AvvisoInRiga testo="Con errori">
                    <ul className="space-y-1 break-words">
                      {errori(l).slice(0, 5).map((entry, index) => <li key={index}>{String(entry?.error ?? "Errore non specificato").slice(0, 300)}</li>)}
                    </ul>
                  </AvvisoInRiga>
                ),
              },
            ]}
          />
        )}
      </Riquadro>
    </>
  );
}
