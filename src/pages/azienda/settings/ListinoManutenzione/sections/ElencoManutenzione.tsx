/**
 * Manutenzione impianti: la stessa tabella di «Manodopera e servizi», raggruppata per impianto.
 *
 * Una riga = un prezzo, cioè «questo intervento su questo impianto»: Stato, Intervento, Categoria, Durata, UM, Prezzo, IVA,
 * Note. Sopra ogni gruppo c'è l'impianto, con il suo interruttore, quanti prezzi ha e «+ Prezzo» (già con l'impianto
 * scelto). Filtri, intestazioni ordinabili e interruttore in prima colonna sono quelli di Manodopera (19/12/2026: la
 * griglia impianti × interventi non piaceva — «deve essere impostato come Manodopera»).
 * Gli interventi (i tipi di lavoro) si gestiscono da «Interventi», accanto ai filtri: servono solo per scegliere.
 * Chi può solo consultare vede la stessa tabella, senza pulsanti.
 */
import { Fragment, useMemo, useState } from "react";
import { FilterX, ListChecks, MoreVertical, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import type { SortConfig } from "@/hooks/useTableSort";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { InterruttoreAttivo } from "./InterruttoreAttivo";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "../types";
import { CATEGORIE_INTERVENTO, IVA_MANUTENZIONE_PCT, UNITA_LABEL, categoriaBadge } from "../constants";

type Tabella = "tipi_impianto" | "tipi_intervento" | "listino_prezzi";

interface Props {
  tipiImpianto: TipoImpianto[];
  tipiIntervento: TipoIntervento[];
  listino: ListinoPrezzo[];
  loading: boolean;
  /** Impianti e interventi: solo l'amministratore. */
  puoModificareTipi: boolean;
  /** I prezzi: anche chi ha «Listino & Prezzi» in modifica. */
  puoModificarePrezzi: boolean;
  onImpianto: (t: TipoImpianto | null) => void;
  onIntervento: (t: TipoIntervento | null) => void;
  onPrezzo: (l: ListinoPrezzo | null, incrocio: { impiantoId: string; interventoId: string }) => void;
  onToggle: (tabella: Tabella, id: string, attivo: boolean) => void;
  onEliminaImpianto: (id: string) => void;
  onEliminaIntervento: (id: string) => void;
  onEliminaPrezzo: (id: string) => void;
  onCatalogo: () => void;
}

const CHIAVE_IT = (s: string) => s.toLocaleLowerCase("it");

export function ElencoManutenzione({
  tipiImpianto, tipiIntervento, listino, loading, puoModificareTipi, puoModificarePrezzi,
  onImpianto, onIntervento, onPrezzo, onToggle, onEliminaImpianto, onEliminaIntervento, onEliminaPrezzo, onCatalogo,
}: Props) {
  const tr = useT();
  const [cerca, setCerca] = useState("");
  const [stato, setStato] = useState<"attivi" | "tutti">("attivi");
  const [impiantoFiltro, setImpiantoFiltro] = useState("all");
  const [categoriaFiltro, setCategoriaFiltro] = useState("all");
  const [ordine, setOrdine] = useState<SortConfig | null>(null);
  const [interventiAperti, setInterventiAperti] = useState(false);

  const interventoPerId = useMemo(() => new Map(tipiIntervento.map((t) => [t.id, t])), [tipiIntervento]);

  const gruppi = useMemo(() => {
    const q = CHIAVE_IT(cerca.trim());
    const valore = (l: ListinoPrezzo): string | number => {
      const int = interventoPerId.get(l.tipo_intervento_id);
      switch (ordine?.column) {
        case "attivo": return l.attivo ? 0 : 1;
        case "categoria": return tr(categoriaBadge(int?.categoria ?? null).label);
        case "durata": return int?.durata_stimata_h ?? Number.MAX_SAFE_INTEGER;
        case "unita": return l.unita ?? "";
        case "prezzo": return Number(l.prezzo_base) || 0;
        case "iva": return l.iva_percentuale ?? IVA_MANUTENZIONE_PCT;
        default: return int?.nome ?? "";
      }
    };
    const verso = ordine?.direction === "desc" ? -1 : 1;
    return tipiImpianto
      .filter((imp) => (stato === "tutti" || imp.attivo) && (impiantoFiltro === "all" || imp.id === impiantoFiltro))
      .sort((a, b) => (a.ordine ?? 9999) - (b.ordine ?? 9999) || a.nome.localeCompare(b.nome, "it"))
      .map((imp) => {
        const nomeCorrisponde = !q || CHIAVE_IT(imp.nome).includes(q);
        const righe = listino
          .filter((l) => l.tipo_impianto_id === imp.id)
          .filter((l) => {
            const int = interventoPerId.get(l.tipo_intervento_id);
            if (stato === "attivi" && (!l.attivo || int?.attivo === false)) return false;
            if (categoriaFiltro !== "all" && int?.categoria !== categoriaFiltro) return false;
            return nomeCorrisponde || CHIAVE_IT(int?.nome ?? "").includes(q) || CHIAVE_IT(l.note ?? "").includes(q);
          })
          .sort((a, b) => {
            const va = valore(a); const vb = valore(b);
            return (typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "it")) * verso;
          });
        return { imp, righe, visibile: nomeCorrisponde || righe.length > 0 };
      })
      .filter((g) => g.visibile && (categoriaFiltro === "all" || g.righe.length > 0));
  }, [tipiImpianto, listino, interventoPerId, cerca, stato, impiantoFiltro, categoriaFiltro, ordine, tr]);

  const toggleOrdine = (column: string) =>
    setOrdine((o) => (o?.column === column ? (o.direction === "asc" ? { column, direction: "desc" } : null) : { column, direction: "asc" }));
  const testa = (column: string, label: string, className: string) => (
    <SortableTableHead column={column} label={label} sortConfig={ordine} onSort={toggleOrdine} className={className} />
  );

  const filtriAttivi = !!cerca || stato !== "attivi" || impiantoFiltro !== "all" || categoriaFiltro !== "all";
  const azzera = () => { setCerca(""); setStato("attivi"); setImpiantoFiltro("all"); setCategoriaFiltro("all"); };
  const prezziVisibili = gruppi.reduce((n, g) => n + g.righe.length, 0);
  const colonne = 9;

  if (loading) return <p className="py-10 text-center text-sm text-muted-foreground">{tr("Caricamento...")}</p>;

  if (tipiImpianto.length === 0 && tipiIntervento.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center">
        <p className="font-medium">{tr("Ancora niente da manutenere")}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          {puoModificareTipi
            ? tr("Parti da un catalogo pronto (caldaie, climatizzatori, fotovoltaico…) o aggiungi il primo impianto.")
            : tr("Gli impianti e gli interventi li aggiunge l'amministratore.")}
        </p>
        {puoModificareTipi && (
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" size="sm" onClick={onCatalogo}>
              <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />{tr("Importa un catalogo pronto")}
            </Button>
            <Button size="sm" onClick={() => onImpianto(null)}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />{tr("Aggiungi impianto")}
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Filtri: una riga, come in Manodopera. */}
      <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <div className="relative min-w-[160px] flex-1 md:!w-auto md:!flex-[1_1_200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={cerca}
            onChange={(e) => setCerca(e.target.value)}
            placeholder={tr("Cerca impianto o intervento…")}
            aria-label={tr("Cerca impianto o intervento")}
            className="h-9 pl-9 max-md:h-11"
          />
        </div>
        <Select value={stato} onValueChange={(v) => setStato(v as "attivi" | "tutti")}>
          <SelectTrigger aria-label={tr("Filtra per stato")} className="h-9 w-full gap-2 md:w-auto max-md:h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="attivi">{tr("Solo attivi")}</SelectItem>
            <SelectItem value="tutti">{tr("Tutti gli stati")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={impiantoFiltro} onValueChange={setImpiantoFiltro}>
          <SelectTrigger aria-label={tr("Filtra per impianto")} className="h-9 w-full gap-2 md:w-auto md:max-w-[220px] max-md:h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("Tutti gli impianti")}</SelectItem>
            {tipiImpianto.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={categoriaFiltro} onValueChange={setCategoriaFiltro}>
          <SelectTrigger aria-label={tr("Filtra per categoria")} className="h-9 w-full gap-2 md:w-auto max-md:h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("Tutte le categorie")}</SelectItem>
            {CATEGORIE_INTERVENTO.map((c) => <SelectItem key={c.value} value={c.value}>{tr(c.label)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="h-9 max-md:h-11" onClick={() => setInterventiAperti(true)}>
          <ListChecks className="mr-1.5 h-4 w-4" aria-hidden />{tr("Interventi ({n})", { n: tipiIntervento.length })}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>
          <span className="font-medium text-foreground">{prezziVisibili}</span> {prezziVisibili === 1 ? tr("prezzo") : tr("prezzi")}
          {" · "}<span className="font-medium text-foreground">{gruppi.length}</span> {gruppi.length === 1 ? tr("impianto") : tr("impianti")}
        </span>
        {filtriAttivi && (
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={azzera}>
            <FilterX className="mr-1 h-3.5 w-3.5" />{tr("Azzera filtri")}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table
          aria-label={tr("Prezzi di manutenzione per impianto")}
          className="table-fixed text-[13px] [&_tbody_td]:px-2 [&_tbody_td]:py-1.5 [&_thead_th]:h-9 [&_thead_th]:whitespace-nowrap [&_thead_th]:px-2 [&_thead_th]:text-xs"
          style={{ minWidth: 860 }}
        >
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              {testa("attivo", tr("Stato"), "w-[52px]")}
              {testa("intervento", tr("Intervento"), "")}
              {testa("categoria", tr("Categoria"), "w-[150px]")}
              {testa("durata", tr("Durata"), "w-[76px]")}
              {testa("unita", "UM", "w-[96px]")}
              {testa("prezzo", tr("Prezzo"), "text-right w-[100px]")}
              {testa("iva", tr("IVA"), "text-right w-[64px]")}
              <TableHead className="w-[130px]">{tr("Note")}</TableHead>
              <TableHead className="w-[44px]"><span className="sr-only">{tr("Azioni")}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {gruppi.length === 0 && (
              <TableRow>
                <TableCell colSpan={colonne} className="py-10 text-center text-muted-foreground">
                  {tr("Nessun prezzo corrisponde ai filtri.")}
                </TableCell>
              </TableRow>
            )}
            {gruppi.map(({ imp, righe }) => (
              <Fragment key={imp.id}>
                {/* L'impianto: la riga che raggruppa i suoi prezzi. */}
                <TableRow className={cn("bg-muted/40 hover:bg-muted/50", !imp.attivo && "opacity-60")}>
                  <TableCell>
                    <InterruttoreAttivo
                      nome={imp.nome}
                      attivo={imp.attivo}
                      puoModificare={puoModificareTipi}
                      onCambia={(a) => onToggle("tipi_impianto", imp.id, a)}
                    />
                  </TableCell>
                  <TableCell colSpan={colonne - 2}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 text-base leading-none" aria-hidden>{imp.icona ?? "🔧"}</span>
                      <span className="truncate font-semibold">{imp.nome}</span>
                      <Badge variant="secondary" className="h-5 shrink-0 px-1.5 text-[11px] font-normal">
                        {righe.length === 1 ? tr("1 prezzo") : tr("{n} prezzi", { n: righe.length })}
                      </Badge>
                      {puoModificarePrezzi && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-orange-700 hover:text-orange-800"
                          onClick={() => onPrezzo(null, { impiantoId: imp.id, interventoId: "" })}
                          aria-label={tr("Aggiungi un prezzo a {nome}", { nome: imp.nome })}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />{tr("Prezzo")}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {puoModificareTipi && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Azioni per {nome}", { nome: imp.nome })}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onImpianto(imp)}><Pencil className="mr-2 h-4 w-4" />{tr("Modifica impianto")}</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onEliminaImpianto(imp.id)}>
                            <Trash2 className="mr-2 h-4 w-4" />{tr("Elimina impianto")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>

                {righe.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell />
                    <TableCell colSpan={colonne - 1} className="text-xs text-muted-foreground">
                      {tr("Nessun prezzo per questo impianto.")}
                    </TableCell>
                  </TableRow>
                )}

                {righe.map((l) => {
                  const int = interventoPerId.get(l.tipo_intervento_id);
                  const cat = categoriaBadge(int?.categoria ?? null);
                  const attivo = l.attivo && int?.attivo !== false;
                  const voce = `${imp.nome} · ${int?.nome ?? "—"}`;
                  const prezzo = formatCurrency(Number(l.prezzo_base) || 0);
                  return (
                    <TableRow
                      key={l.id}
                      onClick={puoModificarePrezzi ? () => onPrezzo(l, { impiantoId: imp.id, interventoId: l.tipo_intervento_id }) : undefined}
                      className={cn(puoModificarePrezzi && "cursor-pointer", !attivo && "opacity-60")}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <InterruttoreAttivo
                          nome={voce}
                          attivo={l.attivo}
                          puoModificare={puoModificarePrezzi}
                          onCambia={(a) => onToggle("listino_prezzi", l.id, a)}
                        />
                      </TableCell>
                      <TableCell>
                        <span className="block truncate pl-4 font-medium" title={int?.nome}>
                          {int?.nome ?? "—"}
                          {int && !int.attivo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({tr("intervento disattivato")})</span>}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className={cn("inline-flex max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-medium", cat.color)}>{tr(cat.label)}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {int?.durata_stimata_h != null ? `${int.durata_stimata_h} h` : <span className="text-muted-foreground/60">—</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {tr(UNITA_LABEL[l.unita as keyof typeof UNITA_LABEL] ?? l.unita ?? "—")}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                        {puoModificarePrezzi ? (
                          <button
                            type="button"
                            className="rounded px-1 hover:underline"
                            aria-label={tr("Prezzo di {voce}: {prezzo}", { voce, prezzo })}
                            onClick={(e) => { e.stopPropagation(); onPrezzo(l, { impiantoId: imp.id, interventoId: l.tipo_intervento_id }); }}
                          >
                            {prezzo}
                          </button>
                        ) : prezzo}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{l.iva_percentuale ?? IVA_MANUTENZIONE_PCT}%</TableCell>
                      <TableCell>
                        {l.note ? <span className="block truncate text-muted-foreground" title={l.note}>{l.note}</span> : <span className="text-muted-foreground/60">—</span>}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        {puoModificarePrezzi && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Azioni per {nome}", { nome: voce })}>
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => onPrezzo(l, { impiantoId: imp.id, interventoId: l.tipo_intervento_id })}>
                                <Pencil className="mr-2 h-4 w-4" />{tr("Modifica")}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => onEliminaPrezzo(l.id)}>
                                <Trash2 className="mr-2 h-4 w-4" />{tr("Elimina prezzo")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* I tipi di intervento: l'elenco da cui si sceglie quando si mette un prezzo. */}
      <Dialog open={interventiAperti} onOpenChange={setInterventiAperti}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{tr("Interventi")}</DialogTitle>
            <DialogDescription>{tr("I tipi di lavoro che fai sugli impianti: li scegli quando metti un prezzo.")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto rounded-md border">
            <Table className="text-[13px] [&_tbody_td]:px-2 [&_tbody_td]:py-1.5 [&_thead_th]:h-9 [&_thead_th]:px-2 [&_thead_th]:text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[52px]">{tr("Stato")}</TableHead>
                  <TableHead>{tr("Intervento")}</TableHead>
                  <TableHead className="w-[170px]">{tr("Categoria")}</TableHead>
                  <TableHead className="w-[70px]">{tr("Durata")}</TableHead>
                  <TableHead className="w-[80px]"><span className="sr-only">{tr("Azioni")}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tipiIntervento.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">{tr("Nessun intervento.")}</TableCell>
                  </TableRow>
                )}
                {tipiIntervento.map((t) => {
                  const cat = categoriaBadge(t.categoria);
                  return (
                    <TableRow key={t.id} className={cn(!t.attivo && "opacity-60")}>
                      <TableCell>
                        <InterruttoreAttivo nome={t.nome} attivo={t.attivo} puoModificare={puoModificareTipi} onCambia={(a) => onToggle("tipi_intervento", t.id, a)} />
                      </TableCell>
                      <TableCell className="font-medium">{t.nome}</TableCell>
                      <TableCell>
                        <span className={cn("inline-flex max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-medium", cat.color)}>{tr(cat.label)}</span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{t.durata_stimata_h != null ? `${t.durata_stimata_h} h` : "—"}</TableCell>
                      <TableCell className="text-right">
                        {puoModificareTipi && (
                          <div className="flex justify-end">
                            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Modifica {nome}", { nome: t.nome })} onClick={() => { setInterventiAperti(false); onIntervento(t); }}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label={tr("Elimina {nome}", { nome: t.nome })} onClick={() => { setInterventiAperti(false); onEliminaIntervento(t.id); }}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {puoModificareTipi && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => { setInterventiAperti(false); onIntervento(null); }}>
                <Plus className="mr-1.5 h-4 w-4" aria-hidden />{tr("Nuovo intervento")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
