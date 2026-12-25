import { useEffect, useState } from "react";
import { sottoLarghezza } from "@/hooks/useSottoLarghezza";

/**
 * Sul telefono la tastiera copre il fondo dello schermo ma `100dvh` non si accorcia: qui c'è
 * la parte che si vede davvero, così il campo per scrivere resta sopra la tastiera.
 * `null` quando la tastiera è chiusa o si è a computer.
 */
export function useAreaVisibile(attivo: boolean): { altezza: number; inizio: number } | null {
  const [area, setArea] = useState<{ altezza: number; inizio: number } | null>(null);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!attivo || !vv) return;
    const aggiorna = () => {
      const tastiera = sottoLarghezza(1024) && vv.scale <= 1.01 && vv.height < window.innerHeight - 80;
      const altezza = Math.round(vv.height); const inizio = Math.round(vv.offsetTop);
      setArea((prima) => !tastiera ? null : prima?.altezza === altezza && prima.inizio === inizio ? prima : { altezza, inizio });
    };
    aggiorna();
    vv.addEventListener("resize", aggiorna);
    vv.addEventListener("scroll", aggiorna);
    return () => {
      vv.removeEventListener("resize", aggiorna);
      vv.removeEventListener("scroll", aggiorna);
      setArea(null);
    };
  }, [attivo]);
  return area;
}
