/**
 * I pezzi comuni delle quattro dashboard (23/12/2026), nello stile del «Riepilogo commesse»:
 * pannello bianco con titolo, riquadro di un numero, elenco delle cose da guardare.
 * Il colore di una cifra dice solo lo stato; il periodo a cui si riferisce è sempre scritto.
 */
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronRight, Info, RefreshCw, type LucideIcon } from "lucide-react";
import { PillolaVariazione } from "@/components/charts/grafici/comune";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta, type Tinta } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";
import "@/styles/cruscotti.css";

export function Pannello({ icona: Icona, titolo, nota, azione, children, className, tinta = "blu" }: {
  icona: LucideIcon;
  titolo: string;
  /** Il colore dell'argomento: l'icona e, se non dicono altro, le barre dentro. */
  tinta?: Tinta;
  /** Accanto al titolo, più leggera: di solito il periodo. */
  nota?: ReactNode;
  azione?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-tinta={tinta} className={cn("flex min-w-0 flex-col rounded-xl border bg-card p-3", className)}>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex min-w-0 flex-1 basis-44 items-center gap-2.5">
          <span className="tinta-icona flex h-7 w-7 shrink-0 items-center justify-center rounded-xl">
            <Icona aria-hidden="true" className="h-4 w-4" />
          </span>
          <h2 id={id} className="min-w-0 text-base font-bold leading-tight text-foreground">
            {titolo}
            {/* Dal telefono la nota va a capo sotto il titolo: accanto spingeva giù «Vedi tutte». */}
            {nota && <span className="text-sm font-normal text-muted-foreground max-sm:block max-sm:text-xs"><span className="max-sm:hidden"> · </span>{nota}</span>}
          </h2>
        </div>
        {azione}
      </div>
      <div className="mt-2.5 flex min-w-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** «Vedi tutti», «Apri il Previsionale»: il collegamento a destra del titolo di un pannello. */
export function ApriPagina({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-0.5 rounded-md max-md:-my-2 max-md:min-h-11 text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden">
      {children}
      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
    </Link>
  );
}

/** La «i» accanto a un numero: si apre al clic, così funziona anche col dito. */
export function ApriDettaglio({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={nome} className="shrink-0 rounded-full p-0.5 text-muted-foreground/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden">
          <Info aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 p-3 text-xs leading-relaxed">{children}</PopoverContent>
    </Popover>
  );
}

export type TonoCifra = "neutro" | "buono" | "attenzione" | "male";
const TONO: Record<TonoCifra, string> = {
  neutro: "text-[color:var(--blu)]",
  buono: "text-emerald-700 dark:text-emerald-400",
  attenzione: "text-amber-700 dark:text-amber-400",
  male: "text-red-700 dark:text-red-400",
};
/** Uno zero è solo uno zero: né una buona né una cattiva notizia. */
export const tonoCifra = (valore: string, tono: TonoCifra) => TONO[/^\D*0([.,]0+)?\D*$/.test(valore) ? "neutro" : tono];

export function NumeroChiave({ icona: Icona, nome, valore, nota, tono = "neutro", tinta, variazione, to, onClick, attesa, children }: {
  icona: LucideIcon;
  nome: string;
  valore: string;
  /** Il periodo e, se serve, su cosa è contato. */
  nota?: ReactNode;
  tono?: TonoCifra;
  /** Il colore dell'argomento: fondo, bordo e icona. La cifra resta del colore dello stato. */
  tinta?: Tinta;
  variazione?: { pct: number | null; piuEMeglio?: boolean; nota?: string };
  /** La pagina con le righe che fanno il numero. */
  to?: string;
  /** In alternativa, un pannello con quelle righe. */
  onClick?: () => void;
  attesa?: boolean;
  /** A destra della cifra: un cerchio o una mini-linea. */
  children?: ReactNode;
}) {
  const siApre = !!(to || onClick);
  const classi = cn(
    "riquadro-riepilogo riquadro-numero",
    siApre && "transition-colors hover:border-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  );
  const corpo = (
    <>
      <span className="riquadro-numero-nome flex items-center gap-2 text-[11px] font-bold uppercase leading-tight tracking-wide text-muted-foreground max-sm:gap-1.5 max-sm:normal-case max-sm:tracking-normal">
        <span className="riquadro-riepilogo-icona"><Icona aria-hidden="true" /></span>
        <span className="min-w-0">{nome}</span>
        {siApre && <ChevronRight aria-hidden="true" className="-ml-1 h-3.5 w-3.5 shrink-0 opacity-60 max-sm:hidden" />}
      </span>
      {attesa ? (
        <span className="riquadro-numero-cifra mt-1.5 block"><Skeleton className="h-6 w-24" /></span>
      ) : (
        <>
          <span className="riquadro-numero-cifra mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn("break-words text-lg font-extrabold leading-tight tabular-nums max-sm:text-base", tonoCifra(valore, tono))}>{valore}</span>
            {variazione && <PillolaVariazione pct={variazione.pct} piuEMeglio={variazione.piuEMeglio ?? true} titolo={variazione.nota} />}
          </span>
          {nota && <span className="riquadro-numero-nota mt-0.5 block text-[11px] leading-snug text-muted-foreground">{nota}</span>}
        </>
      )}
      {children}
    </>
  );
  if (to) return <Link to={to} data-tinta={tinta} className={classi}>{corpo}</Link>;
  if (onClick) return <button type="button" data-tinta={tinta} onClick={onClick} className={classi}>{corpo}</button>;
  return <div data-tinta={tinta} className={classi}>{corpo}</div>;
}

export interface RigaDaGuardare {
  id: string;
  gravita: "urgente" | "attenzione" | "informativa";
  titolo: string;
  dettaglio?: string;
  url: string;
  /** Sotto la riga: le singole voci, quando si possono sistemare da qui. */
  sotto?: ReactNode;
}
const PUNTO = { urgente: "bg-red-500", attenzione: "bg-amber-500", informativa: "bg-muted-foreground/40" } as const;

/** Un elenco solo, in ordine di urgenza: ogni riga porta dove si rimedia. Dal telefono le prime tre. */
export function DaGuardare({ voci, vuoto, attesa }: { voci: readonly RigaDaGuardare[]; vuoto?: string; attesa?: boolean }) {
  const t = useT();
  if (attesa) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 rounded-lg" />)}</div>;
  if (voci.length === 0) {
    return (
      <p className="flex flex-1 items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
        {vuoto ?? t("Niente da guardare oggi.")}
      </p>
    );
  }
  return (
    <ul className="-mx-1.5 divide-y divide-border/60">
      {voci.map((v, i) => (
        <li key={v.id} className={cn(i >= 3 && "max-sm:hidden")}>
          <Link
            to={v.url}
            title={v.dettaglio ? `${v.titolo} — ${v.dettaglio}` : v.titolo}
            className="flex items-center gap-3 rounded-lg px-1.5 py-2 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", PUNTO[v.gravita])} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold leading-snug text-foreground max-md:whitespace-normal">{v.titolo}</span>
              {v.dettaglio && <span className="block truncate text-xs leading-4 text-muted-foreground">{v.dettaglio}</span>}
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground/60" />
          </Link>
          {v.sotto}
        </li>
      ))}
    </ul>
  );
}

export interface RigaBarra {
  id: string;
  nome: string;
  valore: number;
  /** La cifra come si legge, a destra. */
  testo: string;
  nota?: string;
  to?: string;
  /** Quando la riga è un argomento con un colore suo (i passi di un percorso). */
  tinta?: Tinta;
  /** Solo per una scala ordinata (l'età di un credito): altrimenti un colore solo per tutte. */
  colore?: string;
}

/** Barre sottili a confronto, la più lunga riempie la riga: nome a sinistra, cifra a destra. */
export function BarreConfronto({ righe, colore = "var(--tinta, hsl(var(--chart-1)))", massimo }: { righe: readonly RigaBarra[]; colore?: string; massimo?: number }) {
  const tetto = massimo ?? Math.max(1, ...righe.map((r) => Math.abs(r.valore)));
  return (
    <ul className="space-y-2.5">
      {righe.map((r) => {
        const corpo = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-foreground">{r.nome}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-foreground">
                {r.testo}
                {r.nota && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.nota}</span>}
              </span>
            </span>
            <span aria-hidden="true" className="mt-1 block h-2 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full" style={{ width: `${Math.max(r.valore > 0 ? 1.5 : 0, Math.min(100, (Math.abs(r.valore) / tetto) * 100))}%`, background: r.colore ?? (r.tinta ? coloreTinta(r.tinta) : colore) }} />
            </span>
          </>
        );
        return (
          <li key={r.id}>
            {r.to
              ? <Link to={r.to} className="-mx-1.5 block rounded-lg px-1.5 py-0.5 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">{corpo}</Link>
              : corpo}
          </li>
        );
      })}
    </ul>
  );
}

