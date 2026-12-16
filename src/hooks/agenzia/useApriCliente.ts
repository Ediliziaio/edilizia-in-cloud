import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Cambia azienda e apre una sua pagina. switchMultiCompany non dice se è riuscito
 * (avvisa da sé e torna indietro): si naviga solo se l'azienda scelta è davvero
 * quella, altrimenti si lavorerebbe dentro il cliente sbagliato.
 */
export function useApriCliente() {
  const { switchMultiCompany } = useAuth();
  const navigate = useNavigate();
  const [inApertura, setInApertura] = useState<string | null>(null);
  async function apri(companyId: string, pagina: string) {
    setInApertura(companyId);
    try {
      await switchMultiCompany(companyId);
      if (sessionStorage.getItem("multi_company_selected") === companyId) navigate(pagina);
    } finally {
      setInApertura(null);
    }
  }
  return { apri, inApertura };
}
