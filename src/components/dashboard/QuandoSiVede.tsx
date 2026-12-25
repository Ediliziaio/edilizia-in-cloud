import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Le sezioni in fondo alla pagina si montano, e leggono i loro dati, quando stanno per entrare
 * nello schermo: chi guarda solo i numeri in cima non le paga. Una volta montate restano.
 */
export function QuandoSiVede({ altezza, children }: { altezza: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (visto || !ref.current) return;
    const osservatore = new IntersectionObserver(([voce]) => { if (voce.isIntersecting) setVisto(true); }, { rootMargin: "300px" });
    osservatore.observe(ref.current);
    return () => osservatore.disconnect();
  }, [visto]);
  // Stampando la pagina si vuole tutto, anche quello che non si è ancora guardato.
  useEffect(() => {
    const mostra = () => setVisto(true);
    window.addEventListener("beforeprint", mostra);
    return () => window.removeEventListener("beforeprint", mostra);
  }, []);
  return <div ref={ref} data-visto={visto || undefined} className="flex flex-col [&>*]:flex-1" style={visto ? undefined : { minHeight: altezza }}>{visto && children}</div>;
}
