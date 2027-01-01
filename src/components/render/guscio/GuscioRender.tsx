/**
 * Il guscio dei render (25/12/2026). Infissi, bagno e facciata facevano lo stesso mestiere con tre pagine diverse:
 * passi, larghezze e colori propri, e la foto fuori vista proprio mentre si sceglieva. Qui c'è ciò che è uguale:
 *
 * - tre fasi per tutti: Foto · Scelte · Render;
 * - la foto a sinistra, ferma mentre si scorre; a destra le scelte, una sezione per volta;
 * - in fondo alle scelte sempre la stessa riga: indietro, avanti e l'unico pulsante pieno, col costo scritto sopra.
 *
 * Da telefono la foto sta in cima; in fondo resta un solo pulsante pieno, «Avanti» e all'ultima sezione «Genera».
 */
import { useEffect, useRef, type ElementType, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Images, Loader2, Wand2, Zap } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useCreditiRender } from "./useCreditiRender";

export type FaseRender = "foto" | "scelte" | "render";

const FASI: { id: FaseRender; nome: string }[] = [
  { id: "foto", nome: "Foto" },
  { id: "scelte", nome: "Scelte" },
  { id: "render", nome: "Render" },
];
const PORTAFOGLIO = "/azienda/impostazioni/abbonamento?tab=portafoglio";

