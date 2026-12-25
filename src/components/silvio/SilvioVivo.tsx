/**
 * SilvioVivo — Silvio a mezzo busto, senza cerchio, che saluta e fa l'occhiolino.
 *
 * Da fermo è un'immagine di pochi KB. I gesti sono strisce di 26 fotogrammi
 * (ricavate dalle mini-animazioni della mascotte) che si scaricano solo quando
 * servono, partono una volta e tornano alla posa di partenza: il primo e
 * l'ultimo fotogramma sono la posa ferma, quindi non si vede lo stacco.
 * Con «riduci movimento» attivo Silvio resta fermo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type GestoSilvio = "saluto" | "occhiolino";

const FERMO = "/silvio-mezzobusto.webp";
const GESTI: Record<GestoSilvio, { src: string; durata: string }> = {
  saluto: { src: "/silvio-saluto.webp", durata: "2.6s" },
  occhiolino: { src: "/silvio-occhiolino.webp", durata: "2.4s" },
};
const FOTOGRAMMI = 26;
const PROPORZIONE = 124 / 162;
const GIA_SALUTATO = "silvio-ha-salutato";

function movimentoRidotto() {
  return typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface SilvioVivoProps {
  /** Altezza in px della figura intera, mani comprese. */
  altezza?: number;
  /** Gesto da fare una volta per sessione, poco dopo l'arrivo. */
  benvenuto?: GestoSilvio;
  /** Quando passa a true Silvio fa l'occhiolino (es. mouse sopra). */
  richiamo?: boolean;
  className?: string;
  /** Testo alternativo; vuoto se il bottone che lo contiene ha già un nome. */
  title?: string;
}

export function SilvioVivo({ altezza = 72, benvenuto, richiamo = false, className, title = "" }: SilvioVivoProps) {
  const radice = useRef<HTMLSpanElement>(null);
  const vivo = useRef(true);
  const [gesto, setGesto] = useState<GestoSilvio | null>(null);

  const fai = useCallback((g: GestoSilvio) => {
    // La striscia parte solo quando è già scaricata: niente lampi a vuoto.
    const img = new Image();
    img.onload = () => { if (vivo.current) setGesto((ora) => ora ?? g); };
    img.src = GESTI[g].src;
  }, []);

  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; };
  }, []);

  useEffect(() => {
    if (!benvenuto) return;
    const t = window.setTimeout(() => {
      // Tondo del computer e barra del telefono sono montati insieme: saluta solo quello che si vede.
      if (!radice.current?.getClientRects().length || movimentoRidotto()) return;
      try {
        if (sessionStorage.getItem(GIA_SALUTATO)) return;
        sessionStorage.setItem(GIA_SALUTATO, "1");
      } catch { return; }
      fai(benvenuto);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [benvenuto, fai]);

  useEffect(() => {
    if (richiamo && !movimentoRidotto()) fai("occhiolino");
  }, [richiamo, fai]);

  const larghezza = Math.round(altezza * PROPORZIONE);
  return (
    <span
      ref={radice}
      className={cn("relative block shrink-0 select-none", className)}
      // A sinistra c'è lo spazio per la mano che saluta: senza questo scarto il corpo sta fuori centro.
      style={{ width: larghezza, height: altezza, left: -Math.round(larghezza * 0.08) }}
    >
      <img
        src={FERMO}
        alt={title}
        width={larghezza}
        height={altezza}
        draggable={false}
        decoding="async"
        className={cn("block max-w-none", gesto && "opacity-0")}
        style={{ width: larghezza, height: altezza }}
      />
      {gesto && (
        <span
          aria-hidden
          data-gesto={gesto}
          className="absolute inset-0 animate-silvio-gesto bg-no-repeat"
          style={{
            backgroundImage: `url(${GESTI[gesto].src})`,
            backgroundSize: `${FOTOGRAMMI * 100}% 100%`,
            animationDuration: GESTI[gesto].durata,
          }}
          onAnimationEnd={() => setGesto(null)}
        />
      )}
    </span>
  );
}
