// La colonna dell'anagrafica nelle schede cliente e committente: al computer si chiude di lato
// e resta una striscia per riaprirla. La scelta vale per chi guarda, su questo browser.
import { useState, type ReactElement, type ReactNode } from "react";
import { User } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CHIAVE = "scheda-anagrafica-chiusa";

export function useAnagraficaChiusa(): [boolean, (chiusa: boolean) => void] {
  const [chiusa, setChiusa] = useState<boolean>(() => {
    try { return localStorage.getItem(CHIAVE) === "1"; } catch { return false; }
  });
  const cambia = (v: boolean): void => {
    setChiusa(v);
    try { localStorage.setItem(CHIAVE, v ? "1" : "0"); } catch { /* il browser non salva: vale solo per ora */ }
  };
  return [chiusa, cambia];
}

/**
 * `cediSpazio`: a destra è aperto un pannello. Sotto i 1536px le due colonne fisse insieme
 * lasciavano al diario una striscia di 250px («Committente registr…»): lì l'anagrafica si
 * riduce alla sua barretta, senza toccare la scelta salvata. Dai 1536px in su restano
 * aperte tutte e due. Riaprirla dalla barretta tocca a chi la usa (di solito chiude il
 * pannello: una colonna alla volta, quando lo spazio è poco).
 */
export function ColonnaAnagrafica({ chiusa, cediSpazio = false, onApri, children }: { chiusa: boolean; cediSpazio?: boolean; onApri: () => void; children: ReactNode }): ReactElement {
  const t = useT();
  const ridotta = !chiusa && cediSpazio;
  return (
    <div className={cn("order-2 shrink-0 lg:order-none lg:flex lg:h-full lg:min-h-0 lg:flex-col", chiusa ? "lg:w-10" : ridotta ? "lg:w-10 2xl:w-72" : "lg:w-72")}>
      {(chiusa || ridotta) && (
        <div className={cn("hidden w-10 flex-col items-center gap-1 rounded-2xl border bg-muted/30 py-2 lg:flex lg:h-full", ridotta && "2xl:hidden")}>
          <button type="button" aria-label={t("Apri l'anagrafica")} title={t("Apri l'anagrafica")} onClick={onApri}
            className="flex h-8 w-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <User className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {/* Resta montata anche chiusa: sul telefono si vede sempre, e un campo in modifica non si perde.
          Al computer scorre dentro di sé, come la colonna della scheda contatto: senza, l'anagrafica
          allungava la pagina e la barra di scorrimento era quella del browser, lontana dai campi.
          `barra-sempre-visibile` la tiene in vista invece di farla comparire solo mentre si scorre. */}
      <div
        className={cn(
          "space-y-3 lg:min-h-0 lg:flex-1 lg:overflow-y-scroll lg:pr-1 barra-sempre-visibile",
          chiusa && "lg:hidden",
          ridotta && "lg:hidden 2xl:block",
        )}
      >
        {children}
      </div>
    </div>
  );
}
