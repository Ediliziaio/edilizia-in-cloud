// src/pages/azienda/settings/SettingsModelliFasi.tsx
// Gating gestito da withCompanyPermission("canViewSettingsOrders") in companyRoutes.tsx
// Il titolo e la frase della pagina li mette già il layout delle Impostazioni.
//
// Quattro sezioni, nell'ordine in cui servono: i lavori che l'azienda fa (decidono quali modelli standard vede), i modelli di fasi (la cosa principale), con quali fasi parte una commessa nuova,
// le due regole che valgono per tutte le commesse (si toccano una volta). Ogni sezione ha il suo indirizzo con l'àncora
// (`…/modelli-fasi#modelli`, `#nuova-commessa`, `#regole`): lo usano la ricerca delle impostazioni e i rimandi dalle altre pagine.
import AvanzamentoCommessaConfig from "@/components/settings/AvanzamentoCommessaConfig";
import ChiSpuntaConfig from "@/components/settings/ChiSpuntaConfig";
import ModelliFasiConfig from "@/components/settings/ModelliFasiConfig";
import NuovaCommessaConfig from "@/components/settings/NuovaCommessaConfig";
import TipiLavoroConfig from "@/components/settings/TipiLavoroConfig";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import { AmbitoImpostazione, SezioneImpostazione, type VoceIndice } from "@/components/impostazioni/SezioneImpostazione";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useVaiASezione } from "@/hooks/useVaiASezione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

const SEZIONI: VoceIndice[] = [
  { id: "lavori", etichetta: "I nostri lavori" },
  { id: "modelli", etichetta: "Modelli" },
  { id: "nuova-commessa", etichetta: "Nuova commessa" },
  { id: "regole", etichetta: "Regole" },
];

export default function SettingsModelliFasi() {
  const t = useT();
  const { role } = useAuth();
  const permissions = usePermissions();
  const puoModificare = !permissions.isLoading && (role === "company_admin" || role === "super_admin" || !!permissions.canEditSettingsOrders) && !azioneNegata(permissions, "can_view_settings_orders.2", false);
  const { evidenziata, vai } = useVaiASezione(true);
  return (
    <div className="space-y-3">
      {!permissions.isLoading && !puoModificare && <AvvisoSolaLetturaImpostazioni permesso={t("Configurazione Ordini")} />}
      <BarraImpostazioni sezioni={{ voci: SEZIONI.map((v) => ({ ...v, etichetta: t(v.etichetta) })), onVai: vai }} />
      {/* Prima i lavori: decidono quali modelli standard si vedono qui sotto e nelle commesse. */}
      <TipiLavoroConfig puoModificare={puoModificare} evidenziata={evidenziata === "lavori"} />
      <ModelliFasiConfig evidenziata={evidenziata === "modelli"} />
      <NuovaCommessaConfig
        puoModificare={puoModificare}
        evidenziata={evidenziata === "nuova-commessa"}
        onVaiAiModelli={() => vai("modelli")}
      />
      <SezioneImpostazione
        id="regole"
        titolo={t("Regole per tutte le commesse")}
        descrizione={t("Anche per quelle già aperte.")}
        ambito={<AmbitoImpostazione>{t("Tutte le commesse")}</AmbitoImpostazione>}
        azione={<span>{t("Si salvano subito")}</span>}
        evidenziata={evidenziata === "regole"}
      >
        {/* Affiancate quando c'è posto: sono due domande corte, una sotto l'altra lasciavano metà schermo vuoto. */}
        <div className="divide-y lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <AvanzamentoCommessaConfig puoModificare={puoModificare} />
          <ChiSpuntaConfig puoModificare={puoModificare} />
        </div>
      </SezioneImpostazione>
    </div>
  );
}
