/**
 * AnalisiAcquisti — da chi compri, per quale commessa, quanto devi pagare e
 * se paghi lo stesso articolo a prezzi diversi.
 *
 * Una barra filtri comune (periodo, fornitore, commessa, categoria, tutto
 * nell'URL) e cinque schede: Panoramica, Fornitori, Commesse, Prezzi,
 * Scadenze. Importi senza IVA, tranne le rate da pagare (IVA compresa: è il
 * bonifico che parte). I conti stanno in `@/lib/procurement/spendAnalysis`
 * e nella funzione SQL `analisi_acquisti`.
 */

import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { useIsMobile } from "@/hooks/use-mobile";
import { Fragment, type ReactNode, useId, useMemo, useState } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { COLORI_GRAFICO, Comparsa, PillolaVariazione, StatGrafico, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, idSvg } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useProcurementAnalysis } from "@/hooks/useProcurementAnalysis";
import { usePermissions } from "@/hooks/usePermissions";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { BarraElenco, ColonneInBarra, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { FattureDaSistemare } from "@/components/fatturazione/FattureDaSistemare";
import { MisuraAcquisti } from "@/components/acquisti/MisuraAcquisti";
import { TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { formatCurrency, formatCurrencyCompact, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  formatVariazione,
  periodoDaScelta,
  variazione,
  type AnalisiAcquistiDati,
  type FiltriAnalisi,
  type FornitoreAnalisi,
  type SceltaPeriodo,
} from "@/lib/procurement/spendAnalysis";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  CalendarClock,
  Check,
  ChevronsUpDown,
  LayoutDashboard,
  ListChecks,
  PiggyBank,
  RefreshCw,
  Search,
  Tags,
  Truck,
  X,
  Zap,
} from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useGraficiRicordati } from "@/hooks/useGraficiRicordati";
import { BottoneGrafici } from "@/components/shared/BottoneGrafici";

const eur0 = (v: number) =>
  new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v);

const SCHEDE = ["panoramica", "fornitori", "commesse", "prezzi", "scadenze", "da-sistemare", "automazioni"] as const;
type Scheda = (typeof SCHEDE)[number];

const NOMI_SCHEDE = {
  panoramica: ["Panoramica", LayoutDashboard],
  fornitori: ["Fornitori", Truck],
  commesse: ["Commesse", Building2],
  prezzi: ["Prezzi", Tags],
  scadenze: ["Scadenze", CalendarClock],
  "da-sistemare": ["Da sistemare", ListChecks],
  automazioni: ["Automazioni", Zap],
} as const;

/** Schede che leggono gli stessi numeri e gli stessi filtri: la testa della pagina resta identica. */
const CON_FILTRI: readonly Scheda[] = ["panoramica", "fornitori", "commesse", "scadenze"];

const PERIODI: Array<{ id: SceltaPeriodo; label: string }> = [
  { id: "anno", label: "Anno in corso" },
  { id: "12mesi", label: "Ultimi 12 mesi" },
  { id: "annoScorso", label: "Anno scorso" },
  { id: "personalizzato", label: "Personalizzato" },
];

const NESSUNA = "nessuna";

// ───────────────────────── Pezzi comuni ─────────────────────────

function Errore({ onRiprova }: { onRiprova: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
      <span className="flex-1">{t("Non sono riuscito a leggere i dati. Controlla la connessione e riprova.")}</span>
      <Button size="sm" variant="outline" onClick={onRiprova}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> {t("Riprova")}
      </Button>
    </div>
  );
}

function Vuoto({ titolo, guida }: { titolo: string; guida: string }) {
  return (
    <div data-vuoto className="rounded-lg border border-dashed px-4 py-8 text-center">
      <p className="text-sm font-medium">{titolo}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{guida}</p>
    </div>
  );
}

function Sezione({ titolo, destra, children, className }: { titolo: string; destra?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card", className)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">{titolo}</h2>
        {destra}
      </header>
      <div className="p-3 sm:p-4">{children}</div>
    </section>
  );
}

/** L'elenco di una scheda: il titolo sta già nella scheda, qui comincia la tabella. */
function Elenco({ children }: { children: React.ReactNode }) {
  return <section className="min-w-0 overflow-hidden rounded-xl border bg-card p-3 sm:p-0 [&_[data-vuoto]]:sm:m-4">{children}</section>;
}

/** Tabella che scorre dentro il suo riquadro (mai la pagina) sul telefono. */
function Scorre({ children }: { children: React.ReactNode }) {
  return <div className="-mx-3 overflow-x-auto sm:mx-0">{children}</div>;
}

