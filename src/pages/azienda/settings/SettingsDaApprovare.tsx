/**
 * /azienda/impostazioni/da-approvare — azioni dei collegamenti AI a livello
 * "proponi" in attesa di un amministratore. Vedi ApprovazioniAgente.tsx.
 */
import { useAuth } from "@/contexts/AuthContext";
import ApprovazioniAgente from "@/components/integrations/ApprovazioniAgente";
import PausaCollegamentiAi from "@/components/integrations/PausaCollegamentiAi";

export default function SettingsDaApprovare() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  if (!companyId) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PausaCollegamentiAi companyId={companyId} ambito="azienda" />
      <ApprovazioniAgente companyId={companyId} ambito="azienda" />
    </div>
  );
}
