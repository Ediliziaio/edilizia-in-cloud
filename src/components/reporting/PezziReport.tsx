/**
 * I pezzi comuni della Reportistica (25/12/2026): il periodo in testata, gli approfondimenti che si aprono, la piattaforma
 * di una campagna, gli importi e i tempi. Prima ogni scheda aveva i suoi: cinque selettori del periodo, tre viola, «5970,9 min».
 */
import { COSA_CONTA } from "@/lib/reporting/definizioniReport";
import { useState, type ReactNode } from "react";
import { CalendarDays, Check, ChevronDown, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { intervalloInParole } from "@/lib/cruscotto/periodoCruscotti";
import { cn } from "@/lib/utils";

/** Il periodo di un report: lo stesso bottone del Cruscotto. Senza `onGiorni` il calendario non c'è. */
export function SceltaPeriodoReport<K extends string>({ voci, scelta, da, a, onScegli, onGiorni }: {
  voci: ReadonlyArray<{ id: K; nome: string }>;
  /** `null` = giorni scelti dal calendario. */
  scelta: K | null;
  da: Date;
  a: Date;
  onScegli: (id: K) => void;
  onGiorni?: (da: Date, a: Date) => void;
}) {
  const t = useT();
  const isMobile = useIsMobile();
  const [aperto, setAperto] = useState(false);
  // Il primo giorno toccato. I numeri si rileggono solo quando c'è anche l'ultimo.
  const [inizio, setInizio] = useState<Date | null>(null);
  const date = intervalloInParole(da, a);
  const nome = voci.find((v) => v.id === scelta)?.nome;
  const apri = (si: boolean) => { setAperto(si); setInizio(null); };
  return (
    <Popover open={aperto} onOpenChange={apri}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t("Periodo: {nome}, {date}", { nome: nome ? t(nome) : t("Personalizzato"), date })}>
          <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-semibold">{nome ? t(nome) : date}</span>
          {nome && <span className="font-normal text-muted-foreground max-lg:hidden">{date}</span>}
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-auto p-0">
        <div className="flex w-56 flex-col gap-0.5 p-2">
          {voci.map((v) => (
            <button key={v.id} type="button" aria-pressed={v.id === scelta} onClick={() => { onScegli(v.id); apri(false); }}
              className={cn("flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", v.id === scelta && "bg-muted font-semibold")}>
              {t(v.nome)}
              {v.id === scelta && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
            </button>
          ))}
        </div>
        {onGiorni && !isMobile && (
          <div className="border-l">
            <Calendar mode="range" locale={dateFnsCampo()} selected={inizio ? { from: inizio, to: inizio } : { from: da, to: a }} defaultMonth={inizio ?? a}
              disabled={{ after: new Date() }}
              onSelect={(_, giorno) => {
                if (!inizio) { setInizio(giorno); return; }
                onGiorni(giorno < inizio ? giorno : inizio, giorno < inizio ? inizio : giorno);
                apri(false);
              }} />
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">{inizio ? t("Ora scegli l'ultimo giorno") : t("Oppure scegli il primo giorno sul calendario")}</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** La riga sotto i numeri: cosa contano, con le parole di `COSA_CONTA`, uguali in ogni scheda. */
export function CosaConta({ voci }: { voci: ReadonlyArray<keyof typeof COSA_CONTA> }) {
  const t = useT();
  return <p className="px-1 text-xs text-muted-foreground">{voci.map((v) => t(COSA_CONTA[v])).join(" ")}</p>;
}

/** Gruppi tra cui scegliere, ciascuno col suo conto: un clic mostra le righe, un altro le chiude. */
export function SceltaConConto({ voci, scelta, onScegli }: { voci: ReadonlyArray<{ id: string; nome: string; conta: number }>; scelta: string; onScegli: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {voci.map((v) => (
        <button key={v.id} type="button" aria-pressed={v.id === scelta} onClick={() => onScegli(v.id)}
          className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-orange-200 aria-pressed:bg-orange-50 aria-pressed:text-orange-700 dark:aria-pressed:border-orange-500/40 dark:aria-pressed:bg-orange-500/15 dark:aria-pressed:text-orange-300", v.conta === 0 && "text-muted-foreground")}>
          {v.nome} <strong className="tabular-nums">{numeroReport(v.conta)}</strong>
        </button>
      ))}
    </div>
  );
}

/** Un solo riquadro per tutto ciò che si apre quando serve: le righe stanno una sotto l'altra, senza un riquadro ciascuna. */
export const Approfondimenti = ({ children }: { children: ReactNode }) => (
  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border bg-card empty:hidden">{children}</div>
);

/** Una riga che si apre. Il contenuto nasce solo quando si apre, e legge solo allora. */
export function Approfondimento({ icona: Icona, titolo, nota, conta, children, onChiudi }: {
  icona: LucideIcon; titolo: string; nota?: string; conta?: ReactNode; children: ReactNode; onChiudi?: () => void;
}) {
  const [aperto, setAperto] = useState(false);
  return (
    <section>
      <h2>
        <button type="button" aria-expanded={aperto} onClick={() => { if (aperto) onChiudi?.(); setAperto(!aperto); }}
          className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <Icona aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
            {titolo}{nota && <span className="font-normal text-muted-foreground max-md:hidden"> · {nota}</span>}
          </span>
          {conta !== undefined && <span className="shrink-0 text-sm font-bold tabular-nums">{conta}</span>}
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperto && "rotate-180")} />
        </button>
      </h2>
      {aperto && <div className="space-y-3 px-3 pb-3 text-sm">{children}</div>}
    </section>
  );
}

/** Le tabelle larghe scorrono da sole: le celle restano su una riga e la pagina non si allarga. */
export const TABELLA_REPORT = "overflow-x-auto [&_td]:whitespace-nowrap [&_td]:py-2 [&_th]:h-9 [&_th]:whitespace-nowrap";

export function Piattaforma({ nome }: { nome: "meta" | "google" }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-medium">
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: `var(--tinta-${nome === "google" ? "arancio" : "blu"})` }} />
      {nome === "google" ? "Google" : "Meta"}
    </span>
  );
}

/** Centesimi in euro. `null` = non si può vedere o non si può calcolare: «—», mai zero. */
export function importoReport(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  return new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 === 0 ? 0 : 2, minimumFractionDigits: cents % 100 === 0 ? 0 : 2, useGrouping: "always" }).format(cents / 100);
}

export const numeroReport = (v: number | null | undefined, decimali = 1) =>
  v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: decimali, useGrouping: "always" }).format(v);

export const percentoReport = (v: number | null | undefined, decimali = 1) => (v == null || !Number.isFinite(v) ? "—" : `${numeroReport(v, decimali)}%`);

/** «12 min», «3,5 ore», «4,1 giorni». */
export function useDurata() {
  const t = useT();
  return (minuti: number | null | undefined): string => {
    if (minuti == null || !Number.isFinite(minuti)) return "—";
    if (minuti < 60) return t("{n} min", { n: numeroReport(minuti, minuti < 10 ? 1 : 0) });
    if (minuti < 48 * 60) return t("{n} ore", { n: numeroReport(minuti / 60) });
    return t("{n} giorni", { n: numeroReport(minuti / 1440) });
  };
}
