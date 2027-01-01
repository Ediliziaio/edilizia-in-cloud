/**
 * Sheet drill-down per i singoli pezzi serializzati (stock_units).
 *
 * Apertura tipica: button "Vedi seriali" su /azienda/magazzino.
 * Permette di:
 *  - cercare per serial_number
 *  - filtrare per status (available/reserved/shipped/installed/...)
 *  - filtrare per lotto
 *  - filtrare per articolo specifico (passato via prop)
 *
 * Layout snello: tabella scorribile con colonne essenziali + badge status.
 */
import { useDebounce } from "@/hooks/useDebounce";
import { useState, useMemo } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, Search, Package, Filter, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useStockUnitsList,
  useStockUnitsMutations,
  type StockUnitStatus,
  type StockUnitsListRow,
} from "@/hooks/warehouse/useStockUnits";
import { WarrantyExportDialog, type WarrantyExportItem } from "@/components/warehouse/WarrantyExportDialog";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface StockUnitsDrilldownSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Se passato, il drill-down è ristretto a quell'articolo. */
  stockItemId?: string;
  /** Se passato, all'apertura il filtro lotto è pre-impostato su questo lotto. */
  lottoId?: string;
  /** Lista lotti per popolare il dropdown filtro. */
  lotti?: Array<{ id: string; codice_lotto: string }>;
  /** Titolo override (es. nome articolo quando si arriva da una riga). */
  title?: string;
}

const STATUS_LABELS: Record<StockUnitStatus | "all", string> = {
  all: "Tutti gli stati",
  available: "Disponibile",
  reserved: "Riservato",
  shipped: "Spedito",
  installed: "Installato",
  returned: "Reso",
  defective: "Difettoso",
  scrapped: "Smaltito",
  inventory_missing: "Non trovata all’inventario",
};

const STATUS_BADGE: Record<StockUnitStatus, string> = {
  available: "bg-emerald-50 text-emerald-700 border-emerald-200",
  reserved: "bg-orange-50 text-orange-800 border-orange-200",
  shipped: "bg-blue-50 text-blue-700 border-blue-200",
  installed: "bg-slate-100 text-slate-700 border-slate-200",
  returned: "bg-slate-50 text-slate-700 border-slate-200",
  defective: "bg-rose-50 text-rose-700 border-rose-200",
  scrapped: "bg-zinc-50 text-zinc-700 border-zinc-200",
  inventory_missing: "bg-orange-50 text-orange-800 border-orange-200",
};