/** Dove sono e dove posso tornare: una fase non ancora raggiunta si vede ma non si preme. */
function Fasi({ fase, raggiungibili, onFase }: { fase: FaseRender; raggiungibili: FaseRender[]; onFase: (f: FaseRender) => void }) {
  const t = useT();
  const qui = FASI.findIndex((f) => f.id === fase);
  return (
    <ol className="flex flex-wrap items-center gap-1" aria-label={t("Fasi del render")}>
      {FASI.map((f, i) => (
        <li key={f.id} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden="true" className="h-px w-4 bg-border" />}
          <button
            type="button"
            aria-current={f.id === fase ? "step" : undefined}
            disabled={f.id !== fase && !raggiungibili.includes(f.id)}
            onClick={() => f.id !== fase && onFase(f.id)}
            className={cn(
              "tap-compact inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors max-md:h-11 max-md:text-[13px]",
              f.id === fase ? "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200" : "text-muted-foreground enabled:hover:bg-muted",
            )}
          >
            <span className={cn(
              "flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold",
              f.id === fase ? "segno-marchio bg-orange-600 text-white" : "bg-muted text-muted-foreground",
            )}>
              {i < qui ? <Check className="h-2.5 w-2.5" /> : i + 1}
            </span>
            {t(f.nome)}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function GuscioRender({ titolo, icona, fase, raggiungibili, onFase, galleria, foto, compatto, className, children }: {
  titolo: string;
  icona: ElementType;
  fase: FaseRender;
  /** Le fasi a cui si può tornare (o andare) adesso. */
  raggiungibili: FaseRender[];
  onFase: (f: FaseRender) => void;
  /** Archivio del modulo, in alto a destra. */
  galleria: string;
  /** Colonna di sinistra: la foto, o il confronto prima/dopo. */
  foto: ReactNode;
  /** Dentro un riquadro (preventivo serramenti): niente testata di pagina. */
  compatto?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  const navigate = useNavigate();
  const radice = useRef<HTMLDivElement>(null);
  const prima = useRef(fase);
  useEffect(() => {
    if (prima.current === fase) return;
    prima.current = fase;
    radice.current?.scrollIntoView({ block: "start" });
  }, [fase]);

  const fasi = <Fasi fase={fase} raggiungibili={raggiungibili} onFase={onFase} />;
  const corpo = (
    <div ref={radice} className={cn("scroll-mt-20", className)}>
      <AvvisoCrediti />
      <div className={cn(
        "grid gap-3 md:items-start md:gap-4",
        fase === "render"
          ? "lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]"
          : "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]",
      )}>
        <div className={cn("min-w-0", fase === "render" ? "lg:sticky lg:top-3" : "md:sticky md:top-3")}>{foto}</div>
        <div className="min-w-0 space-y-3">{children}</div>
      </div>
    </div>
  );
  if (compatto) return <div className="space-y-3 p-3">{fasi}{corpo}</div>;
  return (
    <PaginaAzienda
      titolo={titolo}
      icona={icona}
      accanto={fasi}
      azioni={
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate(galleria)}>
          <Images />{t("Archivio")}
        </Button>
      }
    >
      {corpo}
    </PaginaAzienda>
  );
}

/** Una riga sola, e solo quando serve: finiti o quasi. Il saldo di sempre sta accanto al pulsante che lo spende. */
export function AvvisoCrediti() {
  const t = useT();
  const navigate = useNavigate();
  const { saldo, illimitati, esauriti } = useCreditiRender();
  if (illimitati || saldo === null || saldo > 3) return null;
  return (
    <div role={esauriti ? "alert" : "status"} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
      <span className="min-w-0 flex-1">
        {esauriti
          ? t("Crediti render finiti: per generare serve ricaricare.")
          : saldo === 1 ? t("Ti resta 1 credito render.") : t("Ti restano {n} crediti render.", { n: saldo })}
      </span>
      <Button variant="outline" size="sm" className="h-8 text-xs max-md:h-11 max-md:text-sm" onClick={() => navigate(PORTAFOGLIO)}>{t("Acquista crediti")}</Button>
    </div>
  );
}

export interface VoceSezione {
  id: string;
  nome: string;
  /** Qui dentro qualcosa cambierà nel render. */
  modificata?: boolean;
  /** Non si apre finché manca una scelta prima. */
  bloccata?: boolean;
}

/** Le sezioni delle scelte: tutte in vista da computer, una riga che scorre da telefono. */
export function SezioniScelte({ voci, scelta, onCambia }: { voci: VoceSezione[]; scelta: string; onCambia: (id: string) => void }) {
  const t = useT();
  const nav = useRef<HTMLElement>(null);
  const prima = useRef(scelta);
  const telefono = useIsMobile();
  // Da telefono foto e avvisi riempiono lo schermo: si arriva sulle scelte, la foto resta appena sopra.
  useEffect(() => {
    if (!telefono) return;
    const giro = requestAnimationFrame(() => nav.current?.scrollIntoView?.({ block: "start" }));
    return () => cancelAnimationFrame(giro);
  }, [telefono, scelta]);
  useEffect(() => {
    if (prima.current === scelta) return;
    prima.current = scelta;
    const n = nav.current;
    if (!n) return;
    // La sezione nuova si legge dall'inizio, ma solo se l'inizio è già uscito dallo schermo.
    if (!telefono && n.getBoundingClientRect().top < 0) n.scrollIntoView({ block: "start" });
    const voce = n.querySelector<HTMLElement>("[aria-current]");
    if (voce) n.scrollTo?.({ left: voce.offsetLeft - 24, behavior: telefono ? "auto" : "smooth" });
  }, [scelta, telefono]);
  return (
    <nav ref={nav} aria-label={t("Sezioni delle scelte")} className="relative -mx-1 flex scroll-mt-20 gap-1 overflow-x-auto px-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
      {voci.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-current={v.id === scelta ? "true" : undefined}
          disabled={v.bloccata}
          onClick={() => onCambia(v.id)}
          className={cn(
            "tap-compact inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-45 max-md:h-11 max-md:px-4 max-md:text-sm",
            v.id === scelta
              ? "border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-500/50 dark:bg-orange-500/20 dark:text-orange-200"
              : "border-border bg-card text-foreground enabled:hover:bg-muted",
          )}
        >
          {v.modificata && <Check aria-label={t("Modificata")} className="h-3 w-3 text-orange-600 dark:text-orange-300" />}
          {t(v.nome)}
        </button>
      ))}
    </nav>
  );
}

/**
 * La riga in fondo alle scelte. Il costo si legge PRIMA di premere; se non si può generare c'è scritto perché.
 * Resta in vista mentre si scorre. Da telefono un pulsante pieno per volta: chi è già a posto genera subito dal collegamento.
 */
export function PiedeScelte({ onIndietro, avanti, onGenera, motivo, inCorso, etichetta }: {
  onIndietro: () => void;
  avanti?: { nome: string; onClick: () => void; disabled?: boolean };
  onGenera: () => void;
  /** Perché adesso non si può generare. */
  motivo?: string | null;
  inCorso?: boolean;
  etichetta?: string;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const { saldo, illimitati, esauriti } = useCreditiRender();
  const perche = motivo ?? (esauriti ? t("Crediti render finiti: ricarica per generare.") : null);
  const costo = illimitati
    ? t("Render inclusi nel tuo piano: nessun credito scalato.")
    : saldo === null
      ? t("Costa 1 credito. Se il render non riesce, il credito torna.")
      : t("Costa 1 credito, ne hai {n}. Se il render non riesce, il credito torna.", { n: saldo });
  if (telefono) {
    const pieno = "h-12 min-w-0 flex-1 gap-2 bg-orange-600 text-base text-white hover:bg-orange-700";
    return (
      <div data-piede-render="" className="sticky bottom-0 z-10 -mx-3 space-y-1 border-t shadow-[0_3rem_0_0_var(--fondo-pagina,hsl(var(--background))),0_6rem_0_0_var(--fondo-pagina,hsl(var(--background)))] bg-[var(--fondo-pagina,hsl(var(--background)))] px-3 pb-3 pt-1.5">
        <div className="flex min-h-11 items-center gap-3 text-[13px] leading-snug">
          <p className={cn("min-w-0 flex-1", perche ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")} aria-live="polite">
            {perche ?? (illimitati ? t("Render inclusi nel tuo piano") : saldo === null ? t("Costa 1 credito") : t("Costa 1 credito, ne hai {n}", { n: saldo }))}
          </p>
          {avanti && !perche && (
            <button type="button" onClick={onGenera} disabled={inCorso} className="min-h-11 shrink-0 px-1 font-semibold underline underline-offset-4 disabled:opacity-50">{t("Genera subito")}</button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" onClick={onIndietro} aria-label={t("Indietro")} className="size-12 shrink-0"><ArrowLeft className="h-5 w-5" /></Button>
          {avanti ? (
            <Button onClick={avanti.onClick} disabled={avanti.disabled} className={pieno}>
              <span className="truncate">{t("Avanti: {passo}", { passo: t(avanti.nome) })}</span><ArrowRight className="h-5 w-5 shrink-0" />
            </Button>
          ) : (
            <Button onClick={onGenera} disabled={!!perche || inCorso} className={pieno}>
              {inCorso ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}<span className="truncate">{etichetta ?? t("Genera render")}</span>
            </Button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1.5 border-t bg-[var(--fondo-pagina,hsl(var(--background)))] pt-3 md:sticky md:bottom-0 md:z-10 md:pb-3">
      <p className={cn("text-xs", perche ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")} aria-live="polite">{perche ?? costo}</p>
      {/* A destra resta libero il posto del pulsante di Silvio, che altrimenti copre «Genera». */}
      <div className="flex flex-wrap gap-2 md:pr-[4.5rem]">
        <Button variant="outline" size="icon" onClick={onIndietro} aria-label={t("Indietro")} className="shrink-0"><ArrowLeft className="h-4 w-4" /></Button>
        {avanti && (
          <Button variant="outline" onClick={avanti.onClick} disabled={avanti.disabled} className="flex-[1_0_auto] gap-1.5">
            {t(avanti.nome)}<ArrowRight className="h-4 w-4 shrink-0" />
          </Button>
        )}
        <Button onClick={onGenera} disabled={!!perche || inCorso} className="flex-[1_0_auto] gap-1.5 bg-orange-600 text-white hover:bg-orange-700">
          {inCorso ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          <span className="truncate">{etichetta ?? t("Genera render")}</span>
          {!illimitati && <span className="inline-flex shrink-0 items-center gap-0.5 text-xs opacity-90"><Zap className="h-3 w-3" />1</span>}
        </Button>
      </div>
    </div>
  );
}

export interface RigaRiepilogo { sezione: string; nome: string; valore: string | null }

/** Il riepilogo: una riga per scelta, in italiano. Si preme la riga per tornare a cambiarla. */
export function RiepilogoScelte({ righe, onVai }: { righe: RigaRiepilogo[]; onVai: (sezione: string) => void }) {
  const t = useT();
  return (
    <ul className="divide-y">
      {righe.map((r) => (
        <li key={`${r.sezione}-${r.nome}`}>
          <button type="button" onClick={() => onVai(r.sezione)} className="flex w-full items-baseline justify-between gap-4 py-2 text-left text-sm hover:bg-muted/50 max-md:min-h-11 max-md:items-center">
            <span className="shrink-0 text-muted-foreground">{r.nome}</span>
            <span className={cn("min-w-0 text-right", r.valore ? "font-medium" : "text-muted-foreground")}>{r.valore ?? t("Resta com'è")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
