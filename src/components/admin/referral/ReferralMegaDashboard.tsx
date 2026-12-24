import { useMemo } from "react";
import { Activity, Building2, Download, Filter, Layers, TrendingUp, Trophy, Wallet } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { Barrette } from "@/components/admin/crm-dashboard/Riquadro";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateShort, formatRelativeTime } from "@/lib/formatters";
import { exportToCSV } from "@/lib/csvExport";
import { cn } from "@/lib/utils";
import { NomePartner, StatoReferenza } from "./Pezzi";
import { STATO_REFERENZA } from "./stati";
import type {
  Referrer,
  ReferralClick,
  ReferralCompany,
  ReferralConversion,
  ReferralEvent,
  ReferralFraudLog,
  ReferralPayout,
} from "@/pages/admin/ReferralDashboard";

interface Props {
  referrers: Referrer[];
  referralCompanies: ReferralCompany[];
  conversions: ReferralConversion[];
  clicks: ReferralClick[];
  events: ReferralEvent[];
  payouts: ReferralPayout[];
  fraudLogs: ReferralFraudLog[];
  counts?: { clicks90d: number; conversionsTotal: number; conversionsPaying: number; conversionsPaying90d?: number };
  onSelectTab: (tab: string) => void;
  onDetail: (r: Referrer) => void;
}

const EVENT_LABEL: Record<string, string> = {
  click: "Click sul link",
  register: "Registrazione",
  registered: "Registrazione",
  activate: "Attivazione",
  active: "Attivazione",
  convert: "Conversione",
  conversion: "Conversione",
  paying: "Cliente pagante",
  approved: "Commissione approvata",
  payout: "Pagamento",
  reject: "Referenza rifiutata",
  rejected: "Referenza rifiutata",
};

const STATUS_ORDER = ["click", "registered", "active", "paying", "approved", "rejected", "expired"];

const TOOLTIP_STYLE = {
  background: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontSize: 12,
  color: "hsl(var(--foreground))", // testo leggibile anche in dark mode
} as const;

function compactEuro(value: number) {
  if (Math.abs(value) >= 1000) return `€${(value / 1000).toFixed(1)}k`;
  return `€${Math.round(value)}`;
}

function isBillable(rc: ReferralCompany) {
  return rc.is_active && rc.company?.status === "active";
}

