/**
 * I filtri di una dashboard (commerciale, fonte, operatore) stanno sempre nello stesso posto: nella
 * testata, accanto al periodo. Li scrive la pagina, li mostra la cornice.
 */
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Il nodo della testata. `undefined` = la pagina è senza cornice: i filtri restano dove sono scritti. */
export const PostoFiltri = createContext<HTMLElement | null | undefined>(undefined);

export function FiltriCruscotto({ children }: { children: ReactNode }) {
  const posto = useContext(PostoFiltri);
  if (posto === undefined) return <div className="flex flex-wrap items-center gap-2 print:hidden">{children}</div>;
  return posto && createPortal(children, posto);
}
