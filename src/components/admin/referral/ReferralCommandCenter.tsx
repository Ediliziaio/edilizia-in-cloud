import { useMemo } from "react";
import { CheckCircle2, ListChecks, Trophy, Users } from "lucide-react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import type {
  ReferralClick,
  ReferralCompany,
  ReferralEvent,
  ReferralFraudLog,
  ReferralPayout,
  Referrer,
} from "@/pages/admin/ReferralDashboard";
import { NomePartner } from "./Pezzi";

interface Props {
  referrers: Referrer[];
  referralCompanies: ReferralCompany[];
  payouts: ReferralPayout[];
  clicks: ReferralClick[];
  events: ReferralEvent[];
  fraudLogs: ReferralFraudLog[];
  counts?: { clicks90d: number; conversionsTotal: number; conversionsPaying: number; conversionsPaying90d?: number };
  getMonthlyCommission: (r: Referrer) => number;
  onSelectTab: (tab: string) => void;
  onDetail: (r: Referrer) => void;
  onPayout: (r: Referrer) => void;
}

function daysSince(date: string | null | undefined) {
  if (!date) return Number.POSITIVE_INFINITY;
  const parsed = new Date(date).getTime();
  if (Number.isNaN(parsed)) return Number.POSITIVE_INFINITY;
  return Math.floor((Date.now() - parsed) / 86_400_000);
}

function isBillableReferralCompany(rc: ReferralCompany) {
  return rc.is_active && rc.company?.status === "active";
}

