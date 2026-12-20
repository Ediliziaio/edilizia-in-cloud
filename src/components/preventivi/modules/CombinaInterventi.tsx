import { useAuth } from "@/contexts/AuthContext";
import { useModuliVendita, useModuliVisibilita } from "@/lib/moduli-vendita";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { hasAreaAccess } from "@/components/marketing/preventivi/moduli/salesSelector";
import { PropostaCombinata } from "./PropostaCombinata";
import type { RigaOfferta } from "@/lib/moduli-vendita/propostaCombinata";

export function CombinaInterventi({
  cliente,
  onImport,
}: {
  cliente?: string;
  onImport?: (r: RigaOfferta[], level: number) => void;
}) {
  const { effectiveCompany: company, user } = useAuth();
  const { moduli, isError, isLoading } = useModuliVendita();
  const visibility = useModuliVisibilita();
  if (!company?.id || !user?.id || isLoading || isError || visibility.isLoading)
    return null;
  const aree = SALES_AREAS.filter(
    (a) =>
      visibility.isAreaVisibile(a) &&
      hasAreaAccess(moduli.find((v) => v.modulo.slug === a.sourceModule)),
  );
  const scope = company.id + ":" + user.id;
  return (
    <PropostaCombinata
      key={scope}
      companyId={scope}
      azienda={company.business_name || company.name || ""}
      aree={aree}
      cliente={cliente}
      onImport={onImport}
    />
  );
}
