/**
 * La testa di una colonna che, cliccata, ordina l'elenco (07/12/2026). La freccia dice il
 * verso; senza ordinamento compare solo passandoci sopra, per non riempire la testata.
 */
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Ordinamento } from "@/lib/tabelle/ordinamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function TestaOrdinabile({
  chiave,
  etichetta,
  ordinamento,
  onOrdina,
  destra,
  className,
}: {
  chiave: string;
  etichetta: React.ReactNode;
  ordinamento: Ordinamento | null;
  /** Senza, la testa è una testa qualunque: la colonna non si ordina. */
  onOrdina?: (chiave: string) => void;
  destra?: boolean;
  className?: string;
}) {
  const t = useT();
  const attiva = ordinamento?.chiave === chiave;
  const verso = attiva ? (ordinamento!.crescente ? "ascending" : "descending") : "none";
  if (!onOrdina) {
    return <th scope="col" data-colonna={chiave} className={cn(destra ? "text-right" : "text-left", className)}>{etichetta}</th>;
  }
  const Icona = !attiva ? ArrowUpDown : ordinamento!.crescente ? ArrowUp : ArrowDown;
  return (
    <th scope="col" data-colonna={chiave} aria-sort={verso} className={cn(destra ? "text-right" : "text-left", className)}>
      <button
        type="button"
        onClick={() => onOrdina(chiave)}
        title={t("Ordina per questa colonna")}
        className={cn(
          "group inline-flex max-w-full items-center gap-1 rounded px-0.5 -mx-0.5 align-middle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          destra && "flex-row-reverse",
          attiva && "text-foreground",
        )}
      >
        <span className="whitespace-nowrap">{etichetta}</span>
        <Icona
          aria-hidden="true"
          className={cn("size-3 shrink-0 transition-opacity", attiva ? "opacity-100" : "opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60")}
        />
      </button>
    </th>
  );
}