export function ReferralMegaDashboard({
  referrers,
  referralCompanies,
  conversions,
  clicks,
  events,
  payouts,
  fraudLogs,
  counts,
  onSelectTab,
  onDetail,
}: Props) {
  const referrersById = useMemo(() => new Map(referrers.map((r) => [r.id, r])), [referrers]);
  const companyNameById = useMemo(() => {
    const map = new Map<string, string>();
    referralCompanies.forEach((rc) => {
      if (rc.company?.name && rc.company_id) map.set(rc.company_id, rc.company.name);
    });
    return map;
  }, [referralCompanies]);

  const stats = useMemo(() => {
    const activeReferrers = referrers.filter((r) => r.is_active);
    const orphanCount = referrers.filter((r) => !r.user_id).length;
    const activeCompanies = referralCompanies.filter(isBillable);
    const totalMrr = activeCompanies.reduce((sum, rc) => sum + Number(rc.plan?.price_monthly || 0), 0);

    const totalEarned = referrers.reduce((sum, r) => sum + Number(r.total_earned || 0), 0);
    const totalPaid = referrers.reduce((sum, r) => sum + Number(r.total_paid || 0), 0);
    const toPay = referrers.reduce((sum, r) => sum + Math.max(0, Number(r.total_earned || 0) - Number(r.total_paid || 0)), 0);

    const trackedRevenue = conversions.reduce((sum, c) => sum + Number(c.revenue || 0), 0);
    const trackedCommission = conversions.reduce((sum, c) => sum + Number(c.commission_amount || 0), 0);
    const payingCount = conversions.filter((c) => c.status === "paying" || c.status === "approved").length;
    const flaggedCount = conversions.filter((c) => c.fraud_status === "review" || c.fraud_status === "blocked").length;

    // Totali accurati dai conteggi server-side; fallback alle lunghezze degli
    // array, che possono essere troncate dai .limit() delle query righe.
    const clicksTotal = counts?.clicks90d ?? clicks.length;
    const conversionsTotal = counts?.conversionsTotal ?? conversions.length;
    const payingTotal = counts?.conversionsPaying ?? payingCount;
    // Paganti negli ultimi 90g: omogeneo ai click 90g per il conversion rate.
    const payingTotal90d = counts?.conversionsPaying90d ?? payingTotal;

    // Funnel cumulativo: ogni stadio include quelli successivi.
    const reached = (statuses: string[]) => conversions.filter((c) => statuses.includes(c.status)).length;
    const funnelRaw = [
      { stage: "Click (90 giorni)", value: clicksTotal },
      { stage: "Registrati", value: reached(["registered", "active", "paying", "approved"]) },
      { stage: "Attivi", value: reached(["active", "paying", "approved"]) },
      { stage: "Paganti", value: reached(["paying", "approved"]) },
      { stage: "Approvati", value: reached(["approved"]) },
    ];
    // Percentuale rispetto ai click: accanto a tanti click i pochi paganti restano leggibili.
    const funnelTop = funnelRaw[0].value || 1;
    const funnel = funnelRaw.map((f, i) => ({
      nome: f.stage,
      valore: f.value,
      testo: i === 0 ? String(f.value) : `${f.value} · ${Math.round((f.value / funnelTop) * 1000) / 10}%`,
    }));
    const conversionRate = clicksTotal > 0 ? Math.round((payingTotal90d / clicksTotal) * 1000) / 10 : 0;

    // Distribuzione stati (tutte le referenze)
    const statusDist = STATUS_ORDER
      .map((s) => ({ nome: STATO_REFERENZA[s] || s, valore: conversions.filter((c) => c.status === s).length }))
      .filter((x) => x.valore > 0);

    // Trend ultimi 6 mesi: nuove referenze + revenue
    const now = new Date();
    const months: { key: string; label: string; referenze: number; revenue: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: format(d, "MMM", { locale: it }), referenze: 0, revenue: 0 });
    }
    const monthIndex = new Map(months.map((m, i) => [m.key, i]));
    conversions.forEach((c) => {
      if (!c.created_at) return;
      const d = new Date(c.created_at);
      const idx = monthIndex.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (idx === undefined) return;
      months[idx].referenze += 1;
      months[idx].revenue += Number(c.revenue || 0);
    });

    // Partner attivi per livello
    const tierMap = new Map<string, { nome: string; valore: number }>();
    activeReferrers.forEach((r) => {
      const t = r.referral_tiers;
      const key = t?.slug || "none";
      const entry = tierMap.get(key) || { nome: t?.name || "Senza livello", valore: 0 };
      entry.valore += 1;
      tierMap.set(key, entry);
    });
    const tierDist = [...tierMap.values()].sort((a, b) => b.valore - a.valore);

    // Pipeline payout
    const payoutPending = payouts.filter((p) => p.status === "pending");
    const payoutApproved = payouts.filter((p) => p.status === "approved" || p.status === "processing");
    const payoutPaid = payouts.filter((p) => p.status === "paid");
    const sumAmount = (rows: ReferralPayout[]) => rows.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    // Top referenze per revenue
    const topReferences = [...conversions]
      .filter((c) => Number(c.revenue || 0) > 0 || c.status === "paying" || c.status === "approved")
      .sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0))
      .slice(0, 8);

    return {
      activeReferrers,
      orphanCount,
      activeCompanies,
      totalMrr,
      totalEarned,
      totalPaid,
      toPay,
      trackedRevenue,
      trackedCommission,
      payingCount,
      payingTotal,
      clicksTotal,
      conversionsTotal,
      flaggedCount,
      funnel,
      conversionRate,
      statusDist,
      months,
      tierDist,
      payout: {
        pendingCount: payoutPending.length,
        pendingAmount: sumAmount(payoutPending),
        approvedCount: payoutApproved.length,
        approvedAmount: sumAmount(payoutApproved),
        paidCount: payoutPaid.length,
        paidAmount: sumAmount(payoutPaid),
      },
      topReferences,
    };
  }, [referrers, referralCompanies, conversions, clicks, payouts, counts]);

  const exportAll = () => {
    exportToCSV(
      conversions.map((c) => {
        const r = referrersById.get(c.referrer_id);
        return {
          azienda: (c.company_id && companyNameById.get(c.company_id)) || c.company_id || "-",
          partner: r?.name || "-",
          email_partner: r?.email || "-",
          stato: STATO_REFERENZA[c.status] || c.status,
          revenue: String(Number(c.revenue || 0)),
          commissione: String(Number(c.commission_amount || 0)),
          frode: c.fraud_status || "clear",
          data: c.created_at ? formatDateShort(c.created_at) : "-",
        };
      }),
      [
        { key: "azienda", label: "Azienda" },
        { key: "partner", label: "Partner" },
        { key: "email_partner", label: "Email partner" },
        { key: "stato", label: "Stato" },
        { key: "revenue", label: "Revenue" },
        { key: "commissione", label: "Commissione" },
        { key: "frode", label: "Frode" },
        { key: "data", label: "Data" },
      ],
      "referral-tutte-le-referenze.csv",
    );
  };

  const vuoto = (testo: string) => <p className="py-6 text-center text-sm text-muted-foreground">{testo}</p>;
  const { pendingCount, pendingAmount, approvedCount, approvedAmount, paidCount, paidAmount } = stats.payout;

  return (
    <div className="space-y-3">
      {/* Le esportazioni non si offrono da telefono. */}
      <ComandiPagina azioni={
        <Button variant="outline" size="sm" onClick={exportAll} disabled={conversions.length === 0} className={cn(BOTTONE_SECONDARIO, "hidden sm:inline-flex")}>
          <Download aria-hidden="true" /> Esporta tutte le referenze
        </Button>
      } />

      <NumeriPagina numeri={[
        { nome: "Referenze", valore: stats.conversionsTotal, spiega: `${stats.payingTotal} paganti` },
        { nome: "Ricavi", valore: formatCurrency(stats.trackedRevenue), spiega: `Ricavi tracciati dalle conversioni, con ${formatCurrency(stats.trackedCommission)} di commissioni` },
        { nome: "MRR attivo", valore: formatCurrency(stats.totalMrr), spiega: "Canoni mensili delle aziende portate e attive" },
        { nome: "Maturate", valore: formatCurrency(stats.totalEarned), spiega: `Commissioni maturate, ${formatCurrency(stats.totalPaid)} già pagate` },
        { nome: "Da pagare", valore: formatCurrency(stats.toPay), tono: stats.toPay > 0 ? "attenzione" : undefined, spiega: "Vai ai pagamenti", onClick: () => onSelectTab("payouts") },
        { nome: "Partner attivi", valore: stats.activeReferrers.length, spiega: `${referrers.length} in tutto` },
        { nome: "Conversione", valore: `${stats.conversionRate}%`, spiega: `${stats.clicksTotal} click, ${stats.payingTotal} paganti` },
        { nome: "Frodi", valore: stats.flaggedCount, tono: stats.flaggedCount > 0 ? "critico" : undefined, spiega: `Conversioni segnalate; ${fraudLogs.length} anomalie registrate` },
      ]} />

      {stats.orphanCount > 0 && (
        <Avviso azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onSelectTab("referrers")}>Apri i partner</Button>}>
          <strong>{stats.orphanCount} partner senza accesso al portale</strong>: creati senza account collegato. Reinvitali dalla scheda Partner.
        </Avviso>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Riquadro titolo="Dal click al cliente" icona={Filter}>
          {stats.funnel.every((f) => f.valore === 0) ? vuoto("Nessun dato di percorso") : <Barrette righe={stats.funnel} />}
        </Riquadro>

        <Riquadro titolo="Andamento ultimi 6 mesi" icona={TrendingUp}>
          {stats.months.every((m) => m.referenze === 0 && m.revenue === 0) ? vuoto("Nessun dato negli ultimi 6 mesi") : (
            <ResponsiveContainer width="100%" height={200}>
              <ComposedChart data={stats.months} margin={{ left: -20, right: 0, top: 4 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" tickFormatter={compactEuro} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} width={48} />
                <RTooltip contentStyle={TOOLTIP_STYLE} formatter={(value: number, name) => [name === "Ricavi" ? formatCurrency(value) : value, name]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="left" dataKey="referenze" name="Referenze" fill="hsl(var(--primary))" maxBarSize={28} radius={[4, 4, 0, 0]} />
                <Line yAxisId="right" dataKey="revenue" name="Ricavi" stroke="#ea580c" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </Riquadro>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Riquadro titolo="Referenze per stato" icona={Building2}>
          {stats.statusDist.length === 0 ? vuoto("Nessuna referenza") : <Barrette righe={stats.statusDist} />}
        </Riquadro>
        <Riquadro titolo="Partner per livello" icona={Layers}>
          {stats.tierDist.length === 0 ? vuoto("Nessun partner attivo") : <Barrette righe={stats.tierDist} />}
        </Riquadro>
        <Riquadro titolo="Pagamenti" icona={Wallet}>
          <Barrette righe={[
            { nome: `In attesa (${pendingCount})`, valore: pendingAmount, testo: formatCurrency(pendingAmount) },
            { nome: `Approvati o in corso (${approvedCount})`, valore: approvedAmount, testo: formatCurrency(approvedAmount) },
            { nome: `Pagati (${paidCount})`, valore: paidAmount, testo: formatCurrency(paidAmount) },
          ]} />
        </Riquadro>
      </div>

      <Riquadro pieno titolo="Referenze con più ricavi" icona={Trophy}
        azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onSelectTab("conversions")}>Tutte le conversioni</Button>}>
        {stats.topReferences.length === 0
          ? <StatoVuoto icona={Trophy} titolo="Nessuna referenza con ricavi tracciati" />
          : <ElencoTabella nome="Referenze con più ricavi" righe={stats.topReferences} chiave={(c) => c.id} colonne={[
            { titolo: "Azienda", cella: (c) => (c.company_id && companyNameById.get(c.company_id)) || "Azienda referral" },
            { titolo: "Partner", cella: (c) => <NomePartner partner={referrersById.get(c.referrer_id)} onApri={onDetail} /> },
            { titolo: "Stato", telefono: "destra", cella: (c) => <StatoReferenza stato={c.status} /> },
            { titolo: "Ricavi", numero: true, cella: (c) => formatCurrency(Number(c.revenue || 0)) },
            { titolo: "Commissione", numero: true, cella: (c) => formatCurrency(Number(c.commission_amount || 0)) },
          ]} />}
      </Riquadro>

      <Riquadro pieno titolo="Attività recente" icona={Activity}
        azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onSelectTab("regia")}>Apri la regia</Button>}>
        {events.length === 0
          ? <StatoVuoto icona={Activity} titolo="Nessuna attività registrata" />
          : <ElencoTabella nome="Attività recente" righe={events.slice(0, 12)} chiave={(e) => e.id} colonne={[
            { titolo: "Evento", cella: (e) => EVENT_LABEL[e.event_type] || e.event_type },
            { titolo: "Partner", cella: (e) => {
              const partner = e.referrer_id ? referrersById.get(e.referrer_id) : undefined;
              return partner ? <NomePartner partner={partner} onApri={onDetail} /> : e.referral_code || "—";
            } },
            { titolo: "Quando", telefono: "destra", classe: "text-muted-foreground", cella: (e) => <span className="text-muted-foreground">{formatRelativeTime(e.created_at)}</span> },
          ]} />}
      </Riquadro>
    </div>
  );
}
