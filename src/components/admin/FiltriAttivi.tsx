import { FilterX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FILTRO_ATTIVO } from "@/components/admin/vistePronteStile";

/** Quanti risultati e quali filtri li hanno ristretti, sotto la barra di Elenco clienti e Utenti. */
export function FiltriAttivi({ conteggio, filtri, onAzzera }: {
  conteggio: string;
  filtri: { chiave: string; testo: string; togli: () => void }[];
  onAzzera: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-1 font-medium text-muted-foreground">{conteggio}</span>
      {filtri.map((f) => (
        <Button key={f.chiave} type="button" variant="outline" className={FILTRO_ATTIVO} aria-label={`Rimuovi filtro ${f.testo}`} title={f.testo} onClick={f.togli}>
          <span className="truncate">{f.testo}</span><X aria-hidden="true" className="h-3 w-3 shrink-0" />
        </Button>
      ))}
      <Button type="button" variant="ghost" className="h-7 gap-1 px-2 text-xs text-muted-foreground" onClick={onAzzera}>
        <FilterX aria-hidden="true" className="h-3 w-3" />Azzera filtri
      </Button>
    </div>
  );
}
