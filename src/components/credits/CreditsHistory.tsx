/**
 * CreditsHistory — i movimenti del portafoglio, tutti insieme, dal registro unico (company_credit_pool_ledger).
 *
 * 22/12/2026: prima leggeva un registro per servizio e quello dell'AI era `ai_credit_topups`, vuoto: chi spendeva
 * solo in AI non vedeva nessun movimento. Gli usi dell'AI coperti dai crediti inclusi nel piano non toccano il
 * saldo e quindi qui non ci sono: stanno in «Consumo AI per persona».
 */

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { escapeCsvCell } from "@/lib/csvExport";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { formatEur } from "@/modules/ai-agents/lib/creditCalculator";
import { format, subDays } from "date-fns";
import { Download, FilterX } from "lucide-react";
import { cn } from "@/lib/utils";
import { descrizioneMovimento, tipoMovimento, type RigaRegistro, type TipoMovimento } from "@/lib/crediti/portafoglio";
import { nomeCompito } from "@/lib/crediti/nomiCompiti";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Movimento {
  id: string;
  servizio: string;
  tipo: TipoMovimento;
  importo: number;
  saldoPrima: number;
  saldoDopo: number;
  descrizione: string;
  created_at: string;
}

type ServiceFilter = "all" | "ai" | "email" | "whatsapp";
type TypeFilter = "all" | "deduction" | "topup" | "bonus" | "refund";
type RangeFilter = "7" | "30" | "90" | "all";

const LIMITE = 500;

const SERVIZI: Record<string, string> = { ai: "AI", email: "Email", whatsapp: "WhatsApp" };

const TYPE_LABELS: Record<TipoMovimento, string> = {
  deduction: "Detrazione",
  topup:     "Ricarica",
  bonus:     "Bonus",
  refund:    "Rimborso",
  iniziale:  "Saldo iniziale",
};

const importoLeggibile = (n: number) => formatEur(n, n > 0 && n < 0.01 ? 6 : 2);

