/**
 * CrmVelocityCard — gli stadi di UNA pipeline: quante trattative aperte, quante ferme
 * oltre la soglia dello stadio, quanti giorni ci passano in media.
 *
 * Prima elencava insieme gli stadi di tutte le pipeline (24 righe viola) e contava i
 * giorni fino a oggi anche per le trattative già chiuse, che così invecchiavano per sempre.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Layers, Loader2 } from "lucide-react";

const GIORNO = 86_400_000;

export function CrmVelocityCard({ companyId }: { companyId: string }) {
  const [nowMs] = useState(() => Date.now());
  const [scelta, setScelta] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["crm-dash", "velocity", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      const [stadi, pipeline, opps, storia] = await Promise.all([
        supabase.from("marketing_pipeline_stages").select("id,name,position,pipeline_id,stalled_threshold_days").eq("company_id", companyId).order("position"),
        supabase.from("marketing_pipelines").select("id,name").eq("company_id", companyId).order("position"),
        leggiTutteLeRighe<{ id: string; status: string | null; stage_id: string | null; pipeline_id: string | null; stage_changed_at: string | null; won_at: string | null; lost_at: string | null }>((da, a) =>
          supabase.from("marketing_opportunities").select("id,status,stage_id,pipeline_id,stage_changed_at,won_at,lost_at").eq("company_id", companyId).is("deleted_at", null).order("id").range(da, a)),
        leggiTutteLeRighe<{ opportunity_id: string; stage_id: string | null; entered_at: string }>((da, a) =>
          supabase.from("marketing_opportunity_stage_history").select("opportunity_id,stage_id,entered_at").eq("company_id", companyId).order("id").range(da, a)),
      ]);
      if (stadi.error) throw stadi.error;
      if (pipeline.error) throw pipeline.error;
      return { stadi: stadi.data ?? [], pipeline: pipeline.data ?? [], opps, storia };
    },
  });

  const { opzioni, sel, righe, aperte } = useMemo(() => {
    const d = q.data;
    if (!d) return { opzioni: [], sel: null, righe: [], aperte: 0 };
    const eAperta = (o: { status: string | null }) => (o.status ?? "open") === "open";
    const opzioni = d.pipeline.map((p) => ({ id: p.id, nome: p.name ?? "—", n: d.opps.filter((o) => o.pipeline_id === p.id && eAperta(o)).length }));
    const sel = scelta ?? [...opzioni].sort((a, b) => b.n - a.n)[0]?.id ?? null;

    const opp = new Map(d.opps.map((o) => [o.id, o]));
    const perOpp = new Map<string, typeof d.storia>();
    for (const h of d.storia) perOpp.set(h.opportunity_id, [...(perOpp.get(h.opportunity_id) ?? []), h]);
    const durate = new Map<string, { somma: number; n: number }>();
    for (const [id, passi] of perOpp) {
      const o = opp.get(id);
      if (!o) continue;
      const fine = eAperta(o) ? nowMs : new Date(o.won_at ?? o.lost_at ?? nowMs).getTime();
      passi.sort((a, b) => a.entered_at.localeCompare(b.entered_at)).forEach((h, i) => {
        if (!h.stage_id) return;
        const esce = passi[i + 1] ? new Date(passi[i + 1].entered_at).getTime() : fine;
        const t = durate.get(h.stage_id) ?? { somma: 0, n: 0 };
        durate.set(h.stage_id, { somma: t.somma + Math.max(0, esce - new Date(h.entered_at).getTime()), n: t.n + 1 });
      });
    }
    const righe = d.stadi.filter((s) => s.pipeline_id === sel).map((s) => {
      const dentro = d.opps.filter((o) => o.stage_id === s.id && eAperta(o));
      const soglia = s.stalled_threshold_days ?? 0;
      const t = durate.get(s.id);
      return {
        id: s.id, nome: s.name ?? "—", n: dentro.length,
        ferme: soglia > 0 ? dentro.filter((o) => o.stage_changed_at && nowMs - new Date(o.stage_changed_at).getTime() > soglia * GIORNO).length : 0,
        soglia, giorni: t?.n ? t.somma / t.n / GIORNO : null,
      };
    });
    return { opzioni, sel, righe, aperte: righe.reduce((s, r) => s + r.n, 0) };
  }, [q.data, scelta, nowMs]);

  const massimo = Math.max(1, ...righe.map((r) => r.n));
  const usate = opzioni.filter((o) => o.n > 0);
  const vuote = opzioni.filter((o) => o.n === 0);

  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm font-semibold">
          <Layers className="h-4 w-4" aria-hidden="true" /> Stadi della pipeline
          {sel && (
            <Select value={sel} onValueChange={setScelta}>
              <SelectTrigger className="ml-auto h-8 w-auto max-w-full gap-1 text-xs font-normal" aria-label="Pipeline"><SelectValue /></SelectTrigger>
              <SelectContent>{[...usate, ...vuote].map((p) => <SelectItem key={p.id} value={p.id}>{p.nome} · {p.n}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>
        {q.isLoading ? (
          <div role="status" className="flex items-center justify-center py-8 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-label="Carico gli stadi" /></div>
        ) : q.isError ? (
          <div role="alert" className="py-6 text-center text-sm text-muted-foreground">
            Non riesco a leggere gli stadi. <Button variant="outline" size="sm" className="ml-2" onClick={() => q.refetch()}>Riprova</Button>
          </div>
        ) : righe.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nessuno stadio in questa pipeline.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">Stadio</th>
                  <th className="w-[34%] pb-2 font-medium">Aperte</th>
                  <th className="pb-2 pl-3 text-right font-medium">Ferme</th>
                  <th className="pb-2 pl-3 text-right font-medium">Giorni medi</th>
                </tr>
              </thead>
              <tbody>
                {righe.map((r) => (
                  <tr key={r.id} className={"border-b last:border-0" + (r.n === 0 ? " text-muted-foreground" : "")}>
                    <td className="py-1.5 pr-3">{r.nome}</td>
                    <td className="py-1.5">
                      <span className="flex items-center gap-2">
                        <span className="w-7 shrink-0 text-right font-medium tabular-nums">{r.n}</span>
                        {r.n > 0 && <span className="h-2 rounded-sm bg-primary" style={{ width: `${Math.max(2, (r.n / massimo) * 80)}%` }} />}
                      </span>
                    </td>
                    <td className={"py-1.5 pl-3 text-right tabular-nums" + (r.ferme ? " font-semibold text-orange-700 dark:text-orange-400" : "")} title={r.soglia ? `Ferme da più di ${r.soglia} giorni` : undefined}>{r.ferme || "—"}</td>
                    <td className="py-1.5 pl-3 text-right tabular-nums">{r.giorni == null ? "—" : Math.round(r.giorni)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="pt-2 text-xs text-muted-foreground">{aperte} trattative aperte, oggi. «Ferme»: oltre la soglia dello stadio. I giorni medi contano tutto lo storico.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
