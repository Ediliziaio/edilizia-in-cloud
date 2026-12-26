// src/pages/azienda/settings/SettingsModelliPagamento.tsx
// Gating gestito da withCompanyPermission("canViewSettingsOrders") in companyRoutes.tsx
// Il titolo e la frase della pagina li mette già il layout delle Impostazioni.
//
// Due sezioni, ognuna con il suo indirizzo con l'àncora (`…/modelli-pagamento#modelli`, `#sal`): lo usano la ricerca delle
// impostazioni e i rimandi dalle altre pagine.
import ModelliPagamentoConfig from "@/components/settings/ModelliPagamentoConfig";
import SalMaturaConfig from "@/components/settings/SalMaturaConfig";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import {
  type VoceIndice,
} from "@/components/impostazioni/SezioneImpostazione";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useVaiASezione } from "@/hooks/useVaiASezione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

const SEZIONI: VoceIndice[] = [
  { id: "modelli", etichetta: "Come si paga" },
  { id: "sal", etichetta: "Quando matura un SAL" },
];

export default function SettingsModelliPagamento() {
  const t = useT();
  const { role } = useAuth();
  const permissions = usePermissions();
  const puoModificare =
    !permissions.isLoading &&
    (role === "company_admin" ||
      role === "super_admin" ||
      !!permissions.canEditSettingsOrders) && !azioneNegata(permissions, "can_view_settings_orders.3", false);
  const { evidenziata, vai } = useVaiASezione(true);
  return (
    <div className="w-full min-w-0 space-y-3">
      {!permissions.isLoading && !puoModificare && (
        <AvvisoSolaLetturaImpostazioni permesso={t("Configurazione Ordini")} />
      )}
      <BarraImpostazioni sezioni={{ voci: SEZIONI.map((v) => ({ ...v, etichetta: t(v.etichetta) })), onVai: vai }} />
      <ModelliPagamentoConfig
        evidenziata={evidenziata === "modelli"}
        regolaSal={
          <SalMaturaConfig
            puoModificare={puoModificare}
            evidenziata={evidenziata === "sal"}
          />
        }
      />
    </div>
  );
}
