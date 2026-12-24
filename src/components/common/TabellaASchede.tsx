import type { ComponentPropsWithoutRef, ElementType } from "react";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { cn } from "@/lib/utils";

/**
 * Una tabella che da telefono diventa una scheda per riga (`max-sm:block`, `block lg:table`…). Lì le regole comuni
 * delle tabelle, che tengono ogni riga su una riga sola, la farebbero uscire dallo schermo: ne resta fuori.
 */
export function TabellaASchede({ come: Tabella = "table", className, ...resto }: ComponentPropsWithoutRef<"table"> & { come?: ElementType }) {
  const schede = useSottoLarghezza(640);
  return <Tabella className={cn(className, schede && "tabella-libera")} {...resto} />;
}
