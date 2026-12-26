import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FonteProntezza, MotivoProntezza, ProntezzaCommessa } from "@/lib/operations/readiness";

/** Azione che risolve un motivo sul posto (es. apre la scheda del lavoro in Pianifica). */
export interface AzioneMotivo { etichetta: string; esegui: () => void }

export type StatoProntezzaUI = ProntezzaCommessa["stato"];
export interface ProntezzaLettura {
  byOrder: Record<string, ProntezzaCommessa>;
  isPending: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
}
const STATUS = {
  pronto: { label: "Pronto", tone: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200", icon: CheckCircle2 },
  con_riserva: { label: "Con riserva", tone: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-200", icon: AlertCircle },
  da_verificare: { label: "Da verificare", tone: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200", icon: CircleHelp },
  a_rischio: { label: "A rischio", tone: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-200", icon: AlertCircle },
  bloccato: { label: "Bloccato", tone: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200", icon: ShieldAlert },
  dati_insufficienti: { label: "Dati insufficienti", tone: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300", icon: CircleHelp },
} as const;
const SOURCE_LABEL: Record<FonteProntezza, string> = { programma: "Programma", risorse: "Persone e mezzi", materiali: "Materiali", sicurezza: "Sicurezza", prerequisiti: "Prerequisiti" };
const SOURCE_STATE: Record<string, string> = { ready: "Verificata", loading: "Verifica in corso", unknown: "Da completare", denied: "Non disponibile per il tuo profilo", error: "Non verificabile", partial: "Verifica parziale" };
const PAGE_SIZE = 6;

/** Presentation guard only: domain rules remain in the shared readiness evaluator. */
export function statoVisibile(value?: ProntezzaCommessa): StatoProntezzaUI {
  if (!value || !(value.stato in STATUS)) return "dati_insufficienti";
  if (value.stato === "pronto" && (!value.completa || !value.evaluatedAt || !Number.isFinite(Date.parse(value.evaluatedAt)) || Object.keys(SOURCE_LABEL).some(key => {
    const source = value.fonti?.[key as FonteProntezza];
    return source?.stato !== "ready" || !source.updatedAt || !Number.isFinite(Date.parse(source.updatedAt));
  }))) return "dati_insufficienti";
  return value.stato;
}
function actionUrl(raw?: string): string | null {
  if (!raw?.startsWith("/azienda/") || /[\\\r\n]/.test(raw)) return null;
  try { const url = new URL(raw, "https://local.invalid"); return url.origin === "https://local.invalid" && url.pathname.startsWith("/azienda/") ? raw : null; } catch { return null; }
}
function dataVerifica(value: string | null): string | null {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });
}

export function ProntezzaBadge({ value, pending = false, className }: { value?: ProntezzaCommessa; pending?: boolean; className?: string }) {
  const state = pending ? null : STATUS[statoVisibile(value)];
  const Icon = state?.icon ?? Loader2;
  return <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium", state?.tone ?? "border-slate-200 bg-slate-50 text-slate-500", className)}>
    <Icon className={cn("h-3.5 w-3.5", pending && "animate-spin")} aria-hidden="true" />
    {pending ? "Verifica in corso" : state!.label}
  </span>;
}

/** Motivi mostrabili: solo da fonti autorizzate e lette (anche in parte). */
function motiviVisibili(value: ProntezzaCommessa) {
  return value.motivi.filter(reason => ["ready", "partial"].includes(value.fonti[reason.fonte]?.stato));
}
export function ProntezzaDettaglio({ value, azioneDi }: { value: ProntezzaCommessa; azioneDi?: (motivo: MotivoProntezza) => AzioneMotivo | null }) {
  // Never render text or links from a source that is not currently authorized and complete.
  const reasons = motiviVisibili(value);
  const checkedAt = dataVerifica(value.evaluatedAt);
  return <div className="space-y-3 border-t bg-muted/20 px-4 py-3 text-xs">
    {reasons.length > 0 && <ul aria-label="Motivi della valutazione" className="space-y-2">
      {reasons.map((reason, index) => {
        const azione = azioneDi?.(reason) ?? null;
        const url = azione ? null : actionUrl(reason.azioneUrl);
        return <li key={`${reason.fonte}:${reason.codice}:${index}`} className="flex flex-wrap items-start justify-between gap-2">
          <span className={cn("min-w-0 flex-1", reason.livello === "blocco" ? "font-medium text-rose-800 dark:text-rose-200" : "text-foreground")}>{reason.testo}{value.fonti[reason.fonte]?.stato === "partial" && <span className="ml-1 font-normal text-muted-foreground">(verifica parziale)</span>}</span>
          {azione && <Button size="sm" variant="outline" className="h-7 min-h-0 gap-1 px-2.5 text-xs" onClick={azione.esegui}>{azione.etichetta}<ArrowRight className="h-3 w-3" aria-hidden="true" /></Button>}
          {url && <Link to={url} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">Apri controllo<ArrowRight className="h-3 w-3" aria-hidden="true" /></Link>}
        </li>;
      })}
    </ul>}
    <dl aria-label="Fonti della valutazione" className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
      {(Object.keys(SOURCE_LABEL) as FonteProntezza[]).map(source => <div key={source} className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">{SOURCE_LABEL[source]}</dt><dd className="text-right">{SOURCE_STATE[value.fonti[source]?.stato ?? "unknown"] ?? "Da completare"}</dd>
      </div>)}
    </dl>
    <p className="text-[11px] text-muted-foreground">{checkedAt ? `Valutazione del ${checkedAt}.` : "Valutazione da aggiornare."} Lo stato riguarda questa commessa e questo giorno; non registra presenze e non pubblica il programma.</p>
  </div>;
}

type Filtro = "tutti" | "criticita" | "verifica" | "pronti";
const FILTERS: ReadonlyArray<{ id: Filtro; label: string }> = [{ id: "tutti", label: "Tutti" }, { id: "criticita", label: "Da sbloccare" }, { id: "verifica", label: "Da verificare" }, { id: "pronti", label: "Pronti" }];
export interface ProntezzaPanelProps {
  companyId: string | null;
  giorno: string;
  orders: ReadonlyArray<{ id: string; label: string }>;
  byOrder: Record<string, ProntezzaCommessa>;
  isPending: boolean;
  error?: unknown;
  scopeConfirmed?: boolean;
  onRefresh?: () => unknown;
  onApri?: (id: string) => void;
  /** Se c'è, i motivi che si risolvono sul posto mostrano un bottone invece del link. */
  azioneDi?: (orderId: string, motivo: MotivoProntezza) => AzioneMotivo | null;
  /** Compact workspace summary; defaults preserve the other consumers. */
  compact?: boolean;
  /** Con `compact`: un pulsante in fila con gli altri; l'elenco si apre largo quanto la riga che lo contiene. */
  inLinea?: boolean;
  /** Con `inLinea`: le cose da sistemare trovate dalla pagina. Il pulsante ne dice il numero e l'elenco si apre con quelle. */
  daSistemare?: { numero: number; bloccanti: number; elenco: ReactNode };
}
/** Shared, read-only presentation. Every consumer passes the same batch evaluation. */
export function ProntezzaPanel({ companyId, giorno, orders, byOrder, isPending, error, scopeConfirmed = true, onRefresh, onApri, azioneDi, compact = false, inLinea = false, daSistemare }: ProntezzaPanelProps) {
  const identity = `${companyId ?? ""}:${giorno}`;
  const contentId = useId();
  const [disclosure, setDisclosure] = useState({ identity, open: false });
  if (disclosure.identity !== identity) setDisclosure({ identity, open: false });
  const open = disclosure.identity === identity && disclosure.open;
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!compact || !open) return;
    const chiudi = () => setDisclosure({ identity, open: false });
    const fuori = (e: PointerEvent) => { if (sectionRef.current && !sectionRef.current.contains(e.target as Node)) chiudi(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") chiudi(); };
    document.addEventListener("pointerdown", fuori);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", fuori); document.removeEventListener("keydown", esc); };
  }, [compact, open, identity]);
  const [selection, setSelection] = useState<{ identity: string; filter: Filtro; page: number }>({ identity, filter: "tutti", page: 0 });
  const filter = selection.identity === identity ? selection.filter : "tutti";
  const rows = [...new Map(orders.map(order => [order.id, order])).values()].map(order => {
    const candidate = byOrder[order.id];
    const value = !isPending && !error && candidate?.companyId === companyId && candidate?.orderId === order.id && candidate?.giorno === giorno ? candidate : undefined;
    return { ...order, value, state: statoVisibile(value) };
  });
  const filtered = rows.filter(row => filter === "tutti" || (filter === "criticita" ? ["bloccato", "a_rischio"].includes(row.state) : filter === "pronti" ? row.state === "pronto" : ["con_riserva", "da_verificare", "dati_insufficienti"].includes(row.state)));
  // Nel riepilogo compatto le commesse senza dati né motivi non hanno niente da dire una per una: una riga sola.
  const categoria = (state: StatoProntezzaUI) => ["bloccato", "a_rischio"].includes(state) ? "criticita" : state === "pronto" ? "pronti" : "verifica";
  // Nel riepilogo compatto i filtri servono solo se c'è davvero da scegliere.
  const mostraFiltri = !compact || filter !== "tutti" || new Set(rows.map(row => categoria(row.state))).size > 1;
  const senzaDati = compact ? filtered.filter(row => row.state === "dati_insufficienti" && (!row.value || motiviVisibili(row.value).length === 0)) : [];
  const fontiMancanti = [...new Set(senzaDati.flatMap(row => (Object.keys(SOURCE_LABEL) as FonteProntezza[]).filter(f => row.value?.fonti[f]?.stato !== "ready")))].map(f => SOURCE_LABEL[f]);
  const elenco = senzaDati.length > 1 ? filtered.filter(row => !senzaDati.includes(row)) : filtered;
  const raggruppa = senzaDati.length > 1;
  const page = Math.min(selection.identity === identity ? selection.page : 0, Math.max(0, Math.ceil(elenco.length / PAGE_SIZE) - 1));
  const visible = elenco.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const ready = rows.filter(row => row.state === "pronto").length;
  const blocked = rows.filter(row => row.state === "bloccato").length;
  const risk = rows.filter(row => row.state === "a_rischio").length;
  const toVerify = rows.length - ready - blocked - risk;
  const current = !isPending && !error && scopeConfirmed && !!companyId;
  const summary = current ? [
    blocked ? `${blocked} ${blocked === 1 ? "bloccato" : "bloccati"}` : null,
    risk ? `${risk} a rischio` : null,
    toVerify ? `${toVerify} da verificare` : null,
    ready ? `${ready} ${ready === 1 ? "pronto verificato" : "pronti verificati"}` : null,
  ].filter(Boolean).join(" · ") : null;
  return <section ref={sectionRef} aria-label="Prontezza operativa" className={cn("rounded-xl border bg-background", inLinea ? "min-w-0 border-0 bg-transparent" : compact ? "relative border-slate-200 bg-slate-50/50" : "overflow-hidden shadow-sm")}>
    {compact && inLinea ? <button type="button" aria-expanded={open} aria-controls={contentId} onClick={() => setDisclosure({ identity, open: !open })}
      className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold ring-1 ring-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
        daSistemare?.bloccanti ? "bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:ring-rose-500/40"
          : daSistemare?.numero || !!error ? "bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-200 dark:ring-orange-500/40"
            : "bg-card font-medium text-slate-600 ring-border")}>
      {error ? <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> : isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        : daSistemare?.numero ? <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />}
      <span role={error && !open ? "alert" : undefined}>{error ? "Controlli non disponibili" : daSistemare?.numero ? <>Da controllare <span className="tabular-nums">{daSistemare.numero}</span></> : isPending ? "Verifica in corso…" : !scopeConfirmed ? "Fonti da verificare" : "Niente da controllare"}</span>
      {isPending && !!daSistemare?.numero && <span role="status" className="sr-only">Verifica in corso…</span>}
      <span className="sr-only">{open ? "Chiudi" : "Dettagli"}</span>
      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
    </button> : compact ? <div className="flex min-h-10 items-center justify-between gap-x-2 px-3 py-1 sm:gap-x-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 aria-label="Controlli della giornata" className="text-sm font-medium text-slate-700">Controlli<span className="max-sm:hidden"> della giornata</span></h2>
        {isPending ? <span role={open ? undefined : "status"} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Verifica in corso…</span>
          : error ? <span role={open ? undefined : "alert"} className="text-xs text-destructive">Controlli non disponibili</span>
            : !scopeConfirmed ? <span className="text-xs text-muted-foreground">Fonti da verificare</span>
              : !companyId ? <span className="text-xs text-muted-foreground">Seleziona un’azienda</span>
                : <span className={cn("text-xs tabular-nums", blocked ? "font-medium text-rose-700" : "text-muted-foreground")}>{summary || "Nessuna commessa nella giornata"}</span>}
      </div>
      <div className="flex items-center gap-1">
        {open && onRefresh && <Button size="sm" variant="ghost" onClick={() => void onRefresh()} disabled={isPending} className="h-8 gap-1.5 text-xs"><RefreshCw className={cn("h-3.5 w-3.5", isPending && "animate-spin")} aria-hidden="true" />Rivaluta</Button>}
        <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={contentId} onClick={() => setDisclosure({ identity, open: !open })} className="h-8 gap-1.5 text-xs">{open ? "Chiudi" : "Dettagli"}<ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" /></Button>
      </div>
    </div> : <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3 sm:px-5">
      <div><h2 className="text-sm font-semibold text-foreground">Prima di partire</h2><p className="mt-1 text-xs text-muted-foreground">Risorse e controlli della commessa per il giorno selezionato.</p></div>
      {onRefresh && <Button size="sm" variant="ghost" onClick={() => void onRefresh()} disabled={isPending} className="h-8 gap-1.5 text-xs"><RefreshCw className={cn("h-3.5 w-3.5", isPending && "animate-spin")} aria-hidden="true" />Rivaluta</Button>}
    </div>}
    <div id={contentId} hidden={compact && !open} className={cn(compact && "absolute inset-x-0 top-full z-40 mt-1 max-h-[min(65vh,30rem)] overflow-y-auto overscroll-contain rounded-xl border bg-background shadow-xl")} >
    {open && inLinea && <>
      {daSistemare?.elenco}
      <div className="flex items-center justify-between gap-2 px-4 pt-2 text-xs"><h3 className="font-semibold text-foreground">Commessa per commessa{current && summary && <span className="font-normal text-muted-foreground"> · {summary}</span>}</h3>
        {onRefresh && <Button size="sm" variant="ghost" onClick={() => void onRefresh()} disabled={isPending} className="h-7 gap-1.5 text-xs"><RefreshCw className={cn("h-3.5 w-3.5", isPending && "animate-spin")} aria-hidden="true" />Rivaluta</Button>}</div>
    </>}
    {(!compact || open) && (isPending ? <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Controllo le fonti autorizzate…</p> : error ? <p role="alert" className="p-4 text-sm text-destructive">Non riesco a verificare la prontezza. Nessun cantiere viene considerato pronto.</p> : !scopeConfirmed ? <p className="p-4 text-sm text-muted-foreground">Le commesse di questa giornata non sono ancora verificate. Nessun riepilogo precedente viene riutilizzato.</p> : !companyId ? <p className="p-4 text-sm text-muted-foreground">Seleziona un’azienda per verificare la giornata.</p> : orders.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nessuna commessa da verificare in questa giornata.</p> : <>
      {mostraFiltri && <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2">
        <div role="group" aria-label="Filtra per prontezza" className="flex flex-wrap gap-1">{FILTERS.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setSelection({ identity, filter: item.id, page: 0 })} className={cn("min-h-9 rounded-md px-2.5 text-xs font-medium transition-colors", filter === item.id ? "bg-background text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-background hover:text-foreground")}>{item.label}</button>)}</div>
        <span className="text-[11px] text-muted-foreground tabular-nums">{ready} pronti verificati · {rows.length} commesse</span>
      </div>}
      {visible.length === 0 && !raggruppa ? <p className="p-4 text-sm text-muted-foreground">Nessuna commessa con questo stato nelle informazioni verificate.</p> : <ul className="divide-y">
        {visible.map(row => <li key={`${identity}:${row.id}`}>
          <div className={cn(compact && "flex items-start")}>
          <details className={cn("group", compact && "min-w-0 flex-1")}>
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              <span className={cn("min-w-0 flex-1 break-words font-medium", compact ? "text-[13px]" : "text-sm")}>{row.label}</span><ProntezzaBadge value={row.value} />
            </summary>
            {row.value ? <ProntezzaDettaglio value={row.value} azioneDi={azioneDi ? motivo => azioneDi(row.id, motivo) : undefined} /> : <p className="border-t px-4 py-3 text-xs text-muted-foreground">Le fonti non sono ancora sufficienti per valutare questa commessa.</p>}
          </details>
          {compact && onApri && <Button size="sm" variant="ghost" className="mr-2 mt-2.5 h-8 gap-1 text-xs" aria-label={`Apri commessa ${row.label}`} onClick={() => onApri(row.id)}>Apri<ArrowRight className="h-3 w-3" aria-hidden="true" /></Button>}
          </div>
          {!compact && onApri && <div className="border-t border-dashed px-4 py-1.5 text-right"><Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => onApri(row.id)}>Apri commessa<ArrowRight className="h-3 w-3" aria-hidden="true" /></Button></div>}
        </li>)}
        {raggruppa && page === Math.max(0, Math.ceil(elenco.length / PAGE_SIZE) - 1) && <li className="px-4 py-2.5 text-xs">
          <p className="flex items-center gap-2"><ProntezzaBadge value={undefined} /><span className="text-muted-foreground">{senzaDati.length} commesse{fontiMancanti.length > 0 ? ` · da completare: ${fontiMancanti.join(", ").toLowerCase()}` : ""}</span></p>
          <ul aria-label="Commesse con dati insufficienti" className="mt-1.5 flex flex-wrap gap-1.5">{senzaDati.map(row => <li key={row.id}>{onApri
            ? <button type="button" aria-label={`Apri commessa ${row.label}`} onClick={() => onApri(row.id)} className="inline-flex min-h-0 items-center gap-1 rounded-md border bg-muted/30 px-2 py-1 font-medium hover:bg-muted">{row.label}<ArrowRight className="h-3 w-3" aria-hidden="true" /></button>
            : <span className="rounded-md border bg-muted/30 px-2 py-1 font-medium">{row.label}</span>}</li>)}</ul>
        </li>}
      </ul>}
      {elenco.length > PAGE_SIZE && <nav aria-label="Pagine della prontezza" className="flex items-center justify-between gap-3 border-t px-4 py-2 text-xs">
        <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setSelection({ identity, filter, page: page - 1 })}><ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Precedenti</Button>
        <span className="tabular-nums">{page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, elenco.length)} di {elenco.length}</span>
        <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE_SIZE >= elenco.length} onClick={() => setSelection({ identity, filter, page: page + 1 })}>Successive<ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" /></Button>
      </nav>}
    </>)}
    </div>
  </section>;
}
export { ProntezzaBadge as BadgeProntezza, ProntezzaDettaglio as DettaglioProntezza, ProntezzaPanel as RiepilogoProntezza };
