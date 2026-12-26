import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { marketingEmailRpcName } from "@/lib/email-ai/marketingAuthorization";
import { ClickPaths } from "./CampaignInsights";
/**
 * CampaignDetailDialog — drill-down per-destinatario di una campagna email.
 *
 * KPI in testa (consegnate, aperture, click, bounce, disiscritti) + tabella
 * destinatari paginata con filtro stato, ricerca per email/nome ed export
 * CSV. Fonte: RPC get_email_campaign_recipients (email_logs ⋈ contatti).
 */
import { Link } from "react-router-dom";
import { useEmailMarketingBase } from "./useEmailMarketingBase";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounce } from "@/hooks/useDebounce";
import {
  Dialog, DialogContent,
  DialogDescription,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChevronLeft,
  ChevronRight, Download,
  Loader2, MailCheck, MailOpen,
  MailX,
  MousePointerClick,
  Search,
  UserMinus,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { usePermissions } from "@/hooks/usePermissions";
import { useEsportaClientiAuthorization } from "@/hooks/useEsportaClientiAuthorization";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";

import { useIsMobile } from "@/hooks/use-mobile";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
interface RecipientRow {
  log_id: string;
  email: string;
  full_name: string | null;
  status: string;
  ab_variant: string | null;
  event_timestamp: string | null;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  bounced_at: string | null;
  bounce_type: string | null;
  unsubscribed_at: string | null;
  error_message: string | null;
  total_rows: number;
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  sent: { label: "Inviata", className: "bg-slate-100 text-slate-700" },
  delivered: { label: "Consegnata", className: "bg-sky-100 text-sky-700" },
  opened: { label: "Aperta", className: "bg-emerald-100 text-emerald-700" },
  clicked: { label: "Cliccata", className: "bg-violet-100 text-violet-700" },
  bounced: { label: "Bounce", className: "bg-red-100 text-red-700" },
  failed: { label: "Fallita", className: "bg-red-100 text-red-700" },
  unsubscribed: { label: "Disiscritto", className: "bg-amber-100 text-amber-700" },
  spam: { label: "Spam", className: "bg-red-100 text-red-700" },
};

const PER_PAGE = 50;

interface CampaignDetailDialogProps {
  campaignId: string | null;
  campaignName?: string;
  onClose: () => void;
}

export function CampaignDetailDialog({ campaignId, campaignName, onClose }: CampaignDetailDialogProps) {
  const t = useT();
  const access = useMarketingEmailAccess();
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  // Email e nomi dei destinatari: si esportano solo con «Esporta Clienti».
  const { canViewMarketingOpportunities, canViewMarketingContacts, canExportClients: nativoEsporta } = usePermissions();
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = nativoEsporta && esporta.contatti;
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebounce(searchInput, 350);
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);

  const open = Boolean(campaignId) && access.results;

  const rpcBase = useMemo(() => ({
    p_company_id: companyId ?? "",
    p_campaign_id: campaignId ?? "",
    p_status: statusFilter !== "all" ? statusFilter : null,
    p_search: search || null,
  }), [companyId, campaignId, statusFilter, search]);

  // KPI: summary della sola campagna (riusa l'RPC esistente)
  const { data: kpiRaw } = useQuery({
    queryKey: ["campaign-detail-kpi", companyId, campaignId, access.key],
    enabled: open && !!companyId && access.results,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        marketingEmailRpcName(
          access.positiveResults,
          "get_email_stats_summary",
        ), {
        p_company_id: companyId,
        p_campaign_id: campaignId,
        p_date_from: null,
        p_date_to: null,
      } as never);
      if (error) throw error;
      return (data as unknown as Array<Record<string, number>>)?.[0] ?? null;
    },
    staleTime: 60 * 1000,
  });

  const { data: pageData, isLoading } = useQuery({
    queryKey: ["campaign-recipients", rpcBase, page, access.key],
    enabled: open && !!companyId && access.results,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        marketingEmailRpcName(
          access.positiveResults,
          "get_email_campaign_recipients",
        ) as never, {
        ...rpcBase,
        p_limit: PER_PAGE,
        p_offset: page * PER_PAGE,
      } as never);
      if (error) throw error;
      return (data ?? []) as RecipientRow[];
    },
  });

  const rows = pageData ?? [];
  const totalRows = rows[0]?.total_rows ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalRows / PER_PAGE));

  const kpis = useMemo(() => {
    const total = Number(kpiRaw?.total ?? 0);
    const delivered = Number(kpiRaw?.delivered ?? 0);
    const opened = Number(kpiRaw?.opened ?? 0);
    const clicked = Number(kpiRaw?.clicked ?? 0);
    const bounced = Number(kpiRaw?.bounced ?? 0);
    const unsub = Number(kpiRaw?.unsubscribed ?? 0);
    const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");
    return [
      { icon: <MailCheck className="h-4 w-4 text-sky-600" />, label: t("Consegnate"), value: delivered.toLocaleString(intlCampo()), sub: pct(delivered, total) },
      { icon: <MailOpen className="h-4 w-4 text-emerald-600" />, label: t("Aperture"), value: opened.toLocaleString(intlCampo()), sub: pct(opened, delivered) },
      { icon: <MousePointerClick className="h-4 w-4 text-violet-600" />, label: t("Click"), value: clicked.toLocaleString(intlCampo()), sub: pct(clicked, delivered) },
      { icon: <MailX className="h-4 w-4 text-red-600" />, label: t("Bounce"), value: bounced.toLocaleString(intlCampo()), sub: pct(bounced, total) },
      { icon: <UserMinus className="h-4 w-4 text-amber-600" />, label: t("Disiscritti"), value: unsub.toLocaleString(intlCampo()), sub: pct(unsub, delivered) },
    ];
  }, [kpiRaw]);

  const fmtDate = (d: string | null) =>
    d ? format(new Date(d), "dd MMM yyyy HH:mm", { locale: dateFnsCampo() }) : "—";

  const handleExportCsv = async () => {
    if (!companyId || !campaignId || !canExportClients || !access.results) {
      return;
    }
    setExporting(true);
    try {
      const all: RecipientRow[] = [];
      // Pagine da 500 (cap RPC) finché ci sono righe
      for (let offset = 0; offset < 100_000; offset += 500) {
        const { data, error } = await supabase.rpc(
          marketingEmailRpcName(
            access.positiveResults,
            "get_email_campaign_recipients",
          ) as never, {
          ...rpcBase,
          p_limit: 500,
          p_offset: offset,
        } as never);
        if (error) throw error;
        const chunk = (data ?? []) as RecipientRow[];
        all.push(...chunk);
        if (chunk.length < 500) break;
      }
      // Prima il registro, poi il file: senza registrazione non parte.
      await registraEsportazioneCrm({
        companyId,
        oggetto: "destinatari_campagna",
        formato: "csv",
        righe: all.length,
        filtri: {
          campagna: campaignName ?? campaignId,
          stato: statusFilter !== "all" ? statusFilter : null,
          ricerca: search,
        },
      });
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const header = "Email;Nome;Stato;Inviata;Consegnata;Aperta;Cliccata;Bounce;Tipo bounce;Disiscritto;Errore";
      const lines = all.map((r) =>
        [r.email, r.full_name, STATUS_BADGE[r.status]?.label ?? r.status,
          fmtDate(r.event_timestamp), fmtDate(r.delivered_at), fmtDate(r.opened_at),
          fmtDate(r.clicked_at), fmtDate(r.bounced_at), r.bounce_type,
          fmtDate(r.unsubscribed_at), r.error_message].map(esc).join(";")
      );
      const blob = new Blob(["﻿" + [header, ...lines].join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `campagna-destinatari-${
        (campaignName ?? campaignId).replace(/[^a-zA-Z0-9-_]/g, "_")
      }.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(t("Esportati {n} destinatari", { n: all.length.toLocaleString(intlCampo()) }));
    } catch (e) {
      toast.error(messaggioEsportazioneNonRiuscita(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{campaignName ?? t("Dettaglio campagna")}</DialogTitle>
          <DialogDescription>
            {t("Risultati per destinatario: consegna, aperture, click, bounce e disiscrizioni.")}
          </DialogDescription>
        </DialogHeader>

        {/* KPI strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {kpis.map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-200 p-3 bg-white">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {k.icon}
                {k.label}
              </div>
              <p className="text-lg font-bold tabular-nums">{k.value}</p>
              <p className="text-xs text-muted-foreground">{k.sub}</p>
            </div>
          ))}
        </div>

        {canViewMarketingOpportunities && companyId && campaignId &&
          <CampaignOutcomes companyId={companyId} campaignId={campaignId} />}

        {access.results && companyId && campaignId && <ClickPaths key={campaignId} companyId={companyId} campaignId={campaignId} />}
        {/* Filtri */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t("Cerca email o nome…")}
              className="pl-8 h-9"
              value={searchInput}
              onChange={(e) => { setSearchInput(e.target.value); setPage(0); }}
            />
          </div>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(0); }}>
            <SelectTrigger className="w-[170px] h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
              <SelectItem value="delivered">{t("Consegnate")}</SelectItem>
              <SelectItem value="opened">{t("Aperte")}</SelectItem>
              <SelectItem value="clicked">{t("Cliccate")}</SelectItem>
              <SelectItem value="bounced">{t("Bounce")}</SelectItem>
              <SelectItem value="unsubscribed">{t("Disiscritti")}</SelectItem>
              <SelectItem value="spam">{t("Spam")}</SelectItem>
              <SelectItem value="failed">{t("Fallite")}</SelectItem>
            </SelectContent>
          </Select>
          {/* Niente export su telefono, né senza «Esporta Clienti». */}
          {!isMobile && canExportClients && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={handleExportCsv} disabled={exporting || totalRows === 0}>
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {t("Esporta CSV")}
            </Button>
          )}
        </div>

        {/* Tabella destinatari */}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">
            {t("Nessun destinatario trovato con questi filtri.")}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Destinatario")}</TableHead>
                <TableHead>{t("Stato")}</TableHead>
                <TableHead>{t("Consegnata")}</TableHead>
                <TableHead>{t("Aperta")}</TableHead>
                <TableHead>{t("Cliccata")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const badge = STATUS_BADGE[r.status] ?? { label: r.status, className: "bg-slate-100 text-slate-700" };
                return (
                  <TableRow key={r.log_id}>
                    <TableCell>
                      <div className="font-medium">{r.email}</div>
                      {canViewMarketingContacts && companyId && campaignId &&
                        <EmailHistory companyId={companyId} campaignId={campaignId} logId={r.log_id} />}
                      <div className="text-xs text-muted-foreground">
                        {r.full_name ?? ""}
                        {r.ab_variant ? t(" · Variante {ab_variant}", { ab_variant: String(r.ab_variant ?? "") }) : ""}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className={badge.className}>{t(badge.label)}</Badge>
                      {(r.status === "bounced" || r.status === "failed") && (r.bounce_type || r.error_message) ? (
                        <div className="text-xs text-muted-foreground mt-0.5 max-w-[180px] truncate" title={r.error_message ?? r.bounce_type ?? ""}>
                          {r.bounce_type ?? r.error_message}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{fmtDate(r.delivered_at)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{fmtDate(r.opened_at)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{fmtDate(r.clicked_at)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {/* Paginazione */}
        {totalRows > PER_PAGE && (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{t("{totalRows} destinatari · pagina {page} di {totalPages}", { totalRows: totalRows.toLocaleString(intlCampo()), page: page + 1, totalPages: String(totalPages ?? "") })}</span>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label={t("Pagina precedente")}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label={t("Pagina successiva")}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type Scope = { companyId: string; campaignId: string };

function CampaignOutcomes({ companyId, campaignId }: Scope) {
  const t = useT();
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["email-click-outcomes", user?.id, companyId, campaignId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("email_click_outcomes", { p_company: companyId, p_campaign: campaignId });
      if (error || !data) throw error ?? new Error("Report");
      return data as { total: number; won: number; value: number };
    },
  });
  return <section className="rounded-xl border bg-muted/30 p-3 text-sm">
    <h3 className="font-medium">{t("Opportunità create entro 30 giorni dal clic")}</h3>
    <p className="text-xs text-muted-foreground">{t("Stato attuale. Il clic non dimostra l’origine della vendita.")}</p>
    {query.isError ? <Button variant="outline" size="sm" onClick={() => query.refetch()}>{t("Riprova")}</Button> :
      query.data ? <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-2 tabular-nums">
        <div><dt className="text-xs">{t("Opportunità")}</dt><dd>{query.data.total}</dd></div>
        <div><dt className="text-xs">{t("Vinte")}</dt><dd>{query.data.won}</dd></div>
        <div><dt className="text-xs">{t("Valore vinto")}</dt><dd>{Number(query.data.value).toLocaleString(intlCampo(), {style:"currency", currency:"EUR"})}</dd></div>
      </dl> : t("Caricamento…")}
  </section>;
}

function EmailHistory({ companyId, campaignId, logId }: Scope & { logId: string }) {
  const t = useT();
  const { user } = useAuth();
  const base = useEmailMarketingBase();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ["email-history", user?.id, companyId, campaignId, logId, page],
    enabled: open,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("email_contact_history", {
        p_company: companyId, p_campaign: campaignId, p_log: logId, p_offset: page * 20,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-xs text-primary">{t("Cronologia")} · {t("Email")}</summary>
    {open && <div className="mt-2 max-h-64 max-w-sm overflow-y-auto whitespace-normal text-xs">
      {query.data?.[0]?.contact_id && <Link target="_blank" rel="noopener noreferrer"
        className="mb-2 inline-flex text-primary underline"
        to={base.replace(/email$/, "contatti/") + query.data[0].contact_id}>{t("Apri scheda contatto")}</Link>}
      {query.isError ? <Button size="sm" onClick={() => query.refetch()}>{t("Riprova")}</Button> :
        query.isLoading ? t("Caricamento…") : !query.data?.length ? t("Nessun dato") :
        <ol className="divide-y">{query.data.slice(0,20).map(event =>
          <li key={event.log_id + event.kind} className="py-2">
            <time className="text-muted-foreground">{new Date(event.occurred_at).toLocaleString(intlCampo())}</time>
            <p className="font-medium">{event.kind === "complaint" ? t("Segnalazione") : event.kind === "record" ? t("Campagna") : t(STATUS_BADGE[event.kind]?.label ?? event.kind)}</p>
            {event.campaign_name}
          </li>)}</ol>}
      {page > 0 && <Button size="sm" variant="ghost" onClick={() => setPage(page-1)}>{t("Precedente")}</Button>}
      {(query.data?.length ?? 0) > 20 && <Button size="sm" variant="ghost" onClick={() => setPage(page+1)}>{t("Successiva")}</Button>}
    </div>}
  </details>;
}
