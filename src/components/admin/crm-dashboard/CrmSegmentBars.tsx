/**
 * Sezioni a barre della Dashboard commerciale (componenti indipendenti
 * company-scoped):
 *  - CrmFunnelCard:   funnel conversioni Lead → Opportunità → Vinti.
 *  - CrmChannelsCard: lead per fonte + costo-per-lead/ROI (campaign_costs) + win%.
 *  - CrmClustersCard: cluster per mestiere (tipo) e per zona (province).
 *
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { LISTE_IMPORTATE, SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { supabase } from "@/integrations/supabase/client";
import { Filter, Radar, MapPin } from "lucide-react";
import { nomeProvincia } from "@/lib/crm/provinceItalia";
import { Barrette, Riquadro } from "./Riquadro";
import { useCrmSegmenti } from "./useCrmSegmenti";

const eur = (n: number) => {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 1000) return `€${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
  return `€${v}`;
};

type Riga = { nome: string; valore: number; testo?: string };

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

  const rows = useMemo<Riga[]>(() => {
    const leads = q.data?.leads ?? 0;
    const oppContacts = q.data?.opps ?? 0;
    const won = q.data?.won ?? 0;
    const rate = (cur: number, prev: number) => (prev > 0 ? ` · ${Math.round((cur / prev) * 100)}%` : "");
    return [
      { nome: "Lead nuovi", valore: leads, testo: leads.toLocaleString("it-IT", { useGrouping: "always" }) },
      { nome: "Con opportunità", valore: oppContacts, testo: `${oppContacts}${rate(oppContacts, leads)}` },
      { nome: "Vinte nel periodo", valore: won, testo: String(won) },
    ];
  }, [q.data]);

  const empty = (q.data?.leads ?? 0) === 0 && (q.data?.opps ?? 0) === 0 && (q.data?.won ?? 0) === 0;
  return (
    <Riquadro titolo="Funnel conversioni" icona={Filter} nota={`ultimi ${days} giorni`} inAttesa={q.isLoading} vuoto={empty && "Nessun lead nel periodo."}>
      <Barrette righe={rows} />
    </Riquadro>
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

  const rows = useMemo<Riga[]>(() => {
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
        return { nome: NOMI_FONTI[source] ?? source.replace(/_/g, " "), valore: n, testo: parts.join(" · ") };
      });
  }, [q.data, seg.data]);

  const importati = (seg.data?.fonti ?? []).filter((f) => LISTE_IMPORTATE.includes(f.fonte)).reduce((s, f) => s + f.n, 0);
  return (
    <Riquadro titolo="Da dove arrivano i lead" icona={Radar} nota="da sempre, liste importate escluse" inAttesa={q.isLoading || seg.isLoading}
      vuoto={rows.length === 0 && "Nessuna fonte tracciata sui contatti."}>
      <Barrette righe={rows} />
      {importati > 0 && <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">A parte, {importati.toLocaleString("it-IT", { useGrouping: "always" })} nomi in rubrica da liste importate.</p>}
    </Riquadro>
  );
}

// ─── Cluster mestiere + zona ────────────────────────────────────────────────
export function CrmClustersCard({ companyId }: { companyId: string }) {
  // Conta il database su TUTTI i contatti (prima: campione di 5.000).
  const q = useCrmSegmenti(companyId);

  const { trades, regions } = useMemo(() => {
    const d = q.data;
    const trades: Riga[] = (d?.mestieri ?? []).map((m) => ({
      nome: m.mestiere,
      valore: m.n,
      testo: m.valore > 0 ? `${m.n.toLocaleString("it-IT", { useGrouping: "always" })} · ${eur(m.valore)}` : m.n.toLocaleString("it-IT", { useGrouping: "always" }),
    }));
    const regions: Riga[] = (d?.zone ?? []).map((z) => ({ nome: nomeProvincia(z.zona), valore: z.n, testo: z.n.toLocaleString("it-IT", { useGrouping: "always" }) }));
    return { trades, regions };
  }, [q.data]);

  return (
    <Riquadro titolo="Rubrica per zona e mestiere" icona={MapPin} nota="tutti i contatti" inAttesa={q.isLoading}
      vuoto={trades.length === 0 && regions.length === 0 && "Nessun mestiere o zona sui contatti."}>
      <Barrette righe={regions} />
      {trades.length ? (
        <div className="mt-3">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Per mestiere</h3>
          <Barrette righe={trades} />
        </div>
      ) : <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">Il mestiere non è compilato su nessun contatto.</p>}
    </Riquadro>
  );
}
