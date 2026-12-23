import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { segnaIngresso } from "@/lib/agenzia/ingresso";

/**
 * Cambia azienda e apre una sua pagina. switchMultiCompany non dice se è riuscito
 * (avvisa da sé e torna indietro): si naviga solo se l'azienda scelta è davvero
 * quella, altrimenti si lavorerebbe dentro il cliente sbagliato.
 * Prima di uscire ricorda da dove si veniva: nel cliente la fascia in alto riporta qui.
 */
export function useApriCliente() {
  const { switchMultiCompany, multiCompanyAccesses, profile } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [inApertura, setInApertura] = useState<string | null>(null);
  async function apri(companyId: string, pagina: string) {
    setInApertura(companyId);
    try {
      await switchMultiCompany(companyId);
      if (sessionStorage.getItem("multi_company_selected") === companyId) {
        segnaIngresso({
          companyId, ritorno: `${pathname}${search}`,
          cliente: multiCompanyAccesses?.find((a) => a.company_id === companyId)?.company?.name ?? "",
          operatore: [profile?.first_name, profile?.last_name].filter(Boolean).join(" "),
        });
        navigate(pagina);
      }
    } finally {
      setInApertura(null);
    }
  }
  return { apri, inApertura };
}
