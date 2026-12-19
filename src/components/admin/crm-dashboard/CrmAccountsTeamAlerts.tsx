/**
 * Blocco 3 della Dashboard commerciale (componenti indipendenti company-scoped):
 *  - CrmAccountsCard: vista per AZIENDA (raggruppa i contatti per company_name)
 *    con decision maker, pipeline e lead caldi — il cuore B2B.
 *  - CrmTeamCard: classifica agenti per conversione (non volume).
 *  - CrmAlertsCard: alert intelligenti calcolati live.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Building2, Trophy, Bell, ChevronRight, Loader2, PauseCircle, Flame, Hourglass, CalendarX, UserX, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { eSegnaposto } from "@/lib/admin/dashboardCrm";
import { useCrmSegmenti } from "./useCrmSegmenti";

const eur = (n: number) => {
  const v = Math.round(n || 0);
  return `${v.toLocaleString("it-IT", { useGrouping: "always" })} €`;
};

function Shell({
  title,
  icon: Icon,
  isLoading,
  isEmpty,
  emptyText,
  note,
  children,
}: {
  title: string;
  icon: typeof Building2;
  isLoading: boolean;
  isEmpty: boolean;
  emptyText: string;
  /** Nota a destra del titolo (es. «oggi, indipendente dal periodo»). */
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Icon className="h-4 w-4" aria-hidden="true" /> {title}
          {note && <span className="ml-auto text-xs font-normal text-muted-foreground">{note}</span>}
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          </div>
        ) : isEmpty ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

// ─── Aziende / Account ──────────────────────────────────────────────────────
export function CrmAccountsCard({ companyId }: { companyId: string }) {
  // Conta il database su TUTTI i contatti (prima: campione di 5.000).
  const q = useCrmSegmenti(companyId);
  const rows = useMemo(
    () =>
      (q.data?.aziende ?? []).filter((a) => !eSegnaposto(a.azienda)).map((a) => ({
        company: a.azienda,
        contacts: a.contatti,
        dm: a.decision_maker,
        pipeline: a.pipeline,
        hot: a.caldi,
        trade: a.mestiere,
      })),
    [q.data],
  );

  return (
    <Shell
      title="Aziende / Account"
      note={q.data?.approssimato ? "oggi · prime aziende scelte su un campione" : "oggi, indipendente dal periodo"}
      icon={Building2}
      isLoading={q.isLoading}
      isEmpty={rows.length === 0}
      emptyText="Nessun contatto con azienda associata."
    >
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1.5 pr-2 font-normal">Azienda</th>
              <th className="py-1.5 px-2 font-normal text-right">Contatti</th>
              <th className="py-1.5 px-2 font-normal">Decision maker</th>
              <th className="py-1.5 px-2 font-normal text-right">Pipeline</th>
              <th className="py-1.5 pl-2 font-normal text-right">Caldi</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.company} className="border-t">
                <td className="py-2 pr-2">
                  <div className="font-medium leading-tight">{r.company}</div>
                  {r.trade && <div className="text-xs text-muted-foreground">{r.trade}</div>}
                </td>
                <td className="py-2 px-2 text-right">{r.contacts}</td>
                <td className="py-2 px-2">
                  {r.dm ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> {r.dm}
                    </span>
                  ) : (
                    <span className="text-amber-600">da identificare</span>
                  )}
                </td>
                <td className="py-2 px-2 text-right font-medium">{r.pipeline > 0 ? eur(r.pipeline) : "—"}</td>
                <td className="py-2 pl-2 text-right">{r.hot > 0 ? <span className="text-red-600">{r.hot}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}

