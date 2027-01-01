/**
 * La barra degli elenchi, uguale in tutte le schede di Commesse (23/12/2026).
 *
 * L'utente: «se passo da una pagina all'altra cambia l'impostazione delle barre, in alcune l'icona a destra
 * occupa un'altra riga, e cambiano le varie viste». Da qui la regola: ricerca e filtri a sinistra, viste e
 * colonne a destra, sempre sulla stessa riga; sotto comincia l'elenco. Se lo spazio non basta vanno a capo i
 * filtri, mai il gruppo di destra. Il periodo che vale per i numeri sta nella riga dei numeri
 * (`OperationalSummary destra`), non qui.
 */
import { createPortal } from "react-dom";
import type { ElementType, ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { SceltaColonne, type PannelloColonne } from "@/components/tabelle/SceltaColonne";
import { cn } from "@/lib/utils";

/** La ricerca nella barra: 288px dove c'è posto, si stringe fino a 192 (128 sotto i 1440, 96 su tablet) prima di mandare a capo i filtri. */
export const RICERCA_ELENCO = "relative min-w-0 max-w-72 flex-[1_1_12rem] sm:max-md:basis-32 md:max-lg:basis-24 lg:max-[1439px]:basis-32 max-sm:max-w-none max-sm:flex-1 [&_input]:text-ellipsis";

export function BarraElenco({ label, children, destra, sotto, className, classeFiltri }: {
  label: string;
  /** Ricerca (con RICERCA_ELENCO) e filtri. */
  children: ReactNode;
  /** Colonne e poi viste (`VisteElenco`, `OperationalViewSwitch`): il selettore è sempre l'ultimo a destra, così
   *  resta sotto il mouse quando le colonne spariscono (in Pipeline e nelle viste per gruppo). */
  destra?: ReactNode;
  /** Ciò che compare solo quando serve: filtri attivi, avvisi della ricerca. */
  sotto?: ReactNode;
  className?: string;
  /** Per chi da telefono ha più filtri di quanti ne stiano su una riga. */
  classeFiltri?: string;
}) {
  return (
    <section aria-label={label} className={cn("eic-barra-elenco rounded-xl border bg-white p-2.5 max-sm:border-0 max-sm:bg-transparent max-sm:p-0", className)}>
      <div className="flex flex-wrap items-start gap-2 lg:flex-nowrap">
        <div className={cn("flex min-w-0 flex-[1_1_22rem] items-center gap-2 max-sm:basis-full sm:flex-wrap md:max-lg:basis-72 md:max-lg:gap-1.5 md:max-lg:[&_[role=combobox]]:max-w-max md:max-lg:[&_[role=combobox]]:shrink md:max-lg:[&_[role=combobox]]:grow md:max-lg:[&_[role=combobox]]:basis-[5.25rem] lg:basis-0 [&_[role=combobox]]:text-left sm:max-[1439px]:[&_[role=combobox]]:w-auto sm:max-md:[&_[role=combobox]]:max-w-40 lg:max-[1439px]:[&_[role=combobox]]:max-w-40", classeFiltri)}>{children}</div>
        {destra && <div className="ml-auto flex max-w-full shrink-0 items-center gap-2 max-sm:ml-0 max-sm:w-full max-sm:empty:hidden">{destra}</div>}
      </div>
      {sotto}
    </section>
  );
}

/** Tablet: le tendine meno usate stanno nel pannello «Filtri» del telefono, così quelle in vista si leggono per intero
 *  e la barra resta su una riga. Da computer non c'è: lì le tendine sono tutte in vista. */
export function FiltriTablet({ attivi, onApri }: { attivi: number; onApri: () => void }) {
  const t = useT();
  return (
    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-xs max-md:hidden lg:hidden" onClick={onApri}>
      <SlidersHorizontal aria-hidden="true" className="size-3.5" />{t("Filtri")}
      {attivi > 0 && <span className="rounded-full bg-orange-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{attivi}</span>}
    </Button>
  );
}

export interface VistaElenco<T extends string> {
  id: T;
  nome: string;
  icona?: ElementType;
  /** Nome per i lettori di schermo, se diverso da quello scritto. */
  aria?: string;
  /** In quella vista c'è qualcosa da sistemare: un punto esclamativo arancione, col perché. */
  avviso?: string;
}

/** Il selettore delle viste: una forma sola (scelta arancione chiaro, testo blu del marchio). */
export function VisteElenco<T extends string>({ valore, onCambia, viste, label, comeSchede, className }: {
  valore: T;
  onCambia: (v: NoInfer<T>) => void;
  viste: readonly VistaElenco<NoInfer<T>>[];
  label: string;
  /** Ruolo «tab» invece di pulsante premuto, dove la pagina lo usava già. */
  comeSchede?: boolean;
  className?: string;
}) {
  return (
    <div role={comeSchede ? "tablist" : "group"} aria-label={label} className={cn("inline-flex max-w-full shrink-0 flex-wrap gap-0.5 rounded-lg bg-muted/50 p-0.5", className)}>
      {viste.map(({ id, nome, icona: Icona, aria, avviso }) => {
        const scelta = valore === id;
        return (
          <button
            key={id}
            type="button"
            aria-label={aria}
            {...(comeSchede ? { role: "tab", "aria-selected": scelta } : { "aria-pressed": scelta })}
            onClick={() => onCambia(id)}
            className={cn(
              "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500",
              // Telefono: con l'icona basta quella (il nome resta per i lettori di schermo).
              Icona && "max-sm:h-8 max-sm:px-2",
              scelta
                ? "bg-orange-50 font-semibold text-[color:var(--blu)] ring-1 ring-inset ring-orange-100 dark:text-white"
                : "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
            )}
          >
            {Icona && <Icona className={cn("h-3.5 w-3.5", scelta && "text-orange-600")} aria-hidden="true" />}
            <span className={Icona ? "max-sm:sr-only" : undefined}>{nome}</span>
            {avviso && <span role="img" aria-label={avviso} title={avviso} className="font-bold text-orange-700 dark:text-orange-300">!</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Il pulsante «Colonne» di una tabella che ha le sue colonne dentro di sé: lo porta nella barra della pagina.
 * `posto` è il nodo della barra (`null` finché non c'è); senza `posto` resta sopra la tabella, come prima.
 */
export function ColonneInBarra({ colonne, posto, conEtichetta }: { conEtichetta?: boolean; colonne: PannelloColonne; posto?: HTMLElement | null }) {
  const pulsante = <SceltaColonne colonne={colonne} compatto={!conEtichetta} />;
  if (posto === undefined) return <div className="flex justify-end px-3 py-2">{pulsante}</div>;
  return posto ? createPortal(pulsante, posto) : null;
}
