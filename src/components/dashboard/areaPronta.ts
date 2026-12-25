/**
 * Un'area del Cruscotto come «motore» (23/12/2026): legge i suoi dati una volta sola e dà i suoi
 * riquadri e i suoi numeri già disegnati. La sua pagina li mostra tutti; una dashboard creata da chi
 * usa l'app prende quelli che vuole, anche da più aree insieme.
 */
import type { ReactNode } from "react";

export interface AreaPronta {
  /** Per identificativo del registro (`PANNELLI`). Chi non ha il permesso, o non ha niente da dire, non c'è. */
  pannelli: Record<string, ReactNode>;
  /** Per identificativo del registro (`NUMERI`): ognuno è un `NumeroChiave`. */
  numeri: Record<string, ReactNode>;
  /** Una lettura non riuscita: detta una volta sola, sopra i riquadri. */
  avviso?: ReactNode;
  /** I popup che si aprono dai riquadri. */
  finestre?: ReactNode;
  /** Solo nella sua pagina: la guida all'avvio, sopra a tutto. */
  sopra?: ReactNode;
  /** Solo nella sua pagina: i filtri, nella testata. */
  filtri?: ReactNode;
  /** Al posto di tutto: non c'è l'accesso, o non c'è ancora niente da contare. */
  sostituto?: ReactNode;
}

export interface PropsArea {
  /** Dentro una dashboard creata: senza filtri suoi, guide all'avvio e scorciatoie di pagina. */
  incorporata?: boolean;
  children: (area: AreaPronta) => ReactNode;
}

export const alPosto = (sostituto: ReactNode): AreaPronta => ({ pannelli: {}, numeri: {}, sostituto });
/** C'è qualcosa da disegnare? `false`, `null` e `undefined` sono «non per chi guarda». */
export const presente = (nodo: ReactNode) => nodo !== null && nodo !== undefined && nodo !== false;
