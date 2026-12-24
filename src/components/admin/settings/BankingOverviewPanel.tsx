import { useMemo, useState } from "react";
import { AlertTriangle, Download, Landmark } from "lucide-react";
import { formatDistanceToNow, format, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useBankingOverview, useBankingOverviewStats, type BankingOverviewRow } from "@/hooks/useBankingOverview";
import { escapeCsvCell } from "@/lib/csvExport";
import { colonnaTesto } from "./colonnaTesto";
import { LetturaFallita } from "./LetturaFallita";
import { StatoTesto } from "./StatoTesto";

type StatusFilter = "all" | BankingOverviewRow["connection_status"];

const STATI: Record<BankingOverviewRow["connection_status"], string> = {
  connected: "Connessa",
  expired: "Scaduta",
  error: "Errore",
  not_connected: "Non connessa",
};

function StatoConnessione({ row }: { row: BankingOverviewRow }) {
  if (row.connection_status === "connected" && row.expires_at && differenceInDays(new Date(row.expires_at), new Date()) < 7) {
    return <StatoTesto tono="attenzione">In scadenza</StatoTesto>;
  }
  const guasta = row.connection_status === "error" || row.connection_status === "expired";
  return <StatoTesto tono={guasta ? "errore" : undefined}>{STATI[row.connection_status]}</StatoTesto>;
}

const daQuanto = (data: string | null) => data ? formatDistanceToNow(new Date(data), { addSuffix: true, locale: it }) : "—";

/** Escapa un valore per un campo CSV (standard RFC 4180). */
function csvEscape(v: string | number | null | undefined): string {
  return escapeCsvCell(v, ",");
}