// ─── Classifica team ────────────────────────────────────────────────────────
export function CrmTeamCard({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * 86_400_000).toISOString(), [nowMs, days]);
  const q = useQuery({
    queryKey: ["crm-dash", "team", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async () => {
      // Tutto nel periodo scelto: attività fatte, vinte (won_at) e perse (lost_at).
      const [a, o] = await Promise.all([
        leggiTutteLeRighe<{ created_by: string | null }>((da, fino) =>
          supabase.from("marketing_contact_activities").select("created_by").eq("company_id", companyId).gte("created_at", sinceIso).order("id").range(da, fino)),
        // Le aperte di oggi, più le vinte e le perse nel periodo.
        leggiTutteLeRighe<{ assigned_to: string | null; status: string | null; value: number | null; next_action_date: string | null }>((da, fino) =>
          supabase.from("marketing_opportunities").select("assigned_to,status,value,next_action_date").eq("company_id", companyId).is("deleted_at", null)
            .or(`status.eq.open,and(status.eq.won,won_at.gte.${sinceIso}),and(status.eq.lost,lost_at.gte.${sinceIso})`).order("id").range(da, fino)),
      ]);
      const ids = [
        ...new Set([...a.map((x) => x.created_by), ...o.map((x) => x.assigned_to)].filter(Boolean)),
      ] as string[];
      let names: Record<string, string> = {};
      if (ids.length) {
        const { data: profs } = await supabase.from("profiles").select("id,first_name,last_name").in("id", ids);
        names = Object.fromEntries(
          (profs ?? []).map((p) => [p.id, `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() || "Agente"]),
        );
      }
      return { acts: a, opps: o, names };
    },
  });

  const rows = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    const agg = new Map<string, { activities: number; aperte: number; scadute: number; won: number; closed: number; wonValue: number }>();
    const ensure = (id: string) => {
      if (!agg.has(id)) agg.set(id, { activities: 0, aperte: 0, scadute: 0, won: 0, closed: 0, wonValue: 0 });
      return agg.get(id)!;
    };
    for (const a of d.acts) if (a.created_by) ensure(a.created_by).activities += 1;
    for (const o of d.opps) {
      if (!o.assigned_to) continue;
      const r = ensure(o.assigned_to);
      if ((o.status ?? "open") === "open") {
        r.aperte += 1;
        if (o.next_action_date && new Date(o.next_action_date).getTime() <= nowMs) r.scadute += 1;
      } else if (o.status === "won") {
        r.won += 1;
        r.closed += 1;
        r.wonValue += o.value ?? 0;
      } else if (o.status === "lost") {
        r.closed += 1;
      }
    }
    return [...agg.entries()]
      .map(([id, v]) => ({ id, name: d.names[id] ?? "Agente", ...v, winRate: v.closed ? (v.won / v.closed) * 100 : 0 }))
      .sort((a, b) => b.won - a.won || b.aperte - a.aperte || b.activities - a.activities);
  }, [q.data, nowMs]);
  const aperte = (q.data?.opps ?? []).filter((o) => (o.status ?? "open") === "open");
  const senzaNessuno = aperte.filter((o) => !o.assigned_to).length;

  return (
    <Shell
      title="Chi segue le trattative"
      note={`ultimi ${days} giorni`}
      icon={Trophy}
      isLoading={q.isLoading}
      isEmpty={rows.length === 0 && aperte.length === 0}
      emptyText="Nessuna attività o trattativa nel periodo."
    >
      {senzaNessuno > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
          <span><strong>{senzaNessuno === aperte.length ? `Tutte le ${aperte.length}` : `${senzaNessuno} su ${aperte.length}`}</strong> trattative aperte sono senza un responsabile.</span>
          <Link to="/admin/marketing/opportunita?status=open" className="font-semibold underline underline-offset-2">Assegnale</Link>
        </div>
      )}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1.5 pr-2 font-normal">Persona</th>
            <th className="py-1.5 px-2 font-normal text-right">Aperte</th>
            <th className="py-1.5 px-2 font-normal text-right">Scadute</th>
            <th className="py-1.5 px-2 font-normal text-right">Attività</th>
            <th className="py-1.5 px-2 font-normal text-right">Vinte</th>
            <th className="py-1.5 pl-2 font-normal text-right">Win rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t">
              <td className="py-2 pr-2 font-medium">{r.name}</td>
              <td className="py-2 px-2 text-right">{r.aperte}</td>
              <td className={"py-2 px-2 text-right" + (r.scadute ? " font-medium text-orange-700 dark:text-orange-400" : "")}>{r.scadute}</td>
              <td className="py-2 px-2 text-right">{r.activities}</td>
              <td className="py-2 px-2 text-right">{r.wonValue > 0 ? `${eur(r.wonValue)} · ${r.won}` : r.won}</td>
              <td className={"py-2 pl-2 text-right font-medium " + (!r.closed ? "text-muted-foreground" : r.winRate >= 25 ? "text-emerald-600" : "text-amber-600")}>
                {r.closed ? `${Math.round(r.winRate)}%` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}

// ─── Alert intelligenti ─────────────────────────────────────────────────────
type AlertTone = "warn" | "danger" | "info";
const TONE: Record<AlertTone, string> = {
  warn: "border-amber-200 bg-amber-50/50 text-amber-800",
  danger: "border-red-200 bg-red-50/50 text-red-800",
  info: "border-blue-200 bg-blue-50/50 text-blue-800",
};

export function CrmAlertsCard({ companyId }: { companyId: string }) {
  const [nowMs] = useState(() => Date.now());
  const seg = useCrmSegmenti(companyId);
  const q = useQuery({
    queryKey: ["crm-dash", "alerts", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      // I contatti caldi li conta il database (useCrmSegmenti): qui servono
      // solo le opportunità aperte e le soglie di stallo.
      const [opps, stages, pausa] = await Promise.all([
        leggiTutteLeRighe<{
          status: string | null;
          stage_changed_at: string | null;
          next_action_date: string | null;
          stage_id: string | null;
        }>((da, a) =>
          supabase
            .from("marketing_opportunities")
            .select("status,stage_changed_at,next_action_date,stage_id")
            .eq("company_id", companyId)
            .eq("status", "open")
            .is("deleted_at", null)
            .order("id")
            .range(da, a),
        ),
        supabase.from("marketing_pipeline_stages").select("id,stalled_threshold_days").eq("company_id", companyId),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any).from("outreach_sequences").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "paused"),
      ]);
      return {
        opps,
        sequenzeInPausa: (pausa.count ?? 0) as number,
        stages: (stages.data ?? []) as { id: string; stalled_threshold_days: number | null }[],
      };
    },
  });

  const alerts = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    const out: { tone: AlertTone; icon: typeof Flame; text: string; to: string }[] = [];
    const CONTATTI = "/admin/marketing/contatti";
    const TRATTATIVE = "/admin/marketing/opportunita?status=open";

    const hotCold = seg.data?.caldi_senza_followup ?? 0;
    if (hotCold > 0)
      out.push({ tone: "warn", icon: Flame, text: `${hotCold} lead caldi senza follow-up da 5+ giorni`, to: CONTATTI });

    const hotCompaniesNoDm = seg.data?.aziende_calde_senza_dm ?? 0;
    if (hotCompaniesNoDm > 0)
      out.push({ tone: "info", icon: UserX, text: `${hotCompaniesNoDm} aziende calde senza decision maker identificato`, to: CONTATTI });

    const stalledMap = new Map(d.stages.map((s) => [s.id, s.stalled_threshold_days ?? 14]));
    const stalled = d.opps.filter((o) => {
      if ((o.status ?? "open") !== "open" || !o.stage_changed_at) return false;
      const thr = (o.stage_id && stalledMap.get(o.stage_id)) || 14;
      return nowMs - new Date(o.stage_changed_at).getTime() > thr * 86_400_000;
    }).length;
    if (stalled > 0)
      out.push({ tone: "danger", icon: Hourglass, text: `${stalled} trattative ferme oltre la soglia dello stadio`, to: TRATTATIVE });

    const overdue = d.opps.filter(
      (o) => (o.status ?? "open") === "open" && o.next_action_date && new Date(o.next_action_date).getTime() <= nowMs,
    ).length;
    if (overdue > 0)
      out.push({ tone: "warn", icon: CalendarX, text: `${overdue} trattative con la prossima azione scaduta`, to: TRATTATIVE });

    const senzaAzione = d.opps.filter((o) => !o.next_action_date).length;
    if (senzaAzione > 0)
      out.push({ tone: "warn", icon: CalendarX, text: `${senzaAzione} trattative aperte senza una prossima azione`, to: TRATTATIVE });

    if (d.sequenzeInPausa > 0)
      out.push({
        tone: "info",
        icon: PauseCircle,
        text: d.sequenzeInPausa === 1 ? "1 sequenza email in pausa: i suoi messaggi in coda non partono" : `${d.sequenzeInPausa} sequenze email in pausa: i loro messaggi in coda non partono`,
        to: "/admin/marketing",
      });

    return out;
  }, [q.data, seg.data, nowMs]);

  return (
    <Shell
      title="Da sistemare"
      note="oggi, indipendente dal periodo"
      icon={Bell}
      isLoading={q.isLoading || seg.isLoading}
      isEmpty={false}
      emptyText=""
    >
      {q.isError ? (
        <p role="alert" className="py-3 text-sm text-muted-foreground">Avvisi non disponibili. Usa «Aggiorna» in alto.</p>
      ) : alerts.length === 0 ? (
        <p className="flex items-center gap-2 py-3 text-sm text-emerald-700">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Tutto sotto controllo: nessun alert.
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-[13px]">
          {alerts.map((a, i) => {
            const Icon = a.icon;
            return (
              <Link key={i} to={a.to} className={"flex items-center gap-2.5 rounded-md border px-3 py-2 hover:underline " + TONE[a.tone]}>
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> <span className="min-w-0 flex-1">{a.text}</span>
                <ChevronRight className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
