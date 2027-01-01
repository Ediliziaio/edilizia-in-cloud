/**
 * I riquadri coi numeri della singola commessa (23/12/2026): stesso disegno del «Riepilogo commesse»,
 * fondo appena tinto, icona arancione, cifra blu in grassetto. A destra un cerchio, ma solo dove il numero
 * è una parte di qualcosa (costi sul previsto, SAL sul contratto, incassato sul totale): negli altri niente,
 * perché un cerchio senza un intero dietro non dice nulla.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { seguiLuce } from "@/lib/luceVetro";
import "@/components/ui/fish-agent-pipeline.css";

/** Il colore di ciò che manca e va fatto: arancione scuro, leggibile anche nel tema scuro. */
export const DA_FARE = "segno-avviso text-orange-700 dark:text-orange-300";

/** Un dato che manca. `daFare` = chi guarda può metterlo, e il clic porta lì; altrimenti è solo scritto in grigio. */
export interface Vuoto { testo: string; daFare?: boolean }

/** Dentro un pannello ridotto i riquadri diventano voci di una riga sola: nome e cifra. */
const Ridotto = createContext(false);
export const usePannelloRidotto = () => useContext(Ridotto);

export type ColoreCerchio = "blu" | "verde" | "ambra" | "rosso" | "arancione";
/** Fissi: distinguono costi, incassi e margini, quindi non seguono il colore dell'azienda. */
const COLORE: Record<ColoreCerchio, string> = {
  blu: "text-[color:var(--blu-fisso,var(--blu))]",
  verde: "text-emerald-600 dark:text-emerald-400",
  ambra: "text-amber-600 dark:text-amber-400",
  rosso: "text-red-600 dark:text-red-400",
  arancione: "text-orange-500",
};

export interface DatiCerchio {
  /** In percento. `null` = non ancora calcolabile: il cerchio resta vuoto, senza numero. */
  valore: number | null;
  /** Cosa misura, per chi usa un lettore di schermo e nel suggerimento al passaggio. */
  nome: string;
  /** Il testo dentro, se diverso dalla percentuale intera. */
  testo?: string;
  colore?: ColoreCerchio;
  /** È un avanzamento (costi spesi, incassato), non una quota: diventa una barra di progresso accessibile. */
  avanzamento?: boolean;
}

const RAGGIO = 23;
const GIRO = 2 * Math.PI * RAGGIO;

export function Cerchio({ valore, nome, testo, colore = "blu", avanzamento, className }: DatiCerchio & { className?: string }) {
  const noto = valore !== null && Number.isFinite(valore);
  const pieno = noto ? Math.min(100, Math.max(0, valore)) : 0;
  const scritta = noto ? testo ?? `${Math.round(valore)}%` : "";
  const accessibile = !noto
    ? { "aria-hidden": true as const }
    : avanzamento
      ? { role: "progressbar", "aria-label": nome, "aria-valuenow": Math.round(pieno), "aria-valuemin": 0, "aria-valuemax": 100 }
      : { role: "img", "aria-label": `${nome}: ${scritta}` };
  return (
    <span {...accessibile} title={noto ? nome : undefined} className={cn("cerchio-numero relative block shrink-0", className)}>
      <svg viewBox="0 0 56 56" aria-hidden="true" className="h-full w-full -rotate-90">
        <circle cx="28" cy="28" r={RAGGIO} fill="none" stroke="currentColor" strokeWidth="5"
          className={noto ? "text-slate-200 dark:text-white/10" : "text-slate-200/70 dark:text-white/5"} />
        {pieno > 0 && <circle cx="28" cy="28" r={RAGGIO} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap={pieno < 100 ? "round" : "butt"}
          strokeDasharray={`${(GIRO * pieno) / 100} ${GIRO}`} className={COLORE[colore]} />}
      </svg>
      {noto && <span data-lungo={scritta.length > 6 ? 2 : scritta.length > 3 ? 1 : 0}
        className="cerchio-numero-testo absolute inset-0 flex items-center justify-center font-extrabold leading-none tabular-nums text-[color:var(--blu)]">{scritta}</span>}
    </span>
  );
}

/**
 * Il pannello che li contiene: stesso filo di luce, dall'arancione al blu, del «Riepilogo commesse».
 * Con `suUnaRiga` (le schede di lavoro della commessa) parte ridotto a una riga; un clic lo apre e resta
 * aperto finché si è nella commessa. `testata` riceve il pulsante per richiuderlo.
 */
