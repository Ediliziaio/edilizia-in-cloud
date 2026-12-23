/**
 * La pagina di una dashboard: i suoi riquadri, disposti come li vuole chi la usa (23/12/2026).
 * La pagina dà il contenuto di ogni riquadro; ordine, larghezza e quali si vedono li decide il
 * registro (`lib/cruscotto/pannelli`) con la scelta salvata da «Modifica».
 */
import type { ReactNode } from "react";
import { EyeOff } from "lucide-react";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSceltaPannelli } from "@/hooks/usePannelliSalvati";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { disponiPannelli, pannelliDaMostrare, PANNELLI, type DefPannello, type IdScheda } from "@/lib/cruscotto/pannelli";
import { cn } from "@/lib/utils";

const PILA = "flex min-w-0 flex-col gap-3";
/** L'ultimo della colonna più corta arriva in fondo: le due colonne finiscono alla stessa altezza. */
const FINO_IN_FONDO = "[&>*:last-child]:flex [&>*:last-child]:flex-1 [&>*:last-child]:flex-col [&>*:last-child>*]:flex-1";

export function PannelliCruscotto({ scheda, pannelli }: { scheda: IdScheda; pannelli: Record<string, ReactNode> }) {
  const t = useT();
  const telefono = useIsMobile();
  const scelta = useSceltaPannelli(scheda);
  const presenti = new Set(Object.keys(pannelli).filter((id) => ![null, undefined, false].includes(pannelli[id] as never)));
  const visibili = pannelliDaMostrare(PANNELLI[scheda], scelta, { telefono, presenti });

  if (visibili.length === 0 && presenti.size > 0) {
    return (
      <PaginaVuota icona={EyeOff}>{t("Tutti i riquadri sono nascosti: riaccendine uno da «Modifica».")}</PaginaVuota>
    );
  }

  // Un riquadro che non ha niente da dire si toglie da sé: il suo posto non deve lasciare un vuoto.
  const disegna = (d: DefPannello) => (
    <div key={d.id} data-riquadro={d.id} className="min-w-0 empty:hidden [&:has(>[data-visto]:empty)]:hidden">{pannelli[d.id]}</div>
  );
  if (telefono) return <div className={PILA}>{visibili.map(disegna)}</div>;
  return (
    <div className={PILA}>
      {disponiPannelli(visibili).map((b) => {
        const chiave = [...b.sinistra, ...b.destra].map((d) => d.id).join("+");
        if (b.destra.length === 0) return b.sinistra.map(disegna);
        // Alla pari: stessa altezza riga per riga. Altrimenti due colonne, ogni riquadro alto quanto serve.
        if (b.tipo === "pari") {
          return <div key={chiave} className="grid gap-3 xl:grid-cols-2 [&>*]:flex [&>*]:flex-col [&>*>*]:flex-1">{disegna(b.sinistra[0])}{disegna(b.destra[0])}</div>;
        }
        return (
          <div key={chiave} className="grid gap-3 xl:grid-cols-2">
            <div className={cn(PILA, FINO_IN_FONDO)}>{b.sinistra.map(disegna)}</div>
            <div className={cn(PILA, FINO_IN_FONDO)}>{b.destra.map(disegna)}</div>
          </div>
        );
      })}
    </div>
  );
}
