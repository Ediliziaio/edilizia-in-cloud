import type { ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";
import { GRUPPI, PRIME, sezioneAttiva } from "@/lib/agenzia/sezioni";
import { Link, useLocation } from "react-router-dom";
import { PillolaVariazione } from "@/components/charts/grafici/comune";
import { BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { OperationalSummary } from "@/components/shared/OperationalSummary";
import { Button } from "@/components/ui/button";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { PERIODI, dataBreve, variazione, type PeriodoReport } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

/** Campo dentro una finestra. */
export const CAMPO = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Filtro della barra: 32px come nel gestionale, alto quanto un dito su telefono e tablet. */
export const FILTRO = "h-8 min-w-0 max-w-full appearance-none rounded-md border border-input bg-background bg-[url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20fill=%27none%27%20stroke=%27%2364748b%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20d=%27m6%209%206%206%206-6%27/%3E%3C/svg%3E)] bg-[length:14px] bg-[right_0.5rem_center] bg-no-repeat pl-2.5 pr-7 text-xs max-lg:h-10 max-lg:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const GRAVE = "text-red-700 dark:text-red-300";
export const AVVISO = "text-amber-800 dark:text-amber-300";
export const BENE = "text-emerald-700 dark:text-emerald-300";

export function Errore({ errore, riprova }: { errore: unknown; riprova: () => unknown }) {
  return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">{erroreRiepilogo(errore)} <Button size="sm" variant="outline" onClick={() => void riprova()}>Riprova</Button></div>;
}
export function Attesa({ children }: { children: ReactNode }) {
  return <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> {children}</p>;
}
export function NessunCliente() {
  return (
    <div className="rounded-xl border bg-card p-5 text-sm">
      <p className="font-medium">Nessun cliente con i numeri aperti</p>
      <p className="mt-1 text-muted-foreground">Il cliente ti collega da Impostazioni → Persone → Da altre aziende, con la tua email, e ti dà i permessi di Marketing.</p>
      <p className="mt-1 text-muted-foreground">Se fai parte di un'agenzia, il cliente compare qui quando ha delegato l'agenzia: lo vedi in <Link to="/agenzia/team" className="underline underline-offset-2">Team</Link>.</p>
    </div>
  );
}

/** La testata del gestionale. Il nome si legge anche su telefono: qui non ci sono le pillole che lo direbbero. */
export function Testata({ titolo, azioni, nuovo }: { titolo: ReactNode; azioni?: ReactNode; nuovo?: Parameters<typeof TestataScheda>[0]["nuovo"] }) {
  const { pathname } = useLocation();
  const icona = [...PRIME, ...GRUPPI.flatMap(g => g.voci)].find(v => sezioneAttiva(pathname, v.a))?.icona;
  return <TestataScheda icona={icona} titolo={titolo} azioni={azioni} nuovo={nuovo} className="[&>div]:max-sm:w-auto [&>h1]:not-sr-only [&>h1]:min-w-0 [&>h1]:break-words [&>h1]:text-foreground" />;
}
export function Esporta({ disabled, onClick, children = "Esporta per Excel" }: { disabled?: boolean; onClick: () => void; children?: ReactNode }) {
  return <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={disabled} onClick={onClick}><Download aria-hidden="true" /> {children}</Button>;
}
export function Periodo<P extends string = PeriodoReport>({ periodo, dal, al, onChange, voci = PERIODI as unknown as readonly { value: P; label: string }[] }: { periodo: P; dal: string; al: string; onChange: (p: P) => void; voci?: readonly { value: P; label: string }[] }) {
  return <>
    <select aria-label="Periodo" className={FILTRO} value={periodo} onChange={(e) => onChange(e.target.value as P)}>{voci.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
    <span className="text-xs tabular-nums text-muted-foreground">{dataBreve(dal)} – {dataBreve(al)}</span>
  </>;
}

/** Numero con la variazione sul periodo prima. `suScuro` nella fascia blu; `neutra` dove salire non è né bene né male, come la spesa. */
export function ConVariazione({ valore, adesso, prima, suScuro = false, neutra = false, piuEMeglio = true }: { valore: ReactNode; adesso: number; prima: number; suScuro?: boolean; neutra?: boolean; piuEMeglio?: boolean }) {
  const delta = variazione(adesso, prima);
  return <span className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:flex-nowrap"><span>{valore}</span>{delta !== null && <PillolaVariazione pct={delta} suScuro={suScuro} neutra={neutra} piuEMeglio={piuEMeglio} titolo="Sul periodo prima" />}</span>;
}

/** I numeri in cima: la stessa fascia del gestionale. */
export function Fascia(props: Omit<Parameters<typeof OperationalSummary>[0], "compatto">) {
  return <OperationalSummary {...props} />;
}

/** Riquadro bianco con titolo, conto e filtri a destra. */
export function Riquadro({ titolo, conto, destra, nota, children, className }: { titolo: string; conto?: string; destra?: ReactNode; nota?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={titolo} className={cn("min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm", className)}>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 sm:px-4"><h2 className="titolo-pannello text-sm font-semibold">{titolo}{conto && <span className="ml-1.5 text-xs font-normal tabular-nums text-muted-foreground">{conto}</span>}</h2>{destra}</div>
      {children}
      {nota && <p className="border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">{nota}</p>}
    </section>
  );
}
export const Vuoto = ({ children }: { children: ReactNode }) => <p className="p-5 text-sm text-muted-foreground">{children}</p>;

/** L'elenco che arriva dal server è tagliato: lo si dice, con quante righe mancano e cosa resta giusto. */
export function Tagliato({ mostrate, totale, cosa, nota }: { mostrate: number; totale: number | null; cosa: string; nota?: string }) {
  if (totale === null) return null;
  return <p role="status" className={cn("rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs dark:border-amber-500/40 dark:bg-amber-950/30", AVVISO)}>
    Qui ci sono {mostrate.toLocaleString("it-IT")} {cosa} su {totale.toLocaleString("it-IT")}.{nota ? ` ${nota}` : ""}
  </p>;
}

/** Linguette con il conto accanto, come le viste del gestionale. La prima è sempre «tutti». */
export function Pillole({ etichetta, voci, scelta, onChange }: { etichetta: string; voci: { value: string; label: string; n?: number }[]; scelta: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={etichetta} className="flex max-w-full flex-wrap gap-1">
      {voci.map((v) => (
        <button key={v.value} type="button" aria-pressed={scelta === v.value} onClick={() => onChange(v.value)}
          className={cn("min-h-10 max-w-full rounded-lg border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-8 lg:text-[13px]", scelta === v.value ? "border-[var(--scelta-bordo)] bg-[var(--scelta-fondo)] font-semibold text-[var(--scelta-testo)]" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground")}>
          {v.label}{v.n !== undefined && <span className="ml-1.5 tabular-nums opacity-70">{v.n.toLocaleString("it-IT")}</span>}
        </button>
      ))}
    </div>
  );
}
