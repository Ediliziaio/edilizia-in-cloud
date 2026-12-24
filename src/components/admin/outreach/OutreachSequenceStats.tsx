import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import type { CampagnaRiepilogo } from "./campagne/useCampagneOutreach";
import { percentuale } from "./campagne/campagneFasi";
import { Barrette } from "@/components/admin/crm-dashboard/Riquadro";

/**
 * Stato live di una sequenza ("vedere il flusso"): quanti contatti sono iscritti,
 * attivi, completati, hanno risposto, e dove sono nella cadenza (distribuzione
 * per step degli attivi). Su outreach_enrollments. Mostrato quando la sequenza
 * è espansa. Errore tabella mancante → silenzioso (gate gestito dal genitore).
 */

export function OutreachSequenceStats({ sequenceId, campagna }: { sequenceId: string; campagna?: CampagnaRiepilogo }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const q = useQuery({
    queryKey: ["outreach-seq-stats", sequenceId],
    retry: false,
    staleTime: 15_000,
    // Conteggi ESATTI lato database: scaricare le righe e contarle si fermava
    // al tetto di 1000 righe per risposta, e una sequenza da 1.676 iscritti
    // risultava "1000 iscritti · 1000 attivi".
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const conta = async (filtro?: (qb: any) => any) => {
        let qb = db.from("outreach_enrollments").select("id", { count: "exact", head: true }).eq("sequence_id", sequenceId);
        if (filtro) qb = filtro(qb);
        const { count, error } = await qb;
        if (error) throw error;
        return (count ?? 0) as number;
      };
      const [total, active, completed, replied] = await Promise.all([
        conta(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        conta((qb: any) => qb.eq("status", "active")),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        conta((qb: any) => qb.eq("status", "completed")),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        conta((qb: any) => qb.eq("status", "replied")),
      ]);
      const c = { total, active, completed, replied, stopped: Math.max(0, total - active - completed - replied) };
      // Attivi per step: gli step sono pochi, un conteggio ciascuno. L'etichetta
      // è la POSIZIONE nella cadenza (step_order può partire da 0 o da 1).
      const { data: st } = await db.from("outreach_sequence_steps").select("step_order").eq("sequence_id", sequenceId);
      const ordini = [...new Set(((st ?? []) as Array<{ step_order: number }>).map((r) => r.step_order))].sort((a, b) => a - b);
      const perStep = await Promise.all(ordini.map(async (o, i) => [i, await conta(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (qb: any) => qb.eq("status", "active").eq("current_step", o),
      )] as [number, number]));
      return { c, steps: perStep.filter(([, n]) => n > 0) };
    },
  });

  if (q.isLoading) return <div className="py-2"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;
  if (q.error) return null;
  const d = q.data;
  if (!d || d.c.total === 0) {
    return (
      <div className="rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground">
        Nessun contatto nel flusso. Premi <strong>Arruola</strong> per far entrare una lista e avviare la cadenza.
      </div>
    );
  }
  // Il tasso di risposta è sui CONTATTATI, non sugli iscritti: sugli iscritti una
  // lista da 31.000 con 900 email partite sembrava non rispondere mai.
  const numeri: [string, string][] = [
    ["Iscritti", it(d.c.total)], ["Attivi", it(d.c.active)], ["Completati", it(d.c.completed)], ["Risposte", it(d.c.replied)],
    ...(d.c.stopped > 0 ? [["Fermati", it(d.c.stopped)] as [string, string]] : []),
    ...(campagna && campagna.contattati > 0 ? [["Contattati che rispondono", percentuale(campagna.risposte, campagna.contattati)] as [string, string]] : []),
  ];
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3">
      <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
        {numeri.map(([nome, valore]) => <div key={nome} className="flex gap-1.5"><dt className="text-muted-foreground">{nome}</dt><dd className="font-semibold tabular-nums">{valore}</dd></div>)}
      </dl>
      {d.steps.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Attivi per email</p>
          <Barrette righe={d.steps.map(([step, n]) => ({ nome: `Email ${step + 1}`, valore: n }))} />
        </div>
      )}
    </div>
  );
}

const it = (n: number) => n.toLocaleString("it-IT", { useGrouping: "always" });
