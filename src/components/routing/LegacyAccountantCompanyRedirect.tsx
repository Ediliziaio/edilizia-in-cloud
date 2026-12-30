import { Navigate, useParams } from "react-router-dom";

export function LegacyAccountantCompanyRedirect() {
  const { companyId } = useParams();
  // La pagina di destinazione verifica la delega prima di aprire l’azienda.
  const path = companyId && companyId !== "." && companyId !== ".." && companyId !== ":companyId"
    ? `/commercialista/aziende/${encodeURIComponent(companyId)}`
    : "/commercialista/clienti";
  return <Navigate to={path} replace />;
}
