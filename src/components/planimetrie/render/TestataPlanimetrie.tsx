import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Testata dello spazio Planimetrie; le pagine interne tornano al progetto o all'elenco. */
export function TestataPlanimetrie({ indietro, titolo, sottotitolo, azioni, compatta, frecciaSoloComputer, titoloSoloComputer }: {
  indietro?: string; titolo: string; sottotitolo?: string; azioni?: ReactNode;
  /** Sul telefono lascia solo i pulsanti: nell'editor il titolo rubava 90 px al disegno (24/11/2026). */
  compatta?: boolean;
  /** Sul telefono la freccia c'è già nella barra dell'app: due insieme confondono. */
  frecciaSoloComputer?: boolean;
  /** Sul telefono il titolo resta solo per chi ascolta la pagina: accanto al campo del nome se ne leggeva una lettera. */
  titoloSoloComputer?: boolean;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const naviga = useNavigate();
  if (telefono) return <TestataScheda titolo={titolo} azioni={azioni} sotto={!compatta && sottotitolo ? <span>{sottotitolo}</span> : undefined}
    indietro={indietro ? { etichetta: t("Indietro"), onClick: () => naviga(indietro) } : undefined} />;
  return (
    <div className={`flex flex-wrap ${compatta ? "items-center gap-x-1.5 gap-y-1 max-md:flex-nowrap" : "items-start gap-3"}`}>
      {indietro && <Button asChild variant="ghost" size="icon" className={`shrink-0${frecciaSoloComputer ? " max-md:hidden" : ""}`} aria-label={t("Indietro")}>
        <Link to={indietro}>
          <ArrowLeft className="h-5 w-5" />
        </Link>
      </Button>}
      {/* Larghezza minima del titolo: sotto, i pulsanti vanno a capo. Senza, a ~800 px
          i cinque pulsanti lo schiacciavano a «Dem / o ·…» (23/11/2026). */}
      <div className={`min-w-0 flex-1 ${compatta ? "basis-0 sm:min-w-[9rem] max-md:basis-auto" : "basis-[calc(100%-3.5rem)] sm:min-w-[18rem] sm:basis-0"}${titoloSoloComputer ? " max-md:sr-only" : ""}`}>
        <h1 className={`break-words font-bold leading-tight text-foreground ${compatta ? "line-clamp-1 text-base" : "line-clamp-2 text-2xl max-md:text-lg"}`}>{titolo}</h1>
        {sottotitolo && <p className={`text-muted-foreground ${compatta ? "truncate text-xs max-md:hidden" : "text-sm max-md:text-xs"}`}>{sottotitolo}</p>}
      </div>
      {azioni && <div className={`flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0${compatta ? " max-md:w-auto max-md:shrink-0 max-md:flex-nowrap" : ""}${titoloSoloComputer ? " max-md:min-w-0 max-md:flex-1" : ""}`}>{azioni}</div>}
    </div>
  );
}
