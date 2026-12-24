import { useMemo, useState } from "react";
import { MousePointerClick } from "lucide-react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { companyStatusLabelIt } from "@/lib/companyStatusLabel";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import type { ReferralClick, ReferralCompany, ReferralConversion, Referrer } from "@/pages/admin/ReferralDashboard";
import { NomePartner, StatoReferenza } from "./Pezzi";

interface Props {
  referrers: Referrer[];
  referralCompanies: ReferralCompany[];
  conversions: ReferralConversion[];
  clicks: ReferralClick[];
  onDetail: (r: Referrer) => void;
}

function estimateLineCommission(referrer: Referrer | undefined, mrr: number) {
  if (!referrer) return 0;
  if (referrer.commission_type === "percentage") return mrr * (Number(referrer.commission_value || 0) / 100);
  return Number(referrer.commission_value || 0);
}

function getStatus(row: ReferralCompany) {
  if (row.is_active && row.company?.status === "active") return "active";
  if (row.is_active && row.company?.status && row.company.status !== "active") return "review";
  return "inactive";
}

const STATO_RIGA = {
  active: <Stato tono="buono">Attiva</Stato>,
  review: <Stato tono="attenzione">Da verificare</Stato>,
  inactive: <Stato tono="spento">Inattiva</Stato>,
};

export function ReferralConversionsPanel({ referrers, referralCompanies, conversions, clicks, onDetail }: Props) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const referrersById = useMemo(() => new Map(referrers.map((r) => [r.id, r])), [referrers]);
  const clicksByReferrer = useMemo(() => {
    const map = new Map<string, ReferralClick[]>();
    clicks.forEach((click) => map.set(click.referrer_id, [...(map.get(click.referrer_id) || []), click]));
    return map;
  }, [clicks]);
  // Stessa sorgente dati del portale partner: referral_conversions per (referrer_id, company_id).
  const conversionByKey = useMemo(() => {
    const map = new Map<string, ReferralConversion>();
    conversions.forEach((c) => { if (c.company_id) map.set(`${c.referrer_id}:${c.company_id}`, c); });
    return map;
  }, [conversions]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return referralCompanies
      .map((row) => {
        const referrer = referrersById.get(row.referrer_id);
        const mrr = Number(row.plan?.price_monthly || 0);
        const status = getStatus(row);
        const clickCount = clicksByReferrer.get(row.referrer_id)?.length || 0;
        const conversion = conversionByKey.get(`${row.referrer_id}:${row.company_id}`);
        return {
          ...row,
          referrer,
          mrr,
          status,
          clickCount,
          commission: estimateLineCommission(referrer, mrr),
          funnelStatus: conversion?.status ?? null,
          revenue: Number(conversion?.revenue ?? 0),
          trackedCommission: Number(conversion?.commission_amount ?? 0),
          fraudStatus: conversion?.fraud_status ?? null,
        };
      })
      .filter((row) => {
        if (statusFilter !== "all" && row.status !== statusFilter) return false;
        if (!needle) return true;
        return [
          row.referrer?.name || "",
          row.referrer?.email || "",
          row.company?.name || "",
          row.company?.status || "",
          row.notes || "",
        ].some((value) => value.toLowerCase().includes(needle));
      })
      .sort((a, b) => new Date(b.referred_at).getTime() - new Date(a.referred_at).getTime());
  }, [clicksByReferrer, conversionByKey, referralCompanies, referrersById, search, statusFilter]);

  const activeRows = rows.filter((row) => row.status === "active");
  const reviewRows = rows.filter((row) => row.status === "review");
  const totalMrr = activeRows.reduce((sum, row) => sum + row.mrr, 0);
  const totalCommission = activeRows.reduce((sum, row) => sum + row.commission, 0);
  const totalRevenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  const flaggedCount = rows.filter((row) => row.fraudStatus === "review" || row.fraudStatus === "blocked").length;

  return (
    <div className="space-y-3">
      <NumeriPagina numeri={[
        { nome: "Conversioni", valore: rows.length, spiega: `${activeRows.length} attive` },
        { nome: "MRR attivo", valore: formatCurrency(totalMrr), spiega: "Solo aziende attive" },
        { nome: "Commissioni stimate", valore: formatCurrency(totalCommission), spiega: "Base mensile" },
        { nome: "Ricavi tracciati", valore: formatCurrency(totalRevenue) },
        { nome: "Da verificare", valore: reviewRows.length, tono: reviewRows.length > 0 ? "attenzione" : undefined, spiega: "Referenza attiva, ma l'azienda non lo è" },
        { nome: "Segnalate", valore: flaggedCount, tono: flaggedCount > 0 ? "critico" : undefined, spiega: "Bloccate o in verifica per frode" },
      ]} />

      <BarraElenco label="Filtri delle conversioni" sotto={<p aria-live="polite" className="mt-2 text-xs text-muted-foreground">{rows.length} di {referralCompanies.length} conversioni</p>}>
        <CampoRicerca etichetta="Cerca conversioni" placeholder="Cerca partner o azienda…" valore={search} onCambia={setSearch} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Stato"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            <SelectItem value="active">Solo attive</SelectItem>
            <SelectItem value="review">Da verificare</SelectItem>
            <SelectItem value="inactive">Inattive</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        {rows.length === 0 ? <StatoVuoto icona={MousePointerClick} titolo="Nessuna conversione trovata" /> : (
          <ElencoTabella nome="Conversioni" righe={rows} chiave={(row) => row.id} colonne={[
            { titolo: "Azienda", cella: (row) => row.company?.name || "Azienda non trovata" },
            { titolo: "Stato", telefono: "destra", cella: (row) => STATO_RIGA[row.status as keyof typeof STATO_RIGA] },
            { titolo: "Partner", cella: (row) => <NomePartner partner={row.referrer} onApri={onDetail} /> },
            { titolo: "Email", telefono: "intera", classe: "max-w-44 truncate", suggerimento: (row) => row.referrer?.email, cella: (row) => <span className="text-muted-foreground">{row.referrer?.email || "—"}</span> },
            { titolo: "Data", cella: (row) => formatDateShort(row.referred_at) },
            { titolo: "Azienda nell'app", cella: (row) => companyStatusLabelIt(row.company?.status) },
            { titolo: "Percorso", cella: (row) => <StatoReferenza stato={row.funnelStatus} frode={row.fraudStatus} /> },
            { titolo: "Click", numero: true, suggerimento: () => "Totale click del partner (ultimi 90 giorni)", cella: (row) => row.clickCount },
            { titolo: "Ricavi", numero: true, cella: (row) => formatCurrency(row.revenue) },
            { titolo: "MRR", numero: true, cella: (row) => formatCurrency(row.mrr) },
            { titolo: "Comm. stimata", numero: true, cella: (row) => formatCurrency(row.commission) },
            { titolo: "Comm. tracciata", numero: true, cella: (row) => (row.trackedCommission > 0 ? formatCurrency(row.trackedCommission) : "—") },
          ]} />
        )}
      </Card>
    </div>
  );
}
