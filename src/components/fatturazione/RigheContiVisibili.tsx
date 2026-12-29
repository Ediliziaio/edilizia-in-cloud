import { useEffect, useRef, useState, type ReactNode } from "react";
import { useContiDocumenti, type FontiConti, type ContoDocumento } from "@/hooks/useContiDocumenti";

type Stato = { data?: ContoDocumento[]; isLoading: boolean; isError: boolean; refetch: () => unknown };
type Props<T> = {
  righe: readonly T[];
  azienda?: string | null;
  abilitato: boolean;
  fonti: (righe: readonly T[]) => FontiConti;
  children: (riga: T, indice: number, conti: Stato) => ReactNode;
  disponibili?: Stato;
  className?: string;
};
const vuoto: Stato = { data: [], isLoading: false, isError: false, refetch: () => undefined };

// Il browser osserva i gruppi, non ogni cella. Nessuna riga viene rimossa dal DOM.
function Gruppo<T>({ righe, azienda, fonti, children, inizio, className }: Props<T> & { inizio: number }) {
  const corpo = useRef<HTMLTableSectionElement>(null);
  const [visibile, setVisibile] = useState(() => typeof IntersectionObserver === "undefined");
  // Un gruppo già letto tiene i suoi conti anche fuori vista (29/12/2026): svuotarlo cambiava la larghezza della colonna
  // e quindi l'altezza delle righe, e l'elenco saliva e scendeva mentre lo si scorreva. Fuori vista non rilegge.
  const [visto, setVisto] = useState(visibile);
  useEffect(() => {
    if (!corpo.current || typeof IntersectionObserver === "undefined") return;
    const osservatore = new IntersectionObserver(eventi => {
      const ultimo = eventi[eventi.length - 1];
      if (!ultimo) return;
      setVisibile(ultimo.isIntersecting);
      if (ultimo.isIntersecting) setVisto(true);
    });
    osservatore.observe(corpo.current);
    return () => osservatore.disconnect();
  }, []);
  const conti = useContiDocumenti(azienda, visto ? fonti(righe) : {}, visibile);
  return <tbody ref={corpo} className={className}>
    {righe.map((riga, i) => children(riga, inizio + i, visto ? conti : vuoto))}
  </tbody>;
}

export function RigheContiVisibili<T>(props: Props<T>) {
  const { righe, azienda, abilitato, disponibili, children, className } = props;
  if (!azienda || !abilitato || disponibili) {
    return <tbody className={className}>{righe.map((riga, i) => children(riga, i, disponibili ?? vuoto))}</tbody>;
  }
  return <>{Array.from({ length: Math.ceil(righe.length / 100) }, (_, i) =>
    <Gruppo key={azienda + ":" + i} {...props} inizio={i * 100} righe={righe.slice(i * 100, i * 100 + 100)} />
  )}</>;
}
