import { Children, useState, type ReactNode } from "react";
import { Info, type LucideIcon } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function OrdersSummaryCard({ id, title, value, note, icon: Icon, loading, ring, info, alternateValue, children, compatto = false }: {
  id: string; title: string; value: string; note: string; icon: LucideIcon; loading: boolean;
  /** didascalia: una parola sotto il cerchio («incassato», «margine»), così si capisce senza la «i». */
  ring?: { value: number; label: string; color: "arancio" | "blu" | "green" | "amber"; didascalia?: string; spiegazione?: string };
  info?: string;
  alternateValue?: string;
  children?: ReactNode;
  /** Riquadro basso (25/11/2026, solo Marginalità): titolo e percentuale su una riga, cifra e nota sulla seconda; niente cerchio. */
  compatto?: boolean;
}) {
  const t = useT();
  const [infoOpen, setInfoOpen] = useState(false);
  const details = Children.toArray(children);
  const circle = 2 * Math.PI * 23;
  // L'arancione segna i soldi in arrivo; tutto il resto è sul blu pastello del marchio.
  const tinta = id === "incassato" || id === "da_incassare" ? "arancio" : "blu";
  if (compatto) {
    const percento = !loading && ring && Number.isFinite(ring.value) ? ring.value.toLocaleString(intlCampo(), { maximumFractionDigits: 1 }) : null;
    return <section data-riquadro={id} aria-label={title} aria-busy={loading || undefined} className="min-w-0 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/5 px-2.5 py-1">
      <div className="flex items-center gap-1.5 max-[379px]:max-w-full max-[379px]:flex-wrap max-[379px]:gap-y-0">
        <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-orange-700 dark:text-orange-300" />
        <h3 className="min-w-0 truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:text-[11px]">{title}</h3>
        {percento !== null && ring && <span role="img" aria-label={`${ring.label}: ${percento}%`} className={`ml-auto shrink-0 rounded px-1.5 text-[11px] font-semibold tabular-nums ${ring.color === "green" ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>{percento}%</span>}
      </div>
      <div className="flex min-w-0 items-baseline gap-2">
        {loading ? <Skeleton className="my-0.5 h-5 w-24 bg-slate-200 dark:bg-white/20" /> : info ? <Tooltip open={infoOpen} onOpenChange={setInfoOpen}>
          <TooltipTrigger asChild><button type="button" onClick={() => setInfoOpen(open => !open)} aria-label={t("Note su {titolo}", { titolo: title })} className="inline-flex shrink-0 items-center gap-1 rounded text-left text-sm font-semibold tabular-nums tracking-tight text-[color:var(--blu)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300">
            <span>{value}</span><Info aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />
          </button></TooltipTrigger>
          <TooltipContent side="top" className="max-w-72 text-xs font-normal leading-5">{info}</TooltipContent>
        </Tooltip> : <p className="shrink-0 text-sm font-semibold tabular-nums tracking-tight text-[color:var(--blu)]">{value}</p>}
        <p title={note} className="min-w-0 truncate text-[11px] leading-4 text-muted-foreground max-sm:hidden">{note}</p>
      </div>
      {details.length > 0 && <div className="mt-1 border-t border-slate-200 dark:border-white/15 pt-1">{details}</div>}
    </section>;
  }
  // Nella casella stretta l'anno cade: è già nel titolo del pannello, e senza il nome sta su una riga.
  const [, nome, anno] = /^(.*\S)\s+(\d{4})$/.exec(title) ?? [null, title, null];
  const quota = !loading && ring && Number.isFinite(ring.value) ? Math.min(100, Math.max(0, ring.value)) : null;
  const tono = ring?.color === "arancio" ? "text-orange-500" : "text-[color:var(--blu-fisso,var(--blu))]";
  // Ogni pezzo ha la sua zona (icona, titolo, cerchio, cifra, nota, dettagli): la casella misura il proprio spazio e
  // `cornice-azienda.css` le ridispone. Larga: icona grande e cerchio. Media: icona accanto al titolo e cerchio piccolo.
  // Stretta: al posto del cerchio una barra sotto la cifra, che così non viene mai coperta. Sul telefono riquadro compatto.
  return <section data-riquadro={id} data-tinta={tinta} aria-label={title} aria-busy={loading || undefined} className="riquadro-riepilogo numero-riepilogo">
    <div className="numero-riepilogo-zone">
      <span className="riquadro-riepilogo-icona"><Icon aria-hidden="true" /></span>
      <div className="numero-riepilogo-nome">
        <h3 className="min-w-0 text-[10px] font-bold uppercase tracking-wide text-muted-foreground sm:text-[11px]">{nome}{anno && <span className="solo-larga"> {anno}</span>}</h3>
        {info && !loading && <Tooltip open={infoOpen} onOpenChange={setInfoOpen}>
          <TooltipTrigger asChild><button type="button" onClick={() => setInfoOpen(open => !open)} aria-label={t("Note su {titolo}", { titolo: title })} className="tap-compact -my-1 inline-flex shrink-0 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-300">
            <Info aria-hidden="true" className="h-3.5 w-3.5" />
          </button></TooltipTrigger>
          <TooltipContent side="top" className="max-w-72 text-xs font-normal leading-5">{info}</TooltipContent>
        </Tooltip>}
      </div>
      {loading ? <Skeleton className="numero-riepilogo-cifra h-7 w-24 bg-slate-200 dark:bg-white/20" />
        : <p className="numero-riepilogo-cifra text-base font-extrabold tabular-nums tracking-tight text-[color:var(--blu)]">{value}</p>}
      {quota !== null && ring && <>
        <div className="numero-riepilogo-cerchio cursor-help" title={ring.spiegazione} role="img" aria-label={`${ring.label}: ${ring.value.toLocaleString(intlCampo(), {maximumFractionDigits:1})}%`}>
          <svg viewBox="0 0 56 56" aria-hidden="true" className="h-full w-full -rotate-90">
            <circle cx="28" cy="28" r="23" fill="none" stroke="currentColor" strokeWidth="5.5" className="text-slate-200 dark:text-white/10" />
            <circle cx="28" cy="28" r="23" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" strokeDasharray={`${circle * quota / 100} ${circle}`} className={tono} />
          </svg>
          <span className="numero-riepilogo-percento font-extrabold tabular-nums text-[color:var(--blu)]">{Math.round(ring.value)}%</span>
        </div>
        <div className="numero-riepilogo-barra">
          <span aria-hidden="true" className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"><span className={`block h-full rounded-full bg-current ${tono}`} style={{ width: `${quota}%` }} /></span>
          <span className="shrink-0 text-[11px] font-bold leading-4 tabular-nums text-[color:var(--blu)]">{Math.round(ring.value)}%<span className="sm:hidden"> {ring.didascalia ?? t("del totale")}</span></span>
        </div>
      </>}
      {/* Telefono: cifra, barra e dettaglio; nota e IVA inclusa da tablet. */}
      <div className="numero-riepilogo-nota flex flex-wrap gap-x-2 text-xs leading-4 max-sm:hidden"><p className="text-muted-foreground">{note}</p>
        {!loading && alternateValue && <p className="text-muted-foreground">{t("IVA inclusa")} <span className="ml-1 font-medium tabular-nums text-foreground">{alternateValue}</span></p>}</div>
      {details.length > 0 && <div className="numero-riepilogo-dettagli">{details}</div>}
    </div>
  </section>;
}
