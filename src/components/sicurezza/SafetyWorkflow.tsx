import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { PipelineCardHeading } from "@/components/orders/PipelineDrag";
import { isPipelineCardControl } from "@/lib/orders/cardInteraction";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { useState, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Link, useSearchParams } from "react-router-dom";
import { Search, ArrowRight, Columns3, List, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  OperationalBoard,
  OperationalPagination,
} from "@/components/orders/OperationalBoard";
import { OperationalTable } from "@/components/orders/OperationalTable";
import { operationalPage } from "@/lib/orders/operationalFilters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Larghe quanto la scelta: con i filtri propri della scheda la riga deve restare una. */
const TENDINA = "h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs";

export interface SafetyStage {
  id: string;
  label: string;
  hint: string;
  accent: string;
}
export interface SafetyTransition {
  title: string;
  description: string;
  label?: string;
  run: () => void | Promise<unknown>;
}
export function SafetyWorkflow<T extends { id: string }>({
  namespace,
  label,
  items,
  stages,
  getStage,
  getTitle,
  getSearch,
  getOrderId,
  orders,
  columns,
  renderCard,
  renderActions,
  onOpen,
  onTransition,
  canWrite = false,
  note,
  toolbarAction,
  defaultView = "pipeline",
}: {
  namespace: string;
  label: string;
  items: T[];
  stages: SafetyStage[];
  getStage: (item: T) => string;
  getTitle: (item: T) => string;
  getSearch: (item: T) => string;
  getOrderId: (item: T) => string | null | undefined;
  orders: Array<{
    id: string;
    order_code: string | null;
    description: string | null;
  }>;
  columns: Array<{ label: string; render: (item: T) => ReactNode }>;
  renderCard: (item: T) => ReactNode;
  renderActions?: (item: T) => ReactNode;
  onOpen?: (item: T) => void;
  onTransition?: (item: T, target: string) => SafetyTransition | null;
  canWrite?: boolean;
  note?: string;
  /** Filtri propri della scheda, dopo quelli comuni. Il «nuovo» va in testata con `ComandiPagina`. */
  toolbarAction?: ReactNode;
  defaultView?: "pipeline" | "elenco";
}) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const key = (name: string) => `sic_${namespace}_${name}`;
  useOperationalViewMemory(
    `sic_${namespace}`,
    ["vista", "cerca", "commessa", "fase"].map(key),
  );
  const rawView = params.get(key("vista"));
  // Sul telefono le colonne affiancate non ci stanno: sempre l'elenco, senza selettore.
  const telefono = useIsMobile(640);
  const view = telefono
    ? "elenco"
    : rawView === "elenco" || rawView === "pipeline" ? rawView : defaultView;
  const search = params.get(key("cerca")) ?? "";
  const order = params.get(key("commessa")) ?? "tutte";
  const raw = params.get(key("fase")) ?? "tutte";
  const phase = stages.some((s) => s.id === raw) ? raw : "tutte";
  const [selected, setSelected] = useState<T | null>(null);
  const openItem = (item: T) => (onOpen ? onOpen(item) : setSelected(item));
  const [transition, setTransition] = useState<SafetyTransition | null>(null);
  const [pending, setPending] = useState(false);
  const update = (values: Record<string, string | null>) =>
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        if (Object.keys(values).some((v) => v !== "pagina" && v !== "vista"))
          next.delete(key("pagina"));
        for (const [name, value] of Object.entries(values)) {
          if (!value || value === "tutte") next.delete(key(name));
          else next.set(key(name), value);
        }
        return next;
      },
      { replace: true },
    );
  const base = items.filter(
    (item) =>
      (!search.trim() ||
        getSearch(item)
          .toLocaleLowerCase("it")
          .includes(search.trim().toLocaleLowerCase("it"))) &&
      (order === "tutte" ||
        (order === "nessuna" ? !getOrderId(item) : getOrderId(item) === order)),
  );
  const rows = base.filter(
    (item) => phase === "tutte" || getStage(item) === phase,
  );
  const page = operationalPage(params.get(key("pagina")), rows.length);
  const active = !!search || order !== "tutte" || phase !== "tutte";
  const actions = (item: T) => (
    <div className="flex items-center justify-end gap-1">
      {renderActions?.(item)}
    </div>
  );
  const move = (id: string, target: string) => {
    if (!canWrite || pending) return;
    const item = items.find((i) => i.id === id);
    if (item && getStage(item) !== target)
      setTransition(onTransition?.(item, target) ?? null);
  };
  const fasi = [{ id: "tutte", label: t("Tutti") }, ...stages].map((s) => ({
    ...s,
    n: s.id === "tutte" ? base.length : base.filter((i) => getStage(i) === s.id).length,
  }));
  return (
    <div className="min-w-0 space-y-3">
      <BarraElenco
        label={t("Filtri {label}", { label: String(label ?? "") })}
        destra={!telefono && (
          <VisteElenco
            label={t("Vista")}
            valore={view}
            onCambia={(v) => update({ vista: v })}
            viste={[
              { id: "elenco", nome: t("Elenco"), icona: List },
              { id: "pipeline", nome: t("Pipeline"), icona: Columns3 },
            ]}
          />
        )}
        sotto={telefono && (
          <div
            role="group"
            aria-label={t("Fasi {label}", { label: String(label ?? "") })}
            className="-mx-3 mt-2 flex items-center gap-1.5 overflow-x-auto px-3 [scrollbar-width:none]"
          >
            {fasi.map((stage) => (
              <button
                key={stage.id}
                type="button"
                aria-pressed={phase === stage.id}
                onClick={() => update({ fase: stage.id })}
                className={cn(
                  "tap-compact flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs",
                  phase === stage.id ? "border-orange-200 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground",
                )}
              >
                <span className="font-semibold tabular-nums">{stage.n}</span>
                {stage.label}
              </button>
            ))}
          </div>
        )}
      >
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={t("Cerca {cosa}", { cosa: String(label ?? "") })}
            placeholder={telefono ? t("Cerca") : t("Cerca documento, commessa o responsabile…")}
            value={search}
            onChange={(e) => update({ cerca: e.target.value })}
            className="h-8 pl-8 text-xs"
          />
        </div>
        {!telefono && (
          <Select value={phase} onValueChange={(v) => update({ fase: v })}>
            <SelectTrigger className={TENDINA} aria-label={t("Fasi {label}", { label: String(label ?? "") })}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {fasi.map((stage) => (
                <SelectItem key={stage.id} value={stage.id}>{`${stage.id === "tutte" ? t("Tutte le fasi") : stage.label} (${stage.n})`}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={order} onValueChange={(v) => update({ commessa: v })}>
          <SelectTrigger
            className={cn(TENDINA, "max-sm:w-32")}
            aria-label={t("Commessa {codice}", { codice: String(label ?? "") })}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">{t("Tutte le commesse")}</SelectItem>
            <SelectItem value="nessuna">{t("Senza commessa")}</SelectItem>
            {orders
              .filter((o) => items.some((i) => getOrderId(i) === o.id))
              .map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.order_code || o.description || t("Commessa")}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {toolbarAction && <div className="contents max-sm:hidden">{toolbarAction}</div>}
        {active && (
          <button
            type="button"
            className="text-xs font-medium text-primary hover:underline max-sm:hidden"
            onClick={() => update({ cerca: null, commessa: null, fase: null })}
          >
            {t("Azzera")}
          </button>
        )}
        {note && !telefono && <OperationalHelp>{note}</OperationalHelp>}
      </BarraElenco>
      {!rows.length ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {active
            ? t("Nessun risultato per questi filtri.")
            : t("Nessun elemento registrato.")}
        </div>
      ) : telefono ? (
        // Sul telefono: una riga per documento (titolo, commessa, fase). Le azioni stanno
        // nella scheda che si apre col tocco: niente icone in fila su ogni riga.
        <>
          <ul aria-label={t("Elenco {label}", { label: String(label ?? "") })} className="divide-y overflow-hidden rounded-lg border bg-card">
            {rows.slice((page - 1) * 25, page * 25).map((item) => {
              const commessa = getOrderId(item)
                ? orders.find((o) => o.id === getOrderId(item))
                : undefined;
              const fase =
                stages.find((st) => st.id === getStage(item))?.label ?? getStage(item);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => openItem(item)}
                    aria-label={t("Apri {nome}", { nome: String(getTitle(item) ?? "") })}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{getTitle(item)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {commessa?.description || commessa?.order_code || t("Senza commessa")}
                      </span>
                    </span>
                    <Badge variant="outline" className="shrink-0 whitespace-nowrap text-[11px]">
                      {fase}
                    </Badge>
                  </button>
                </li>
              );
            })}
          </ul>
          <OperationalPagination
            page={page}
            total={rows.length}
            label={t("Pagine {label}", { label: String(label ?? "") })}
            onChange={(v) => update({ pagina: String(v) })}
          />
        </>
      ) : view === "pipeline" ? (
        <OperationalBoard
          label={t("Pipeline {label}", { label: String(label ?? "") })}
          columns={stages.map((s) => ({
            ...s,
            items: rows.filter((i) => getStage(i) === s.id),
          }))}
          getLabel={getTitle}
          onOpen={openItem}
          renderActions={renderActions}
          disabled={pending}
          onMove={canWrite && onTransition ? move : undefined}
          renderCard={(item) => (
            // Stessa densità delle schede di Commesse: titolo 13px, testo 11px.
            <article className="space-y-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] leading-4 shadow-sm [&_.text-xs]:text-[11px] [&_.text-xs]:leading-4 dark:border-white/15 dark:bg-white/5">
              <PipelineCardHeading>
                <p className="min-w-0 text-[13px] font-semibold leading-tight">
                  {getTitle(item)}
                </p>
              </PipelineCardHeading>
              {getOrderId(item) && (
                <Link
                  to={`/azienda/ordini/${getOrderId(item)}`}
                  className="block text-[11px] text-primary hover:underline"
                >
                  {orders.find((o) => o.id === getOrderId(item))?.order_code ??
                    t("Apri commessa")}
                </Link>
              )}
              {renderCard(item)}
            </article>
          )}
        />
      ) : (
        <>
          <OperationalTable label={t("Elenco {label}", { label: String(label ?? "") })}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} scope="col">
                    {c.label}
                  </th>
                ))}
                <th scope="col">{t("Fase")}</th>
                {renderActions && <th scope="col">{t("Azioni")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.slice((page - 1) * 25, page * 25).map((item) => (
                <tr
                  key={item.id}
                  tabIndex={0}
                  aria-label={t("Apri {nome}", { nome: String(getTitle(item) ?? "") })}
                  className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  onClick={(event) => {
                    if (!isPipelineCardControl(event.target)) openItem(item);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.target === event.currentTarget &&
                      event.key === "Enter"
                    ) {
                      event.preventDefault();
                      openItem(item);
                    }
                  }}
                >
                  {columns.map((c) => (
                    <td key={c.label}>{c.render(item)}</td>
                  ))}
                  <td>
                    <Badge
                      variant="outline"
                      className="whitespace-nowrap text-[10px]"
                    >
                      {stages.find((s) => s.id === getStage(item))?.label ??
                        getStage(item)}
                    </Badge>
                  </td>
                  {renderActions && <td>{actions(item)}</td>}
                </tr>
              ))}
            </tbody>
          </OperationalTable>
          <OperationalPagination
            page={page}
            total={rows.length}
            label={t("Pagine {label}", { label: String(label ?? "") })}
            onChange={(v) => update({ pagina: String(v) })}
          />
        </>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(value) => {
          if (!value) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {selected ? getTitle(selected) : t("Dettagli")}
            </DialogTitle>
            <DialogDescription>
              {selected
                ? stages.find((stage) => stage.id === getStage(selected))?.label
                : ""}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <>
              <div className="flex justify-end gap-1">
                {renderActions?.(selected)}
              </div>
              <dl className="grid gap-3">
                {columns.map((column) => (
                  <div key={column.label}>
                    <dt className="text-xs text-muted-foreground">
                      {column.label}
                    </dt>
                    <dd className="mt-1 text-sm">{column.render(selected)}</dd>
                  </div>
                ))}
              </dl>
              <div className="space-y-2 border-t pt-3">
                {renderCard(selected)}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!transition && canWrite}
        onOpenChange={(v) => {
          if (!v && !pending) setTransition(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{transition?.title}</DialogTitle>
            <DialogDescription>{transition?.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setTransition(null)}
            >
              {t("Annulla")}
            </Button>
            <Button
              disabled={pending || !canWrite}
              onClick={async () => {
                if (!transition || pending || !canWrite) return;
                setPending(true);
                try {
                  await transition.run();
                  setTransition(null);
                } catch (e) {
                  toast.error(
                    e instanceof Error ? e.message : t("Operazione non riuscita"),
                  );
                } finally {
                  setPending(false);
                }
              }}
            >
              {pending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="mr-1 h-4 w-4" />
              )}
              {transition?.label ?? t("Apri e completa il passaggio")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