export function CreditsHistory() {
  const t = useT();
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [wallet, setWallet] = useState<ServiceFilter>("all");
  const [type, setType] = useState<TypeFilter>("all");
  const [range, setRange] = useState<RangeFilter>("30");

  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ["credits-history", companyId, wallet, range],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("company_credit_pool_ledger")
        .select("id, service, direction, amount_eur, balance_after, description, created_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(LIMITE);
      if (wallet !== "all") q = q.eq("service", wallet);
      if (range !== "all") q = q.gte("created_at", subDays(new Date(), Number(range)).toISOString());
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as RigaRegistro[];
    },
    enabled: !!companyId,
  });

  const filtered = useMemo((): Movimento[] => (rows ?? []).map((r) => {
    const tipo = tipoMovimento(r);
    const importo = Math.abs(Number(r.amount_eur) || 0);
    const saldoDopo = Number(r.balance_after) || 0;
    return {
      id: r.id,
      tipo,
      importo,
      saldoDopo,
      saldoPrima: tipo === "deduction" ? saldoDopo + importo : saldoDopo - importo,
      // Una ricarica porta la sigla «email» del prodotto Stripe, ma vale per tutti i servizi.
      servizio: tipo === "deduction" || tipo === "refund" ? SERVIZI[r.service] ?? "—" : "—",
      descrizione: descrizioneMovimento(r.description, t, (k) => nomeCompito(k, t)),
      created_at: r.created_at,
    };
  }).filter((m) => type === "all" || m.tipo === type), [rows, type, t]);

  const totals = useMemo(() => filtered.reduce(
    (acc, m) => {
      // Un rimborso annulla una spesa: contarlo fra le ricariche gonfierebbe tutti e due i numeri.
      if (m.tipo === "deduction") acc.spent += m.importo;
      else if (m.tipo === "refund") acc.spent -= m.importo;
      else acc.recharged += m.importo;
      return acc;
    },
    { spent: 0, recharged: 0 },
  ), [filtered]);
  const troncato = (rows?.length ?? 0) >= LIMITE;

  const handleExportCsv = () => {
    if (!filtered.length) return;
    const headers = ["Data", "Servizio", "Tipo", "Importo (EUR)", "Saldo Prima", "Saldo Dopo", "Descrizione"];
    const csvRows = filtered.map((m) => [
      format(new Date(m.created_at), "yyyy-MM-dd HH:mm:ss"),
      m.servizio,
      TYPE_LABELS[m.tipo],
      m.tipo === "deduction" ? -m.importo : m.importo,
      Number(m.saldoPrima.toFixed(6)),
      m.saldoDopo,
      m.descrizione,
    ]);
    const csv = [headers, ...csvRows]
      .map((row) => row.map((c) => escapeCsvCell(c, ",")).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `crediti_${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetFilters = () => {
    setWallet("all");
    setType("all");
    setRange("30");
  };

  return (
      <div className="space-y-3">
        {/* Filtri toolbar */}
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-muted-foreground">{t("Servizio")}</label>
            <Select value={wallet} onValueChange={(v) => setWallet(v as ServiceFilter)}>
              <SelectTrigger aria-label={t("Servizio")} className="h-8 w-[140px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti")}</SelectItem>
                <SelectItem value="ai">AI</SelectItem>
                <SelectItem value="email">Email</SelectItem>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-xs text-muted-foreground">{t("Tipo")}</label>
            <Select value={type} onValueChange={(v) => setType(v as TypeFilter)}>
              <SelectTrigger aria-label={t("Tipo movimento")} className="h-8 w-[140px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Tutti")}</SelectItem>
                <SelectItem value="topup">{t("Ricarica")}</SelectItem>
                <SelectItem value="deduction">{t("Detrazione")}</SelectItem>
                <SelectItem value="bonus">{t("Bonus")}</SelectItem>
                <SelectItem value="refund">{t("Rimborso")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-xs text-muted-foreground">{t("Periodo")}</label>
            <Select value={range} onValueChange={(v) => setRange(v as RangeFilter)}>
              <SelectTrigger aria-label={t("Periodo movimenti")} className="h-8 w-[120px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">{t("Ultimi 7gg")}</SelectItem>
                <SelectItem value="30">{t("Ultimi 30gg")}</SelectItem>
                <SelectItem value="90">{t("Ultimi 90gg")}</SelectItem>
                <SelectItem value="all">{t("Tutto")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {(wallet !== "all" || type !== "all" || range !== "30") && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <FilterX className="mr-1 h-3.5 w-3.5" />
              {t("Reset")}
            </Button>
          )}
          <div className="ml-auto flex items-center gap-3">
            {filtered.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("{n} movimenti · Speso {speso} · Ricaricato {ricaricato}", { n: filtered.length, speso: formatEur(totals.spent), ricaricato: formatEur(totals.recharged) })}
              </p>
            )}
            {/* Niente export su telefono. */}
            {!isMobile && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={filtered.length === 0}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                CSV
              </Button>
            )}
          </div>
        </div>

        {/* Tabella */}
        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : isError ? (
          <div role="alert" className="text-sm text-destructive">
            {t("Impossibile caricare lo storico dei movimenti.")}
            <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">
            {t("Nessun movimento registrato per i filtri selezionati.")}
          </p>
        ) : (
          <div className="max-h-[500px] overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 bg-background">
                <TableRow>
                  <TableHead>{t("Data")}</TableHead>
                  <TableHead>{t("Servizio")}</TableHead>
                  <TableHead>{t("Tipo")}</TableHead>
                  <TableHead className="text-right">{t("Importo")}</TableHead>
                  <TableHead className="text-right">{t("Saldo Dopo")}</TableHead>
                  <TableHead>{t("Descrizione")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      {format(new Date(m.created_at), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}
                    </TableCell>
                    <TableCell className="text-xs">{m.servizio}</TableCell>
                    <TableCell>
                      <Badge variant={m.tipo === "deduction" ? "outline" : "secondary"} className="whitespace-nowrap text-[10px]">{t(TYPE_LABELS[m.tipo])}</Badge>
                    </TableCell>
                    <TableCell className={cn("whitespace-nowrap text-right text-sm font-medium tabular-nums", m.tipo !== "deduction" && "text-emerald-700 dark:text-emerald-400")}>
                      {m.tipo === "deduction" ? "-" : "+"}{importoLeggibile(m.importo)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">{formatEur(m.saldoDopo)}</TableCell>
                    <TableCell className="max-w-[320px] truncate text-xs" title={m.descrizione}>{m.descrizione}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {troncato && <p className="text-xs text-muted-foreground">{t("Si vedono gli ultimi {n} movimenti: restringi il periodo o il servizio per vedere gli altri.", { n: String(LIMITE) })}</p>}
        <p className="text-xs text-muted-foreground">{t("L'AI coperta dai crediti inclusi nel piano non tocca il saldo: la trovi in «Consumo AI per persona».")}</p>
      </div>
  );
}
