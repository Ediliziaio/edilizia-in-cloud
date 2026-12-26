/**
 * Lo stesso articolo pagato a prezzi diversi: quanto è cambiato, chi lo dà a
 * meno e, aprendo la riga, ogni acquisto col suo ordine. I conti arrivano già
 * fatti da `computePriceBenchmarks`: qui non si legge e non si calcola altro.
 */
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { COLORI_GRAFICO, TESTO_ASSE, TooltipScheda } from "@/components/charts/grafici/comune";
import { ElencoTelefono, RigaElenco, note } from "@/components/shared/ElencoTelefono";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useIsMobile } from "@/hooks/use-mobile";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import type { PriceBenchmark } from "@/lib/procurement/spendAnalysis";
import { cn } from "@/lib/utils";

/** Dal primo all'ultimo acquisto, in percento. */
function variazionePrezzo(b: PriceBenchmark): number | null {
  const primo = b.acquisti[0]?.prezzo;
  const ultimo = b.acquisti[b.acquisti.length - 1]?.prezzo;
  return primo && ultimo != null && b.acquisti.length > 1 ? ((ultimo - primo) / primo) * 100 : null;
}

function Variazione({ pct }: { pct: number | null }) {
  if (pct == null || Math.abs(pct) < 0.05) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("font-medium tabular-nums", pct > 0 ? "text-orange-700 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-400")}>
      {pct > 0 ? "+" : "−"}{Math.abs(pct).toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%
    </span>
  );
}

