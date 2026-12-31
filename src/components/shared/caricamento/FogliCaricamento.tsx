import { ArrowUp, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import "./caricamento.css";

/** Tre fogli in pila: si aprono a ventaglio quando si passa sull'area o ci si trascina un file. */
export function FogliCaricamento({ piccoli, occupato, className }: { piccoli?: boolean; occupato?: boolean; className?: string }) {
  const misura = piccoli ? "h-3.5 w-3.5" : "h-5 w-5";
  return (
    <span className={cn("fogli-caricamento", className)} data-piccoli={piccoli ? "" : undefined} aria-hidden="true">
      <span className="foglio-sx" />
      <span className="foglio-dx" />
      <span className="foglio-centro">{occupato ? <Loader2 className={cn(misura, "animate-spin")} /> : <ArrowUp className={misura} strokeWidth={2.5} />}</span>
    </span>
  );
}