/** Scelta da un elenco lungo, con ricerca (fornitori, commesse). */
function SceltaConRicerca({
  valore,
  onCambia,
  opzioni,
  tutti,
  segnaposto,
  extra,
}: {
  valore: string | null;
  onCambia: (v: string | null) => void;
  opzioni: Array<{ id: string; label: string; sotto?: string | null }>;
  tutti: string;
  segnaposto: string;
  extra?: { id: string; label: string };
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [cerca, setCerca] = useState("");
  const scelta = valore === extra?.id ? extra?.label : opzioni.find((o) => o.id === valore)?.label;
  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    const l = q ? opzioni.filter((o) => `${o.label} ${o.sotto ?? ""}`.toLowerCase().includes(q)) : opzioni;
    return l.slice(0, 60);
  }, [opzioni, cerca]);
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={aperto} className="h-8 w-full justify-between text-xs font-normal sm:w-auto sm:max-w-[200px]">
          <span className={cn("truncate", !scelta && "text-muted-foreground")}>{scelta ?? tutti}</span>
          <ChevronsUpDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={segnaposto} value={cerca} onValueChange={setCerca} />
          <CommandList>
            <CommandEmpty>{t("Nessun risultato.")}</CommandEmpty>
            <CommandGroup>
              <CommandItem value="__tutti" onSelect={() => { onCambia(null); setAperto(false); }}>
                <Check className={cn("mr-2 h-3.5 w-3.5", valore ? "opacity-0" : "opacity-100")} /> {tutti}
              </CommandItem>
              {extra && !cerca.trim() && (
                <CommandItem value={extra.id} onSelect={() => { onCambia(extra.id); setAperto(false); }}>
                  <Check className={cn("mr-2 h-3.5 w-3.5", valore === extra.id ? "opacity-100" : "opacity-0")} /> {extra.label}
                </CommandItem>
              )}
              {filtrate.map((o) => (
                <CommandItem key={o.id} value={o.id} onSelect={() => { onCambia(o.id); setAperto(false); }}>
                  <Check className={cn("mr-2 h-3.5 w-3.5 shrink-0", valore === o.id ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.sotto && <span className="block truncate text-[11px] text-muted-foreground">{o.sotto}</span>}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** La variazione in percento (null se l'anno prima era zero). La spesa che sale non è né bene né male: pillola grigia. */
function pctVar(ora: number, prima: number): number | null {
  const v = variazione(ora, prima);
  return v == null ? null : v * 100;
}

function nomeCommessa(codice: string | null, cliente: string | null): string {
  return [codice, cliente].filter(Boolean).join(" · ") || "Commessa senza codice";
}

function linkFornitore(supplierId: string | null): string | null {
  return supplierId ? `/azienda/impostazioni/fornitori?tab=operativo&fornitore=${encodeURIComponent(supplierId)}` : null;
}

// ───────────────────────── Schede ─────────────────────────

function GraficoMesi({ dati }: { dati: AnalisiAcquistiDati }) {
  const t = useT();
  const [serie, setSerie] = useState<"ordinato" | "fatturato">("ordinato");
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const righe = dati.mesi.map((m) => {
    const [a, mm] = m.mese.split("-").map(Number);
    const data = new Date(a, mm - 1, 1);
    return {
      etichetta: data.toLocaleDateString(intlCampo(), { month: "short", year: "2-digit" }),
      lungo: data.toLocaleDateString(intlCampo(), { month: "long", year: "numeric" }),
      questo: serie === "ordinato" ? m.ordinato : m.fatturato,
      prima: serie === "ordinato" ? m.ordinatoAnnoPrima : m.fatturatoAnnoPrima,
    };
  });
  const vuoto = righe.every((r) => r.questo === 0 && r.prima === 0);
  const totale = righe.reduce((s, r) => s + r.questo, 0);
  const totalePrima = righe.reduce((s, r) => s + r.prima, 0);
  const caro = righe.reduce((x, r) => (r.questo > x.questo ? r : x), righe[0] ?? { questo: 0, lungo: "", etichetta: "", prima: 0 });
  return (
    <Sezione
      titolo={t("Spesa mese per mese (senza IVA)")}
      destra={
        <div className="flex rounded-md border p-0.5 text-xs">
          {(["ordinato", "fatturato"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSerie(s)}
              className={cn("rounded px-2 py-0.5", serie === s ? "bg-muted font-medium" : "text-muted-foreground")}
            >
              {s === "ordinato" ? t("Ordinato") : t("Fatturato")}
            </button>
          ))}
        </div>
      }
    >
      {vuoto ? (
        <Vuoto titolo={t("Nessuna spesa nel periodo")} guida={t("Il grafico si riempie con gli ordini d'acquisto e le fatture ricevute.")} />
      ) : (
        <>
          <div className="mb-3 grid grid-cols-3 gap-3 max-[379px]:grid-cols-2 rounded-xl border bg-muted/30 px-3 py-2">
            <StatGrafico etichetta={t("Mese più caro")} valore={formatCurrencyCompact(caro.questo)} nota={caro.lungo} />
            <StatGrafico etichetta={t("Totale")} valore={formatCurrencyCompact(totale)} nota={serie === "ordinato" ? t("ordinato nel periodo") : t("fatturato nel periodo")} />
            <StatGrafico
              etichetta={t("Anno prima")}
              valore={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {formatCurrencyCompact(totalePrima)}
                  <PillolaVariazione pct={pctVar(totale, totalePrima)} neutra titolo={t("Questo periodo rispetto all'anno prima")} />
                </span>
              }
              nota={t("stessi mesi")}
            />
          </div>
          <div className="h-56 sm:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={righe} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%">
                {defsGrafico(id, { questo: COLORI_GRAFICO.blu, prima: COLORI_GRAFICO.viola })}
                <CartesianGrid vertical={false} fill={`url(#${id}-punti)`} stroke="hsl(var(--border))" strokeDasharray="4 6" />
                <XAxis dataKey="etichetta" tickLine={false} axisLine={false} tick={TESTO_ASSE} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} tick={TESTO_ASSE} width={60} tickFormatter={euroAsse} />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
                  content={(p) => (
                    <TooltipScheda
                      active={p.active}
                      payload={p.payload as never}
                      label={(p.payload?.[0]?.payload as { lungo?: string } | undefined)?.lungo ?? p.label}
                    />
                  )}
                />
                {/* L'anno prima è lo sfondo (area), quest'anno sono le barre davanti. */}
                <Area
                  type="monotone"
                  dataKey="prima"
                  name={t("Stesso mese, anno prima")}
                  stroke={COLORI_GRAFICO.viola}
                  strokeOpacity={0.6}
                  strokeDasharray="4 4"
                  fill={`url(#${id}-sfuma-prima)`}
                  isAnimationActive={!fermo}
                  animationDuration={900}
                  dot={false}
                />
                <Bar
                  dataKey="questo"
                  name={t("Periodo scelto")}
                  fill={`url(#${id}-barra-questo)`}
                  radius={[5, 5, 2, 2]}
                  maxBarSize={22}
                  isAnimationActive={!fermo}
                  animationDuration={800}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: COLORI_GRAFICO.blu }} /> {t("Periodo scelto")}</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded" style={{ background: COLORI_GRAFICO.viola }} /> {t("Stesso mese, anno prima")}</span>
          </div>
        </>
      )}
    </Sezione>
  );
}

// Otto colori distinti: sette categorie più «Altre» (grigio, sempre l'ultima).
const COLORI_CATEGORIE = [
  COLORI_GRAFICO.blu, COLORI_GRAFICO.arancio, COLORI_GRAFICO.verde, COLORI_GRAFICO.viola,
  COLORI_GRAFICO.rosso, "hsl(190 80% 42%)", "hsl(330 75% 55%)", "hsl(var(--muted-foreground))",
];

/**
 * Dove va la spesa: ciambella per categoria del fornitore e, accanto, le
 * stesse categorie in barre con l'importo (fanno da legenda). I fornitori
 * stanno già nella tabella qui sotto. Solo da scrivania.
 */
function DoveVaLaSpesa({ dati }: { dati: AnalisiAcquistiDati }) {
  const t = useT();
  const fermo = usePreferisceMenoMovimento();
  const cat = dati.categorie.slice(0, 7).map((c) => ({ nome: c.categoria, valore: c.ordinato }));
  const resto = dati.categorie.slice(7).reduce((s, c) => s + c.ordinato, 0);
  if (resto > 0) cat.push({ nome: t("Altre categorie"), valore: resto });
  const tot = cat.reduce((s, c) => s + c.valore, 0);
  if (cat.length < 2 || tot <= 0) return null;
  const max = Math.max(...cat.map((c) => c.valore));
  const colore = (i: number) => COLORI_CATEGORIE[i % COLORI_CATEGORIE.length];
  return (
    <Sezione titolo={t("Dove va la spesa: ordinato per categoria del fornitore")}>
      <div className="grid gap-5 md:grid-cols-[200px_minmax(0,1fr)] md:items-center">
        <div className="relative h-[180px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={cat} dataKey="valore" nameKey="nome" innerRadius={56} outerRadius={84} paddingAngle={2} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={!fermo} animationDuration={800}>
                {cat.map((c, i) => <Cell key={c.nome} fill={colore(i)} />)}
              </Pie>
              <Tooltip content={(p) => <TooltipScheda active={p.active} payload={(p.payload ?? []).map((x) => ({ ...x, color: (x.payload as { fill?: string } | undefined)?.fill })) as never} label={t("Categoria")} />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Ordinato")}</span>
            <span className="text-sm font-bold tabular-nums">{formatCurrencyCompact(tot)}</span>
          </div>
        </div>
        <ol className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
          {cat.map((c, i) => (
            <li key={c.nome} className="text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colore(i) }} />
                  <span className="truncate font-medium">{c.nome}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <strong>{formatCurrencyCompact(c.valore)}</strong>
                  <span className="ml-1.5 text-muted-foreground">{Math.round((c.valore / tot) * 100)}%</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="cg-barra-cresce h-full rounded-full" style={{ width: `${Math.max(2, (c.valore / max) * 100)}%`, background: colore(i), animationDelay: `${250 + i * 70}ms` }} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Sezione>
  );
}

/** Quanto c'è da pagare, scaduto e nei prossimi 30 giorni. */
function DaPagare({ scaduto, scadutoN, prossimi, prossimiN, onApri, fornitori }: { scaduto: number; scadutoN: number; prossimi: number; prossimiN: number; onApri: () => void; fornitori: FornitoreAnalisi[] }) {
  const t = useT();
  const tot = scaduto + prossimi;
  // Chi aspetta di più: i fornitori con lo scaduto più alto.
  const chiAspetta = fornitori.filter((f) => f.scaduto > 0).sort((a, b) => b.scaduto - a.scaduto).slice(0, 4);
  return (
    <div className="flex flex-col eic-riepilogo p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("Da pagare entro 30 giorni")}</p>
        <button type="button" onClick={onApri} className="text-[11px] font-medium text-primary underline-offset-2 hover:underline">{t("Scadenze →")}</button>
      </div>
      <p className="mt-1 text-xl font-bold tabular-nums tracking-tight">{formatCurrencyCompact(tot)}</p>
      <p className="text-xs text-muted-foreground">{t("IVA compresa, dallo scadenzario")}</p>
      {tot > 0 && (
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="cg-barra-cresce bg-gradient-to-r from-red-500 to-rose-400" style={{ width: `${(scaduto / tot) * 100}%` }} />
          <div className="cg-barra-cresce bg-gradient-to-r from-amber-400 to-yellow-300" style={{ width: `${(prossimi / tot) * 100}%`, animationDelay: "350ms" }} />
        </div>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div>
          <dt className="flex items-center gap-1.5 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-red-500" />{t("Scaduto")}</dt>
          <dd className="font-semibold tabular-nums">{formatCurrency(scaduto)}</dd>
          <dd className="text-muted-foreground">{t("{scadutoN} rate", { scadutoN: String(scadutoN ?? "") })}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-muted-foreground"><span className="h-2 w-2 rounded-full bg-amber-400" />{t("Prossimi 30 giorni")}</dt>
          <dd className="font-semibold tabular-nums">{formatCurrency(prossimi)}</dd>
          <dd className="text-muted-foreground">{t("{prossimiN} rate", { prossimiN: String(prossimiN ?? "") })}</dd>
        </div>
      </dl>
      {chiAspetta.length > 0 && (
        <div className="mt-3 border-t border-border pt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("Chi aspetta di più")}</p>
          <ul className="space-y-1.5 text-xs">
            {chiAspetta.map((f) => (
              <li key={f.chiave} className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-foreground">{f.nome}</span>
                <span className="shrink-0 font-semibold tabular-nums text-red-600 dark:text-red-300">{formatCurrencyCompact(f.scaduto)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

type Colonna = "nome" | "ordinato" | "fatturato" | "ordinatoNonFatturato" | "scaduto" | "ultimoAcquisto";

function Intestazione({
  col,
  children,
  destra = true,
  compatta,
  ordine,
  onOrdina,
}: {
  col: Colonna;
  children: React.ReactNode;
  destra?: boolean;
  compatta: boolean;
  ordine: { col: Colonna; giu: boolean };
  onOrdina: (col: Colonna) => void;
}) {
  return (
    <TableHead className={cn(destra && "text-right")}>
      {compatta ? (
        children
      ) : (
        <button
          type="button"
          className={cn("inline-flex items-center gap-1 hover:text-foreground", ordine.col === col && "text-foreground")}
          onClick={() => onOrdina(col)}
        >
          {children}
          {ordine.col === col && (ordine.giu ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
        </button>
      )}
    </TableHead>
  );
}

function inOrdine(chiavi: string[], celle: Record<string, ReactNode>) {
  return chiavi.map((k) => <Fragment key={k}>{celle[k]}</Fragment>);
}

function TabellaFornitori({ righe, compatta = false, cerca = "", postoColonne }: { righe: FornitoreAnalisi[]; compatta?: boolean; cerca?: string; postoColonne?: HTMLElement | null }) {
  const tr = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const [ordine, setOrdine] = useState<{ col: Colonna; giu: boolean }>({ col: "ordinato", giu: true });
  const [tutti, setTutti] = useState(false);

  const ordinate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    const l = q ? righe.filter((r) => `${r.nome} ${r.piva ?? ""}`.toLowerCase().includes(q)) : righe;
    const segno = ordine.giu ? -1 : 1;
    return [...l].sort((a, b) => {
      const va = a[ordine.col] ?? "";
      const vb = b[ordine.col] ?? "";
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * segno;
      return String(va).localeCompare(String(vb), "it") * segno;
    });
  }, [righe, cerca, ordine]);
  const visibili = compatta ? ordinate.slice(0, 5) : tutti ? ordinate : ordinate.slice(0, 10);

  // Colonne a scelta (07/12/2026); la vista compatta del riepilogo resta fissa.
  const colonneFornitori = useColonneTabella("analisi_acquisti_fornitori", [
    { chiave: "nome", etichetta: tr("Fornitore"), fissa: true, ancorata: "inizio" },
    { chiave: "categoria", etichetta: tr("Categoria") },
    { chiave: "documenti", etichetta: tr("Ordini e fatture") },
    { chiave: "ordinato", etichetta: tr("Ordinato") },
    { chiave: "fatturato", etichetta: tr("Fatturato") },
    { chiave: "nonFatturato", etichetta: tr("Ordinato non fatturato") },
    { chiave: "scaduto", etichetta: tr("Scaduto") },
    { chiave: "ultimo", etichetta: tr("Ultimo acquisto") },
  ]);
  const chiavi = compatta ? ["nome", "ordinato", "fatturato", "scaduto"] : colonneFornitori.colonne.map((c) => c.chiave);

  const intestazione = { compatta, ordine, onOrdina: (col: Colonna) => setOrdine((o) => ({ col, giu: o.col === col ? !o.giu : col !== "nome" })) };

  return (
    <>
      {telefono ? (
        <ElencoTelefono etichetta={tr("Fornitori")}>
          {visibili.map((r) => (
            <RigaElenco key={r.chiave} titolo={r.nome} href={linkFornitore(r.supplierId) ?? undefined}
              nota={note(r.supplierId ? r.categoria : tr("Non in anagrafica fornitori"), tr("{numeroOrdini} ordini · {numeroFatture} fatture", { numeroOrdini: String(r.numeroOrdini ?? ""), numeroFatture: String(r.numeroFatture ?? "") }))}
              altraNota={compatta ? undefined : note(r.ordinatoNonFatturato > 0.5 && `${tr("Ordinato non fatturato")} ${formatCurrency(r.ordinatoNonFatturato)}`, r.ultimoAcquisto && `${tr("Ultimo acquisto")} ${formatDateIt(r.ultimoAcquisto)}`)}
              valore={r.ordinato ? formatCurrency(r.ordinato) : "—"}
              stato={r.scaduto > 0 ? <StatoRiga tono="rosso">{tr("Scaduto")} {formatCurrency(r.scaduto)}</StatoRiga> : r.fatturato ? `${tr("Fatturato")} ${formatCurrency(r.fatturato)}` : null} />
          ))}
        </ElencoTelefono>
      ) : <>
      {!compatta && <ColonneInBarra colonne={colonneFornitori} posto={postoColonne ?? null} />}
      <Scorre>
        <Table className="min-w-[640px] [&_td]:px-3 [&_th]:px-3">
          <TableHeader>
            <TableRow>
              {inOrdine(chiavi, {
                nome: <Intestazione {...intestazione} col="nome" destra={false}>{tr("Fornitore")}</Intestazione>,
                categoria: <TableHead>{tr("Categoria")}</TableHead>,
                documenti: <TableHead>{tr("Ordini e fatture")}</TableHead>,
                ordinato: <Intestazione {...intestazione} col="ordinato">{tr("Ordinato")}</Intestazione>,
                fatturato: <Intestazione {...intestazione} col="fatturato">{tr("Fatturato")}</Intestazione>,
                nonFatturato: <Intestazione {...intestazione} col="ordinatoNonFatturato">{tr("Ordinato non fatturato")}</Intestazione>,
                scaduto: <Intestazione {...intestazione} col="scaduto">{tr("Scaduto")}</Intestazione>,
                ultimo: <Intestazione {...intestazione} col="ultimoAcquisto">{tr("Ultimo acquisto")}</Intestazione>,
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibili.map((r) => {
              const link = linkFornitore(r.supplierId);
              return (
                <TableRow
                  key={r.chiave}
                  className={cn(link && "cursor-pointer")}
                  onClick={link ? () => navigate(link) : undefined}
                  title={link ? tr("Apri la scheda del fornitore: ordini, scadenze e pagamenti") : undefined}
                >
                  {inOrdine(chiavi, {
                  nome: <TableCell className="max-w-[260px]">
                    <span className="block truncate font-medium" title={r.nome}>{r.nome}</span>
                  </TableCell>,
                  categoria: <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">{r.supplierId ? r.categoria ?? "—" : tr("Non in anagrafica fornitori")}</TableCell>,
                  documenti: <TableCell className="text-xs text-muted-foreground">{tr("{numeroOrdini} ordini · {numeroFatture} fatture", { numeroOrdini: String(r.numeroOrdini ?? ""), numeroFatture: String(r.numeroFatture ?? "") })}</TableCell>,
                  ordinato: <TableCell className="text-right tabular-nums">{r.ordinato ? formatCurrency(r.ordinato) : "—"}</TableCell>,
                  fatturato: <TableCell className="text-right tabular-nums">{r.fatturato ? formatCurrency(r.fatturato) : "—"}</TableCell>,
                  nonFatturato: <TableCell className="text-right tabular-nums">{r.ordinatoNonFatturato > 0.5 ? formatCurrency(r.ordinatoNonFatturato) : "—"}</TableCell>,
                  scaduto: <TableCell className={cn("text-right tabular-nums", r.scaduto > 0 && "font-medium text-red-600")}>{r.scaduto > 0 ? formatCurrency(r.scaduto) : "—"}</TableCell>,
                  ultimo: <TableCell className="text-right text-xs text-muted-foreground">{r.ultimoAcquisto ? formatDateIt(r.ultimoAcquisto) : "—"}</TableCell>,
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Scorre>
      </>}
      {!compatta && ordinate.length > 10 && (
        <Button variant="ghost" size="sm" className="m-2" onClick={() => setTutti((t) => !t)}>
          {tutti ? tr("Mostra solo i primi 10") : tr("Mostra tutti ({n})", { n: ordinate.length })}
        </Button>
      )}
    </>
  );
}

function TabellaCommesse({ dati, compatta = false }: { dati: AnalisiAcquistiDati; compatta?: boolean }) {
  const t = useT();
  const righe = compatta ? dati.commesse.filter((c) => c.orderId).slice(0, 5) : dati.commesse;
  const telefono = useIsMobile();
  if (telefono) return (
    <ElencoTelefono etichetta={t("Commesse")}>
      {righe.map((c) => (
        <RigaElenco key={c.orderId ?? NESSUNA} href={c.orderId ? `/azienda/ordini/${c.orderId}` : undefined}
          titolo={c.orderId ? (c.codice || c.cliente ? nomeCommessa(c.codice, c.cliente) : t("Commessa senza codice")) : <StatoRiga tono="arancio">{t("Senza commessa")}</StatoRiga>}
          nota={c.numeroOrdini === 1 ? t("{n} ordine", { n: 1 }) : t("{n} ordini", { n: c.numeroOrdini })}
          valore={c.ordinato ? formatCurrency(c.ordinato) : "—"}
          stato={c.fatturato ? `${t("Fatturato")} ${formatCurrency(c.fatturato)}` : null} />
      ))}
    </ElencoTelefono>
  );
  return (
    <Scorre>
      <Table className="min-w-[520px] [&_td]:px-3 [&_th]:px-3">
        <TableHeader>
          <TableRow>
            <TableHead>{t("Commessa")}</TableHead>
            <TableHead className="text-right">{t("Ordinato")}</TableHead>
            <TableHead className="text-right">{t("Fatturato")}</TableHead>
            {!compatta && <TableHead className="text-right">{t("Ordini")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((c) => (
            <TableRow key={c.orderId ?? NESSUNA}>
              <TableCell className="max-w-[280px]">
                {c.orderId ? (
                  <Link to={`/azienda/ordini/${c.orderId}`} className="block truncate font-medium hover:underline">
                    {c.codice || c.cliente ? nomeCommessa(c.codice, c.cliente) : t("Commessa senza codice")}
                  </Link>
                ) : (
                  <span className="font-medium text-orange-700 dark:text-orange-300" title={t("Ordini senza commessa e fatture non collegate a un ordine")}>{t("Senza commessa")}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{c.ordinato ? formatCurrency(c.ordinato) : "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{c.fatturato ? formatCurrency(c.fatturato) : "—"}</TableCell>
              {!compatta && <TableCell className="text-right tabular-nums">{c.numeroOrdini}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Scorre>
  );
}

// ───────────────────────── Pagina ─────────────────────────

export default function AnalisiAcquisti() {
  const tr = useT();
  const isMobile = useIsMobile();
  // Grafici chiusi di partenza: in cima i numeri, poi fornitori e commesse (25/11/2026).
  const [graficiAperti, setGraficiAperti] = useGraficiRicordati("analisi-acquisti");
  const [params, setParams] = useSearchParams();
  const permessi = usePermissions();

  const scheda: Scheda = (SCHEDE as readonly string[]).includes(params.get("scheda") ?? "") ? (params.get("scheda") as Scheda) : "panoramica";
  const sceltaPeriodo: SceltaPeriodo = PERIODI.some((p) => p.id === params.get("periodo")) ? (params.get("periodo") as SceltaPeriodo) : "anno";
  const dalUrl = params.get("dal") ?? "";
  const alUrl = params.get("al") ?? "";
  const periodo = useMemo(() => periodoDaScelta(sceltaPeriodo, new Date(), { dal: dalUrl, al: alUrl }), [sceltaPeriodo, dalUrl, alUrl]);
  const filtri: FiltriAnalisi = {
    fornitoreId: params.get("fornitore"),
    commessaId: params.get("commessa"),
    categoria: params.get("categoria"),
  };
  const filtriAttivi = sceltaPeriodo !== "anno" || !!filtri.fornitoreId || !!filtri.commessaId || !!filtri.categoria;

  const imposta = (modifiche: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(modifiche)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );

  const { analisiQuery, anagraficheQuery, prezziQuery, firmaQuery } = useProcurementAnalysis(periodo, filtri);
  const dati = analisiQuery.data?.analisi;
  const t = dati?.totali;
  // Con una commessa scelta «Senza commessa» non c'entra: si guarda solo quel lavoro.
  const senzaCommessa = t && !filtri.commessaId ? t.senzaCommessa : 0;
  const [cercaFornitore, setCercaFornitore] = useState("");
  const [postoColonne, setPostoColonne] = useState<HTMLElement | null>(null);
  const benchmarks = prezziQuery.data?.benchmarks ?? [];
  const firma = firmaQuery.data ?? null;

  const opzioniFornitori = useMemo(
    () =>
      (anagraficheQuery.data?.fornitori ?? [])
        .map((f) => ({ id: f.id, label: (f.name ?? "").trim() || tr("Fornitore senza nome"), sotto: f.product_category }))
        .sort((a, b) => a.label.localeCompare(b.label, "it")),
    [anagraficheQuery.data],
  );
  const opzioniCommesse = useMemo(
    () =>
      (anagraficheQuery.data?.commesse ?? [])
        .map((c) => ({ id: c.id, label: c.order_code || c.client_name || tr("Commessa senza codice"), sotto: c.order_code ? c.client_name : null }))
        .sort((a, b) => b.label.localeCompare(a.label, "it", { numeric: true })),
    [anagraficheQuery.data],
  );
  const categorie = useMemo(
    () => [...new Set((anagraficheQuery.data?.fornitori ?? []).map((f) => (f.product_category ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it")),
    [anagraficheQuery.data],
  );

  // «Sola lettura» solo per chi davvero non può cambiare ordini né fornitori.
  const solaLettura = !permessi.canEditOrders && !permessi.canEditSettingsSuppliers;

  const caricaAnalisi = (contenuto: (d: AnalisiAcquistiDati) => React.ReactNode, altezza = "h-48") =>
    analisiQuery.isError ? (
      <Errore onRiprova={() => analisiQuery.refetch()} />
    ) : analisiQuery.isLoading || !dati ? (
      <Skeleton className={cn("w-full rounded-xl", altezza)} />
    ) : (
      contenuto(dati)
    );

  const conFiltri = CON_FILTRI.includes(scheda);
  const apriScadenze = () => imposta({ scheda: "scadenze" });
  const periodoScelto = (
    <Select value={sceltaPeriodo} onValueChange={(v) => imposta({ periodo: v === "anno" ? null : v, ...(v === "personalizzato" ? { dal: periodo.dal, al: periodo.al } : { dal: null, al: null }) })}>
      <SelectTrigger className="h-8 w-auto gap-1 text-xs" aria-label={tr("Periodo")} title={`${formatDateIt(periodo.dal)} – ${formatDateIt(periodo.al)}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PERIODI.map((p) => (
          <SelectItem key={p.id} value={p.id}>{tr(p.label)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const date = sceltaPeriodo === "personalizzato" && (
    <div className="flex w-full items-center gap-1.5 sm:w-auto">
      <Input type="date" aria-label={tr("Dal")} value={periodo.dal} onChange={(e) => e.target.value && imposta({ dal: e.target.value })} className="h-8 flex-1 text-xs sm:w-[130px]" />
      <span className="text-xs text-muted-foreground">→</span>
      <Input type="date" aria-label={tr("Al")} value={periodo.al} onChange={(e) => e.target.value && imposta({ al: e.target.value })} className="h-8 flex-1 text-xs sm:w-[130px]" />
    </div>
  );
  const azzera = filtriAttivi && (
    <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs" onClick={() => imposta({ periodo: null, dal: null, al: null, fornitore: null, commessa: null, categoria: null })}>
      <X className="mr-1 h-3.5 w-3.5" /> {tr("Azzera filtri")}
    </Button>
  );
  const caricaNumeri = analisiQuery.isLoading || (!t && !analisiQuery.isError);

  return (
    <PaginaAzienda
      titolo={tr("Analisi Acquisti")}
      icona={BarChart3}
      schede={{
        label: tr("Analisi Acquisti"),
        voci: SCHEDE.map((id) => ({ id, label: tr(NOMI_SCHEDE[id][0]), icon: NOMI_SCHEDE[id][1] })),
        scelta: scheda,
        onCambia: (v) => imposta({ scheda: v === "panoramica" ? null : v }),
        fitta: true,
      }}
      filtri={solaLettura && <Badge variant="secondary" className="font-normal">{tr("Sola lettura")}</Badge>}
      azioni={scheda === "panoramica" && !isMobile && <BottoneGrafici aperti={graficiAperti} onCambia={setGraficiAperti} />}
    >
      {conFiltri && !analisiQuery.isError && (isMobile ? (
        <KpiMobili voci={[
          { label: tr("Ordinato"), valore: t ? formatCurrencyCompact(t.ordinato) : "—", tono: "text-[color:var(--blu)]" },
          { label: tr("Fatturato"), valore: t ? formatCurrencyCompact(t.fatturato) : "—", tono: "text-[color:var(--blu)]" },
          { label: tr("Scaduto"), valore: t ? formatCurrencyCompact(t.scaduto) : "—", tono: t && t.scaduto > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]", onClick: apriScadenze },
          { label: tr("In scadenza 30 gg"), valore: t ? formatCurrencyCompact(t.inScadenza30) : "—", tono: "text-[color:var(--blu)]", onClick: apriScadenze },
          ...(senzaCommessa > 0.5 ? [{ label: tr("Senza commessa"), valore: formatCurrencyCompact(senzaCommessa), tono: "text-orange-700 dark:text-orange-300", onClick: () => imposta({ scheda: "commesse" }) }] : []),
        ]} />
      ) : (
        <OperationalSummary compatto fascia label={tr("Analisi Acquisti")} title={tr("Riepilogo")} icon={BarChart3}
          note={tr("Da chi compri, per quale commessa e quanto devi pagare. Importi senza IVA.")} destra={periodoScelto}>
          <OperationalSummaryMetric label={tr("Ordinato")} tone="blue" isLoading={caricaNumeri}
            value={t ? <>{eur0(t.ordinato)} <PillolaVariazione pct={pctVar(t.ordinato, t.annoPrima.ordinato)} neutra titolo={tr("Rispetto allo stesso periodo dell'anno prima")} /></> : ""}
            hint={t ? formatVariazione(variazione(t.ordinato, t.annoPrima.ordinato)) ?? tr("{n} ordini", { n: t.numeroOrdini }) : undefined} />
          <OperationalSummaryMetric label={tr("Fatturato")} tone="blue" isLoading={caricaNumeri}
            value={t ? <>{eur0(t.fatturato)} <PillolaVariazione pct={pctVar(t.fatturato, t.annoPrima.fatturato)} neutra titolo={tr("Rispetto allo stesso periodo dell'anno prima")} /></> : ""}
            hint={t ? formatVariazione(variazione(t.fatturato, t.annoPrima.fatturato)) ?? tr("{n} fatture", { n: t.numeroFatture }) : undefined} />
          <OperationalSummaryMetric label={tr("Scaduto")} tone="orange" isLoading={caricaNumeri} value={t ? eur0(t.scaduto) : ""} onClick={apriScadenze} active={scheda === "scadenze"}
            hint={!t ? undefined : t.scadutoConteggio > 0 ? tr("{n} rate · IVA compresa", { n: t.scadutoConteggio }) : tr("Nessuna voce scaduta nello scadenzario")} />
          <OperationalSummaryMetric label={tr("In scadenza 30 gg")} tone="blue" isLoading={caricaNumeri} value={t ? eur0(t.inScadenza30) : ""} onClick={apriScadenze} active={scheda === "scadenze"}
            hint={!t ? undefined : t.inScadenza30Conteggio > 0 ? tr("{n} rate · IVA compresa", { n: t.inScadenza30Conteggio }) : tr("Nessuna voce nello scadenzario")} />
          {senzaCommessa > 0.5 && (
            <OperationalSummaryMetric label={tr("Senza commessa")} tone="orange" value={eur0(senzaCommessa)} onClick={() => imposta({ scheda: "commesse" })} active={scheda === "commesse"}
              hint={tr("{importo} di acquisti senza commessa: non finiscono nel margine di nessun lavoro.", { importo: formatCurrency(senzaCommessa) })} />
          )}
        </OperationalSummary>
      ))}

      {/* Da telefono solo il periodo: i filtri fini sono da scrivania. */}
      {conFiltri && (isMobile ? (
        <div className="flex flex-wrap items-center gap-2">{periodoScelto}{azzera}{date}</div>
      ) : (
        <BarraElenco label={tr("Filtri")} destra={<>
          {scheda === "scadenze" && <OperationalHelp>{tr("Questa vista include le voci dello scadenzario. Le rate delle fatture ricevute non ancora riportate qui vanno verificate in «Fatture e debiti» del fornitore.")}</OperationalHelp>}
          {scheda === "fornitori" && <span ref={setPostoColonne} className="contents" />}
        </>}>
          {scheda === "fornitori" && (
            <div className={RICERCA_ELENCO}>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={cercaFornitore} onChange={(e) => setCercaFornitore(e.target.value)} placeholder={tr("Cerca fornitore o partita IVA")} aria-label={tr("Cerca fornitore o partita IVA")} className="h-8 pl-8 text-xs" />
            </div>
          )}
          {date}
          <SceltaConRicerca
            valore={filtri.fornitoreId ?? null}
            onCambia={(v) => imposta({ fornitore: v })}
            opzioni={opzioniFornitori}
            tutti={tr("Tutti i fornitori")}
            segnaposto={tr("Cerca fornitore")}
          />
          <SceltaConRicerca
            valore={filtri.commessaId ?? null}
            onCambia={(v) => imposta({ commessa: v })}
            opzioni={opzioniCommesse}
            tutti={tr("Tutte le commesse")}
            segnaposto={tr("Cerca commessa o cliente")}
            extra={{ id: NESSUNA, label: tr("Senza commessa") }}
          />
          {categorie.length > 0 && (
            <Select value={filtri.categoria ?? "__tutte"} onValueChange={(v) => imposta({ categoria: v === "__tutte" ? null : v })}>
              <SelectTrigger className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs" aria-label={tr("Categoria")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__tutte">{tr("Tutte le categorie")}</SelectItem>
                {categorie.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {azzera}
        </BarraElenco>
      ))}

        {/* ── Panoramica ── */}
        <TabsContent value="panoramica" className="mt-0 space-y-3">
          {analisiQuery.isError && <Errore onRiprova={() => analisiQuery.refetch()} />}

          {/* 25/11/2026: prima le tabelle, poi i grafici (col bottone «Grafici»). */}
          {!analisiQuery.isError && <div className="grid gap-3 lg:grid-cols-2">
            <Sezione titolo={tr("Primi 5 fornitori")} destra={<Button variant="link" size="sm" className="h-auto p-0" onClick={() => imposta({ scheda: "fornitori" })}>{tr("Tutti")}</Button>}>
              {caricaAnalisi((d) =>
                d.fornitori.length === 0 ? (
                  <Vuoto titolo={tr("Nessun fornitore nel periodo")} guida={tr("Crea un ordine d'acquisto o importa le fatture ricevute.")} />
                ) : (
                  <TabellaFornitori righe={d.fornitori} compatta />
                ),
              )}
            </Sezione>
            <Sezione titolo={tr("Prime 5 commesse")} destra={<Button variant="link" size="sm" className="h-auto p-0" onClick={() => imposta({ scheda: "commesse" })}>{tr("Tutte")}</Button>}>
              {caricaAnalisi((d) =>
                d.commesse.some((c) => c.orderId) ? (
                  <TabellaCommesse dati={d} compatta />
                ) : (
                  <Vuoto titolo={tr("Nessun acquisto collegato a una commessa")} guida={tr("Quando crei un ordine d'acquisto, scegli la commessa: così la spesa entra nel suo margine.")} />
                ),
              )}
            </Sezione>
          </div>}

          {firma && (
            <p className="text-xs text-muted-foreground">
              {tr(firma.base === "firma" ? "Dalla firma del preventivo al primo ordine d'acquisto passano in media {giorni} giorni (su {n} commesse degli ultimi 12 mesi)." : "Dalla creazione della commessa al primo ordine d'acquisto passano in media {giorni} giorni (su {n} commesse degli ultimi 12 mesi).", { giorni: firma.mediaGiorni, n: firma.commesse })}
              {firma.mediaGiorni > 7 && ` ${tr("Ogni giorno di attesa è materiale che arriva tardi e cantiere fermo.")}`}
            </p>
          )}

          {/* Spesa mese per mese grande, accanto il riquadro scuro di quanto c'è da pagare.
              Sul telefono restano tutti e due, come prima; da computer col bottone «Grafici». */}
          {(graficiAperti || isMobile) && (
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
            <Comparsa indice={0} className="min-w-0">{caricaAnalisi((d) => <GraficoMesi dati={d} />, "h-72")}</Comparsa>
            {t && (
              <Comparsa indice={1}>
                <DaPagare scaduto={t.scaduto} scadutoN={t.scadutoConteggio} prossimi={t.inScadenza30} prossimiN={t.inScadenza30Conteggio} onApri={() => imposta({ scheda: "scadenze" })} fornitori={dati?.fornitori ?? []} />
              </Comparsa>
            )}
          </div>
          )}
          {graficiAperti && !isMobile && dati && <Comparsa indice={2}><DoveVaLaSpesa dati={dati} /></Comparsa>}
        </TabsContent>

        {/* ── Fornitori ── */}
        <TabsContent value="fornitori" className="mt-0">
          <Elenco>
            {caricaAnalisi((d) =>
              d.fornitori.length === 0 ? (
                <Vuoto titolo={tr("Nessun fornitore nel periodo")} guida={tr("Prova un periodo più lungo, oppure crea un ordine d'acquisto o importa le fatture ricevute.")} />
              ) : (
                <TabellaFornitori righe={d.fornitori} cerca={cercaFornitore} postoColonne={postoColonne} />
              ),
            )}
          </Elenco>
        </TabsContent>

        {/* ── Commesse ── */}
        <TabsContent value="commesse" className="mt-0">
          <Elenco>
            {caricaAnalisi((d) =>
              d.commesse.length === 0 ? (
                <Vuoto titolo={tr("Nessun acquisto nel periodo")} guida={tr("Gli ordini d'acquisto collegati a una commessa compaiono qui, con quelli senza commessa in cima.")} />
              ) : (
                <TabellaCommesse dati={d} />
              ),
            )}
          </Elenco>
        </TabsContent>

        {/* ── Prezzi ── */}
        <TabsContent value="prezzi" className="mt-0 space-y-3">
          {prezziQuery.data && (isMobile ? (
            <KpiMobili voci={[
              { label: tr("Articoli"), valore: benchmarks.length, tono: "text-[color:var(--blu)]" },
              { label: tr("Risparmio potenziale"), valore: eur0(prezziQuery.data.totalSaving), tono: "text-[color:var(--blu)]" },
            ]} />
          ) : (
            <OperationalSummary compatto fascia label={tr("Confronto prezzi dello stesso articolo")} title={tr("Riepilogo")} icon={PiggyBank}
              destra={<OperationalHelp>{tr("Risparmio potenziale: quanto avresti risparmiato se avessi pagato il prezzo migliore degli ultimi 12 mesi. Prezzi netti di sconto, stesso articolo e stessa unità di misura; le voci «a corpo» e le righe generiche non entrano. Confronto aziendale sugli ultimi 12 mesi: i filtri periodo, commessa, fornitore e categoria delle altre schede non si applicano. Il risparmio mostrato riguarda l’intera azienda.")}</OperationalHelp>}>
              <OperationalSummaryMetric label={tr("Articoli")} value={benchmarks.length} tone="blue" hint={tr("Confronto prezzi dello stesso articolo")} />
              <OperationalSummaryMetric label={tr("Risparmio potenziale")} value={eur0(prezziQuery.data.totalSaving)} tone="blue" />
            </OperationalSummary>
          ))}
          <Elenco>
            {prezziQuery.isError ? (
              <Errore onRiprova={() => prezziQuery.refetch()} />
            ) : prezziQuery.isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : benchmarks.length === 0 ? (
              <Vuoto
                titolo={tr("Nessun articolo comprato a prezzi diversi")}
                guida={tr("Serve lo stesso articolo, con la stessa unità di misura, comprato da almeno due fornitori o almeno tre volte negli ultimi 12 mesi.")}
              />
            ) : (
              <Scorre>
                <Table className="min-w-[680px] [&_td]:px-3 [&_th]:px-3">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr("Articolo")}</TableHead>
                      <TableHead className="text-right">{tr("Acquisti")}</TableHead>
                      <TableHead className="text-right">{tr("Migliore")}</TableHead>
                      <TableHead className="text-right">{tr("Medio")}</TableHead>
                      <TableHead className="text-right">{tr("Più alto")}</TableHead>
                      <TableHead className="text-right">{tr("Ultimo")}</TableHead>
                      <TableHead className="text-right">{tr("Risparmio")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {benchmarks.map((b) => (
                      <TableRow key={b.key}>
                        <TableCell className="max-w-[280px]">
                          <span className="block truncate font-medium" title={b.label}>{b.label}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {b.supplierCount === 1 ? tr("{n} fornitore", { n: 1 }) : tr("{n} fornitori", { n: b.supplierCount })}
                            {b.bestSupplierName ? ` · ${tr("migliore: {bestSupplierName}", { bestSupplierName: String(b.bestSupplierName ?? "") })}` : ""}
                            {b.unitOfMeasure ? ` · ${tr("prezzo al {unitOfMeasure}", { unitOfMeasure: String(b.unitOfMeasure ?? "") })}` : ""}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{b.purchaseCount}</TableCell>
                        <TableCell className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{formatCurrency(b.minPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(b.avgPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(b.maxPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(b.lastPrice)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{formatCurrency(b.potentialSaving)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Scorre>
            )}
          </Elenco>
        </TabsContent>

        {/* ── Scadenze ── */}
        <TabsContent value="scadenze" className="mt-0">
          <Elenco>
            {caricaAnalisi((d) =>
              d.scadenze.length === 0 ? (
                <Vuoto titolo={tr("Nessuna rata scaduta o in scadenza nei prossimi 30 giorni")} guida={tr("Verifica anche le rate in Fatture e debiti del fornitore: potrebbero non essere ancora presenti nello scadenzario.")} />
              ) : isMobile ? (
                <ElencoTelefono etichetta={tr("Scadenze")}>
                  {d.scadenze.map((s) => (
                    <RigaElenco key={s.id} titolo={s.fornitore} href={linkFornitore(s.supplierId) ?? undefined} nota={s.descrizione}
                      valore={formatCurrency(s.residuo)}
                      stato={s.scaduta ? <StatoRiga tono="rosso">{tr("Scaduta")} {formatDateIt(s.scadenza)}</StatoRiga> : formatDateIt(s.scadenza)} />
                  ))}
                </ElencoTelefono>
              ) : (
                <Scorre>
                  <Table className="min-w-[560px] [&_td]:px-3 [&_th]:px-3">
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tr("Scadenza")}</TableHead>
                        <TableHead>{tr("Fornitore")}</TableHead>
                        <TableHead>{tr("Descrizione")}</TableHead>
                        <TableHead className="text-right">{tr("Da pagare")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.scadenze.map((s) => {
                        const link = linkFornitore(s.supplierId);
                        return (
                          <TableRow key={s.id}>
                            <TableCell className="whitespace-nowrap">
                              <span className={cn("tabular-nums", s.scaduta && "font-medium text-red-600")}>{formatDateIt(s.scadenza)}</span>
                              {s.scaduta && <Badge variant="destructive" className="ml-2 px-1.5 py-0 text-[10px]">{tr("Scaduta")}</Badge>}
                            </TableCell>
                            <TableCell className="max-w-[200px]">
                              {link ? (
                                <Link to={link} className="block truncate font-medium hover:underline">{s.fornitore}</Link>
                              ) : (
                                <span className="block truncate font-medium">{s.fornitore}</span>
                              )}
                            </TableCell>
                            <TableCell className="max-w-[260px] truncate text-muted-foreground">{s.descrizione ?? "—"}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{formatCurrency(s.residuo)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </Scorre>
              ),
            )}
          </Elenco>
        </TabsContent>

        {/* ── Fatture da sistemare (23/11/2026) ── */}
        <TabsContent value="da-sistemare" className="mt-0 space-y-3">
          {scheda === "da-sistemare" && <FattureDaSistemare />}
        </TabsContent>

        {/* ── Automazioni: quanto il ciclo acquisti si chiude da sé (lotto 6, 30/11/2026) ── */}
        <TabsContent value="automazioni" className="mt-0 space-y-3">
          {scheda === "automazioni" && <MisuraAcquisti />}
        </TabsContent>
    </PaginaAzienda>
  );
}
