/**
 * La barra sopra ogni elenco dell'area Attività (25/12/2026): la stessa in Le mie, Team e Progetti, sempre nello stesso
 * punto e sempre in vista, anche mentre si carica. A sinistra si cerca e si filtra, a destra si sceglie come guardare.
 * I pulsanti che creano stanno in testata, accanto al titolo.
 */
import { createContext, useContext, useEffect, useRef, type ReactNode, type Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { Plus, Search, X } from "lucide-react";
import { BOTTONE_NUOVO, RICERCA_BARRA, TestataScheda, type VoceAltre } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { gruppoViste, pillola, taskViewButton } from "./taskViewStyles";

/** Quello che la pagina mette nella barra di qualunque elenco mostri: come guardarlo e di chi sono le righe. */
export const BarraDellaPagina = createContext<{ viste?: ReactNode; filtri?: ReactNode; /** Le viste stanno accanto alla ricerca anche da telefono. */ vistePiccole?: boolean }>({});

export type VistaBarra = { id: string; etichetta: string; icona: LucideIcon; descrizione?: string; soloComputer?: boolean };

export function SelettoreViste({ viste, scelta, scegli, compatto }: { /** Da telefono solo le icone, accanto alla ricerca: una riga in meno prima dell'elenco. */ compatto?: boolean; viste: readonly VistaBarra[]; scelta?: string; scegli: (id: string) => void }) {
  const t = useT();
  return <div role="group" aria-label={t("Vista")} className={cn(gruppoViste, "shrink-0 overflow-x-auto scrollbar-hide", compatto ? "max-sm:[&>button]:h-10 max-sm:[&>button]:w-11 max-sm:[&>button]:justify-center max-sm:[&>button]:px-0 max-sm:[&>button>svg]:size-5" : "max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:px-2 max-sm:[&>button>svg]:hidden")}>
    {viste.map(({ id, etichetta, icona: Icona, descrizione, soloComputer }) => <button key={id} type="button" aria-pressed={scelta === id} title={descrizione && t(descrizione)}
      onClick={() => scegli(id)} className={cn(taskViewButton, soloComputer && scelta !== id && "max-sm:hidden")}><Icona aria-hidden />{compatto ? <span className="max-sm:sr-only">{t(etichetta)}</span> : t(etichetta)}</button>)}
  </div>;
}

/** Il campo di ricerca della barra; il tasto «/» ci porta dentro da qualunque punto dell'elenco. */
export function RicercaAttivita({ valore, cambia, etichetta = "Cerca attività", intera, children }: { /** Da telefono si prende tutta la riga: i filtri accanto sono tanti. */ intera?: boolean; valore: string; cambia: (testo: string) => void; etichetta?: string; children?: ReactNode }) {
  const t = useT();
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const premuto = (e: KeyboardEvent) => {
      const dove = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || dove?.closest?.("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      campo.current?.focus();
    };
    window.addEventListener("keydown", premuto);
    return () => window.removeEventListener("keydown", premuto);
  }, []);
  return <div className={cn(RICERCA_BARRA, intera && "max-sm:basis-full")}>
    <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
    <Input ref={campo} type="search" aria-label={t(etichetta)} placeholder={t(etichetta) + "…"} value={valore} onChange={e => cambia(e.target.value)}
      className={cn("h-9 text-ellipsis bg-card pe-9 ps-8 sm:h-8 md:text-xs [&::-webkit-search-cancel-button]:hidden", children && valore && "sm:pe-[4.75rem]")} />
    <div className="absolute inset-y-0 end-1 flex items-center gap-0.5">
      {valore && <button type="button" onClick={() => { cambia(""); campo.current?.focus(); }} aria-label={t("Pulisci ricerca")}
        className="tap-compact grid size-7 place-items-center rounded text-muted-foreground hover:text-foreground"><X aria-hidden className="size-3.5" /></button>}
      {children}
    </div>
  </div>;
}

export function BarraAttivita({ ricerca, children, destra }: {
  ricerca: ReactNode;
  /** I filtri, subito dopo la ricerca. */
  children?: ReactNode;
  /** Prima del selettore delle viste, che è sempre l'ultimo. */
  destra?: ReactNode;
}) {
  const { viste, filtri, vistePiccole } = useContext(BarraDellaPagina);
  return <div data-barra-attivita className="flex flex-wrap items-center gap-2">
    {ricerca}
    {filtri}
    {children}
    {(destra || viste) && <div className={cn("ms-auto flex min-w-0 max-w-full items-center gap-2", !vistePiccole && "max-sm:w-full")}>{destra}{viste}</div>}
  </div>;
}

export type Pillola<K extends string> = { chiave: K; etichetta: string; numero?: number; allarme?: boolean };

/** «Quando»: lo stesso rigo di pillole col conteggio. Finché i numeri non sono letti restano vuote, ma al loro posto. */
export function PilloleQuando<K extends string>({ pillole, scelta, scegli, etichetta }: { pillole: readonly Pillola<K>[]; scelta?: K; scegli: (chiave: K) => void; etichetta: string }) {
  const t = useT();
  return <div role="group" aria-label={t(etichetta)} className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide sm:flex-wrap sm:gap-1 sm:overflow-visible">
    {pillole.map(({ chiave, etichetta: nome, numero, allarme }) => <button type="button" key={chiave} aria-pressed={scelta === chiave} onClick={() => scegli(chiave)} className={cn(pillola, "max-sm:h-10 max-sm:px-3.5")}>
      {t(nome)}{!!numero && <> <span className={cn("tabular-nums", allarme && scelta !== chiave ? "font-semibold text-destructive" : "opacity-80")}>{numero}</span></>}
    </button>)}
  </div>;
}

/** «Nuova attività» e il menu «⋯», in testata: stesso posto in ogni vista. Da telefono è il «+». */
export function NuovaAttivita({ crea, creaDaTelefono, spento, perche, altre, azioni, bottoneRef }: {
  crea: () => void; creaDaTelefono?: () => void; spento?: boolean; perche?: string; altre?: VoceAltre[]; azioni?: ReactNode; bottoneRef?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const telefono = useIsMobile();
  return <TestataScheda azioni={azioni} altre={altre}
    nuovo={telefono ? { etichetta: t("Nuova attività"), onClick: creaDaTelefono ?? crea, disabled: spento, title: perche }
      : <Button ref={bottoneRef} size="sm" className={cn(BOTTONE_NUOVO, "order-last")} disabled={spento} title={perche} onClick={crea}><Plus aria-hidden className="size-3.5" />{t("Nuova attività")}</Button>} />;
}
