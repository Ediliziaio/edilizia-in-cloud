// ============================================================================
// EmailSuppressionsTable — Email Dual-Provider FASE 11
// ============================================================================
// Tabella SuperAdmin per gestire `public.email_suppressions`:
//   - Filtro per reason (hard_bounce / spam_complaint / unsubscribe / manual /
//     invalid / legal), per scope (globale vs per-azienda), per search email.
//     Ricerca e filtri sono SERVER-SIDE: prima lavoravano sulle ultime 1000
//     righe e una ricerca poteva rispondere "nessuna soppressione" per un
//     indirizzo in realtà soppresso (diagnosi sbagliate). I KPI usano
//     head-count exact, mai fetch-e-conta.
//   - Delete puntuale (solo super_admin) — per "riabilitare" un indirizzo
//     sbloccato dall'utente.
//
// Fonte dati: public.email_suppressions (dopo migrazione 20260422000003).
// RLS: policy email_suppressions_write permette delete a super_admin.
//
// NOTA: types.ts non rigenerato post-migrazione, quindi tipizziamo
// esplicitamente tramite interface locale e usiamo .from("email_suppressions")
// con cast `as unknown as ...` per bypassare il tipo legacy.
// ============================================================================

import { useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDebounce } from "@/hooks/useDebounce";
import { escapeCsvCell } from "@/lib/csvExport";
import { toast } from "sonner";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Search,
  Trash2,
  AlertTriangle,
  Loader2,
  Ban,
  Globe,
  Building2,
  Download,
  RefreshCw,
} from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { formatError } from "@/lib/errors";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { MOTIVO_ETICHETTA, avvisoRimozione } from "@/components/admin/outreach/blocklistOutreach";

// ── Tipi locali (types.ts legacy, non rigenerato) ───────────────────────────
type SuppressionReason =
  | "hard_bounce"
  | "spam_complaint"
  | "unsubscribe"
  | "manual"
  | "invalid"
  | "legal";

interface SuppressionRow {
  id: string;
  email: string;
  reason: SuppressionReason;
  suppressed_at: string;
  company_id: string | null;
  source_provider: string | null;
  source_event_id: string | null;
  notes: string | null;
  companies?: { name: string | null } | null;
}

const REASON_LABEL: Record<SuppressionReason, string> = MOTIVO_ETICHETTA;

const REASON_VARIANT: Record<SuppressionReason, "default" | "destructive" | "secondary" | "outline"> = {
  hard_bounce:     "destructive",
  spam_complaint:  "destructive",
  unsubscribe:     "secondary",
  manual:          "outline",
  invalid:         "outline",
  legal:           "destructive",
};

type ReasonFilter = "all" | SuppressionReason;
/** «outreach» = le righe che il motore dell'outreach legge: quelle della piattaforma e quelle globali. */
type ScopeFilter = "all" | "global" | "company" | "outreach";

const PAGE_SIZE = 25;
const EXPORT_CAP = 10000;

const SELECT_COLUMNS = `
  id, email, reason, suppressed_at, company_id,
  source_provider, source_event_id, notes,
  companies:company_id ( name )
` as "*";

