/** Cosa non torna nella pianta: l'elenco (pannello) e il pulsante sempre in vista sul disegno. Un clic porta al punto. */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, ListChecks, Ruler } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { VoceDaSistemare } from "@/lib/planimetrie/daSistemare";

export function ElencoDaSistemare({ voci, onVai, massimo = Infinity }: { voci: readonly VoceDaSistemare[]; onVai: (v: VoceDaSistemare) => void; massimo?: number }) {
  const t = useT();
  const [tutte, setTutte] = useState(false);
  const inVista = tutte ? voci : voci.slice(0, massimo);
  return <>
    <ul className="divide-y">
      {inVista.map(v => <li key={v.chiave}>
        <button type="button" disabled={!v.oggetto} onClick={() => onVai(v)}
          className="flex min-h-11 w-full items-start gap-2 rounded-md px-1.5 py-2 text-left text-xs leading-snug outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:hover:bg-muted">
          <AlertTriangle className={cn("mt-px size-4 shrink-0", v.gravita === "errore" ? "text-red-600 dark:text-red-400" : "text-orange-600 dark:text-orange-400")} aria-hidden="true" />
          <span className="min-w-0 flex-1">{v.piano && <span className="block font-medium text-muted-foreground">{v.piano}</span>}{t(v.testo, v.parti)}</span>
          {v.oggetto && <ChevronRight className="mt-px size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
        </button>
      </li>)}
    </ul>
    {voci.length > inVista.length && <Button type="button" variant="ghost" size="sm" className="mt-1 h-9 w-full" onClick={() => setTutte(true)}>{t("Mostra gli altri {n}", { n: voci.length - inVista.length })}</Button>}
  </>;
}

export function IndicatoreDaSistemare({ voci, onVai, onScala, stimate = 0, onStimate, onCompletezza, telefono }: {
  voci: readonly VoceDaSistemare[];
  onVai: (v: VoceDaSistemare) => void;
  /** Presente = la scala del modello è ancora da confermare. */
  onScala?: () => void;
  /** Misure ancora stimate su questa vista. */
  stimate?: number;
  onStimate?: () => void;
  onCompletezza?: () => void;
  telefono?: boolean;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const n = voci.length + (onScala ? 1 : 0) + (stimate ? 1 : 0);
  const errori = voci.some(v => v.gravita === "errore");
  const scegli = (azione: () => void) => { setAperto(false); azione(); };
  return <Popover open={aperto} onOpenChange={setAperto}>
    <PopoverTrigger asChild>
      <Button type="button" size="sm" variant="outline" className={cn("gap-1.5 bg-background shadow-sm", telefono && "min-h-10",
        n > 0 && (errori ? "border-red-300 text-red-800 hover:text-red-800 dark:border-red-800 dark:text-red-300" : "border-orange-300 text-orange-800 hover:text-orange-800 dark:border-orange-800 dark:text-orange-300"))}>
        {n > 0 ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 className="text-emerald-600" aria-hidden="true" />}
        {/* Sul telefono resta il numero: accanto ci sono annulla, ripeti e zoom. */}
        {telefono && n > 0 && <span aria-hidden="true">{n}</span>}
        <span className={telefono ? "sr-only" : undefined}>{n > 0 ? t("{n} da sistemare", { n }) : t("Disegno in ordine")}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent side="top" align="start" aria-label={t("Cosa manca o non torna")} className="max-h-[60dvh] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-2"
      onCloseAutoFocus={e => e.preventDefault()}>
      <p className="px-1.5 pb-1 text-sm font-semibold">{t("Cosa manca o non torna")}</p>
      {n === 0 && <p className="px-1.5 pb-2 text-xs text-muted-foreground">{t("Stanze chiuse, porte e finestre sulle loro pareti, nessuna misura stimata.")}</p>}
      {([onScala && { id: "scala", testo: t("La scala del disegno è da confermare: basta una lunghezza che conosci."), vai: onScala },
        stimate > 0 && { id: "stimate", testo: t("Misure ancora stimate: {n}. Controllale una alla volta.", { n: stimate }), vai: onStimate }]).map(r => r && <button key={r.id} type="button" disabled={!r.vai}
        onClick={() => scegli(() => r.vai?.())} className="flex min-h-11 w-full items-start gap-2 rounded-md px-1.5 py-2 text-left text-xs leading-snug outline-none enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <Ruler className="mt-px size-4 shrink-0 text-orange-600 dark:text-orange-400" aria-hidden="true" /><span className="flex-1">{r.testo}</span><ChevronRight className="mt-px size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>)}
      <ElencoDaSistemare voci={voci} onVai={v => scegli(() => onVai(v))} />
      {onCompletezza && <Button type="button" variant="ghost" size="sm" className="mt-1 min-h-10 w-full justify-start border-t px-1.5" onClick={() => scegli(onCompletezza)}>
        <ListChecks aria-hidden="true" /> {t("Controlla completezza")}
      </Button>}
    </PopoverContent>
  </Popover>;
}
