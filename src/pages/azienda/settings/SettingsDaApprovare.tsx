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
      <div>
        <h1 className="text-2xl font-bold">Da approvare</h1>
        <p className="text-sm text-muted-foreground">
          Un collegamento AI a livello «proponi» non scrive da solo: ogni azione finisce qui
          e aspetta un amministratore. Approvata, esegue una sola volta; rifiutata, non esegue mai.
        </p>
      </div>
      <PausaCollegamentiAi companyId={companyId} ambito="azienda" />
      <ApprovazioniAgente companyId={companyId} ambito="azienda" />
    </div>
  );
}
