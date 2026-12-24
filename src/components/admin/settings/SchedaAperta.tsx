/**
 * Per le pagine che tengono montate le schede già visitate (Email): i pulsanti di una scheda nascosta non devono restare
 * in testata. La pagina avvolge ogni scheda in `SchedaAperta`; la scheda usa `ComandiScheda` al posto di `ComandiPagina`.
 */
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";

const Aperta = createContext(true);

export function SchedaAperta({ aperta, children }: { aperta: boolean; children: ReactNode }) {
  return <Aperta.Provider value={aperta}>{children}</Aperta.Provider>;
}

export function ComandiScheda(props: ComponentProps<typeof ComandiPagina>) {
  return useContext(Aperta) ? <ComandiPagina {...props} /> : null;
}
