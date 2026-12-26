/**
 * Le schede in alto nella pagina: le pagine che una voce del menu superadmin raccoglie (26/12/2026). Ogni scheda è una
 * pagina col suo indirizzo di sempre. È la barra di schede dell'app, la stessa delle schede dentro le pagine.
 * Nei dettagli (una scheda contatto, un preventivo) non compare: lì si è dentro una riga, non fra le pagine della voce.
 */
import { useLocation, useNavigate } from "react-router-dom";
import { schedeDellaVoce } from "@/config/schedeVoce";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Tabs } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SchedeVoce() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { permissions } = useSuperAdminPermissions();
  const schede = schedeDellaVoce(pathname, search, permissions);
  if (!schede) return null;
  return (
    <div className="eic-workspace schede-voce mb-3 print:hidden">
      <Tabs value={schede.aperta} onValueChange={(url) => navigate(url)}>
        <WorkspaceTabs label={t(schede.voce)} selected={schede.aperta} onCambia={(url) => navigate(url)}
          items={schede.pagine.map(({ url, nome }) => ({ id: url, label: t(nome) }))} />
      </Tabs>
    </div>
  );
}