export function BankingOverviewPanel() {
  const { data = [], isLoading, isError, refetch, isRefetching } = useBankingOverview();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [bankFilter, setBankFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const stats = useBankingOverviewStats(data);
  const expiredCount = stats.expired + stats.error;

  // Lista uniche banche per il filtro
  const bankOptions = useMemo(() => {
    const banks = new Set<string>();
    for (const r of data) {
      if (r.bank_name) banks.add(r.bank_name);
    }
    return Array.from(banks).sort((a, b) => a.localeCompare(b, "it"));
  }, [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = data;
    if (statusFilter !== "all") {
      rows = rows.filter((r) => r.connection_status === statusFilter);
    }
    if (bankFilter !== "all") {
      rows = rows.filter((r) => r.bank_name === bankFilter);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.company_name.toLowerCase().includes(q) ||
          (r.bank_name ?? "").toLowerCase().includes(q),
      );
    }
    return rows;
  }, [data, statusFilter, bankFilter, search]);

  // Sort: prima gli errori, poi scaduti, poi connessi, poi non connessi
  const sorted = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        const priority = { error: 0, expired: 1, connected: 2, not_connected: 3 };
        const ap = priority[a.connection_status] ?? 9;
        const bp = priority[b.connection_status] ?? 9;
        if (ap !== bp) return ap - bp;
        return a.company_name.localeCompare(b.company_name, "it");
      }),
    [filtered],
  );

  const handleExport = () => {
    if (sorted.length === 0) return;
    const headers = [
      "Azienda",
      "Banca",
      "Stato",
      "Connessa il",
      "Scade il",
      "Ultimo sync",
      "Conti",
      "Errore",
    ];
    const rows = sorted.map((r) => [
      csvEscape(r.company_name),
      csvEscape(r.bank_name ?? ""),
      csvEscape(STATI[r.connection_status]),
      csvEscape(
        r.connected_at ? format(new Date(r.connected_at), "yyyy-MM-dd HH:mm") : "",
      ),
      csvEscape(r.expires_at ? format(new Date(r.expires_at), "yyyy-MM-dd") : ""),
      csvEscape(r.last_sync ? format(new Date(r.last_sync), "yyyy-MM-dd HH:mm") : ""),
      csvEscape(r.accounts_count),
      csvEscape(r.error_message ?? ""),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `banking-overview-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const azzera = () => {
    setSearch("");
    setStatusFilter("all");
    setBankFilter("all");
  };

  return (
    <div className="space-y-3">
      <ComandiPagina azioni={<>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={handleExport} disabled={sorted.length === 0} aria-label="Esporta CSV" title="Esporta CSV">
          <Download aria-hidden="true" /><span className="max-sm:hidden">Esporta CSV</span>
        </Button>
        <BottoneAggiorna onClick={() => void refetch()} disabled={isLoading} inCorso={isRefetching} />
      </>} />

      {expiredCount > 0 && (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">
            <strong>{expiredCount} aziende</strong> hanno la connessione bancaria{" "}
            {stats.expired > 0 ? "scaduta" : ""}
            {stats.error > 0 && stats.expired > 0 ? " o" : ""}
            {stats.error > 0 ? " in errore" : ""}.
          </AlertDescription>
        </Alert>
      )}

      {!isError && (
        <NumeriPagina titolo="Connessioni bancarie" icona={Landmark} inAttesa={isLoading} numeri={[
          { nome: "Connesse", valore: stats.connected },
          { nome: "Non connesse", valore: stats.not_connected },
          { nome: "Scadute", valore: stats.expired, tono: stats.expired > 0 ? "critico" : undefined },
          { nome: "Errore", valore: stats.error, tono: stats.error > 0 ? "critico" : undefined },
        ]} />
      )}

      <BarraElenco label="Cerca e filtra le aziende" classeFiltri={bankOptions.length > 1 ? FILTRI_A_CAPO : undefined}
        destra={<span className="text-xs tabular-nums text-muted-foreground">{sorted.length} di {data.length} aziende</span>}>
        <CampoRicerca etichetta="Cerca azienda o banca..." valore={search} onCambia={setSearch} rigaIntera={bankOptions.length > 1} />
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
          <SelectTrigger aria-label="Stato" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati ({data.length})</SelectItem>
            <SelectItem value="connected">Connesse ({stats.connected})</SelectItem>
            <SelectItem value="expired">Scadute ({stats.expired})</SelectItem>
            <SelectItem value="error">Errore ({stats.error})</SelectItem>
            <SelectItem value="not_connected">Non connesse ({stats.not_connected})</SelectItem>
          </SelectContent>
        </Select>
        {bankOptions.length > 1 && (
          <Select value={bankFilter} onValueChange={setBankFilter}>
            <SelectTrigger aria-label="Banca" className={TENDINA_STATO_BARRA}><SelectValue placeholder="Tutte le banche" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutte le banche</SelectItem>
              {bankOptions.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : isError ? (
            <LetturaFallita testo="Non riesco a leggere le connessioni bancarie." onRiprova={() => void refetch()} />
          ) : sorted.length === 0 ? (
            <StatoVuoto icona={Landmark} titolo="Nessun risultato"
              azione={(search || statusFilter !== "all" || bankFilter !== "all") && (
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={azzera}>Reset filtri</Button>
              )} />
          ) : (
            <ElencoTabella<(typeof sorted)[number]> nome="Stato delle connessioni bancarie" righe={sorted} chiave={(r) => r.company_id} colonne={[
              { titolo: "Azienda", cella: (r) => r.company_name, classe: "max-w-72 truncate", suggerimento: (r) => r.company_name },
              { titolo: "Banca", cella: (r) => r.bank_name ?? "—", classe: "max-w-48 truncate text-muted-foreground", suggerimento: (r) => r.bank_name },
              { titolo: "Stato", cella: (r) => <StatoConnessione row={r} />, telefono: "destra" },
              sorted.some((r) => r.connection_status === "error" && r.error_message) && colonnaTesto("Errore", (r) => r.connection_status === "error" ? r.error_message : null),
              { titolo: "Connessa il", cella: (r) => daQuanto(r.connected_at), classe: "text-muted-foreground" },
              { titolo: "Scade il", cella: (r) => r.expires_at ? format(new Date(r.expires_at), "dd/MM/yyyy", { locale: it }) : "—", classe: "tabular-nums text-muted-foreground" },
              { titolo: "Ultimo sync", cella: (r) => daQuanto(r.last_sync), classe: "text-muted-foreground" },
              { titolo: "Conti", cella: (r) => r.accounts_count > 0 ? r.accounts_count : "—", numero: true },
            ]} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
