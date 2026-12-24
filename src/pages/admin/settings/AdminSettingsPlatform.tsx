/**
 * Info Piattaforma — quattro schede, con la scheda attiva nell'URL (?scheda=):
 *   generale (predefinita) · branding · analytics · richiamo
 */
import { useSearchParams } from "react-router-dom";
import PlatformInfoTab from "@/components/admin/settings/PlatformInfoTab";
import { PlatformBrandingTab } from "@/components/admin/settings/PlatformBrandingTab";
import { PlatformAnalyticsTab } from "@/components/admin/settings/PlatformAnalyticsTab";
import { RichiamoACaldoTab } from "@/components/admin/settings/RichiamoACaldoTab";
import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { Server, Palette, ChartBar, PhoneOutgoing } from "lucide-react";

type SchedaPiattaforma = "generale" | "branding" | "analytics" | "richiamo";
const SCHEDE: readonly SchedaPiattaforma[] = ["generale", "branding", "analytics", "richiamo"];

export default function AdminSettingsPlatform() {
  const [searchParams, setSearchParams] = useSearchParams();
  const richiesta = searchParams.get("scheda");
  const scheda: SchedaPiattaforma = SCHEDE.includes(richiesta as SchedaPiattaforma)
    ? (richiesta as SchedaPiattaforma)
    : "generale";
  const cambiaScheda = (prossima: SchedaPiattaforma) =>
    setSearchParams(
      (prev) => {
        const sp = new URLSearchParams(prev);
        if (prossima === "generale") sp.delete("scheda");
        else sp.set("scheda", prossima);
        return sp;
      },
      { replace: true },
    );

  return (
    <PaginaAzienda titolo="Info piattaforma" icona={Server}
      schede={{
        label: "Sezioni info piattaforma",
        voci: [
          { id: "generale", label: "Generale", icon: Server },
          { id: "branding", label: "Branding e SEO", icon: Palette },
          { id: "analytics", label: "Analytics", icon: ChartBar },
          { id: "richiamo", label: "Richiamo a caldo", icon: PhoneOutgoing },
        ],
        scelta: scheda,
        onCambia: (id) => cambiaScheda(id as SchedaPiattaforma),
      }}>
      <TabsContent value={scheda} className="mt-0"><AspettoImpostazioni>
        {scheda === "generale" && <PlatformInfoTab />}
        {scheda === "branding" && <PlatformBrandingTab />}
        {scheda === "analytics" && <PlatformAnalyticsTab />}
        {scheda === "richiamo" && <RichiamoACaldoTab />}
      </AspettoImpostazioni></TabsContent>
    </PaginaAzienda>
  );
}
