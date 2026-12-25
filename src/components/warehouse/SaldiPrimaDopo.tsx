import { formattaQuantitaMovimento as fmt } from "@/lib/magazzino/quantitaMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface Saldo { giacenza: number; impegnato: number }

/**
 * Quanto c'era e quanto resterà, scritto allo stesso modo in ogni conferma del magazzino (25/12/2026):
 * carico, prelievo, spostamento e rettifica d'inventario. Solo lettura: i conti li fa chi lo usa.
 */
export function SaldiPrimaDopo({ prima, dopo, unita, etichetta, titolo, className }: {
  prima: Saldo; dopo: Saldo; unita?: string | null;
  /** Il nome per i lettori di schermo. */
  etichetta: string;
  /** Davanti ai numeri: il magazzino, quando ce n'è più d'uno. */
  titolo?: string;
  className?: string;
}) {
  const t = useT();
  const voci: Array<[string, number, number]> = [
    ["Giacenza", prima.giacenza, dopo.giacenza],
    ["Impegnato", prima.impegnato, dopo.impegnato],
    ["Disponibile", prima.giacenza - prima.impegnato, dopo.giacenza - dopo.impegnato],
  ];
  return (
    <div className={cn("min-w-0", className)}>
      {titolo && <p className="mb-0.5 truncate text-xs font-medium" title={titolo}>{titolo}</p>}
      <dl aria-label={etichetta} className="grid grid-cols-3 gap-x-3 text-xs">
        {voci.map(([nome, a, b]) => <div key={nome} className="min-w-0">
          <dt className="truncate text-muted-foreground">{t(nome)}</dt>
          <dd className="break-words text-sm tabular-nums text-muted-foreground">
            {fmt(a)} → <strong className={cn("font-semibold", b < 0 ? "text-destructive" : a === b ? "text-muted-foreground" : "text-foreground")}>{fmt(b)}</strong>
            {unita && <span className="ml-1 text-xs max-sm:hidden">{unita}</span>}
          </dd>
        </div>)}
      </dl>
    </div>
  );
}
