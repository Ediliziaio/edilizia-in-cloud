import { leggiPagine, simulaSconto } from "@/lib/preventivi/hubAnalisi";
import { useRegolePrezzo } from "@/hooks/useRegolePrezzo";
import { SilvioPreventivi } from "@/components/marketing/preventivi/SilvioPreventivi";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  Send,
  XCircle,
  TrendingDown,
  Inbox,
  Eye,
  MoreHorizontal,
  Loader2,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QuoteQuickViewSheet } from "@/components/marketing/preventivi/QuoteQuickViewSheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useApprovaScontiAuthorization } from "@/hooks/useApprovaScontiAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCurrency } from "@/lib/formatters";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface QuoteApproval {
  id: string;
  company_id: string;
  quote_id: string;
  requested_by: string;
  requested_at: string;
  sconto_richiesto_pct: number;
  importo_preventivo: number;
  margine_stimato_pct: number | null;
  note_richiesta: string | null;
  decision: "approved" | "rejected" | "counter_proposed" | null;
  decided_by: string | null;
  decided_at: string | null;
  sconto_autorizzato_pct: number | null;
  note_decisione: string | null;
}

interface QuoteInfo {
  subtotal:number|null;
  totale_costo_interno:number|null;
  totale_overhead:number|null;
  prezzo_manuale:number|null;
  id: string;
  quote_number: string;
  client_name: string | null;
  title: string | null;
  total: number | null;
  salesperson_id: string | null;
  commission_amount_snapshot: number | null;
}

