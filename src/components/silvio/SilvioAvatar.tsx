/**
 * SilvioAvatar — Silvio in piccolo (viso e spalle), accanto ai messaggi e nelle testate.
 * Sul computer è la mascotte senza cerchio; sul telefono sta dentro un tondo
 * arancio (scelte del titolare, 25/12/2026). Per la figura che saluta c'è SilvioVivo.
 *
 * Per cambiare immagine si mette in /public un file con un NOME NUOVO e si
 * aggiorna qui: con lo stesso nome chi ha già l'immagine nel browser
 * continuerebbe a vedere quella vecchia.
 *
 *   <SilvioAvatar size={28} />
 *   <SilvioAvatar animated="idle" />       // leggero "respiro"
 *   <SilvioAvatar animated="thinking" />   // rimbalzo (Silvio elabora)
 */
import { cn } from "@/lib/utils";

export type SilvioAvatarBg = "gradient" | "light" | "navy" | "none" | "orange" | "white";
export type SilvioAvatarAnim = false | "idle" | "thinking";

const SILVIO_VISO = "/silvio-viso.webp";
/** Ritaglio pensato per stare dentro un tondo colorato: telefono e pagine del sito. */
export const SILVIO_TONDO = "/silvio-tondo.webp";

interface SilvioAvatarProps {
  /** Lato in px. Default 40. */
  size?: number;
  /** Non cambia più nulla: il tondo dipende dallo schermo. Resta per chi lo passa ancora. */
  bg?: SilvioAvatarBg;
  /** Animazione: "idle" (respiro) o "thinking" (rimbalzo). Default off. */
  animated?: SilvioAvatarAnim;
  className?: string;
  title?: string;
}

export function SilvioAvatar({ size = 40, animated = false, className, title = "Silvio AI" }: SilvioAvatarProps) {
  return (
    <picture className="contents">
      {/* hidden: dentro una riga flex il source conterebbe come elemento e aggiungerebbe uno spazio */}
      <source className="hidden" media="(max-width: 767px)" srcSet={SILVIO_TONDO} />
      <img
        src={SILVIO_VISO}
        alt={title}
        title={title}
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        style={{ width: size, height: size }}
        className={cn(
          "silvio-stacco shrink-0 select-none object-contain",
          animated === "idle" && "animate-silvio-breathe",
          animated === "thinking" && "animate-silvio-bob",
          className,
          "rounded-none max-md:rounded-full max-md:bg-orange-500 max-md:[filter:none]",
        )}
      />
    </picture>
  );
}

export default SilvioAvatar;
