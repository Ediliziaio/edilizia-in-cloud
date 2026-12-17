import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { aziendeGestibili, cambiaCliente, clienteDaIndirizzo, indirizzoSezione } from "@/lib/agenzia/strumenti";

/** Il cliente scelto in alto vale per tutta l'area. Sta nell'indirizzo: si ritrova tornando indietro e si può mandare a un collega. */
export function useClienteScelto() {
  const { multiCompanyAccesses } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const aziende = useMemo(() => aziendeGestibili(multiCompanyAccesses ?? []), [multiCompanyAccesses]);
  const id = clienteDaIndirizzo(pathname, search) ?? "";
  return {
    aziende, id, scelto: aziende.find((a) => a.id === id),
    scegli: (nuovo: string) => navigate(cambiaCliente(pathname, search, nuovo)),
    verso: (sezione: string) => indirizzoSezione(sezione, id, new URLSearchParams(search).get("periodo") ?? ""),
  };
}