/** I cinque articoli su cui si perde di più, per la panoramica. */
export function PrezziCheVariano({ righe, risparmio, onApri }: { righe: PriceBenchmark[]; risparmio: number; onApri: (chiave: string) => void }) {
  const t = useT();
  return (
    <>
      <p className="mb-1 text-xs text-muted-foreground">
        {t("Risparmio potenziale")} <strong className="font-semibold text-foreground">{formatEuroRiquadro(risparmio)}</strong> · {t("ultimi 12 mesi, tutta l'azienda")}
      </p>
      <ul className="divide-y">
        {righe.slice(0, 6).map((b) => (
          <li key={b.key}>
            <button type="button" onClick={() => onApri(b.key)} className="tap-compact flex w-full items-center gap-3 py-2 text-left text-sm hover:text-primary">
              <span className="min-w-0 flex-1 truncate font-medium" title={b.label}>{b.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatCurrency(b.minPrice)} – {formatCurrency(b.maxPrice)}</span>
              <span className="w-20 shrink-0 text-right font-semibold tabular-nums" title={t("Risparmio potenziale")}>{formatEuroRiquadro(b.potentialSaving)}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* Pochi articoli: c'è posto per la curva di quello che pesa di più. */}
      {righe.length <= 3 && (
        <div className="mt-3 border-t pt-3">
          <p className="mb-1 truncate text-xs text-muted-foreground">{t("Prezzo pagato nel tempo")} · {righe[0].label}</p>
          <div className="h-40"><CurvaPrezzo b={righe[0]} /></div>
        </div>
      )}
    </>
  );
}

/** Il prezzo pagato, acquisto dopo acquisto. Tratteggiato: il migliore. */
function CurvaPrezzo({ b }: { b: PriceBenchmark }) {
  const t = useT();
  const punti = b.acquisti.map((a, i) => ({ i, data: formatDateIt(a.data), prezzo: a.prezzo }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={punti} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 6" />
        <XAxis dataKey="i" tickFormatter={(i) => punti[Number(i)]?.data ?? ""} tickLine={false} axisLine={false} tick={TESTO_ASSE} minTickGap={24} />
        <YAxis width={64} tickLine={false} axisLine={false} tick={TESTO_ASSE} domain={["auto", "auto"]} tickFormatter={(v) => formatCurrency(Number(v))} />
        <Tooltip content={(p) => <TooltipScheda active={p.active} payload={p.payload as never} label={(p.payload?.[0]?.payload as { data?: string } | undefined)?.data ?? ""} formato={formatCurrency} />} />
        <ReferenceLine y={b.minPrice} stroke={COLORI_GRAFICO.verde} strokeDasharray="4 4" />
        <Line type="linear" dataKey="prezzo" name={t("Prezzo")} stroke={COLORI_GRAFICO.blu} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Ogni acquisto dell'articolo: la curva del prezzo e gli ordini da cui viene. */
function StoriaPrezzo({ b }: { b: PriceBenchmark }) {
  const t = useT();
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="h-44">
        <CurvaPrezzo b={b} />
      </div>
      <ul className="max-h-56 divide-y overflow-y-auto text-sm">
        {[...b.acquisti].reverse().map((a, i) => {
          const oltre = a.prezzo - b.minPrice;
          return (
            <li key={`${a.ordineId ?? ""}-${i}`} className="flex items-center gap-3 py-1.5">
              <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateIt(a.data)}</span>
              <span className="min-w-0 flex-1 truncate" title={a.fornitore ?? undefined}>{a.fornitore ?? "—"}</span>
              <span className="shrink-0 font-medium tabular-nums">{formatCurrency(a.prezzo)}</span>
              <span className={cn("w-20 shrink-0 text-right text-xs tabular-nums max-sm:hidden", oltre >= 0.005 ? "text-orange-700 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-400")}>
                {oltre >= 0.005 ? `+${formatCurrency(oltre)}` : t("Migliore")}
              </span>
              {a.ordineId ? (
                <Link to={`/azienda/ordini-acquisto/${a.ordineId}`} className="w-28 shrink-0 truncate text-right text-xs font-medium text-primary hover:underline">{a.ordineNumero ?? t("Apri ordine")}</Link>
              ) : <span className="w-28 shrink-0" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ConfrontoPrezzi({ righe, aperto, onApri }: { righe: PriceBenchmark[]; aperto: string | null; onApri: (chiave: string | null) => void }) {
  const t = useT();
  const telefono = useIsMobile();
  const [cerca, setCerca] = useState("");
  const visibili = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return q ? righe.filter((b) => b.label.toLowerCase().includes(q) || b.acquisti.some((a) => (a.fornitore ?? "").toLowerCase().includes(q))) : righe;
  }, [righe, cerca]);
  const ricerca = (
    <div className="relative sm:w-72">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca articolo o fornitore")} aria-label={t("Cerca articolo o fornitore")} className="h-8 pl-8 text-xs" />
    </div>
  );
  if (telefono) return (
    <div className="space-y-2">
      {ricerca}
      <ElencoTelefono etichetta={t("Prezzi")}>
        {visibili.map((b) => (
          <Fragment key={b.key}>
            <RigaElenco titolo={b.label} onApri={() => onApri(aperto === b.key ? null : b.key)}
              nota={note(`${formatCurrency(b.minPrice)} – ${formatCurrency(b.maxPrice)}`, b.bestSupplierName && t("migliore: {bestSupplierName}", { bestSupplierName: b.bestSupplierName }))}
              valore={formatCurrency(b.potentialSaving)} stato={<Variazione pct={variazionePrezzo(b)} />} />
            {aperto === b.key && <li className="px-3 py-2"><StoriaPrezzo b={b} /></li>}
          </Fragment>
        ))}
      </ElencoTelefono>
    </div>
  );
  return (
    <>
      <div className="border-b p-2.5">{ricerca}</div>
      <div className="overflow-x-auto">
        <Table className="min-w-[860px] [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-2 [&_th]:h-9 [&_th]:whitespace-nowrap [&_th]:px-3">
          <TableHeader>
            <TableRow>
              <TableHead>{t("Articolo")}</TableHead>
              <TableHead>{t("Fornitore migliore")}</TableHead>
              <TableHead className="text-right">{t("Acquisti")}</TableHead>
              <TableHead className="text-right">{t("Migliore")}</TableHead>
              <TableHead className="text-right">{t("Medio")}</TableHead>
              <TableHead className="text-right">{t("Più alto")}</TableHead>
              <TableHead className="text-right">{t("Ultimo")}</TableHead>
              <TableHead className="text-right" title={t("Dal primo all'ultimo acquisto degli ultimi 12 mesi")}>{t("Variazione")}</TableHead>
              <TableHead className="text-right">{t("Risparmio")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibili.map((b) => {
              const e = aperto === b.key;
              return (
                <Fragment key={b.key}>
                  <TableRow className="cursor-pointer" onClick={() => onApri(e ? null : b.key)}>
                    <TableCell className="max-w-[300px]">
                      <button type="button" aria-expanded={e} className="flex w-full min-w-0 items-center gap-1.5 text-left">
                        {e ? <ChevronDown className="size-3.5 shrink-0" /> : <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
                        <span className="truncate font-medium" title={b.label}>{b.label}</span>
                        {b.unitOfMeasure && <span className="shrink-0 text-xs text-muted-foreground">/{b.unitOfMeasure}</span>}
                      </button>
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate text-muted-foreground" title={b.supplierCount === 1 ? t("{n} fornitore", { n: 1 }) : t("{n} fornitori", { n: b.supplierCount })}>{b.bestSupplierName ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.purchaseCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{formatCurrency(b.minPrice)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(b.avgPrice)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(b.maxPrice)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(b.lastPrice)}</TableCell>
                    <TableCell className="text-right"><Variazione pct={variazionePrezzo(b)} /></TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatCurrency(b.potentialSaving)}</TableCell>
                  </TableRow>
                  {e && <TableRow className="hover:bg-transparent"><TableCell colSpan={9} className="bg-muted/30 !py-3"><StoriaPrezzo b={b} /></TableCell></TableRow>}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {visibili.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{t("Nessun risultato.")}</p>}
    </>
  );
}
