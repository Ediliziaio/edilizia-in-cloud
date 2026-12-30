import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { serviziDisponibili } from "./accesso";
import { Archivio } from "./Archivio";

export default function ServiziImpresa() {
  const { effectiveCompany, user, role } = useAuth();
  const { isLoading, isAdmin } = usePermissions();
  const { search } = useLocation();
  const studio =
    role === "accountant" ||
    new URLSearchParams(search).get("commercialistaMode") === "1";
  if (isLoading) return null;
  if (!serviziDisponibili(isAdmin, studio) || !effectiveCompany || !user) {
    return <Navigate replace to="/azienda" />;
  }
  const scope = effectiveCompany.id + ":" + user.id;
  return (
    <Archivio
      azienda={effectiveCompany.id}
      nome={effectiveCompany.name}
      key={scope}
      scope={scope}
    />
  );
}
