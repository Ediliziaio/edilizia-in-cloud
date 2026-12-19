/**
 * ListinoManutenzione — scheda «Impianti» (i tipi di impianto)
 * Estratto da ListinoManutenzione.tsx (MP-IMP-001 Fase 5).
 * Redesign allineato a "Manodopera e servizi": tabella table-fixed compatta
 * (l'icona sta accanto al nome, non in una colonna da 68px), tutta la riga
 * apre Modifica, azioni nel menu ⋮, CTA arancione come il resto della pagina.
 * Chi può solo consultare non vede «Nuovo impianto», il menu ⋮ né la riga che apre la modifica.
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
import { ListinoFilterBar, type FilterChip } from "./ListinoFilterBar";
import type { ListinoPrezzo, TipoImpianto } from "../types";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { useTableSort } from "@/hooks/useTableSort";

import { useT } from "@/lib/campo/lingua/LinguaCampo";

type StatoFilter = "all" | "attivi" | "disattivi";

interface Props {
  tipiImpianto: TipoImpianto[];
  /** I prezzi di manutenzione: per dire quanti usano ogni impianto. */
  listino: ListinoPrezzo[];
  loadingImpianti: boolean;
  /** Chi può cambiare i tipi di impianto: solo l'amministratore (il database rifiuta gli altri). */
  puoModificare: boolean;
  /** «Importa un catalogo pronto» è a disposizione: lo dice il messaggio di elenco vuoto. */
  puoImportare: boolean;
  onAdd: () => void;
  onEdit: (t: TipoImpianto) => void;
  onDelete: (id: string) => void;
}

export function ImpiantiTab({ tipiImpianto, listino, loadingImpianti, puoModificare, puoImportare, onAdd, onEdit, onDelete }: Props) {
  const tr = useT();
  const [search, setSearch] = useState("");
  const [stato, setStato] = useState<StatoFilter>("all");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tipiImpianto.filter((t) => {
      if (stato === "attivi" && !t.attivo) return false;
      if (stato === "disattivi" && t.attivo) return false;
      if (q && !t.nome.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tipiImpianto, search, stato]);

  const hasActiveFilters = search.trim() !== "" || stato !== "all";
  const resetFilters = () => { setSearch(""); setStato("all"); };

  const chips: FilterChip[] = [];
  if (search.trim()) chips.push({ key: "search", label: tr("Cerca: \"{testo}\"", { testo: search.trim() }), onRemove: () => setSearch("") });
  if (stato !== "all") chips.push({ key: "stato", label: stato === "attivi" ? tr("Stato: attivi") : tr("Stato: disattivi"), onRemove: () => setStato("all") });

  /** Tutta la riga apre Modifica — tranne i controlli veri (menu, checkbox…). */
  const rowClick = (t: TipoImpianto) => (e: React.MouseEvent) => {
    if (!puoModificare) return;
    const el = e.target as HTMLElement;
    if (el.closest('button, a, input, [role="checkbox"], [role="switch"], [role="menu"], [role="menuitem"]')) return;
    onEdit(t);
  };

  const prezzi = useMemo(() => {
    const conti = new Map<string, number>();
    for (const l of listino) conti.set(l.tipo_impianto_id, (conti.get(l.tipo_impianto_id) ?? 0) + 1);
    return conti;
  }, [listino]);
  const accessori = useMemo(() => ({
    nome: (t: TipoImpianto) => t.nome.toLowerCase(),
    prezzi: (t: TipoImpianto) => prezzi.get(t.id) ?? 0,
    ordine: (t: TipoImpianto) => t.ordine ?? 9999,
    attivo: (t: TipoImpianto) => (t.attivo ? 1 : 0),
  }), [prezzi]);
  const { sortConfig, toggleSort, sortedItems } = useTableSort(filtered, accessori);
  const testa = (column: string, label: string, className: string) => (
    <SortableTableHead column={column} label={label} sortConfig={sortConfig} onSort={toggleSort} className={className} />
  );

  const colonne = puoModificare ? 5 : 4;

  return (
    <div className="space-y-3">
      <ListinoFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={tr("Cerca tipo di impianto…")}
        searchLabel={tr("Cerca tra i tipi di impianto")}
        filters={
          <Select value={stato} onValueChange={(v) => setStato(v as StatoFilter)}>
            <SelectTrigger aria-label={tr("Filtra per stato")} className="h-9 w-full md:w-[150px] max-md:h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Tutti gli stati")}</SelectItem>
              <SelectItem value="attivi">{tr("Solo attivi")}</SelectItem>
              <SelectItem value="disattivi">{tr("Solo disattivi")}</SelectItem>
            </SelectContent>
          </Select>
        }
        actions={puoModificare ? (
          <Button
            size="sm"
            onClick={onAdd}
            className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-amber-500 text-white shadow-sm"
          >
            <Plus className="h-4 w-4 mr-1" aria-hidden />{tr("Nuovo impianto")}
          </Button>
        ) : undefined}
        chips={chips}
        shownCount={filtered.length}
        totalCount={tipiImpianto.length}
        unit={["tipo", "tipi"]}
        hasActiveFilters={hasActiveFilters}
        onReset={resetFilters}
      />
      <div className="rounded-md border overflow-x-auto">
        <Table className="table-fixed min-w-[560px] text-[13px] [&_thead_th]:h-9 [&_thead_th]:px-2 [&_thead_th]:text-xs [&_thead_th]:whitespace-nowrap [&_tbody_td]:px-2 [&_tbody_td]:py-1.5">
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              {testa("nome", tr("Nome"), "")}
              {testa("prezzi", tr("Prezzi"), "w-[88px] text-right")}
              {testa("ordine", tr("Ordine"), "w-[80px] text-right")}
              {testa("attivo", tr("Attivo"), "w-[84px]")}
              {puoModificare && <TableHead className="w-[48px]"><span className="sr-only">{tr("Azioni")}</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loadingImpianti ? (
              <TableRow>
                <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                  {tr("Caricamento...")}
                </TableCell>
              </TableRow>
            ) : tipiImpianto.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                  {puoModificare
                    ? (puoImportare ? tr("Nessun tipo di impianto. Aggiungine uno o usa «Importa un catalogo pronto».") : tr("Nessun tipo di impianto. Aggiungine uno."))
                    : tr("Nessun tipo di impianto.")}
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colonne} className="text-center py-8 text-muted-foreground">
                  {tr("Nessun tipo di impianto corrisponde ai filtri.")}
                </TableCell>
              </TableRow>
            ) : sortedItems.map((t) => (
              <TableRow key={t.id} onClick={rowClick(t)} className={puoModificare ? "cursor-pointer" : undefined}>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2 font-medium">
                    <span className="shrink-0 text-base leading-none" aria-hidden>{t.icona ?? "🔧"}</span>
                    <span className="truncate" title={t.nome}>{t.nome}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{prezzi.get(t.id) ?? <span className="text-muted-foreground/60">0</span>}</TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums">{t.ordine ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={t.attivo ? "default" : "secondary"} className="h-5 px-2 text-[11px]">
                    {t.attivo ? tr("Attivo") : tr("Disattivo")}
                  </Badge>
                </TableCell>
                {puoModificare && (
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Azioni per {nome}", { nome: String(t.nome ?? "") })}>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onEdit(t)}>
                          <Pencil className="h-4 w-4 mr-2" />{tr("Modifica")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => onDelete(t.id)}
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
    </div>
  );
}
