/**
 * I pezzi del controllo del periodo, uguali in Rapportini e Rendiconti (28/12/2026): l'avanzamento davanti ai numeri,
 * l'interruttore «solo da controllare» nella barra dei filtri e la frase di quando non resta più niente.
 */
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { Avanzamento, OpzioneControllo } from "@/lib/orders/avanzamentoControllo";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** `frase`: già tradotta, «{fatti} di {totale} approvati» o «… confermati». */
export function BarraAvanzamento({ a, frase, attivo, onClick }: {
  a: Avanzamento; frase: string;
  /** Il clic mostra solo i già controllati, e di nuovo tutti. */
  attivo?: boolean; onClick?: () => void;
}) {
  const t = useT();
  const n = (x: number) => x.toLocaleString(intlCampo());
  const cantieri = t("Cantieri completati: {n} di {totale}", { n: n(a.cantieriCompletati), totale: n(a.cantieri) });
  const committenti = t("Committenti completati: {n} di {totale}", { n: n(a.committentiCompletati), totale: n(a.committenti) });
  const finito = a.attesa === 0;
  const Fuori = onClick ? "button" : "div";
  return (
    <Fuori {...(onClick ? { type: "button" as const, onClick, "aria-pressed": !!attivo } : {})} title={`${frase} · ${cantieri} · ${committenti}`}
      className={cn("block w-44 text-left max-sm:w-full", onClick && "rounded-md px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary", attivo && "bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-950")}>
      <p className="flex items-baseline justify-between gap-2 text-xs leading-4">
        <span className="truncate font-medium text-slate-600 dark:text-slate-300">{frase}</span>
        <span className="shrink-0 font-semibold tabular-nums text-[color:var(--blu)] dark:text-white">{a.percento}%</span>
      </p>
      <div role="progressbar" aria-label={frase} aria-valuemin={0} aria-valuemax={100} aria-valuenow={a.percento} className="my-0.5 h-1.5 overflow-hidden rounded-full bg-slate-400/40 dark:bg-slate-700">
        <div className={cn("h-full rounded-full", finito ? "bg-emerald-600" : "bg-blue-600")} style={{ width: `${a.percento}%` }} />
      </div>
      <p className="truncate text-[11px] leading-4 text-slate-500 dark:text-slate-400">{cantieri}</p>
    </Fuori>
  );
}

export function SoloDaControllare({ etichetta, attivo, onCambia }: { etichetta: string; attivo: boolean; onCambia: (attivo: boolean) => void }) {
  return (
    <label className={cn("inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-xl border px-2.5 text-xs font-medium max-sm:h-10 max-sm:flex-[1_1_55%] max-sm:justify-between max-sm:text-sm",
      attivo ? "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white" : "border-border/80 bg-background text-slate-600 dark:text-slate-300")}>
      {etichetta}
      <Switch checked={attivo} onCheckedChange={onCambia} aria-label={etichetta} className="h-4 w-7 data-[state=checked]:bg-orange-600 [&>span]:h-3 [&>span]:w-3 [&>span]:data-[state=checked]:translate-x-3" />
    </label>
  );
}

/** Non resta niente: se si lavorava su un cantiere o su un committente si propone il prossimo. */
export function ControlloFinito({ frase, prossimo, onProssimo, onMostraTutti, arretrati }: {
  frase: string; prossimo: OpzioneControllo | null; onProssimo: (prossimo: OpzioneControllo) => void; onMostraTutti: () => void;
  /** Restano documenti prima del periodo: si apre il riquadro coi mesi. «Vai al mese prima» finiva anche su un mese vuoto. */
  arretrati?: { etichetta: string; apri: () => void } | null;
}) {
  const t = useT();
  return (
    <div className="px-4 py-10 text-center">
      <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" aria-hidden="true" />
      <p role="status" className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">{frase}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {prossimo && <Button size="sm" onClick={() => onProssimo(prossimo)}>{t("Passa a {nome}", { nome: prossimo.label })}</Button>}
        <Button variant="outline" size="sm" onClick={onMostraTutti}>{t("Mostra anche i già controllati")}</Button>
        {!prossimo && arretrati && <Button variant="outline" size="sm" onClick={arretrati.apri}>{arretrati.etichetta}</Button>}
      </div>
    </div>
  );
}
