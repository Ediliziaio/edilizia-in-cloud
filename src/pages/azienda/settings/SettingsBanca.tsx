import { ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import BankConnectionsCard from "@/components/integrations/BankConnectionsCard";
import { ContiBancariManuali } from "@/components/settings/ContiBancariManuali";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function SettingsBanca() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "manuali" ? "manuali" : "collegati";

  const cambia = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next, { replace: true });
  };

  // Il titolo della pagina lo mette già la testata delle Impostazioni (un solo h1).
  return (
    <Tabs value={tab} onValueChange={cambia} className="space-y-3">
      <BarraImpostazioni schede={{
        label: t("Gestione conti bancari"),
        voci: [
          { id: "collegati", label: t("Conti collegati") },
          { id: "manuali", label: t("Conti manuali") },
        ],
        scelta: tab,
        onCambia: cambia,
      }}>
        <Link to="/azienda/tesoreria?tab=transazioni" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          {t("Movimenti in Tesoreria")} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </BarraImpostazioni>
      <TabsContent value="collegati" className="mt-0 space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("La banca si collega in sola lettura: nessun pagamento parte da qui e le credenziali si scrivono solo sul sito della banca. I movimenti si abbinano poi a fatture e costi.")}
        </p>
        <BankConnectionsCard />
      </TabsContent>
      <TabsContent value="manuali" className="mt-0">
        <ContiBancariManuali key={effectiveCompany?.id} />
      </TabsContent>
    </Tabs>
  );
}
