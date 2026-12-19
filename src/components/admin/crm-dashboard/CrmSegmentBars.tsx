/**
 * Sezioni a barre della Dashboard commerciale (componenti indipendenti
 * company-scoped):
 *  - CrmFunnelCard:   funnel conversioni Lead → Opportunità → Vinti.
 *  - CrmChannelsCard: lead per fonte + costo-per-lead/ROI (campaign_costs) + win%.
 *  - CrmClustersCard: cluster per mestiere (tipo) e per zona (province).
 *
 * Barre in puro CSS con palette --chart-*, empty-state onesto.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { LISTE_IMPORTATE, SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Filter, Radar, MapPin, Loader2 } from "lucide-react";
import { nomeProvincia } from "@/lib/crm/provinceItalia";
import { useCrmSegmenti } from "./useCrmSegmenti";

const eur = (n: number) => {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 1000) return `€${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
  return `€${v}`;
};

interface BarRow {
  label: string;
  value: number;
  hint?: string;
}

function BarList({ rows, color }: { rows: BarRow[]; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex flex-col gap-2.5 text-[13px]">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex justify-between gap-2">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 text-muted-foreground">{r.hint ?? r.value.toLocaleString("it-IT", { useGrouping: "always" })}</span>
          </div>
          <div className="h-2 rounded bg-muted">
            <div className="h-2 rounded" style={{ width: r.value > 0 ? `${Math.max(2, (r.value / max) * 100)}%` : 0, background: color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SectionCard({
  title,
  icon: Icon,
  isLoading,
  isEmpty,
  emptyText,
  note,
  children,
}: {
  title: string;
  icon: typeof Filter;
  isLoading: boolean;
  isEmpty: boolean;
  emptyText: string;
  /** Nota a destra del titolo: periodo o «oggi, indipendente dal periodo». */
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

// ─── Funnel conversioni ─────────────────────────────────────────────────────
/**
 * Coorte del periodo: lead CREATI nel periodo → quanti di loro hanno
 * un'opportunità → quante opportunità VINTE nel periodo (won_at).
 */
export function CrmFunnelCard({ companyId, days }: { companyId: string; days: number }) {
  const [nowMs] = useState(() => Date.now());
  const sinceIso = useMemo(() => new Date(nowMs - days * 86_400_000).toISOString(), [nowMs, days]);
  const q = useQuery({
    queryKey: ["crm-dash", "funnel", companyId, sinceIso],
    staleTime: 60_000,
    queryFn: async () => {
      // Di ogni lead nuovo si guarda se ha una trattativa. Prima si contavano tutte
      // le trattative aperte nel periodo, anche di contatti vecchi: usciva «125%».
      const [leads, opps, won] = await Promise.all([
        leggiTutteLeRighe<{ id: string }>((da, a) =>
          supabase
            .from("marketing_contacts")
            .select("id")
            .eq("company_id", companyId)
            .or(SENZA_LISTE_IMPORTATE)
            .gte("created_at", sinceIso)
            .order("id")
            .range(da, a),
        ),
        leggiTutteLeRighe<{ contact_id: string | null }>((da, a) =>
          supabase
            .from("marketing_opportunities")
            .select("contact_id")
            .eq("company_id", companyId)
            .is("deleted_at", null)
            .gte("created_at", sinceIso)
            .order("id")
            .range(da, a),
        ),
        supabase
          .from("marketing_opportunities")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("status", "won")
          .is("deleted_at", null)
          .gte("won_at", sinceIso),
      ]);
      if (won.error) throw won.error;
      const conTrattativa = new Set(opps.map((o) => o.contact_id));
      return { leads: leads.length, opps: leads.filter((l) => conTrattativa.has(l.id)).length, won: won.count ?? 0 };
    },
  });

  const rows = useMemo<BarRow[]>(() => {
    const leads = q.data?.leads ?? 0;
    const oppContacts = q.data?.opps ?? 0;
    const won = q.data?.won ?? 0;
    const rate = (cur: number, prev: number) => (prev > 0 ? ` · ${Math.round((cur / prev) * 100)}%` : "");
    return [
      { label: "Lead nuovi", value: leads, hint: leads.toLocaleString("it-IT", { useGrouping: "always" }) },
      { label: "Con opportunità", value: oppContacts, hint: `${oppContacts}${rate(oppContacts, leads)}` },
      { label: "Vinte nel periodo", value: won, hint: String(won) },
    ];
  }, [q.data]);

  const empty = (q.data?.leads ?? 0) === 0 && (q.data?.opps ?? 0) === 0 && (q.data?.won ?? 0) === 0;
  return (
    <SectionCard
      title="Funnel conversioni"
      note={`ultimi ${days} giorni`}
      icon={Filter}
      isLoading={q.isLoading}
      isEmpty={empty}
      emptyText="Nessun lead nel periodo."
    >
      <BarList rows={rows} color="hsl(var(--chart-2))" />
    </SectionCard>
  );
}

