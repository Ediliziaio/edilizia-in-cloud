import { useMutation, useQuery } from "@tanstack/react-query";
import { Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { metriche, priorita, type Esiti } from "../../../../supabase/functions/_shared/outreach-esiti";
import { outreachRpc } from "./outreachRpc";

type Report = Esiti & { problemi: { motivo: string; totale: number; dal: string }[] };
const titoli: Record<keyof Esiti, string> = {
  raggiunti: "Contatti raggiunti", risposte: "Risposte umane", interessati: "Interesse o domanda",
  appuntamenti: "Appuntamenti", vinti: "Opportunità vinte", reclami: "Reclami spam",
  rimbalzi: "Rimbalzi definitivi", disiscritti: "Disiscrizioni",
};
const percentuale = new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 2 });

function Analisi({ dati }: { dati: Report }) {
  const ai = useMutation({
    mutationFn: async () => {
      const esiti = Object.fromEntries(metriche.map(k => [k, dati[k]]));
      const { data, error } = await supabase.functions.invoke("outreach-ai-summary", {
        body: { azione: "analizza_conversioni", esiti },
      });
      if (error || !data?.proposta) throw new Error("Analisi AI non disponibile. Riprova più tardi.");
      return String(data.proposta);
    },
  });
  return <div className="space-y-2 border-t pt-3 text-sm">
    <p>{priorita(dati)}</p>
    {dati.raggiunti > 0 && <Button variant="outline" size="sm" disabled={ai.isPending} onClick={() => ai.mutate()}>
      {ai.isPending ? "Analisi in corso…" : "Suggerisci un test con AI"}
    </Button>}
    {ai.isError && <p role="alert">{ai.error.message}</p>}
    {ai.data && <div className="whitespace-pre-line rounded-md bg-muted p-3"><strong>Proposta da valutare</strong><p>{ai.data}</p></div>}
  </div>;
}

export function OutreachEsiti({ companyId, sequenceId }: { companyId: string; sequenceId: string | null }) {
  const q = useQuery({
    queryKey: ["outreach-esiti", companyId, sequenceId],
    queryFn: () => outreachRpc<Report>("outreach_esiti", { p_company: companyId, p_sequence: sequenceId }),
    staleTime: 60_000, refetchInterval: 300_000, retry: false,
  });
  const d = q.data;
  return <Riquadro titolo="Esiti e anomalie" nota="Ultimi 90 giorni" inAttesa={q.isLoading}
    errore={q.isError && "Dati non disponibili. Verifica il servizio e riprova."}
    destra={<Button size="sm" variant="ghost" disabled={q.isFetching} onClick={() => void q.refetch()}>Aggiorna</Button>}>
    {d && <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metriche.map(k => <div key={k} className="rounded-md border p-2">
          <dt className="text-xs text-muted-foreground">{titoli[k]}</dt>
          <dd className="font-semibold tabular-nums">{d[k].toLocaleString("it-IT")}
            {k !== "raggiunti" && d.raggiunti > 0 && <span className="ml-2 text-xs font-normal">{percentuale.format(d[k] / d.raggiunti)}</span>}
          </dd>
        </div>)}
      </dl>
      <p className="text-xs text-muted-foreground">Ogni contatto conta una volta, nell’ultima iscrizione con email inviata. Le percentuali usano i contatti con invio registrato. Dal primo invio dell’iscrizione nel periodo contiamo appuntamenti non annullati, opportunità email outreach vinte e blocchi registrati per indirizzo. Questi eventi possono avere altre cause.</p>
      <div className="space-y-1 text-sm" role="status">
        <h3 className="font-medium">Diagnosi della coda</h3>
        <p className="text-xs text-muted-foreground">Arretrati oltre 24 ore, invii in corso oltre 30 minuti e fallimenti degli ultimi 7 giorni.</p>
        {d.problemi.length === 0 && <p>Nessuna anomalia rilevata entro queste soglie.</p>}
        {d.problemi.map(p => <p key={p.motivo}><strong>{p.totale}</strong> · {p.motivo} · dal {new Date(p.dal).toLocaleString("it-IT")}</p>)}
      </div>
      <Analisi key={JSON.stringify([sequenceId, ...metriche.map(k => d[k])])} dati={d} />
    </div>}
  </Riquadro>;
}