export function PannelloNumeri({ label, className, suUnaRiga = false, testata, piede, appendice, children }: {
  label: string; className?: string; suUnaRiga?: boolean;
  testata?: (riduci: ReactNode) => ReactNode;
  piede?: ReactNode;
  appendice?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const pannello = useRef<HTMLDivElement>(null);
  const [aperto, setAperto] = useState(false);
  const daRimettere = useRef(false);
  useEffect(() => seguiLuce(pannello.current), []);
  const ridotto = suUnaRiga && !aperto;
  // Il pulsante cambia posto (in fondo alla riga, poi in testata): il fuoco lo segue.
  const pulsante = suUnaRiga && (
    <button type="button" aria-expanded={aperto} aria-label={`${aperto ? t("Riduci") : t("Espandi")}: ${label}`} title={aperto ? t("Riduci") : t("Espandi")}
      ref={(el) => { if (el && daRimettere.current) { daRimettere.current = false; el.focus(); } }}
      onClick={() => { daRimettere.current = true; setAperto(!aperto); }}
      className="numeri-apri">
      <span className="max-xl:sr-only">{aperto ? t("Riduci") : t("Espandi")}</span><ChevronDown className={cn("h-4 w-4", aperto && "rotate-180")} aria-hidden="true" />
    </button>
  );
  return (
    <Ridotto.Provider value={ridotto}>
      <div ref={pannello} className="eic-workspace">
        <section aria-label={label} className={cn("overflow-hidden rounded-xl border bg-card", ridotto && appendice && "flex-wrap", ridotto ? "numeri-ridotti" : "px-3 py-2.5 max-sm:p-2", className)}>
          {!ridotto && testata?.(pulsante)}
          {children}
          {ridotto ? pulsante : piede}
          {appendice && <Ridotto.Provider value={false}>
            <div className={ridotto ? "min-w-0 basis-full px-2 pb-2" : "mt-2"}>{appendice}</div>
          </Ridotto.Provider>}
        </section>
      </div>
    </Ridotto.Provider>
  );
}

export function RiquadroNumero({ icona: Icona, label, value: cifra, vuoto, aside, tono = "text-[color:var(--blu)]", cerchio, onClick, nomeAzione, ruolo, dettaglio, secondario, cifraRidotta, quotaRidotta = cerchio, children }: {
  icona: LucideIcon;
  label: string;
  value: ReactNode;
  /** Al posto della cifra, quando manca. */
  vuoto?: Vuoto;
  /** Una parola accanto alla cifra («Da incassare», «Da riconciliare»). */
  aside?: string;
  tono?: string;
  cerchio?: DatiCerchio;
  onClick?: () => void;
  nomeAzione?: string;
  ruolo?: string;
  /** Quello che si legge sotto la cifra: nel pannello ridotto resta nel suggerimento. */
  dettaglio?: string;
  /** Nel pannello ridotto, da telefono, non si vede: su una riga ne stanno tre. */
  secondario?: boolean;
  /** Nel pannello ridotto l'avviso sotto la cifra non c'è: se conta più della cifra, prende il suo posto. */
  cifraRidotta?: { testo: string; tono: string };
  /** La percentuale accanto alla cifra nel pannello ridotto, se non è quella del cerchio; `null` = niente. */
  quotaRidotta?: DatiCerchio | null;
  /** Avvisi e nota sotto la cifra. */
  children?: ReactNode;
}) {
  const ridotto = usePannelloRidotto();
  const Tag = onClick ? "button" : "div";
  const value = vuoto
    ? <span className={cn("numero-vuoto text-sm", vuoto.daFare ? DA_FARE : "font-semibold text-muted-foreground")}>{vuoto.testo}</span>
    : cifra;
  if (ridotto) return (
    <Tag {...(onClick ? { type: "button" as const, onClick, "aria-label": nomeAzione } : {})} role={ruolo}
      title={[label, cifraRidotta ? "" : vuoto?.testo ?? (typeof cifra === "string" ? cifra : ""), dettaglio].filter(Boolean).join(" · ")}
      className={cn("numero-ridotto", secondario && "numero-secondario")}>
      <span className="truncate text-[11px] font-bold uppercase leading-4 tracking-wide text-muted-foreground max-xl:normal-case max-xl:tracking-normal">{label}</span>
      <span className={cn("striscia-commessa-valore truncate text-sm font-extrabold tabular-nums max-sm:text-[13px]", cifraRidotta?.tono ?? tono)}>{cifraRidotta?.testo ?? value}</span>
      {/* Il posto c'è sempre, anche vuoto: le cifre di due righe restano incolonnate. */}
      <span className="numero-quota">
        {quotaRidotta && quotaRidotta.valore !== null && !vuoto && !cifraRidotta && <>
          <Cerchio {...quotaRidotta} testo="" className="!h-3.5 !w-3.5" /><span>{quotaRidotta.testo ?? `${Math.round(quotaRidotta.valore)}%`}</span>
        </>}
      </span>
    </Tag>
  );
  return (
    <Tag {...(onClick ? { type: "button" as const, onClick, "aria-label": nomeAzione } : {})} role={ruolo} className="riquadro-riepilogo riquadro-numero">
      <EtichettaRiquadro icona={Icona} apri={!!onClick}>{label}</EtichettaRiquadro>
      <span className="riquadro-numero-cifra mt-1 flex flex-wrap items-baseline gap-x-2 max-sm:mt-0.5">
        <span className={cn("commessa-summary-value break-words text-base font-extrabold leading-tight tabular-nums max-sm:text-[14px]", tono)}>{value}</span>
        {aside && <span className={cn("text-xs font-semibold tabular-nums max-sm:text-[11px]", tono)}>{aside}</span>}
      </span>
      {/* Senza dati niente cerchio vuoto: cinque anelli grigi non dicono nulla e riempiono la pagina. */}
      {cerchio && cerchio.valore !== null && <Cerchio {...cerchio} />}
      {children && <span className="riquadro-numero-nota">{children}</span>}
    </Tag>
  );
}

/** Icona arancione nel tassello bianco e nome in maiuscolo; la freccina dice che si apre. */
export function EtichettaRiquadro({ icona: Icona, apri, children }: { icona: LucideIcon; apri?: boolean; children: ReactNode }) {
  return (
    <span className="riquadro-numero-nome flex items-center gap-2 text-[11px] font-bold uppercase leading-tight tracking-wide text-muted-foreground max-sm:gap-1.5 max-sm:normal-case max-sm:tracking-normal">
      <span className="riquadro-riepilogo-icona"><Icona aria-hidden="true" /></span>
      <span className="min-w-0">{children}</span>
      {apri && <ChevronRight className="-ml-1 h-3.5 w-3.5 shrink-0 opacity-60 max-sm:hidden" aria-hidden="true" />}
    </span>
  );
}

/** Nota piccola sotto la cifra. */
export function NotaRiquadro({ children }: { children: ReactNode }) {
  return <span className="commessa-summary-note mt-0.5 block text-[11px] leading-snug text-muted-foreground">{children}</span>;
}
