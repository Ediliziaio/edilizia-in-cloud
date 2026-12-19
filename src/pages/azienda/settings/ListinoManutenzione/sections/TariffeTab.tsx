/**
 * ListinoManutenzione — scheda «Prezzi di manutenzione» (prima «Tariffe»)
 * Estratto da ListinoManutenzione.tsx (MP-IMP-001 Fase 5).
 * Redesign allineato a "Manodopera e servizi": tabella table-fixed compatta,
 * prezzi a destra in tabular-nums (prima erano allineati a sinistra), tutta
 * la riga apre Modifica, azioni nel menu ⋮, CTA arancione.
 * Chi può solo consultare non vede «Nuovo prezzo», il menu ⋮ né la riga che apre la modifica.
 */
import { useMemo, useState } from "react";
import { Plus, Pencil, Trash2, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/lib/formatters";
import { ListinoFilterBar, type FilterChip } from "./ListinoFilterBar";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "../types";
import { UNITA_LABEL, categoriaBadge } from "../constants";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useTableSort } from "@/hooks/useTableSort";
import { formatDate } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type StatoFilter = "all" | "attivi" | "disattivi";

interface Props {
  listino: ListinoPrezzo[];
  loadingListino: boolean;
  tipiImpianto: TipoImpianto[];
  tipiIntervento: TipoIntervento[];
  /** Chi può cambiare i prezzi: l'amministratore e chi ha «Listino & Prezzi» in modifica. */
  puoModificare: boolean;
  /** «Importa un catalogo pronto» è a disposizione (serve l'amministratore): lo dicono i messaggi di elenco vuoto. */
  puoImportare: boolean;
  onAdd: () => void;
  onEdit: (l: ListinoPrezzo) => void;
  onDelete: (id: string) => void;
}

