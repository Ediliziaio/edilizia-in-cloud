import type { ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { useIsMobile } from "@/hooks/use-mobile";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";

/**
 * La scheda della pianta è una pagina da scrivania. Chi la apre dal telefono (un link, la commessa)
 * arriva al disegno, dove si guarda, si misura e si annota, invece che a un avviso senza uscita.
 */
export function PiantaDalTelefono({ children }: { children: ReactNode }) {
  const { id = "" } = useParams();
  const { search } = useLocation();
  const telefono = useIsMobile(640);
  return telefono ? <Navigate replace to={{ pathname: percorsiPlanimetrie.modifica(id), search }} /> : <>{children}</>;
}
