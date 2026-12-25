/**
 * La risposta in una frase alla domanda della pagina, prima dei numeri (25/12/2026).
 * Lo stato si legge anche senza colore: ogni tono ha il suo segno. Se il dato manca la frase lo dice
 * e il collegamento porta a completarlo: mai uno zero al posto di un numero che non c'è.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleAlert, HelpCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type TonoRisposta = "bene" | "attenzione" | "male" | "manca";

const SEGNI = {
  bene: { Icona: CheckCircle2, colore: "text-emerald-700 dark:text-emerald-400", nome: "Va bene" },
  attenzione: { Icona: AlertTriangle, colore: "text-orange-700 dark:text-orange-400", nome: "Da guardare" },
  male: { Icona: CircleAlert, colore: "text-red-700 dark:text-red-400", nome: "Va male" },
  manca: { Icona: HelpCircle, colore: "text-muted-foreground", nome: "Dato mancante" },
} as const;

export interface DatiRisposta {
  tono: TonoRisposta;
  frase: ReactNode;
  /** Perché, o da cosa dipende. */
  perche?: ReactNode;
  to?: string;
  cta?: string;
}

function Segno({ tono, className }: { tono: TonoRisposta; className?: string }) {
  const t = useT();
  const { Icona, colore, nome } = SEGNI[tono];
  return <><Icona aria-hidden="true" className={cn("shrink-0", colore, className)} /><span className="sr-only">{t(nome)}: </span></>;
}

const COLLEGAMENTO = "inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline";

/** Una riga sotto la domanda, in testa a una vista. */
export function Risposta({ tono, frase, perche, to, cta, className }: DatiRisposta & { className?: string }) {
  return (
    <div className={cn("flex items-start gap-2 text-sm leading-5", className)}>
      <Segno tono={tono} className="mt-0.5 h-4 w-4" />
      <p className="min-w-0"><strong className="font-semibold">{frase}</strong>
        {perche && <span className="text-muted-foreground"> {perche}</span>}
        {to && cta && <>{" "}<Link to={to} className={COLLEGAMENTO}>{cta}<ArrowRight aria-hidden="true" className="h-3 w-3" /></Link></>}
      </p>
    </div>
  );
}

/** Un terzo del Riepilogo: domanda, risposta, perché. */
export function RispostaGrande({ domanda, risposta }: { domanda: string; /** `null` finché i dati arrivano. */ risposta: DatiRisposta | null }) {
  const t = useT();
  return (
    <section className="flex min-w-0 flex-col rounded-xl border bg-card p-4 max-sm:p-3" aria-busy={!risposta}>
      <h2 className="text-xs font-medium text-muted-foreground">{domanda}</h2>
      {risposta ? <>
        <p className="mt-1.5 flex items-start gap-2 text-base font-semibold leading-snug">
          <Segno tono={risposta.tono} className="mt-0.5 h-5 w-5" /><span className="min-w-0">{risposta.frase}</span>
        </p>
        {risposta.perche && <p className="mt-1.5 text-[13px] leading-snug text-muted-foreground">{risposta.perche}</p>}
        {risposta.to && risposta.cta && <Link to={risposta.to} className={cn(COLLEGAMENTO, "mt-auto pt-2")}>{risposta.cta}<ArrowRight aria-hidden="true" className="h-3 w-3" /></Link>}
      </> : <div role="status" aria-label={t("Caricamento…")} className="mt-2 space-y-2"><Skeleton className="h-5 w-4/5" /><Skeleton className="h-4 w-3/5" /></div>}
    </section>
  );
}