/** Dentro un riquadro: non c'è niente da mostrare, detto in una frase. */
export const Vuoto = ({ children }: { children: ReactNode }) => (
  <p className="flex flex-1 items-center justify-center py-6 text-center text-sm text-muted-foreground">{children}</p>
);

/** Dentro un riquadro: le righe che stanno arrivando. */
export const Attesa = ({ righe }: { righe: number }) => (
  <div className="space-y-3">{Array.from({ length: righe }, (_, i) => <Skeleton key={i} className="h-7 rounded-lg" />)}</div>
);

/** Al posto dei riquadri: manca l'accesso, o non c'è ancora niente da contare. Al massimo un bottone. */
export function PaginaVuota({ icona: Icona, children, azione }: { icona: LucideIcon; children: ReactNode; azione?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
      <span className="eic-icona-vuoto"><Icona aria-hidden="true" /></span>
      <p className="max-w-md">{children}</p>
      {azione}
    </div>
  );
}

/** Un dato non letto non è uno zero: lo si scrive, con il modo di riprovare. `giaDetto` = c'è già l'avviso in cima. */
export function DatoNonLetto({ testo, onRiprova, giaDetto }: { testo: string; onRiprova?: () => void; giaDetto?: boolean }) {
  const t = useT();
  return (
    <div role={giaDetto ? undefined : "alert"} className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
      <p className="max-w-md text-sm text-muted-foreground">{testo}</p>
      {onRiprova && <Button type="button" variant="outline" size="sm" onClick={onRiprova}>{t("Riprova")}</Button>}
    </div>
  );
}

/** Una riga sopra i riquadri quando una lettura non riesce: cosa manca, e come riprovare. */
export function AvvisoDati({ grave, children, onRiprova }: { grave?: boolean; children: ReactNode; onRiprova: () => void }) {
  const t = useT();
  return (
    <Alert role={grave ? "alert" : "status"} variant={grave ? "destructive" : "default"} className={cn(!grave && "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200")}>
      <AlertCircle className="h-4 w-4" />
      <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span>{children}</span>
        <Button type="button" variant="outline" size="sm" className="self-start sm:self-auto" onClick={onRiprova}>
          <RefreshCw className="h-3.5 w-3.5" />{t("Riprova")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
