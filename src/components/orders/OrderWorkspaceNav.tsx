import { useEffect, useId, useRef } from "react";
import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import { UniformSelect } from "@/components/ui/uniform-select";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { seguiLuce } from "@/lib/luceVetro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "@/components/ui/fish-agent-pipeline.css";
import "./commessa-workspace.css";

export function OrderWorkspaceNav<T extends string>({
  label,
  views,
  value,
  onChange,
  counts,
  senzaDescrizione,
  spenta,
}: {
  label: string;
  views: readonly { value: T; label: string; description: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Quanti elementi ha ogni vista («Diario 16»). Zero o ignoto: nessun numero. */
  counts?: Partial<Record<T, number | null | undefined>>;
  /** La descrizione della vista sta sotto al titolo del riquadro (OrderViewTransition): qui non si ripete. */
  senzaDescrizione?: boolean;
  /** Mentre si salva non si cambia vista. */
  spenta?: boolean;
}) {
  const isMobile = useIsMobile();
  const t = useT();
  const gruppo = useId();
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current), [isMobile]);
  const description = views.find((view) => view.value === value)?.description;
  // Telefono: la tendina basta, senza riga sotto né spazio in più (06/10/2026).
  if (isMobile) return <nav data-order-navigation aria-label={t(label)} className="min-h-0">
    <UniformSelect aria-label={t(label)} value={value} disabled={spenta} onChange={event => {
      const selected = views.find(view => view.value === event.target.value);
      if (selected) onChange(selected.value);
    }} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-medium text-blue-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600">
      {views.map(view => {
        const n = counts?.[view.value];
        return <option key={view.value} value={view.value}>{t(view.label)}{typeof n === "number" && n > 0 ? ` (${n})` : ""}</option>;
      })}
    </UniformSelect>
  </nav>;
  // Secondo livello: la stessa barra di vetro delle aree, senza icone e coi nomi più leggeri.
  // La descrizione sta sulla stessa riga, a destra; se non ci sta intera non si vede.
  // L'anello è sottile: Chrome lo mostra anche a chi clicca, appena tocca un tasto (per esempio uno screenshot).
  return (
    <MotionConfig reducedMotion="user"><LayoutGroup id={gruppo}>
    <div ref={barra} className="eic-workspace commessa-section-toolbar">
      {/* min-h-0: il CSS globale dà `nav { min-height: 64px }` e allungava le schede. */}
      <nav data-order-navigation aria-label={t(label)} className="commessa-sub-navigation eic-barra-vetro flex min-h-0 flex-wrap">
        {views.map((view) => {
          const n = counts?.[view.value];
          return (
            <button
              key={view.value}
              type="button"
              disabled={spenta}
              aria-current={value === view.value ? "page" : undefined}
              onClick={() => onChange(view.value)}
              className={cn(
                "relative isolate inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-orange-600",
                value === view.value
                  ? "border-transparent text-blue-950"
                  : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-blue-950",
              )}
            >
              {value === view.value && <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="vista-scelta"
                transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.65 }} />}
              <span className="eic-scheda-testo" data-testo={t(view.label)}>{t(view.label)}</span>
              {typeof n === "number" && n > 0 && (
                <span className={cn(
                  "rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums",
                  value === view.value ? "segno-marchio bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600",
                )}>
                  <span className="sr-only">, </span>{n}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {description && !senzaDescrizione && <p className="commessa-section-description" title={t(description)}>{t(description)}</p>}
    </div>
    </LayoutGroup></MotionConfig>
  );
}