export function StockUnitsDrilldownSheet(props: StockUnitsDrilldownSheetProps) {
  return props.open ? <StockUnitsDrilldownSheetSession key={`${props.stockItemId ?? "all"}:${props.lottoId ?? "all"}`} {...props} /> : null;
}
function StockUnitsDrilldownSheetSession({
  open,
  onOpenChange,
  stockItemId,
  lottoId,
  lotti = [],
  title,
}: StockUnitsDrilldownSheetProps) {
  const t = useT();
  const [search, setSearch] = useState("");
  const cercata = useDebounce(search.trim());
  const [statusFilter, setStatusFilter] = useState<StockUnitStatus | "all">("all");
  const [lottoFilter, setLottoFilter] = useState<string>(lottoId ?? "all");
  const [exportOpen, setExportOpen] = useState(false);
  const permessi = usePermissions();
  const puoScrivere = permessi.canEditWarehouse && !permessi.solaLettura;
  const { fuoriUso } = useStockUnitsMutations();
  const [daSegnare, setDaSegnare] = useState<{ u: StockUnitsListRow; stato: "defective" | "scrapped" } | null>(null);

  const filters = useMemo(
    () => ({
      stockItemId,
      lottoId: lottoFilter !== "all" ? lottoFilter : undefined,
      status: statusFilter,
      search: cercata,
      limit: 500,
      // Fetch SOLO quando il Sheet è aperto. Senza, la query partiva al mount
      // di /azienda/magazzino anche con Sheet chiuso → 500 row scaricati per nulla.
      enabled: open,
    }),
    [stockItemId, lottoFilter, statusFilter, cercata, open],
  );

  const { data: units = [], isLoading, isError, refetch } = useStockUnitsList(filters);

  // Aggregato status per badge counter veloce.
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of units) {
      counts[u.status] = (counts[u.status] ?? 0) + 1;
    }
    return counts;
  }, [units]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-3xl w-full overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Package className="h-5 w-5 text-orange-600" />
            {title ?? t("Tutti i seriali")}
          </SheetTitle>
          <SheetDescription>
            {units.length === 1 ? t("{n} seriale trovato", { n: 1 }) : t("{n} seriali trovati", { n: units.length })}
            {Object.keys(statusCounts).length > 0 && (
              <span className="flex flex-wrap gap-1 mt-2">
                {(Object.keys(statusCounts) as StockUnitStatus[]).map((s) => (
                  <Badge
                    key={s}
                    variant="outline"
                    className={STATUS_BADGE[s] ?? ""}
                  >
                    {t(STATUS_LABELS[s])}: {statusCounts[s]}
                  </Badge>
                ))}
              </span>
            )}
          </SheetDescription>
        </SheetHeader>

        {/* Action bar: export garanzie quando ci sono risultati */}
        {units.length > 0 && (
          <div className="flex justify-end mt-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExportOpen(true)}
              title={t("Esporta lista per registrazione garanzia fornitore")}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("Esporta per garanzia ({n})", { n: units.length })}
            </Button>
          </div>
        )}

        {/* Filtri */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          <div className="space-y-1 sm:col-span-1">
            <Label className="text-xs uppercase">{t("Cerca seriale")}</Label>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground/60" />
              <Input
                placeholder="V02H10007653…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-7 font-mono text-xs"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs uppercase">{t("Stato")}</Label>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StockUnitStatus | "all")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_LABELS) as Array<StockUnitStatus | "all">).map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(STATUS_LABELS[s])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {lotti.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs uppercase">{t("Lotto")}</Label>
              <Select value={lottoFilter} onValueChange={setLottoFilter}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("Tutti i lotti")}</SelectItem>
                  {lotti.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.codice_lotto}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* Tabella seriali */}
        <div className="mt-4 border rounded-md overflow-hidden">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              {t("Caricamento seriali...")}
            </div>
          ) : isError ? (
            <div role="alert" className="p-4 text-sm text-destructive">{t("Impossibile verificare le matricole.")} <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova matricole")}</Button></div>
          ) : units.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              <Filter className="h-8 w-8 mx-auto mb-2 opacity-30" />
              {t("Nessun seriale corrisponde ai filtri.")}
            </div>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">{t("Seriale")}</th>
                  <th className="px-3 py-2 font-medium">{t("Articolo")}</th>
                  <th className="px-3 py-2 font-medium">{t("Lotto")}</th>
                  <th className="px-3 py-2 font-medium">{t("Stato")}</th>
                  <th className="px-3 py-2 font-medium">{t("Garanzia")}</th>
                  {puoScrivere && <th className="px-3 py-2" aria-label={t("Azioni")}></th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {units.map((u) => (
                  <UnitRow key={u.id} u={u} puoScrivere={puoScrivere} inCorso={fuoriUso.isPending}
                    onSegna={(stato) => setDaSegnare({ u, stato })} />
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </SheetContent>

      <AlertDialog open={!!daSegnare} onOpenChange={(aperto) => { if (!aperto) setDaSegnare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {daSegnare?.stato === "scrapped" ? t("Segnare la matricola {m} come smaltita?", { m: daSegnare.u.serial_number }) : t("Segnare la matricola {m} come difettosa?", { m: daSegnare?.u.serial_number ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {daSegnare?.u.status === "defective" ? t("Il pezzo è già fuori dalla giacenza: cambia solo lo stato.") : t("Il pezzo esce dalla giacenza e non si può più prelevare.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daSegnare) fuoriUso.mutate({ id: daSegnare.u.id, stato: daSegnare.stato }); setDaSegnare(null); }}>
              {t("Conferma")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <WarrantyExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        items={units.map<WarrantyExportItem>((u) => ({
          serial_number: u.serial_number,
          articolo: u.stock_item?.name ?? null,
          internal_code: u.stock_item?.internal_code ?? null,
          lotto_codice: u.lotto?.codice_lotto ?? null,
          purchase_date: (u as unknown as { purchase_date?: string | null }).purchase_date ?? null,
          warranty_months: (u as unknown as { warranty_months?: number | null }).warranty_months ?? null,
        }))}
      />
    </Sheet>
  );
}

function UnitRow({ u, puoScrivere, inCorso, onSegna }: { u: StockUnitsListRow; puoScrivere: boolean; inCorso: boolean; onSegna: (stato: "defective" | "scrapped") => void }) {
  const t = useT();
  const warrantyExpires = (u as unknown as { warranty_expires_at?: string | null }).warranty_expires_at;
  return (
    <tr className="hover:bg-muted/30">
      <td className="px-3 py-2 font-mono">{u.serial_number}</td>
      <td className="px-3 py-2 truncate max-w-[200px]">
        <div className="font-medium">{u.stock_item?.name ?? "—"}</div>
        {u.stock_item?.internal_code && (
          <div className="text-muted-foreground text-[10px] font-mono">
            {u.stock_item.internal_code}
          </div>
        )}
      </td>
      <td className="px-3 py-2">
        {u.lotto?.codice_lotto ? (
          <Badge variant="outline" className="text-[10px] font-mono">
            {u.lotto.codice_lotto}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-2">
        <Badge variant="outline" className={STATUS_BADGE[u.status] ?? ""}>
          {t(STATUS_LABELS[u.status])}
        </Badge>
      </td>
      <td className="px-3 py-2 text-muted-foreground">
        {warrantyExpires ? new Date(warrantyExpires).toLocaleDateString(intlCampo()) : "—"}
      </td>
      {puoScrivere && <td className="whitespace-nowrap px-2 py-1 text-right">
        {u.status === "available" && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={inCorso}
          aria-label={t("Segna difettoso {m}", { m: u.serial_number })} onClick={() => onSegna("defective")}>{t("Difettoso")}</Button>}
        {(u.status === "available" || u.status === "defective") && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={inCorso}
          aria-label={t("Segna smaltito {m}", { m: u.serial_number })} onClick={() => onSegna("scrapped")}>{t("Smaltito")}</Button>}
      </td>}
    </tr>
  );
}
