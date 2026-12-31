import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic } from "lucide-react";
import { useLivelloVoce } from "@/hooks/useLivelloVoce";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { IsolaCaricata } from "./IsolaCaricata";

const tempo = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Una registrazione vocale in corso, con la stessa isola delle telefonate:
 * l'anello segue la voce, il rosso ferma, la X (se c'è `onScarta`) butta via.
 * Va montata solo mentre si registra. Se scorrendo la pagina esce dallo schermo,
 * l'isola compare in alto: il microfono acceso si deve sempre vedere e fermare.
 */
export function IsolaRegistrazione({
  secondi,
  massimo,
  flusso,
  onFerma,
  onScarta,
  etichettaFerma,
  soloFuoriVista = false,
}: {
  secondi: number;
  /** Secondi dopo i quali si ferma da sola; senza, non c'è un limite. */
  massimo?: number;
  flusso: () => MediaStream | null | undefined;
  onFerma: () => void;
  onScarta?: () => void;
  etichettaFerma?: string;
  /** Per i registratori che hanno già il loro disegno in pagina. */
  soloFuoriVista?: boolean;
}) {
  const t = useT();
  const posto = useRef<HTMLDivElement>(null);
  const [fuori, setFuori] = useState(false);
  const livello = useLivelloVoce(true, flusso);
  useEffect(() => {
    const nodo = posto.current;
    if (!nodo || typeof IntersectionObserver === "undefined") return;
    const occhio = new IntersectionObserver(([voce]) =>
      setFuori(!voce.isIntersecting),
    );
    occhio.observe(nodo);
    return () => occhio.disconnect();
  }, []);

  const isola = (
    <IsolaCaricata
      serve
      call={{
        name: t("Registrazione"),
        phase: "recording",
        time: tempo(secondi),
        note: massimo ? `/ ${tempo(massimo)}` : undefined,
      }}
      avatar={<Mic />}
      level={livello}
      onAccept={onFerma}
      onHangup={onScarta}
      labels={{
        accept: etichettaFerma ?? t("Ferma registrazione"),
        decline: t("Scarta"),
        hangup: t("Scarta"),
        minimize: t("Riduci"),
        expand: t("Espandi"),
        status: t("Registrazione in corso"),
      }}
    />
  );
  return (
    <div ref={posto} className="max-w-full">
      {soloFuoriVista ? (
        // Un punto alto un pixel: serve solo a sapere se è sullo schermo.
        <span aria-hidden="true" className="block h-px" />
      ) : (
        <>
          <span role="timer" className="sr-only">
            {tempo(secondi)}
            {massimo ? ` / ${tempo(massimo)}` : ""}
          </span>
          <div className="w-fit [zoom:0.88]">{isola}</div>
        </>
      )}
      {fuori &&
        createPortal(
          <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-[90] flex justify-center">
            {isola}
          </div>,
          document.body,
        )}
    </div>
  );
}
