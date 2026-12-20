import { lazy, startTransition, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { FLUSSI, grafoDa, type NomeFlusso } from "./flussiEic";

// La lavagna resta separata dal caricamento iniziale.
const WorkflowBlueprint = lazy(() => import("@/components/ui/interactive-workflow-blueprint"));

const COLORI = {
  "--color-background": "#f8fafc",
  "--color-foreground": "#0f172a",
  "--color-card": "#ffffff",
  "--color-muted-foreground": "#64748b",
  "--color-border": "#d1d5db",
  "--color-primary": "#F97415",
  "--color-primary-foreground": "#ffffff",
  "--color-chart-2": "#2563eb",
  "--color-chart-3": "#10b981",
  "--wb-radius": "1.5rem",
} as CSSProperties;

/**
 * «Silvio al lavoro»: un flusso vero di Edilizia in Cloud che gira da solo, un
 * passaggio dopo l'altro, con il registro di cosa succede. Il flusso cambia per
 * pagina (vedi `flussiEic.ts`); in home è quello del margine.
 */
export default function LavagnaFlussoSection({ nome = "margine", sfondo = "bg-white" }: { nome?: NomeFlusso; sfondo?: string }) {
  const f = FLUSSI[nome];
  const grafo = useMemo(() => grafoDa(f.passi), [f]);
  const box = useRef<HTMLDivElement>(null);
  const [vicino, setVicino] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const rete = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const anticipa = touch && !rete?.saveData && (!rete?.effectiveType || rete.effectiveType === "4g");
    let timer: number | undefined;
    let idle: number | undefined;
    let pronto = false;

    // La sequenza parte solo in vista. Preparare il grafo a scroll fermo
    // evita di caricare il CSS di React Flow durante il gesto sul tablet.
    function prepara() {
      if (pronto) return;
      pronto = true;
      pulisci();
      startTransition(() => setVicino(true));
    }
    function pianifica() {
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (document.readyState !== "complete") return;
      timer = window.setTimeout(() => {
        if (document.hidden) return;
        if (window.requestIdleCallback) idle = window.requestIdleCallback(prepara);
        else prepara();
      }, 1500);
    }
    function pulisci() {
      io.disconnect();
      window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.removeEventListener("load", pianifica);
      window.removeEventListener("scroll", pianifica);
    }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) prepara();
    }, { rootMargin: `${touch ? 2 * window.innerHeight : 600}px 0px` });
    io.observe(el);
    if (anticipa) {
      if (document.readyState === "complete") pianifica();
      else window.addEventListener("load", pianifica, { once: true });
      window.addEventListener("scroll", pianifica, { passive: true });
    }
    return pulisci;
  }, []);

  return (
    <section className={`${sfondo} px-4 py-12 sm:py-20`}>
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-orange-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-eic-orange">{f.eyebrow}</span>
          <h2 className="mt-4 text-3xl font-bold leading-tight text-slate-900 sm:text-4xl">{f.titolo}</h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">{f.testo}</p>
        </div>
        <div ref={box} className="mt-10 min-h-[600px]">
          {vicino && (
            <Suspense fallback={<div className="h-[600px] rounded-3xl border border-slate-200 bg-slate-50" />}>
              <WorkflowBlueprint key={nome} vetrina title={f.lavagna} subtitle="Esempio · Silvio al lavoro" initialGraph={grafo} apps={[]} style={COLORI} oraInizio={f.oraInizio} />
            </Suspense>
          )}
        </div>
      </div>
    </section>
  );
}