/** Escape dei metacaratteri pattern di ilike (%, _) nel termine di ricerca. */
function escapeIlike(term: string): string {
  return term.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Applica i filtri correnti a una query PostgREST (server-side). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters<T extends { ilike: any; eq: any; is: any; not: any; or: any }>(
  q: T,
  search: string,
  reason: ReasonFilter,
  scope: ScopeFilter,
  aziendaOutreach?: string,
): T {
  let out = q;
  if (search) out = out.ilike("email", `%${escapeIlike(search)}%`);
  if (reason !== "all") out = out.eq("reason", reason);
  if (scope === "global") out = out.is("company_id", null);
  if (scope === "company") out = out.not("company_id", "is", null);
  if (scope === "outreach" && aziendaOutreach) out = out.or(`company_id.eq.${aziendaOutreach},company_id.is.null`);
  return out;
}

/**
 * `aziendaOutreach`: nella scheda dell'outreach si parte dalle righe che il motore
 * dell'outreach legge davvero (quelle dell'azienda di piattaforma), con un filtro
 * apposta; nelle impostazioni email resta la vista di tutta la piattaforma.
 */
export function EmailSuppressionsTable({ aziendaOutreach }: { aziendaOutreach?: string } = {}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState<ReasonFilter>("all");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>(aziendaOutreach ? "outreach" : "all");
  const [page, setPage] = useState(0);
  const debouncedSearch = useDebounce(search.trim(), 350);

  // KPI globali (non filtrati): head-count exact paralleli.
  // Seguono l'ambito scelto (non ricerca e motivo): «quanti rimbalzi ha l'outreach».
  const kpiQuery = useQuery({
    queryKey: ["admin-email-suppressions-kpi", scopeFilter, aziendaOutreach ?? null],
    staleTime: 60_000,
    queryFn: async () => {
      const head = (reason?: SuppressionReason) => {
        let q = applyFilters(
          supabase.from("email_suppressions").select("id", { count: "exact", head: true }),
          "", "all", scopeFilter, aziendaOutreach,
        );
        if (reason) q = q.eq("reason", reason);
        return q;
      };
      const [totalRes, bounceRes, spamRes, unsubRes] = await Promise.all([
        head(),
        head("hard_bounce"),
        head("spam_complaint"),
        head("unsubscribe"),
      ]);
      const firstErr = totalRes.error ?? bounceRes.error ?? spamRes.error ?? unsubRes.error;
      if (firstErr) throw firstErr;
      return {
        total: totalRes.count ?? 0,
        hardBounce: bounceRes.count ?? 0,
        spam: spamRes.count ?? 0,
        unsubscribe: unsubRes.count ?? 0,
      };
    },
  });

  // Lista paginata con filtri server-side + count exact filtrato (stessa query).
  const query = useQuery({
    queryKey: ["admin-email-suppressions", debouncedSearch, reasonFilter, scopeFilter, aziendaOutreach ?? null, page],
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: async () => {
      const base = supabase
        .from("email_suppressions")
        .select(SELECT_COLUMNS, { count: "exact" });
      const { data, error, count } = await applyFilters(base, debouncedSearch, reasonFilter, scopeFilter, aziendaOutreach)
        .order("suppressed_at", { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

      if (error) throw error;
      return {
        rows: ((data ?? []) as unknown) as SuppressionRow[],
        filteredCount: count ?? 0,
      };
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async ({ id }: { id: string; ultimaDellaPagina: boolean }) => {
      const { data, error } = await supabase
        .from("email_suppressions")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      // Zero righe = la regola l'ha rifiutata o era già stata tolta: non è un «fatto».
      if (!data || data.length === 0) throw new Error("la voce non c'è più o non hai i permessi per toglierla");
    },
    onSuccess: (_d, v) => {
      toast.success("Tolto dalla blocklist: l'indirizzo riceverà di nuovo email.");
      // Tolta l'ultima voce della pagina: si torna a quella prima, invece di una pagina vuota.
      if (v.ultimaDellaPagina) setPage((p) => Math.max(0, p - 1));
      queryClient.invalidateQueries({ queryKey: ["admin-email-suppressions"] });
      queryClient.invalidateQueries({ queryKey: ["admin-email-suppressions-kpi"] });
      queryClient.invalidateQueries({ queryKey: ["outreach-count", "suppressed"] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Errore imprevisto";
      toast.error(`Impossibile rimuovere: ${msg}`);
    },
  });

  const pageRows = query.data?.rows ?? [];
  const filteredCount = query.data?.filteredCount ?? 0;

  // Paginazione server-side sul count exact filtrato.
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);

  const [exporting, setExporting] = useState(false);
  // CSV: la pagina corrente ha solo 25 righe \u2014 l'export rif\u00E0 la query filtrata
  // per intero (cap 10.000) al momento del click.
  const handleExportCsv = async () => {
    if (filteredCount === 0 || exporting) return;
    setExporting(true);
    try {
      const base = supabase.from("email_suppressions").select(SELECT_COLUMNS);
      const { data, error } = await applyFilters(base, debouncedSearch, reasonFilter, scopeFilter, aziendaOutreach)
        .order("suppressed_at", { ascending: false })
        .limit(EXPORT_CAP);
      if (error) throw error;
      const allRows = ((data ?? []) as unknown) as SuppressionRow[];

      const headers = ["Email", "Motivo", "Ambito", "Provider", "Data", "Note"];
      const escape = (v: string | null | undefined) => escapeCsvCell(v, ",");
      const rows = allRows.map((r) =>
        [
          escape(r.email),
          escape(REASON_LABEL[r.reason]),
          escape(r.company_id === null ? "globale" : r.company_id === aziendaOutreach ? "outreach" : (r.companies?.name ?? "per-azienda")),
          escape(r.source_provider),
          escape(format(new Date(r.suppressed_at), "yyyy-MM-dd HH:mm")),
          escape(r.notes),
        ].join(","),
      );
      const csv = [headers.join(","), ...rows].join("\r\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `blocklist-${scopeFilter === "outreach" ? "outreach-" : ""}${format(new Date(), "yyyy-MM-dd")}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(
        allRows.length >= EXPORT_CAP
          ? `Esportate le prime ${EXPORT_CAP.toLocaleString("it-IT")} soppressioni (cap export)`
          : `Esportate ${allRows.length.toLocaleString("it-IT")} soppressioni`,
      );
    } catch (e) {
      toast.error(`Export non riuscito: ${messaggioErrore(e)}`);
    } finally {
      setExporting(false);
    }
  };

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (query.error) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription className="flex items-center justify-between gap-3 flex-wrap">
          <span>Errore caricamento soppressioni: {formatError(query.error)}</span>
          <Button size="sm" variant="outline" onClick={() => query.refetch()} className="h-7 gap-1 text-xs">
            <RefreshCw className="h-3 w-3" /> Riprova
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const totalSuppressed = kpiQuery.data?.total ?? 0;
  const hardBounce = kpiQuery.data?.hardBounce ?? 0;
  const spam = kpiQuery.data?.spam ?? 0;
  const unsubscribe = kpiQuery.data?.unsubscribe ?? 0;

  return (
    <div className="space-y-4">
      {/* Conteggi per motivo, in una riga: nell'ambito scelto. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 text-xs">
        <span><strong className="text-base tabular-nums">{totalSuppressed.toLocaleString("it-IT")}</strong> <span className="text-muted-foreground">bloccati</span></span>
        <span className={hardBounce > 0 ? "text-destructive" : "text-muted-foreground"}><strong className="tabular-nums">{hardBounce.toLocaleString("it-IT")}</strong> rimbalzi</span>
        <span className={spam > 0 ? "text-destructive" : "text-muted-foreground"}><strong className="tabular-nums">{spam.toLocaleString("it-IT")}</strong> segnalazioni spam</span>
        <span className="text-muted-foreground"><strong className="tabular-nums text-foreground">{unsubscribe.toLocaleString("it-IT")}</strong> disiscritti</span>
        {kpiQuery.isFetching && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-label="Aggiornamento…" />}
      </div>

    <Card>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Ban className="h-4 w-4" />
          Indirizzi bloccati
        </CardTitle>
        <CardDescription>
          {aziendaOutreach
            ? "Chi l'outreach non contatta più: rimbalzi, disiscritti, segnalazioni e blocchi a mano, dell'outreach e globali. Le disiscrizioni dalle email di un'azienda cliente valgono solo per lei."
            : "Indirizzi bloccati dall'invio: rimbalzi e segnalazioni spam sono globali, le disiscrizioni valgono per l'azienda. Togliere una voce sblocca subito il destinatario."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        {/* Toolbar filtri */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Cerca un'email o un @dominio…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
              className="h-9 pl-8"
            />
          </div>

          <Select
            value={reasonFilter}
            onValueChange={(v) => { setReasonFilter(v as ReasonFilter); setPage(0); }}
          >
            <SelectTrigger className="h-9 w-full sm:w-[180px]" aria-label="Motivo">
              <SelectValue placeholder="Motivo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti i motivi</SelectItem>
              {(Object.keys(REASON_LABEL) as SuppressionReason[]).map((r) => (
                <SelectItem key={r} value={r}>{REASON_LABEL[r]}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={scopeFilter}
            onValueChange={(v) => { setScopeFilter(v as ScopeFilter); setPage(0); }}
          >
            <SelectTrigger className="h-9 w-full sm:w-[180px]" aria-label="Ambito">
              <SelectValue placeholder="Ambito" />
            </SelectTrigger>
            <SelectContent>
              {aziendaOutreach && <SelectItem value="outreach">Outreach</SelectItem>}
              <SelectItem value="global">Globali</SelectItem>
              <SelectItem value="company">Per azienda</SelectItem>
              <SelectItem value="all">Tutti</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Counter + Export */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-muted-foreground">
            {filteredCount.toLocaleString("it-IT")} risultati
            {filteredCount !== totalSuppressed && (
              <> (di {totalSuppressed.toLocaleString("it-IT")} totali)</>
            )}
          </span>
          {query.isFetching && (
            <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-label="Aggiornamento…" />
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredCount === 0 || exporting}
            className="ml-auto hidden h-8 sm:inline-flex"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 mr-1.5" />
            )}
            Esporta CSV
          </Button>
        </div>

        {/* Table */}
        {pageRows.length === 0 ? (
          <div className="text-center py-12 text-sm text-muted-foreground">
            Nessuna soppressione trovata con i filtri correnti.
          </div>
        ) : (
          <div className="overflow-x-auto border rounded-md">
            <table className="w-full text-sm">
              <thead className="bg-muted/40">
                <tr className="text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="py-1.5 px-3">Email</th>
                  <th className="py-1.5 px-3">Motivo</th>
                  <th className="py-1.5 px-3 max-sm:hidden">Ambito</th>
                  <th className="py-1.5 px-3 max-sm:hidden">Origine</th>
                  <th className="py-1.5 px-3">Data</th>
                  <th className="py-1.5 px-3 text-right"><span className="sr-only">Azioni</span></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <SuppressionRowView
                    key={r.id}
                    row={r}
                    aziendaOutreach={aziendaOutreach}
                    onDelete={() => deleteMutation.mutate({ id: r.id, ultimaDellaPagina: pageRows.length === 1 })}
                    isDeleting={deleteMutation.isPending && deleteMutation.variables?.id === r.id}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginazione */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              Pagina {safePage + 1} di {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
              >
                Precedente
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={safePage >= totalPages - 1}
              >
                Successiva
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
    </div>
  );
}

// ── Row ───────────────────────────────────────────────────────────────────────
function SuppressionRowView({
  row,
  aziendaOutreach,
  onDelete,
  isDeleting,
}: {
  row: SuppressionRow;
  aziendaOutreach?: string;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  const dateFormatted = format(new Date(row.suppressed_at), "dd/MM/yy HH:mm", { locale: it });
  const isGlobal = row.company_id === null;
  const isOutreach = !!aziendaOutreach && row.company_id === aziendaOutreach;

  return (
    <tr className="border-t hover:bg-muted/20">
      <td className="py-1.5 px-3 font-mono text-xs max-w-[160px] sm:max-w-[300px]">
        <span className="block truncate" title={row.email}>{row.email}</span>
        {row.notes && (
          <span className="block truncate font-sans text-[11px] text-muted-foreground" title={row.notes}>{row.notes}</span>
        )}
      </td>
      <td className="py-1.5 px-3">
        <Badge variant={REASON_VARIANT[row.reason]} className="text-xs font-normal">
          {REASON_LABEL[row.reason]}
        </Badge>
      </td>
      <td className="py-1.5 px-3 max-sm:hidden">
        {isOutreach ? (
          <span className="text-xs text-foreground">Outreach</span>
        ) : isGlobal ? (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Globe className="h-3 w-3" />
            Globale
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs">
            <Building2 className="h-3 w-3 text-muted-foreground" />
            <span className="truncate max-w-[160px]">
              {row.companies?.name ?? row.company_id}
            </span>
          </div>
        )}
      </td>
      <td className="py-1.5 px-3 text-xs text-muted-foreground max-sm:hidden">
        {row.source_provider ?? "—"}
      </td>
      <td className="whitespace-nowrap py-1.5 px-3 text-xs tabular-nums">{dateFormatted}</td>
      <td className="py-1.5 px-3 text-right">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 text-destructive hover:text-destructive"
              disabled={isDeleting}
              aria-label={`Togli ${row.email} dalla blocklist`}
              title="Togli dalla blocklist"
            >
              {isDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Togliere <span className="font-mono">{row.email}</span> dalla blocklist?</AlertDialogTitle>
              <AlertDialogDescription>
                {avvisoRimozione(row.reason, isGlobal)}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annulla</AlertDialogCancel>
              <AlertDialogAction
                onClick={onDelete}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Togli dalla blocklist
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </td>
    </tr>
  );
}
