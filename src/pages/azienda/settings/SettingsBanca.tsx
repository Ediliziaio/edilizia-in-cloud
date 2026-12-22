import { ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import BankConnectionsCard from "@/components/integrations/BankConnectionsCard";
import { ContiBancariManuali } from "@/components/settings/ContiBancariManuali";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function SettingsBanca() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "manuali" ? "manuali" : "collegati";

  // Il titolo della pagina lo mette già la testata delle Impostazioni (un solo h1).
  return (
    <Tabs value={tab} onValueChange={(value) => {
      const next = new URLSearchParams(params);
      next.set("tab", value);
      setParams(next, { replace: true });
    }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList aria-label={t("Gestione conti bancari")}>
          <TabsTrigger value="collegati">{t("Conti collegati")}</TabsTrigger>
          <TabsTrigger value="manuali">{t("Conti manuali")}</TabsTrigger>
        </TabsList>
        <Link to="/azienda/tesoreria?tab=transazioni" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          {t("Movimenti in Tesoreria")} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
      <TabsContent value="collegati" className="space-y-3 pt-1">
        <p className="text-sm text-muted-foreground">
          {t("La banca si collega in sola lettura: nessun pagamento parte da qui e le credenziali si scrivono solo sul sito della banca. I movimenti si abbinano poi a fatture e costi.")}
        </p>
        <BankConnectionsCard />
      </TabsContent>
      <TabsContent value="manuali" className="pt-1">
        <ContiBancariManuali key={effectiveCompany?.id} />
      </TabsContent>
    </Tabs>
  );
}