// ─── Fonti + ROI ────────────────────────────────────────────────────────────
/** Le fonti scritte dal sito, in parole. */
const NOMI_FONTI: Record<string, string> = { demo: "Richiesta demo dal sito", demo_quick_modal: "Richiesta demo rapida", home_quick_modal: "Modulo rapido in home", form: "Moduli del sito", accesso_google_recupero: "Accesso con Google" };

export function CrmChannelsCard({ companyId }: { companyId: string }) {
  const seg = useCrmSegmenti(companyId);
  const q = useQuery({
    queryKey: ["crm-dash", "channels", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      // Lead per fonte: li conta il database su tutti i contatti (useCrmSegmenti).
      const [costs, opps] = await Promise.all([
        supabase.from("campaign_costs").select("source,spend_amount").eq("company_id", companyId).limit(5000),
        supabase
          .from("marketing_opportunities")
          .select("source,status")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .limit(5000),
      ]);
      if (opps.error) throw opps.error;
      return {
        costs: (costs.data ?? []) as { source: string | null; spend_amount: number | null }[],
        opps: (opps.data ?? []) as { source: string | null; status: string | null }[],
      };
    },
  });

  const rows = useMemo<BarRow[]>(() => {
    const d = q.data;
    if (!d || !seg.data) return [];
    const leads = new Map<string, number>();
    for (const f of seg.data.fonti) leads.set(f.fonte, (leads.get(f.fonte) ?? 0) + f.n);
    const spend = new Map<string, number>();
    for (const c of d.costs) {
      const s = (c.source || "—").trim() || "—";
      spend.set(s, (spend.get(s) ?? 0) + (c.spend_amount ?? 0));
    }
    const won = new Map<string, number>();
    const oppCount = new Map<string, number>();
    for (const o of d.opps) {
      const s = (o.source || "—").trim() || "—";
      oppCount.set(s, (oppCount.get(s) ?? 0) + 1);
      if (o.status === "won") won.set(s, (won.get(s) ?? 0) + 1);
    }
    return [...leads.entries()]
      .filter(([fonte]) => !LISTE_IMPORTATE.includes(fonte))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([source, n]) => {
        const sp = spend.get(source) ?? 0;
        const w = won.get(source) ?? 0;
        const base = oppCount.get(source) ?? n;
        const wr = base > 0 ? Math.round((w / base) * 100) : 0;
        const parts = [n.toLocaleString("it-IT", { useGrouping: "always" })];
        if (sp > 0) parts.push(`CPL ${eur(sp / n)}`);
        if (w > 0) parts.push(`${wr}% vinte`);
        return { label: NOMI_FONTI[source] ?? source.replace(/_/g, " "), value: n, hint: parts.join(" · ") };
      });
  }, [q.data, seg.data]);

  const importati = (seg.data?.fonti ?? []).filter((f) => LISTE_IMPORTATE.includes(f.fonte)).reduce((s, f) => s + f.n, 0);
  return (
    <SectionCard
      title="Da dove arrivano i lead"
      note="da sempre, liste importate escluse"
      icon={Radar}
      isLoading={q.isLoading || seg.isLoading}
      isEmpty={rows.length === 0}
      emptyText="Nessuna fonte tracciata sui contatti."
    >
      <BarList rows={rows} color="hsl(var(--chart-4))" />
      {importati > 0 && <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">A parte, {importati.toLocaleString("it-IT", { useGrouping: "always" })} nomi in rubrica da liste importate.</p>}
    </SectionCard>
  );
}

// ─── Cluster mestiere + zona ────────────────────────────────────────────────
export function CrmClustersCard({ companyId }: { companyId: string }) {
  // Conta il database su TUTTI i contatti (prima: campione di 5.000).
  const q = useCrmSegmenti(companyId);

  const { trades, regions } = useMemo(() => {
    const d = q.data;
    const trades: BarRow[] = (d?.mestieri ?? []).map((m) => ({
      label: m.mestiere,
      value: m.n,
      hint: m.valore > 0 ? `${m.n.toLocaleString("it-IT", { useGrouping: "always" })} · ${eur(m.valore)}` : m.n.toLocaleString("it-IT", { useGrouping: "always" }),
    }));
    const regions: BarRow[] = (d?.zone ?? []).map((z) => ({ label: nomeProvincia(z.zona), value: z.n, hint: z.n.toLocaleString("it-IT", { useGrouping: "always" }) }));
    return { trades, regions };
  }, [q.data]);

  const empty = trades.length === 0 && regions.length === 0;
  return (
    <SectionCard
      title="Rubrica per zona e mestiere"
      note="tutti i contatti"
      icon={MapPin}
      isLoading={q.isLoading}
      isEmpty={empty}
      emptyText="Nessun mestiere o zona sui contatti."
    >
      <div className="space-y-4">
        <BarList rows={regions} color="hsl(var(--chart-3))" />
        {trades.length ? (
          <div>
            <div className="mb-2 text-xs font-medium text-muted-foreground">Per mestiere</div>
            <BarList rows={trades} color="hsl(var(--chart-2))" />
          </div>
        ) : (
          <p className="border-t pt-2 text-xs text-muted-foreground">Il mestiere non è compilato su nessun contatto.</p>
        )}
      </div>
    </SectionCard>
  );
}