export function TariffeTab({
  listino, loadingListino, tipiImpianto, tipiIntervento, puoModificare, puoImportare, onAdd, onEdit, onDelete,
}: Props) {
  const tr = useT();
  const noTipi = tipiImpianto.length === 0 || tipiIntervento.length === 0;

  const [search, setSearch] = useState("");
  const [impiantoId, setImpiantoId] = useState<string>("all");
  const [interventoId, setInterventoId] = useState<string>("all");
  const [stato, setStato] = useState<StatoFilter>("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listino.filter((l) => {
      if (stato === "attivi" && !l.attivo) return false;
      if (stato === "disattivi" && l.attivo) return false;
      if (impiantoId !== "all" && l.tipo_impianto_id !== impiantoId) return false;
      if (interventoId !== "all" && l.tipo_intervento_id !== interventoId) return false;
      if (q) {
        const haystack = `${l.tipo_impianto?.nome ?? ""} ${l.tipo_intervento?.nome ?? ""} ${l.unita ?? ""} ${l.note ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [listino, search, impiantoId, interventoId, stato]);

  const hasActiveFilters =
    search.trim() !== "" || impiantoId !== "all" || interventoId !== "all" || stato !== "all";
  const resetFilters = () => { setSearch(""); setImpiantoId("all"); setInterventoId("all"); setStato("all"); };

  const chips: FilterChip[] = [];
  if (search.trim()) chips.push({ key: "search", label: tr("Cerca: \"{testo}\"", { testo: search.trim() }), onRemove: () => setSearch("") });
  if (impiantoId !== "all") {
    const nome = tipiImpianto.find((t) => t.id === impiantoId)?.nome ?? "—";
    chips.push({ key: "impianto", label: tr("Impianto: {nome}", { nome }), onRemove: () => setImpiantoId("all") });
  }
  if (interventoId !== "all") {
    const nome = tipiIntervento.find((t) => t.id === interventoId)?.nome ?? "—";
    chips.push({ key: "intervento", label: tr("Intervento: {nome}", { nome }), onRemove: () => setInterventoId("all") });
  }
  if (stato !== "all") chips.push({ key: "stato", label: stato === "attivi" ? tr("Stato: attivi") : tr("Stato: disattivi"), onRemove: () => setStato("all") });

  /** Tutta la riga apre Modifica — tranne i controlli veri (menu, checkbox…). */
  const rowClick = (l: ListinoPrezzo) => (e: React.MouseEvent) => {
    if (!puoModificare) return;
    const el = e.target as HTMLElement;
    if (el.closest('button, a, input, [role="checkbox"], [role="switch"], [role="menu"], [role="menuitem"]')) return;
    onEdit(l);
  };

  const intervento = (l: ListinoPrezzo) => tipiIntervento.find((t) => t.id === l.tipo_intervento_id);
  const conIva = (l: ListinoPrezzo) => (Number(l.prezzo_base) || 0) * (1 + (l.iva_percentuale ?? 22) / 100);
  const validita = (l: ListinoPrezzo) => l.valido_dal && l.valido_al
    ? tr("dal {dal} al {al}", { dal: formatDate(l.valido_dal), al: formatDate(l.valido_al) })
    : l.valido_dal ? tr("dal {dal}", { dal: formatDate(l.valido_dal) })
    : l.valido_al ? tr("fino al {al}", { al: formatDate(l.valido_al) })
    : null;
  const accessori = useMemo(() => ({
    impianto: (l: ListinoPrezzo) => (l.tipo_impianto?.nome ?? "").toLowerCase(),
    intervento: (l: ListinoPrezzo) => (l.tipo_intervento?.nome ?? "").toLowerCase(),
    categoria: (l: ListinoPrezzo) => categoriaBadge(tipiIntervento.find((t) => t.id === l.tipo_intervento_id)?.categoria ?? null).label,
    durata: (l: ListinoPrezzo) => tipiIntervento.find((t) => t.id === l.tipo_intervento_id)?.durata_stimata_h ?? -1,
    unita: (l: ListinoPrezzo) => l.unita ?? "",
    prezzo: (l: ListinoPrezzo) => Number(l.prezzo_base) || 0,
    iva: (l: ListinoPrezzo) => l.iva_percentuale ?? 22,
    ivato: (l: ListinoPrezzo) => (Number(l.prezzo_base) || 0) * (1 + (l.iva_percentuale ?? 22) / 100),
    validita: (l: ListinoPrezzo) => l.valido_dal ?? l.valido_al ?? "",
    note: (l: ListinoPrezzo) => (l.note ?? "").toLowerCase(),
    attivo: (l: ListinoPrezzo) => (l.attivo ? 1 : 0),
  }), [tipiIntervento]);
  const { sortConfig, toggleSort, sortedItems } = useTableSort(filtered, accessori);
  const testa = (column: string, label: string, className: string) => (
    <SortableTableHead column={column} label={label} sortConfig={sortConfig} onSort={toggleSort} className={className} />
  );

  const colonne = puoModificare ? 12 : 11;

  return (
    <div className="space-y-3">
      {noTipi ? (
        <>
          {puoModificare && (
            <div className="flex justify-end">
              <Button size="sm" onClick={onAdd} disabled>
                <Plus className="h-4 w-4 mr-1" aria-hidden />{tr("Nuovo prezzo")}
              </Button>
            </div>
          )}
          <div className="rounded-md border p-8 text-center text-muted-foreground">
            {!puoModificare
              ? tr("Nessun prezzo di manutenzione.")
              : puoImportare
                ? tr("Prima di aggiungere un prezzo serve almeno un tipo di impianto e un tipo di intervento (schede «Impianti» e «Interventi»): aggiungili, oppure usa «Importa un catalogo pronto».")
                : tr("Prima di aggiungere un prezzo servono un tipo di impianto e un tipo di intervento: li aggiunge l'amministratore.")}
          </div>
        </>
      ) : (
        <>
          <ListinoFilterBar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder={tr("Cerca per impianto, intervento, unità o note…")}
            searchLabel={tr("Cerca tra i prezzi di manutenzione")}
            filters={
              <>
                <Select value={impiantoId} onValueChange={setImpiantoId}>
                  <SelectTrigger aria-label={tr("Filtra per impianto")} className="h-9 w-full md:w-[170px] max-md:h-11"><SelectValue placeholder={tr("Impianto")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{tr("Tutti gli impianti")}</SelectItem>
                    {tipiImpianto.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{`${t.icona ?? ""} ${t.nome}`.trim()}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={interventoId} onValueChange={setInterventoId}>
                  <SelectTrigger aria-label={tr("Filtra per intervento")} className="h-9 w-full md:w-[170px] max-md:h-11"><SelectValue placeholder={tr("Intervento")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{tr("Tutti gli interventi")}</SelectItem>
                    {tipiIntervento.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={stato} onValueChange={(v) => setStato(v as StatoFilter)}>
                  <SelectTrigger aria-label={tr("Filtra per stato")} className="h-9 w-full md:w-[140px] max-md:h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{tr("Tutti gli stati")}</SelectItem>
                    <SelectItem value="attivi">{tr("Solo attivi")}</SelectItem>
                    <SelectItem value="disattivi">{tr("Solo disattivi")}</SelectItem>
                  </SelectContent>
                </Select>
              </>
            }
            actions={puoModificare ? (
              <Button
                size="sm"
                onClick={onAdd}
                className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-amber-500 text-white shadow-sm"
              >
                <Plus className="h-4 w-4 mr-1" aria-hidden />{tr("Nuovo prezzo")}
              </Button>
            ) : undefined}
            chips={chips}
            shownCount={filtered.length}
            totalCount={listino.length}
            unit={["prezzo", "prezzi"]}
            hasActiveFilters={hasActiveFilters}
            onReset={resetFilters}
          />
          <div className="rounded-md border overflow-x-auto">
            <Table className="table-fixed min-w-[1240px] text-[13px] [&_thead_th]:h-9 [&_thead_th]:px-2 [&_thead_th]:text-xs [&_thead_th]:whitespace-nowrap [&_tbody_td]:px-2 [&_tbody_td]:py-1.5">
              <TableHeader className="sticky top-0 z-10 bg-background">
                <TableRow>
                  {testa("impianto", tr("Impianto"), "w-[160px]")}
                  {testa("intervento", tr("Intervento"), "")}
                  {testa("categoria", tr("Categoria"), "w-[156px]")}
                  {testa("durata", tr("Durata"), "w-[72px] text-right")}
                  {testa("unita", tr("Unità"), "w-[104px]")}
                  {testa("prezzo", tr("Prezzo"), "w-[96px] text-right")}
                  {testa("iva", "IVA", "w-[60px] text-right")}
                  {testa("ivato", tr("Con IVA"), "w-[100px] text-right")}
                  {testa("validita", tr("Validità"), "w-[156px]")}
                  {testa("note", tr("Note"), "w-[180px]")}
                  {testa("attivo", tr("Attivo"), "w-[84px]")}
                  {puoModificare && <TableHead className="w-[44px]"><span className="sr-only">{tr("Azioni")}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingListino ? (
                  <TableRow>
                    <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                      {tr("Caricamento...")}
                    </TableCell>
                  </TableRow>
                ) : listino.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                      {puoModificare ? (puoImportare ? tr("Nessun prezzo di manutenzione. Aggiungine uno o usa «Importa un catalogo pronto».") : tr("Nessun prezzo di manutenzione. Aggiungine uno.")) : tr("Nessun prezzo di manutenzione.")}
                    </TableCell>
                  </TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                      {tr("Nessun prezzo corrisponde ai filtri.")}
                    </TableCell>
                  </TableRow>
                ) : sortedItems.map((l) => (
                  <TableRow key={l.id} onClick={rowClick(l)} className={puoModificare ? "cursor-pointer" : undefined}>
                    <TableCell className="font-medium">
                      <span className="block truncate" title={l.tipo_impianto?.nome ?? undefined}>
                        {l.tipo_impianto
                          ? `${l.tipo_impianto.icona ?? ""} ${l.tipo_impianto.nome}`.trim()
                          : <span className="text-muted-foreground italic">—</span>
                        }
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="block truncate" title={l.tipo_intervento?.nome ?? undefined}>
                        {l.tipo_intervento?.nome ?? <span className="text-muted-foreground italic">—</span>}
                      </span>
                    </TableCell>
                    <TableCell>
                      {intervento(l)?.categoria ? (
                        <span className={`inline-flex max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${categoriaBadge(intervento(l)!.categoria).color}`}>
                          {tr(categoriaBadge(intervento(l)!.categoria).label)}
                        </span>
                      ) : <span className="text-muted-foreground/60">—</span>}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {intervento(l)?.durata_stimata_h != null ? `${intervento(l)!.durata_stimata_h}h` : "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <span className="block truncate">{tr(UNITA_LABEL[l.unita as keyof typeof UNITA_LABEL] ?? l.unita)}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                      {l.prezzo_base != null && l.prezzo_base > 0
                        ? formatCurrency(l.prezzo_base)
                        : <Badge title={tr("Prezzo a zero")} className="bg-amber-100 text-amber-700 border-amber-200">€0</Badge>
                      }
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">{l.iva_percentuale ?? 22}%</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {l.prezzo_base > 0 ? formatCurrency(conIva(l)) : <span className="text-muted-foreground/60">—</span>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <span className="block truncate" title={validita(l) ?? undefined}>{validita(l) ?? tr("Sempre")}</span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {l.note ? <span className="block truncate" title={l.note}>{l.note}</span> : <span className="text-muted-foreground/60">—</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={l.attivo ? "default" : "secondary"} className="h-5 px-2 text-[11px]">
                        {l.attivo ? tr("Attivo") : tr("Disattivo")}
                      </Badge>
                    </TableCell>
                    {puoModificare && (
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={tr("Azioni per il prezzo {nome}", { nome: [l.tipo_impianto?.nome, l.tipo_intervento?.nome].filter(Boolean).join(" · ") }).trim()}
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => onEdit(l)}>
                              <Pencil className="h-4 w-4 mr-2" />{tr("Modifica")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => onDelete(l.id)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />{tr("Elimina")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
