/**
 * La colonna destra delle schede cliente e committente: le sezioni col loro nome e il numero,
 * sempre in vista, e sotto la sezione scelta. Nella colonna stretta (28/12/2026) il menu sta su una riga: le icone
 * col numero, e il nome solo per la sezione aperta; le altre lo dicono al passaggio del mouse.
 * Da telefono e tablet è lo stesso pannello, a tutta larghezza sopra il diario.
 * Il contenuto lo decide la pagina; qui ci sono solo la forma e la scelta.
 */
import type { ReactNode } from "react";
import { ChevronsLeft, ChevronsRight, type LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface SezioneLaterale {
  key: string;
  label: string;
  /** Il nome breve scritto sul pulsante; quello intero resta per chi legge lo schermo. */
  corto?: string;
  /** Il segno nella striscia, quando la colonna è chiusa. */
  icona?: LucideIcon;
  /** Il numero accanto al nome; senza, solo il nome. */
  conteggio?: number;
}

/** La sezione dell'anagrafica, uguale nelle due schede. */
export const SEZIONE_ANAGRAFICA = "anagrafica";

/** La colonna destra chiusa: una striscia di icone, ognuna riapre la colonna sulla sua sezione. */
export function StrisciaSezioni({ sezioni, onApri, onScegli }: { sezioni: SezioneLaterale[]; onApri: () => void; onScegli: (key: string) => void }) {
  const t = useT();
  const bottone = "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <nav aria-label={t("Sezioni")} className="flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto rounded-xl border bg-card py-1.5 scrollbar-hide">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={t("Apri la colonna")} onClick={onApri} className={bottone}><ChevronsLeft className="h-4 w-4" /></button>
        </TooltipTrigger>
        <TooltipContent side="left">{t("Apri la colonna")}</TooltipContent>
      </Tooltip>
      <span className="my-1 h-px w-6 shrink-0 bg-border" aria-hidden="true" />
      {sezioni.map((s) => {
        const Icona = s.icona;
        return (
          <Tooltip key={s.key}>
            <TooltipTrigger asChild>
              <button type="button" aria-label={t(s.label)} onClick={() => onScegli(s.key)} className={bottone}>
                {Icona ? <Icona className="h-4 w-4" /> : <span className="text-[10px] font-medium">{t(s.corto ?? s.label).slice(0, 2)}</span>}
                {!!s.conteggio && <span className="absolute right-0 top-0 rounded bg-card px-0.5 text-[10px] font-semibold leading-3 tabular-nums text-foreground">{s.conteggio}</span>}
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">{t(s.label)}{s.conteggio ? ` · ${s.conteggio}` : ""}</TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}

export function PannelloLateraleScheda({
  id,
  sezioni,
  attiva,
  onCambia,
  largo,
  senzaMenu,
  fissa,
  onChiudi,
  children,
}: {
  id?: string;
  sezioni: SezioneLaterale[];
  attiva: string;
  onCambia: (key: string) => void;
  /** Prende tutto lo spazio che resta, invece della larghezza di una colonna. */
  largo?: boolean;
  /** Solo il contenuto: le sezioni stanno nella striscia accanto. */
  senzaMenu?: boolean;
  /** Una sezione che resta montata anche quando se ne guarda un'altra: quello che si sta scrivendo non si perde. */
  fissa?: { key: string; contenuto: ReactNode; /** Riempie il pannello e scorre da sé. */ pieno?: boolean };
  /** Presente dove la colonna si può chiudere per allargare quella in mezzo. */
  onChiudi?: () => void;
  /** Il contenuto della sezione attiva, quando non è quella fissa. */
  children: ReactNode;
}) {
  const t = useT();
  const sezione = sezioni.find((s) => s.key === attiva);
  const suFissa = !!fissa && attiva === fissa.key;
  return (
    <section
      id={id}
      aria-label={sezione ? t(sezione.label) : t("Pannello")}
      className={cn("flex min-w-0 scroll-mt-16 flex-col overflow-hidden rounded-xl border bg-card lg:min-h-0", largo ? "lg:flex-1" : "lg:w-[23rem] lg:shrink-0 2xl:w-[27rem]")}
    >
      <h3 className="sr-only">{sezione ? t(sezione.label) : t("Pannello")}</h3>
      {/* Da telefono una riga sola che scorre; nella colonna stretta le icone; dove c'è posto i nomi. */}
      {!senzaMenu && <div className="flex shrink-0 items-start border-b">
      {onChiudi && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={t("Chiudi la colonna")} onClick={onChiudi} className="my-1.5 ml-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border bg-background text-foreground/80 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ChevronsRight className="h-4 w-4" /></button>
          </TooltipTrigger>
          <TooltipContent side="left">{t("Chiudi la colonna")}</TooltipContent>
        </Tooltip>
      )}
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-1.5 scrollbar-hide lg:gap-0.5 lg:flex-wrap lg:overflow-visible">
        {sezioni.map((s) => {
          const accesa = attiva === s.key;
          const Icona = largo === false ? s.icona : undefined;
          const soloIcona = !!Icona && !accesa;
          const bottone = (
            <button
              key={s.key}
              type="button"
              aria-pressed={accesa}
              aria-label={t(s.label)}
              onClick={() => onCambia(s.key)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-7",
                Icona && "lg:gap-0.5 lg:px-1.5",
                accesa ? "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {Icona && <Icona className="hidden h-4 w-4 shrink-0 lg:block" aria-hidden="true" />}
              <span className={cn(soloIcona && "lg:hidden", Icona && "lg:px-0.5")}>{t(s.corto ?? s.label)}</span>
              {!!s.conteggio && <span className="tabular-nums opacity-70">{s.conteggio}</span>}
            </button>
          );
          return soloIcona ? (
            <Tooltip key={s.key}>
              <TooltipTrigger asChild>{bottone}</TooltipTrigger>
              <TooltipContent side="bottom">{t(s.label)}{s.conteggio ? ` · ${s.conteggio}` : ""}</TooltipContent>
            </Tooltip>
          ) : bottone;
        })}
      </div>
      </div>}
      {fissa && (
        <div className={cn(!suFissa && "hidden", suFissa && (fissa.pieno ? "flex min-h-0 flex-1 flex-col" : "space-y-3 p-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"))}>{fissa.contenuto}</div>
      )}
      {!suFissa && <div className="p-2 [&_[role=tabpanel]]:mt-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{children}</div>}
    </section>
  );
}