export default function QuoteApprovals() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  const qc = useQueryClient();
  // Approvazione sconti = permesso PER-AZIENDA can_approve_discounts (gli admin
  // d'azienda ce l'hanno via bypass). Prima usava il ruolo GLOBALE → un admin
  // multi-azienda poteva approvare sconti anche dove è solo staff marketing.
  const sconti = useApprovaScontiAuthorization();
  const isAdmin = permissions.canApproveDiscounts && sconti.approva;

  const {data:regole}=useRegolePrezzo(isAdmin?companyId:null);
  const minimo=regole?.margineMinimoPct??15, obiettivo=regole?.margineObiettivoPct??25;
  const { data: approvals = [], isLoading, isError } = useQuery({
    queryKey: ["quote-approvals", companyId],
    enabled: !!companyId && isAdmin,
    queryFn: async () => {
      const data = await leggiPagine((from,to)=>supabase
        .from("quote_approvals")
        .select("*")
        .eq("company_id", companyId!)
        .order("requested_at", { ascending: false })
        .order("id").range(from,to));
      return data as QuoteApproval[];
    },
  });

  const quoteIds = useMemo(
    () => [...new Set(approvals.map((a) => a.quote_id))],
    [approvals]
  );

  const { data: quotes = [], isError: errorePreventivi } = useQuery({
    queryKey: ["quote-approvals-quotes", companyId, quoteIds],
    enabled: !!companyId && isAdmin && quoteIds.length > 0,
    queryFn: async () => {
      const data:QuoteInfo[]=[];
      for(let i=0;i<quoteIds.length;i+=100){
        const result=await supabase.from("quotes")
          .select("id, quote_number, client_name, title, total, salesperson_id, commission_amount_snapshot, subtotal, totale_costo_interno, totale_overhead, prezzo_manuale")
          .eq("company_id",companyId!).is("deleted_at",null).in("id",quoteIds.slice(i,i+100));
        if(result.error)throw result.error;
        data.push(...result.data);
      }
      return data as QuoteInfo[];
    },
  });

  const quotesById = useMemo(() => {
    const m = new Map<string, QuoteInfo>();
    quotes.forEach((q) => m.set(q.id, q));
    return m;
  }, [quotes]);

  const [spFilter, setSpFilter] = useState<string>("tutti");

  const { data: salespeopleList = [] } = useQuery({
    queryKey: ["salespeople-for-approvals", companyId],
    enabled: !!companyId && isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name")
        .eq("company_id", companyId!)
        .order("last_name");
      if (error) throw error;
      return data as Array<{ id: string; first_name: string; last_name: string }>;
    },
  });

  const salespersonNameById = useMemo(() => {
    const m = new Map<string, string>();
    salespeopleList.forEach((s) =>
      m.set(s.id, `${s.first_name} ${s.last_name}`)
    );
    return m;
  }, [salespeopleList]);

  const approvalsFiltered = useMemo(() => {
    if (spFilter === "tutti") return approvals;
    return approvals.filter((a) => {
      const q = quotesById.get(a.quote_id);
      if (spFilter === "none") return !q?.salesperson_id;
      return q?.salesperson_id === spFilter;
    });
  }, [approvals, quotesById, spFilter]);

  const pending = approvalsFiltered.filter((a) => a.decision === null).reverse();
  const decided = approvalsFiltered.filter((a) => a.decision !== null);

  // KPI computati
  const approvedCount = decided.filter((a) => a.decision === "approved").length;
  const rejectedCount = decided.filter((a) => a.decision === "rejected").length;
  const counterCount = decided.filter(
    (a) => a.decision === "counter_proposed"
  ).length;
  const approvalRate =
    decided.length > 0
      ? Math.round(((approvedCount + counterCount) / decided.length) * 100)
      : null;
  const avgApprovedDiscount = useMemo(() => {
    const approvedOnes = decided.filter(
      (a) =>
        (a.decision === "approved" || a.decision === "counter_proposed") &&
        (a.decision==="approved" || a.sconto_autorizzato_pct != null)
    );
    if (approvedOnes.length === 0) return null;
    return (
      approvedOnes.reduce(
        (s, a) => s + (a.sconto_autorizzato_pct ?? a.sconto_richiesto_pct),
        0
      ) / approvedOnes.length
    );
  }, [decided]);
  const pendingValue = pending.reduce((s, a) => s + a.importo_preventivo, 0);

  // Tab pending/history persistente in URL (refresh + back/forward friendly)
  const [searchParams, setSearchParams] = useSearchParams();
  const subTab = searchParams.get("status") === "history" ? "history" : "pending";
  const setSubTab = (v: string) => {
    const next = new URLSearchParams(searchParams);
    if (v === "history") next.set("status", "history"); else next.delete("status");
    setSearchParams(next, { replace: true });
  };

  const [quickViewId, setQuickViewId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    open: boolean;
    approval: QuoteApproval | null;
    mode: "approve" | "reject" | "counter" | null;
  }>({ open: false, approval: null, mode: null });
  const [note, setNote] = useState("");
  const [counterPct, setCounterPct] = useState<number>(0);

  const decideMutation = useMutation({
    mutationFn: async ({
      approval_id,
      decision,
      sconto_autorizzato_pct,
      p_note,
    }: {
      approval_id: string;
      decision: "approved" | "rejected" | "counter_proposed";
      sconto_autorizzato_pct: number | null;
      p_note: string | null;
    }) => {
      const { error } = await supabase.rpc("decide_quote_approval", {
        p_approval_id: approval_id,
        p_decision: decision,
        p_sconto_autorizzato_pct: sconto_autorizzato_pct,
        p_note,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["quote-approvals", companyId] });
      qc.invalidateQueries({ queryKey: ["report-preventivi", companyId] });
      qc.invalidateQueries({
        queryKey: ["quote-approvals-quotes", companyId, quoteIds],
      });
      qc.invalidateQueries({ queryKey: ["quote-approvals-pending-count", companyId] });
      toast.success(t("Decisione registrata"));
      setDialog({ open: false, approval: null, mode: null });
      setNote("");
      setCounterPct(0);
    },
    onError: (e: Error) => toast.error(t("Errore: {message}", { message: String(e.message ?? "") })),
  });

  /** Approval id correntemente in attesa di server response (per disabilitare i suoi pulsanti). */
  const pendingApprovalId = decideMutation.isPending ? dialog.approval?.id ?? null : null;

  const openDecide = (
    a: QuoteApproval,
    mode: "approve" | "reject" | "counter"
  ) => {
    setDialog({ open: true, approval: a, mode });
    // Default counter-proposta: 70% del richiesto (clamp 0 ≤ x ≤ richiesto)
    const def = Math.max(0, Math.min(a.sconto_richiesto_pct, Math.floor(a.sconto_richiesto_pct * 0.7 * 10) / 10));
    setCounterPct(def);
    setNote("");
  };

  // Validazione client: in reject la nota è obbligatoria (motivazione per il commerciale)
  const noteRequiredMissing = dialog.mode === "reject" && note.trim().length === 0;
  // Counter: counterPct deve essere numero finito tra 0 e sconto_richiesto
  const counterMax = dialog.approval?.sconto_richiesto_pct ?? 100;
  const counterInvalid =
    dialog.mode === "counter" &&
    (!Number.isFinite(counterPct) || counterPct < 0 || counterPct > counterMax);

  const confirmDecide = () => {
    if (!dialog.approval || !dialog.mode) return;
    if (noteRequiredMissing || counterInvalid) return;
    const decision =
      dialog.mode === "approve"
        ? "approved"
        : dialog.mode === "reject"
        ? "rejected"
        : "counter_proposed";
    decideMutation.mutate({
      approval_id: dialog.approval.id,
      decision,
      sconto_autorizzato_pct: dialog.mode === "counter" ? counterPct : null,
      p_note: note.trim() || null,
    });
  };

  if (!isAdmin) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            <AlertCircle className="h-10 w-10 mx-auto mb-3 opacity-50" />
            <p>{t("Accesso riservato agli admin.")}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ─── Helper: riga tabella
  const renderRow = (a: QuoteApproval, idx: number) => {
    const q = quotesById.get(a.quote_id);
    const isPending = a.decision === null;
    const isThisRowPending = pendingApprovalId === a.id;
    return (
      <TableRow
        key={a.id}
        className={`transition-colors ${
          idx % 2 === 1 ? "bg-muted/30 hover:bg-muted/60" : "hover:bg-muted/40"
        }`}
      >
        <TableCell>
          <div className="font-mono text-sm font-medium">
            {q?.quote_number ?? "—"}
          </div>
          <div className="text-xs text-muted-foreground truncate max-w-[180px]">
            {q?.client_name ?? q?.title ?? "—"}
          </div>
        </TableCell>
        <TableCell className="text-xs">
          {q?.salesperson_id ? (
            <span className="text-foreground">
              {salespersonNameById.get(q.salesperson_id) ?? "—"}
            </span>
          ) : (
            <span className="text-muted-foreground/50">—</span>
          )}
        </TableCell>
        <TableCell className="text-right">
          <div className="font-medium tabular-nums">
            {formatCurrency(a.importo_preventivo)}
          </div>
        </TableCell>
        <TableCell className="text-right">
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 text-xs font-semibold tabular-nums">
            <TrendingDown className="h-3 w-3" />
            {a.sconto_richiesto_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%
          </div>
          {a.decision === "counter_proposed" && a.sconto_autorizzato_pct != null && (
            <div className="text-[10px] text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums">
              → {a.sconto_autorizzato_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%
            </div>
          )}
        </TableCell>
        <TableCell className="text-right">
          {permissions.canViewMargins && a.margine_stimato_pct != null ? (
            <span
              className={`text-xs tabular-nums font-medium ${
                a.margine_stimato_pct < minimo
                  ? "text-red-600"
                  : a.margine_stimato_pct < obiettivo
                  ? "text-orange-600"
                  : "text-emerald-600"
              }`}
            >
              {a.margine_stimato_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%
            </span>
          ) : (
            <span className="text-muted-foreground/50 text-xs">—</span>
          )}
        </TableCell>
        <TableCell className="max-w-[180px]">
          {a.note_richiesta ? (
            <div
              className="text-xs text-muted-foreground truncate italic"
              title={a.note_richiesta}
            >
              "{a.note_richiesta}"
            </div>
          ) : (
            <span className="text-muted-foreground/50 text-xs">—</span>
          )}
        </TableCell>
        <TableCell>
          {a.decision === "approved" && (
            <Badge className="bg-emerald-600 hover:bg-emerald-600 gap-1">
              <Check className="h-3 w-3" />
              {t("Approvato")}
            </Badge>
          )}
          {a.decision === "rejected" && (
            <Badge variant="destructive" className="gap-1">
              <XCircle className="h-3 w-3" />
              {t("Rifiutato")}
            </Badge>
          )}
          {a.decision === "counter_proposed" && (
            <Badge className="bg-blue-600 hover:bg-blue-600 gap-1">
              <Send className="h-3 w-3" />
              {t("Contro-proposta")}
            </Badge>
          )}
          {isPending && (
            <Badge
              variant="outline"
              className="border-orange-500 text-orange-600 gap-1 bg-orange-50 dark:bg-orange-950/30"
            >
              <Clock className="h-3 w-3" />
              {t("In attesa")}
            </Badge>
          )}
          {isPending && <div className="mt-1 text-[11px] text-muted-foreground">{new Date(a.requested_at).toLocaleDateString("it-IT")}</div>}
          {a.decided_at && (
            <div className="text-[10px] text-muted-foreground mt-0.5">
              {format(new Date(a.decided_at), "dd MMM yy", { locale: dateFnsCampo() })}
            </div>
          )}
        </TableCell>
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            {isPending ? (
              <>
                <Button
                  size="sm"
                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => openDecide(a, "approve")}
                  disabled={isThisRowPending}
                >
                  {isThisRowPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}
                  {t("Approva")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => openDecide(a, "counter")}
                  disabled={isThisRowPending}
                  title={t("Contro-proposta")}
                >
                  <Send className="h-3 w-3 mr-1" />
                  {t("Contro-proposta")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs text-destructive border-destructive/30"
                  onClick={() => openDecide(a, "reject")}
                  disabled={isThisRowPending}
                >
                  <XCircle className="h-3 w-3 mr-1" />
                  {t("Rifiuta")}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {q && (
                      <DropdownMenuItem onClick={() => setQuickViewId(q.id)}>
                        <Eye className="h-4 w-4 mr-2" />
                        {t("Anteprima margini")}
                      </DropdownMenuItem>
                    )}
                    {q && (
                      <DropdownMenuItem asChild>
                        <Link to={`/azienda/marketing/preventivi/${q.id}`}>
                          <ExternalLink className="h-4 w-4 mr-2" />
                          {t("Apri preventivo")}
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {permissions.canViewMargins && q?.commission_amount_snapshot != null && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled className="text-xs">{t("Provv. teorica: {commission_amount_snapshot}", { commission_amount_snapshot: formatCurrency(q.commission_amount_snapshot) })}</DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : (
              <>
                {q && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 md:h-7 md:w-7"
                        aria-label={t("Anteprima margini")}
                        onClick={() => setQuickViewId(q.id)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("Anteprima margini")}</TooltipContent>
                  </Tooltip>
                )}
                {q && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        asChild
                        className="h-9 w-9 md:h-7 md:w-7"
                        aria-label={t("Apri preventivo")}
                      >
                        <Link to={`/azienda/marketing/preventivi/${q.id}`}>
                          <ExternalLink className="h-4 w-4" />
                        </Link>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("Apri preventivo")}</TooltipContent>
                  </Tooltip>
                )}
              </>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const renderTable = (rows: QuoteApproval[]) => (
    <>
      {/* Desktop tabella */}
      <div className="hidden md:block border rounded-lg overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>{t("Preventivo")}</TableHead>
              <TableHead>{t("Commerciale")}</TableHead>
              <TableHead className="text-right">{t("Importo")}</TableHead>
              <TableHead className="text-right">{t("Sconto")}</TableHead>
              <TableHead className="text-right">{t("Margine")}</TableHead>
              <TableHead>{t("Nota richiesta")}</TableHead>
              <TableHead>{t("Stato")}</TableHead>
              <TableHead className="text-right">{t("Azioni")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{rows.map((r, idx) => renderRow(r, idx))}</TableBody>
        </Table>
      </div>
      {/* Mobile cards */}
      <div className="md:hidden space-y-2">
        {rows.map((a) => renderMobileCard(a))}
      </div>
    </>
  );

  // ─── Card mobile per ogni approval
  const renderMobileCard = (a: QuoteApproval) => {
    const q = quotesById.get(a.quote_id);
    const isPending = a.decision === null;
    const isThisRowPending = pendingApprovalId === a.id;
    return (
      <div key={a.id} className="rounded-lg border p-3 space-y-2 bg-card">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs font-medium truncate">{q?.quote_number ?? "—"}</p>
            <p className="text-[11px] text-muted-foreground truncate">
              {q?.client_name ?? q?.title ?? "—"}
              {q?.salesperson_id && (
                <> · {salespersonNameById.get(q.salesperson_id) ?? "—"}</>
              )}
            </p>
          </div>
          {a.decision === "approved" && <Badge className="bg-emerald-600 hover:bg-emerald-600 gap-1 text-[10px]"><Check className="h-3 w-3" />OK</Badge>}
          {a.decision === "rejected" && <Badge variant="destructive" className="gap-1 text-[10px]"><XCircle className="h-3 w-3" />KO</Badge>}
          {a.decision === "counter_proposed" && <Badge className="bg-blue-600 hover:bg-blue-600 gap-1 text-[10px]"><Send className="h-3 w-3" />{t("Contro-proposta")}</Badge>}
          {isPending && <Badge variant="outline" className="border-orange-500 text-orange-600 gap-1 text-[10px] bg-orange-50"><Clock className="h-3 w-3" />{t("In attesa")}</Badge>}
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-[9px] uppercase text-muted-foreground">{t("Importo")}</p>
            <p className="font-semibold tabular-nums">{formatCurrency(a.importo_preventivo)}</p>
          </div>
          <div>
            <p className="text-[9px] uppercase text-muted-foreground">{t("Sconto")}</p>
            <p className="font-semibold text-orange-700 tabular-nums">
              {a.sconto_richiesto_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%
              {a.decision === "counter_proposed" && a.sconto_autorizzato_pct != null && (
                <span className="text-blue-600"> → {a.sconto_autorizzato_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%</span>
              )}
            </p>
          </div>
          <div>
            <p className="text-[9px] uppercase text-muted-foreground">{t("Margine")}</p>
            <p className={`font-semibold tabular-nums ${
              !permissions.canViewMargins || a.margine_stimato_pct == null ? "text-muted-foreground" :
              a.margine_stimato_pct < minimo ? "text-red-600" :
              a.margine_stimato_pct < obiettivo ? "text-orange-600" : "text-emerald-600"
            }`}>
              {permissions.canViewMargins && a.margine_stimato_pct != null ? `${a.margine_stimato_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%` : "—"}
            </p>
          </div>
        </div>

        {a.note_richiesta && (
          <p className="text-[11px] italic text-muted-foreground">"{a.note_richiesta}"</p>
        )}

        {isPending && (
          <div className="grid grid-cols-3 gap-1 pt-1">
            <Button size="sm" className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700"
              onClick={() => openDecide(a, "approve")} disabled={isThisRowPending}>
              {isThisRowPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}
              {t("Approva")}
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs"
              onClick={() => openDecide(a, "counter")} disabled={isThisRowPending}>
              <Send className="h-3 w-3 mr-1" />{t("Contro-proposta")}
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs text-destructive border-destructive/30"
              onClick={() => openDecide(a, "reject")} disabled={isThisRowPending}>
              <XCircle className="h-3 w-3 mr-1" />{t("Rifiuta")}
            </Button>
          </div>
        )}
        {!isPending && q && (
          <div className="flex gap-2 pt-1">
            <Button size="sm" variant="outline" className="flex-1 h-8 text-xs" onClick={() => setQuickViewId(q.id)}>
              <Eye className="h-3.5 w-3.5 mr-1.5" />{t("Anteprima")}
            </Button>
            <Button size="sm" variant="outline" className="flex-1 h-8 text-xs" asChild>
              <Link to={`/azienda/marketing/preventivi/${q.id}`}>
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />{t("Apri")}
              </Link>
            </Button>
          </div>
        )}
      </div>
    );
  };

  const quote=dialog.approval?quotesById.get(dialog.approval.quote_id):undefined;
  const costo=quote?.totale_costo_interno && permissions.canViewMargins?quote.totale_costo_interno+(quote.totale_overhead??0):null;
  const base=quote?.prezzo_manuale||!quote?.subtotal||quote.total==null||Math.abs(quote.total-(dialog.approval?.importo_preventivo??0))>0.01?0:quote.subtotal;
  const confronto=simulaSconto(base,costo,dialog.mode==="counter"?counterPct:counterMax);
  if(isError||errorePreventivi)return <p role="alert">{t("Errore nel caricamento dei dati")}</p>;
  return (
    <TooltipProvider delayDuration={200}>
    <div className="space-y-3">
      {/* Header — telefono: il titolo lo dice già la scheda in alto; resta il filtro. */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight">{t("Approvazioni sconto")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <SilvioPreventivi contesto={[
            t("In attesa")+" · "+pending.length+" · "+formatCurrency(pendingValue),
            ...pending.slice(0,5).map(a => [
              quotesById.get(a.quote_id)?.quote_number ?? "—",
              a.requested_at.slice(0,10), a.sconto_richiesto_pct + "%", formatCurrency(a.importo_preventivo)
            ].join(" · "))
          ].join("\n")} domande={["Quali richieste devo valutare prima?","Come confronto due sconti?"]}/>
          <Select value={spFilter} onValueChange={setSpFilter}>
            <SelectTrigger className="w-[200px] h-9 max-sm:w-full">
              <SelectValue placeholder={t("Tutti i commerciali")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti i commerciali")}</SelectItem>
              <SelectItem value="none">{t("Senza commerciale")}</SelectItem>
              {salespeopleList.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.first_name} {s.last_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* KPI hero — telefono: i quattro numeri su una riga, senza icone né note. */}
      {approvalsFiltered.length>0&&<div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Card className="overflow-hidden border-l-2 border-l-orange-500">
          <CardContent className="px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide max-sm:truncate max-sm:text-[11px]">
                {t("In attesa")}
              </p>
              <Clock className="h-4 w-4 text-orange-500 max-sm:hidden" />
            </div>
            <p className="text-lg font-semibold max-sm:mt-0 max-sm:text-lg">{pending.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5 truncate max-sm:hidden">
              {pendingValue > 0 ? formatCurrency(pendingValue) + " da decidere" : t("nessuna richiesta")}
            </p>
          </CardContent>
        </Card>
        <Card className="overflow-hidden border-l-2 border-l-emerald-500">
          <CardContent className="px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide max-sm:truncate max-sm:text-[11px]">
                {t("Approvate")}
              </p>
              <Check className="h-4 w-4 text-emerald-500 max-sm:hidden" />
            </div>
            <p className="text-lg font-semibold max-sm:mt-0 max-sm:text-lg">
              {approvedCount + counterCount}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 max-sm:hidden">
              {counterCount > 0
                ? t("{approvedCount} + {counterCount} contro-proposte", { approvedCount: String(approvedCount ?? ""), counterCount: String(counterCount ?? "") })
                : t("nel totale storico")}
            </p>
          </CardContent>
        </Card>
        <Card className="overflow-hidden border-l-2 border-l-red-500">
          <CardContent className="px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide max-sm:truncate max-sm:text-[11px]">
                {t("Rifiutate")}
              </p>
              <XCircle className="h-4 w-4 text-red-500 max-sm:hidden" />
            </div>
            <p className="text-lg font-semibold max-sm:mt-0 max-sm:text-lg">{rejectedCount}</p>
            <p className="text-xs text-muted-foreground mt-0.5 max-sm:hidden">
              {approvalRate !== null
                ? t("{approvalRate}% approval rate", { approvalRate: String(approvalRate ?? "") })
                : "—"}
            </p>
          </CardContent>
        </Card>
        <Card className="overflow-hidden border-l-2 border-l-primary">
          <CardContent className="px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide max-sm:truncate max-sm:text-[11px]">
                {t("Sconto")}<span className="max-sm:hidden"> {t("medio autorizzato")}</span>
              </p>
              <TrendingDown className="h-4 w-4 text-primary max-sm:hidden" />
            </div>
            <p className="text-lg font-semibold tabular-nums max-sm:mt-0 max-sm:text-lg">
              {avgApprovedDiscount !== null
                ? `${avgApprovedDiscount.toLocaleString("it-IT",{maximumFractionDigits:2})}%`
                : "—"}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 max-sm:hidden">
              {t("su")} {approvedCount + counterCount} {t("autorizzat")}
              {approvedCount + counterCount === 1 ? "a" : "e"}
            </p>
          </CardContent>
        </Card>
      </div>}

      {/* Tabs (persistenti in URL ?status=) */}
      <Tabs value={subTab} onValueChange={setSubTab}>
        <TabsList className="h-9">
          <TabsTrigger value="pending" className="gap-1.5 text-xs">
            {t("Da decidere")}
            <span
              className={`text-[10px] rounded px-1.5 py-0.5 tabular-nums ${
                pending.length > 0
                  ? "bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-300"
                  : "bg-muted"
              }`}
            >
              {pending.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5 text-xs">
            {t("Storico")}
            <span className="text-[10px] bg-muted rounded px-1.5 py-0.5 tabular-nums">
              {decided.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="mt-4">
          {isLoading ? (
            <div className="p-12 text-center text-muted-foreground border rounded-lg">
              {t("Caricamento…")}
            </div>
          ) : pending.length === 0 ? (
            <div className="border rounded-lg p-12 text-center">
              <Inbox className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
              <p className="font-medium">{t("Nessuna richiesta in attesa")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {t("Valuta le richieste dei commerciali · margine e provvigione in chiaro")}
              </p>
            </div>
          ) : (
            renderTable(pending)
          )}
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          {decided.length === 0 ? (
            <div className="border rounded-lg p-12 text-center">
              <Inbox className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
              <p className="font-medium">{t("Nessuna decisione ancora")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {t("Lo storico comparirà qui dopo la prima decisione.")}
              </p>
            </div>
          ) : (
            renderTable(decided)
          )}
        </TabsContent>
      </Tabs>

      {/* Dialog decisione */}
      <Dialog
        open={dialog.open}
        onOpenChange={(o) => {
          // Non chiudere se sta salvando (evita perdita decisione + race)
          if (!o && decideMutation.isPending) return;
          setDialog({ ...dialog, open: o });
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {dialog.mode === "approve" && (
                <>
                  <div className="h-8 w-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center">
                    <Check className="h-4 w-4 text-emerald-600" />
                  </div>
                  {t("Approva lo sconto")}
                </>
              )}
              {dialog.mode === "reject" && (
                <>
                  <div className="h-8 w-8 rounded-lg bg-red-100 dark:bg-red-950/40 flex items-center justify-center">
                    <XCircle className="h-4 w-4 text-red-600" />
                  </div>
                  {t("Rifiuta la richiesta")}
                </>
              )}
              {dialog.mode === "counter" && (
                <>
                  <div className="h-8 w-8 rounded-lg bg-blue-100 dark:bg-blue-950/40 flex items-center justify-center">
                    <Send className="h-4 w-4 text-blue-600" />
                  </div>
                  {t("Contro-proposta")}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {dialog.approval && (
                <>
                  {t("Preventivo")}{" "}
                  <span className="font-mono">
                    {quotesById.get(dialog.approval.quote_id)?.quote_number ??
                      dialog.approval.quote_id.slice(0, 8)}
                  </span>{" "}
                  {t("· richiesto")}{" "}
                  <strong className="text-orange-600">
                    {dialog.approval.sconto_richiesto_pct.toLocaleString("it-IT",{maximumFractionDigits:2})}%
                  </strong>{" "}
                  {t("su")} {formatCurrency(dialog.approval.importo_preventivo)}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {dialog.mode!=="reject" && (confronto?<section className="space-y-2 rounded-xl border bg-muted/40 p-3 text-sm" aria-live="polite">
              <div className="flex justify-between"><span>{t("Imponibile")}</span><b>{formatCurrency(base)} → {formatCurrency(confronto.netto)}</b></div>
              <div className="flex justify-between"><span>{t("Sconto")}</span><b>{formatCurrency(base-confronto.netto)}</b></div>
              {confronto.utile!=null&&costo!=null&&<div className="flex justify-between"><span>{t("Margine")}</span><b>{formatCurrency(base-costo)} → {formatCurrency(confronto.utile)}</b></div>}
              {confronto.margine!=null?<p className={confronto.margine<minimo?"text-red-700":confronto.margine<obiettivo?"text-amber-700":"text-teal-700"}>{t("Margine")} {confronto.margine.toLocaleString("it-IT",{maximumFractionDigits:1})}% · {t("Minimo")} {minimo}% · {t("Obiettivo")} {obiettivo}%</p>:<p>{t("Margine")} —</p>}
              {permissions.canViewMargins&&quote?.commission_amount_snapshot!=null&&<p>{t("Provvigione")} · {formatCurrency(quote.commission_amount_snapshot)} ({t("Preventivo")})</p>}
            </section>:<p className="text-sm text-muted-foreground">{t("Simulazione non disponibile")}</p>)}
            {dialog.mode === "counter" && (
              <div>
                <input type="range" min="0" max={counterMax} step="0.01" value={Number.isFinite(counterPct)?counterPct:0} onChange={e=>setCounterPct(Number(e.target.value))} aria-label={t("Sconto")} className="my-2 w-full accent-orange-600"/>
                <Label>
                  {t("Sconto autorizzato (%) ·")}{" "}
                  <span className="text-xs text-muted-foreground font-normal">{t("range 0 – {counterMax}%", { counterMax: counterMax.toLocaleString("it-IT",{maximumFractionDigits:2}) })}</span>
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  max={counterMax}
                  inputMode="decimal"
                  value={Number.isFinite(counterPct) ? counterPct : ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "") { setCounterPct(NaN); return; }
                    const n = Number(v);
                    setCounterPct(Number.isFinite(n) ? n : NaN);
                  }}
                  className={counterInvalid ? "border-red-400 focus-visible:ring-red-400" : ""}
                />
                {counterInvalid && (
                  <p className="text-[11px] text-red-600 mt-1">{t("Inserisci un valore tra 0 e {counterMax}%", { counterMax: counterMax.toLocaleString("it-IT",{maximumFractionDigits:2}) })}</p>
                )}
              </div>
            )}
            <div>
              <Label>
                {dialog.mode === "reject"
                  ? t("Motivazione rifiuto *")
                  : t("Nota per il commerciale (opzionale)")}
              </Label>
              <Textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  dialog.mode === "reject"
                    ? t("Spiega perché non puoi autorizzare (visibile al commerciale)…")
                    : t("Nota (facoltativa)")
                }
                className={noteRequiredMissing ? "border-red-400 focus-visible:ring-red-400" : ""}
              />
              {noteRequiredMissing && (
                <p className="text-[11px] text-red-600 mt-1">
                  {t("Motivazione obbligatoria per un rifiuto.")}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialog({ open: false, approval: null, mode: null })}
              disabled={decideMutation.isPending}
            >
              {t("Annulla")}
            </Button>
            <Button
              onClick={confirmDecide}
              disabled={decideMutation.isPending || noteRequiredMissing || counterInvalid}
              className={
                dialog.mode === "reject"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : dialog.mode === "approve"
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : ""
              }
            >
              {decideMutation.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
              {decideMutation.isPending ? t("Invio…") : t("Conferma")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <QuoteQuickViewSheet
        quoteId={quickViewId}
        open={!!quickViewId}
        onOpenChange={(o) => {
          if (!o) setQuickViewId(null);
        }}
      />
    </div>
    </TooltipProvider>
  );
}
