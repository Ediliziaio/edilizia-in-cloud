/**
 * La veste comune delle schede del Controllo di gestione (22/12/2026): stessi riquadri, stessi
 * selettori, stessi bottoni e stesse strisce di numeri in tutte le sezioni.
 *
 * - Riquadro: bordo sottile, niente ombra, margine interno 16px, titolo da 14px.
 * - Selettore: una sola forma, quella delle schede in alto; la scelta attiva è bianca.
 * - Bottone piccolo: 32px, come «Scarica» nella testata.
 * - StrisciaNumeri: i numeri principali su una riga divisa da filetti, non tante schede staccate.
 * - RIGA_TOTALE: la doppia riga contabile, solo sotto i totali finali.
 *
 * I nomi sono quelli dei componenti di base, così le schede cambiano solo l'import.
 */
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type ReactNode } from "react";
import * as card from "@/components/ui/card";
import * as gruppo from "@/components/ui/toggle-group";
import { Button as BottoneBase, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Div = ComponentPropsWithoutRef<"div">;

export const Card = forwardRef<HTMLDivElement, Div>(({ className, ...p }, ref) => (
  <card.Card ref={ref} className={cn("min-w-0 rounded-xl shadow-none", className)} {...p} />
));
Card.displayName = "CardCG";

export const CardHeader = forwardRef<HTMLDivElement, Div>(({ className, ...p }, ref) => (
  <card.CardHeader ref={ref} className={cn("space-y-1 px-4 pb-3 pt-4 max-sm:px-3 max-sm:pt-3", className)} {...p} />
));
CardHeader.displayName = "CardHeaderCG";

export const CardTitle = forwardRef<HTMLParagraphElement, ComponentPropsWithoutRef<"h3">>(({ className, ...p }, ref) => (
  <card.CardTitle ref={ref} className={cn("text-sm font-semibold leading-5 tracking-normal [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground", className)} {...p} />
));
CardTitle.displayName = "CardTitleCG";

export const CardContent = forwardRef<HTMLDivElement, Div>(({ className, ...p }, ref) => (
  <card.CardContent ref={ref} className={cn("px-4 pb-4 pt-0 max-sm:px-3 max-sm:pb-3", className)} {...p} />
));
CardContent.displayName = "CardContentCG";

/** Dentro una scheda il bottone piccolo è alto 32px come quelli della testata. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, size, ...p }, ref) => (
  <BottoneBase
    ref={ref}
    size={size}
    className={cn(size === "sm" && "h-8 gap-1.5 px-2.5 text-xs [&_svg]:mr-0 [&_svg]:h-3.5 [&_svg]:w-3.5", className)}
    {...p}
  />
));
Button.displayName = "BottoneCG";

/** Selettore di vista: stessa forma delle schede in alto. */
export const ToggleGroup = forwardRef<
  ElementRef<typeof gruppo.ToggleGroup>,
  ComponentPropsWithoutRef<typeof gruppo.ToggleGroup>
>(({ className, ...p }, ref) => (
  <gruppo.ToggleGroup
    ref={ref}
    {...p}
    className={cn("inline-flex w-fit max-w-full justify-start gap-0.5 overflow-x-auto rounded-lg bg-muted p-0.5", className)}
  />
));
ToggleGroup.displayName = "SelettoreCG";

export const ToggleGroupItem = forwardRef<
  ElementRef<typeof gruppo.ToggleGroupItem>,
  ComponentPropsWithoutRef<typeof gruppo.ToggleGroupItem>
>(({ className, variant: _v, size: _s, ...p }, ref) => (
  <gruppo.ToggleGroupItem
    ref={ref}
    {...p}
    className={cn(
      "h-7 shrink-0 whitespace-nowrap rounded-md border-0 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm",
      className,
    )}
  />
));
ToggleGroupItem.displayName = "VoceSelettoreCG";

/** Riga dei comandi di una scheda: selettore a sinistra, bottoni a destra. */
export function BarraScheda({ children, azioni, className }: { children?: ReactNode; azioni?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-8 flex-wrap items-center gap-2", className)}>
      {children}
      {azioni && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{azioni}</div>}
    </div>
  );
}

/**
 * I numeri principali su un'unica striscia divisa da filetti. Le caselle sono KPIBox (o figli
 * qualsiasi): qui perdono bordo e angoli propri. Il filetto è l'ombra di un pixel di ogni casella,
 * così le righe non piene non lasciano rettangoli grigi.
 */
export function StrisciaNumeri({ children, className, fuori }: { children: ReactNode; className?: string; fuori?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", fuori)}>
      <div className={cn("grid [&>*]:min-w-0 [&>*]:rounded-none [&>*]:border-0 [&>*]:bg-transparent [&>*]:shadow-[1px_0_0_0_hsl(var(--border)),0_1px_0_0_hsl(var(--border))]", className)}>
        {children}
      </div>
    </div>
  );
}

/** Contenitore di una tabella dentro un riquadro. */
export const TABELLA = "overflow-x-auto rounded-xl border bg-card";

/** Subtotale importante di una tabella: fondo appena più scuro, niente colore. */
export const RIGA_FORTE = "bg-muted/60 font-semibold";

/** Avviso su una riga: fondo neutro, il colore sta solo nell'icona. */
/**
 * Prima colonna fissa nelle tabelle che scorrono: sotto è opaca (le cifre non si
 * vedono passare), sopra ha la stessa velatura della riga, così la riga è di un colore solo.
 */
export const FISSA = "bg-card";
export const FISSA_FORTE = "bg-card bg-[linear-gradient(hsl(var(--muted)/0.6),hsl(var(--muted)/0.6))]";
export const FISSA_TESTATA = "bg-card bg-[linear-gradient(hsl(var(--muted)/0.4),hsl(var(--muted)/0.4))]";

export const AVVISO = "rounded-lg border bg-muted/40 px-3 py-2 text-xs text-foreground [&_svg]:text-amber-600 dark:[&_svg]:text-amber-400";

/** La doppia riga contabile: solo per il totale che chiude una tabella. */
export const RIGA_TOTALE = "border-b-0 bg-muted/60 font-semibold [&>td]:border-b-[3px] [&>td]:border-double [&>td]:border-foreground/40";

export type TonoStato = "buono" | "attenzione" | "critico" | "neutro";

const PUNTO: Record<TonoStato, string> = {
  buono: "bg-emerald-600 dark:bg-emerald-400",
  attenzione: "bg-amber-500",
  critico: "bg-red-600 dark:bg-red-400",
  neutro: "bg-muted-foreground/40",
};

/** Lo stato si dice con un punto e una parola, non colorando tutto il riquadro. */
export function Stato({ tono, children, className }: { tono: TonoStato; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-foreground", className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PUNTO[tono])} aria-hidden />
      {children}
    </span>
  );
}
