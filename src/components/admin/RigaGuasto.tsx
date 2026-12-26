import type { ReactNode } from "react";
import { AlertTriangle, Copy, Eye, OctagonAlert, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Peso = "urgente" | "da-sistemare" | "da-osservare";

export const ASPETTO_GUASTO: Record<Peso, { icona: LucideIcon; colore: string; nome: string }> = {
  urgente: { icona: OctagonAlert, colore: "text-destructive", nome: "Urgente" },
  "da-sistemare": { icona: AlertTriangle, colore: "text-orange-600 dark:text-orange-400", nome: "Da sistemare" },
  "da-osservare": { icona: Eye, colore: "text-muted-foreground", nome: "Da osservare" },
};

/**
 * Una cosa che non va, detta sempre nello stesso ordine: che cosa, chi ne risente, da quando, che cosa fare.
 * Il testo tecnico c'è ma sta chiuso. La usano Salute e Connessioni.
 */
export function RigaGuasto({ peso, titolo, effetto, chi, quando, nomeQuando = "Da quando", rimedio, tecnico, codice, copia, azioni }: {
  peso: Peso;
  titolo: string;
  effetto?: string;
  chi?: string;
  quando?: string;
  nomeQuando?: string;
  rimedio?: string;
  tecnico?: string;
  codice: string;
  /** Il testo da incollare in una richiesta di assistenza. */
  copia: string;
  azioni?: ReactNode;
}) {
  const { icona: Icona, colore, nome } = ASPETTO_GUASTO[peso];
  const copiaTesto = async () => {
    try {
      await navigator.clipboard.writeText(copia);
      toast.success("Dettagli copiati");
    } catch {
      toast.error("Copia non riuscita");
    }
  };
  const righe = [["Chi ne risente", chi], [nomeQuando, quando], ["Cosa fare", rimedio]].filter((riga): riga is [string, string] => !!riga[1]);
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
      <Icona aria-hidden="true" className={cn("mt-0.5 h-5 w-5 shrink-0", colore)} />
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="break-words text-sm font-semibold"><span className="sr-only">{nome}: </span>{titolo}</h3>
        {effetto && <p className="mt-0.5 text-sm">{effetto}</p>}
        {righe.length > 0 && (
          <dl className="mt-1 space-y-0.5 text-[13px]">
            {righe.map(([voce, testo]) => (
              <div key={voce} className="flex gap-3">
                <dt className="w-[5.75rem] shrink-0 text-muted-foreground">{voce}</dt>
                <dd className={cn("min-w-0 break-words", voce === "Cosa fare" && "font-medium")}>{testo}</dd>
              </div>
            ))}
          </dl>
        )}
        <details className="mt-1 text-xs text-muted-foreground">
          <summary aria-label={"Dettagli tecnici: " + titolo} className="w-fit cursor-pointer rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Dettagli tecnici</summary>
          {tecnico && <p className="mt-1 break-words">{tecnico}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-2">
            <span className="break-all font-mono text-[11px]">{codice}</span>
            <Button type="button" size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" onClick={() => void copiaTesto()}
              aria-label={"Copia i dettagli: " + titolo}><Copy aria-hidden="true" className="h-3.5 w-3.5" />Copia per l’assistenza</Button>
          </p>
        </details>
      </div>
      {azioni && <div className="flex shrink-0 items-center gap-1.5 max-sm:w-full max-sm:pl-8">{azioni}</div>}
    </li>
  );
}