export function ReferralCommandCenter({
  referrers,
  referralCompanies,
  payouts,
  clicks,
  events,
  fraudLogs,
  counts,
  getMonthlyCommission,
  onSelectTab,
  onDetail,
  onPayout,
}: Props) {
  // Conteggio click accurato (server-side, non l'array cappato a 500).
  const clicksTotal = counts?.clicks90d ?? clicks.length;
  const insights = useMemo(() => {
    const activeCompanies = referralCompanies.filter(isBillableReferralCompany);
    const pendingPayouts = payouts.filter((p) => p.status === "pending");
    const approvedPayouts = payouts.filter((p) => p.status === "approved" || p.status === "processing");
    const openPayoutAmount = [...pendingPayouts, ...approvedPayouts].reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const clickByReferrer = new Map<string, number>();
    clicks.forEach((click) => {
      clickByReferrer.set(click.referrer_id, (clickByReferrer.get(click.referrer_id) || 0) + 1);
    });

    const companiesByReferrer = new Map<string, ReferralCompany[]>();
    referralCompanies.forEach((company) => {
      companiesByReferrer.set(company.referrer_id, [...(companiesByReferrer.get(company.referrer_id) || []), company]);
    });

    const eventByReferrer = new Map<string, string>();
    events.forEach((event) => {
      if (!event.referrer_id || eventByReferrer.has(event.referrer_id)) return;
      eventByReferrer.set(event.referrer_id, event.created_at);
    });

    const dormantPartners = referrers
      .filter((referrer) => {
        if (!referrer.is_active) return false;
        const lastEvent = eventByReferrer.get(referrer.id) || null;
        const recentClicks = clickByReferrer.get(referrer.id) || 0;
        return daysSince(lastEvent || referrer.created_at) > 30 && recentClicks === 0;
      })
      .slice(0, 5);

    const hotWithoutConversion = referrers
      .map((referrer) => {
        const recentClicks = clickByReferrer.get(referrer.id) || 0;
        const activeCount = (companiesByReferrer.get(referrer.id) || []).filter(isBillableReferralCompany).length;
        return { referrer, recentClicks, activeCount };
      })
      .filter((row) => row.referrer.is_active && row.recentClicks >= 10 && row.activeCount === 0)
      .sort((a, b) => b.recentClicks - a.recentClicks)
      .slice(0, 5);

    const topPartners = referrers
      .filter((referrer) => referrer.is_active)
      .map((referrer) => ({
        referrer,
        monthly: getMonthlyCommission(referrer),
        activeCompanies: (companiesByReferrer.get(referrer.id) || []).filter(isBillableReferralCompany).length,
      }))
      .sort((a, b) => b.monthly - a.monthly)
      .slice(0, 5);

    const totalMrr = activeCompanies.reduce((sum, row) => sum + Number(row.plan?.price_monthly || 0), 0);
    const conversionRate = clicksTotal > 0 ? Math.round((activeCompanies.length / clicksTotal) * 1000) / 10 : 0;

    return {
      activeCompanies,
      pendingPayouts,
      approvedPayouts,
      openPayoutAmount,
      dormantPartners,
      hotWithoutConversion,
      topPartners,
      totalMrr,
      conversionRate,
    };
  }, [clicks, clicksTotal, events, getMonthlyCommission, payouts, referralCompanies, referrers]);

  const attivi = referrers.filter((r) => r.is_active).length;
  const pagamentiAperti = insights.pendingPayouts.length + insights.approvedPayouts.length;

  const daFare = [
    ...(insights.openPayoutAmount > 0 ? [{
      id: "pagamenti", partner: undefined, cosa: "Controlla i pagamenti prima del ciclo",
      dettaglio: `${formatCurrency(insights.openPayoutAmount)} in attesa o approvati`, apri: () => onSelectTab("payouts"),
    }] : []),
    ...insights.hotWithoutConversion.map(({ referrer, recentClicks }) => ({
      id: `caldo-${referrer.id}`, partner: referrer, cosa: "Tanti click, zero aziende attive",
      dettaglio: `${recentClicks} click negli ultimi 90 giorni`, apri: () => onDetail(referrer),
    })),
    ...insights.dormantPartners.map((referrer) => ({
      id: `fermo-${referrer.id}`, partner: referrer, cosa: "Partner dormiente",
      dettaglio: `Ultima attività: ${formatDateShort(referrer.last_event_at || referrer.created_at)}`, apri: () => onDetail(referrer),
    })),
  ];

  return (
    <div className="space-y-3">
      <NumeriPagina numeri={[
        { nome: "Stato", valore: fraudLogs.length === 0 && insights.openPayoutAmount === 0 ? "Pulito" : "Da seguire", spiega: "Calcolato da pagamenti aperti e anomalie" },
        { nome: "MRR referral", valore: formatCurrency(insights.totalMrr), spiega: `${insights.activeCompanies.length} aziende attive` },
        { nome: "Click (90 giorni)", valore: clicksTotal, spiega: `${insights.conversionRate}% diventa un'azienda attiva` },
        { nome: "Partner attivi", valore: attivi, spiega: `${referrers.length} in tutto` },
        { nome: "Pagamenti aperti", valore: pagamentiAperti, tono: insights.openPayoutAmount > 0 ? "attenzione" : undefined, spiega: `${formatCurrency(insights.openPayoutAmount)}: vai ai pagamenti`, onClick: () => onSelectTab("payouts") },
        { nome: "Click a vuoto", valore: insights.hotWithoutConversion.length, tono: insights.hotWithoutConversion.length > 0 ? "attenzione" : undefined, spiega: "Partner con tanti click e nessuna azienda attiva: vedi le conversioni", onClick: () => onSelectTab("conversions") },
        { nome: "Dormienti", valore: insights.dormantPartners.length, tono: insights.dormantPartners.length > 0 ? "attenzione" : undefined, spiega: "Partner senza attività recente: apri i partner", onClick: () => onSelectTab("referrers") },
        { nome: "Anomalie", valore: fraudLogs.length, tono: fraudLogs.length > 0 ? "critico" : undefined, spiega: "Frodi da verificare prima di pagare: vedi le regole", onClick: () => onSelectTab("rules") },
      ]} />

      <Riquadro pieno titolo="Cosa fare adesso" icona={ListChecks}>
        {daFare.length > 0
          ? <ElencoTabella nome="Cosa fare adesso" righe={daFare} chiave={(v) => v.id} colonne={[
            { titolo: "Cosa", cella: (v) => v.cosa },
            { titolo: "Partner", cella: (v) => <NomePartner partner={v.partner} onApri={onDetail} /> },
            { titolo: "Dettaglio", telefono: "intera", cella: (v) => <span className="text-muted-foreground">{v.dettaglio}</span> },
          ]} comandi={(v) => <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={v.apri}>Apri</Button>} />
          : fraudLogs.length === 0
            ? <StatoVuoto icona={CheckCircle2} titolo="Nessuna urgenza referral rilevata." />
            : <StatoVuoto icona={ListChecks} titolo="Restano da verificare le anomalie" azione={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => onSelectTab("rules")}>Vedi le regole</Button>} />}
      </Riquadro>

      <Riquadro pieno titolo="Partner migliori" icona={Trophy}>
        {insights.topPartners.length === 0
          ? <StatoVuoto icona={Users} titolo="Nessun dato disponibile" />
          : <ElencoTabella nome="Partner migliori" righe={insights.topPartners} chiave={(v) => v.referrer.id} colonne={[
            { titolo: "Partner", cella: (v) => <NomePartner partner={v.referrer} onApri={onDetail} /> },
            { titolo: "Aziende attive", numero: true, cella: (v) => v.activeCompanies },
            { titolo: "Al mese", numero: true, cella: (v) => formatCurrency(v.monthly) },
          ]} comandi={({ referrer }) => (referrer.total_earned || 0) > (referrer.total_paid || 0) && (
            <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => onPayout(referrer)}>Prepara pagamento</Button>
          )} />}
      </Riquadro>
    </div>
  );
}
