import { useMemo, useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Search, X, Download } from "lucide-react";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuditLog, type AuditLogEntry } from "@/hooks/superadmin/useAuditLog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { nomeCampo } from "./etichette";

interface AuditLogTabProps {
  companyId: string;
}

/**
 * Formatta un valore unknown come stringa leggibile.
 * FIX BUG: prima `String({foo:"bar"})` → "[object Object]" poco utile.
 * Ora gestisce object/array via JSON.stringify con maxLength.
 */
function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "Sì" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "object") {
    try {
      const json = JSON.stringify(value);
      if (json.length > 80) return json.slice(0, 80) + "…";
      return json;
    } catch {
      return "[oggetto]";
    }
  }
  return String(value);
}

const vuoto = (v: unknown) => v === null || v === undefined;
const operazione = (e: AuditLogEntry) => (vuoto(e.old_value) ? "Creato" : vuoto(e.new_value) ? "Rimosso" : "Modificato");
const quando = (e: AuditLogEntry) => format(new Date(e.created_at), "d MMM yyyy HH:mm", { locale: it });
const operatore = (e: AuditLogEntry) => e.profile_name ?? "Operatore sconosciuto";

const PAGE_SIZE = 20;

/** Tab con la timeline verticale delle modifiche ai flag di un'azienda */
export function AuditLogTab({ companyId }: AuditLogTabProps) {
  // Aumentato limite di fetch da 50 a 500 per supportare paginazione client-side
  // ragionevole. Per audit di anni serve paginazione server-side dedicata
  // (out of scope qui, 500 entry copre 99% dei casi azienda standard).
  const { data: entries = [], isLoading, error } = useAuditLog(companyId, 500);

  const [search, setSearch] = useState("");
  const [fieldFilter, setFieldFilter] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Lista campi unici per il filtro (estratti dal data set)
  const fields = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(e.field_name));
    return Array.from(set).sort();
  }, [entries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (fieldFilter !== "all" && e.field_name !== fieldFilter) return false;
      if (q) {
        const hay = [
          e.field_name,
          nomeCampo(e.field_name),
          formatValue(e.old_value),
          formatValue(e.new_value),
          e.reason ?? "",
          e.profile_name ?? "",
          e.ip_address ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, search, fieldFilter]);

  const visible = filtered.slice(0, visibleCount);
  const hasActiveFilters = !!search || fieldFilter !== "all";

  // CSV export delle entries filtrate
  const handleExportCsv = () => {
    if (filtered.length === 0) return;
    const escape = (v: string | number | null | undefined) => escapeCsvCell(v, ",");
    const headers = [
      "Data", "Campo", "Operatore", "Vecchio valore", "Nuovo valore",
      "Motivo", "IP",
    ];
    const rows = filtered.map((e) =>
      [
        escape(format(new Date(e.created_at), "yyyy-MM-dd HH:mm:ss")),
        escape(nomeCampo(e.field_name)),
        escape(e.profile_name ?? ""),
        escape(formatValue(e.old_value)),
        escape(formatValue(e.new_value)),
        escape(e.reason ?? ""),
        escape(e.ip_address ?? ""),
      ].join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-log-${companyId.slice(0, 8)}-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Esportate ${filtered.length} righe`);
  };

  return (
    <div className="space-y-3">
      {entries.length > 5 && (
        <BarraElenco label="Filtri modifiche">
          <div className={RICERCA_ELENCO}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Cerca nelle modifiche" placeholder="Cerca campo, valore, operatore..." value={search} onChange={(e) => { setSearch(e.target.value); setVisibleCount(PAGE_SIZE); }} className="h-8 pl-8 text-xs" />
          </div>
          {fields.length > 1 && (
            <Select value={fieldFilter} onValueChange={(v) => { setFieldFilter(v); setVisibleCount(PAGE_SIZE); }}>
              <SelectTrigger aria-label="Campo modificato" className="h-8 w-44 shrink-0 text-xs max-sm:w-36"><SelectValue placeholder="Campo" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i campi</SelectItem>
                {fields.map((f) => <SelectItem key={f} value={f}>{nomeCampo(f)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setSearch(""); setFieldFilter("all"); setVisibleCount(PAGE_SIZE); }}><X className="mr-1 h-3 w-3" />Azzera</Button>
          )}
          <span className="text-xs text-muted-foreground">{hasActiveFilters ? `${filtered.length} di ${entries.length}` : `${entries.length} eventi`}</span>
        </BarraElenco>
      )}
      <Riquadro titolo="Modifiche alla configurazione" nota={entries.length > 0 && `${entries.length}${entries.length >= 500 ? "+" : ""}`} destra={filtered.length > 0 && (
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={handleExportCsv}><Download />Esporta CSV</Button>
      )}>
        {isLoading ? <SchedaInAttesa /> : error ? (
          <AvvisoScheda tono="errore" className="m-3">Errore nel caricamento: {(error as Error).message}</AvvisoScheda>
        ) : entries.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            Nessuna modifica alla configurazione registrata. Gli accessi amministrativi e gli eventi operativi sono in «Tutti gli eventi».
          </p>
        ) : filtered.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nessuna modifica corrisponde ai filtri correnti</p>
        ) : (
          <TabellaScheda
            nome="Modifiche alla configurazione"
            righe={visible}
            chiave={(e) => e.id}
            colonne={[
              { nome: "Data", cella: quando, classe: "text-muted-foreground tabular-nums" },
              { nome: "Campo", cella: (e) => nomeCampo(e.field_name), classe: "font-medium" },
              { nome: "Operazione", cella: operazione, soloComputer: true },
              { nome: "Da", cella: (e) => formatValue(e.old_value), title: (e) => formatValue(e.old_value), classe: "max-w-[7rem] truncate text-muted-foreground xl:max-w-[16rem]" },
              { nome: "A", cella: (e) => formatValue(e.new_value), title: (e) => formatValue(e.new_value), classe: "max-w-[7rem] truncate xl:max-w-[16rem]" },
              { nome: "Motivo", cella: (e) => e.reason ?? "—", title: (e) => e.reason ?? undefined, classe: "max-w-[7rem] truncate xl:max-w-[16rem]" },
              { nome: "Operatore", cella: operatore, title: operatore, classe: "max-w-[8rem] truncate xl:max-w-none" },
              { nome: "IP", cella: (e) => e.ip_address ?? "—", soloComputer: true, classe: "text-muted-foreground tabular-nums" },
            ]}
            telefono={(e) => (
              <>
                <p className="font-medium">{nomeCampo(e.field_name)} · {operazione(e)}</p>
                <p className="break-all text-xs">{!vuoto(e.old_value) && <span className="text-muted-foreground">{formatValue(e.old_value)} → </span>}{formatValue(e.new_value)}</p>
                {e.reason && <p className="text-xs text-muted-foreground">Motivo: {e.reason}</p>}
                <p className="text-xs text-muted-foreground">{quando(e)} · {operatore(e)}{e.ip_address && ` · IP ${e.ip_address}`}</p>
              </>
            )}
          />
        )}
        {visible.length < filtered.length && (
          <div className="border-t p-2 text-center">
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>Mostra altri ({filtered.length - visible.length} rimanenti)</Button>
          </div>
        )}
        {entries.length >= 500 && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            Visualizzati gli ultimi 500 eventi. Per audit completo serve paginazione server-side dedicata (richiesta SuperAdmin team).
          </p>
        )}
      </Riquadro>
    </div>
  );
}
