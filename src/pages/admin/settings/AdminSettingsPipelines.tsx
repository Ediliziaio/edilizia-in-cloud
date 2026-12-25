import { Link } from "react-router-dom";
import { ArrowUpRight, GitBranch } from "lucide-react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PipelinesConfig } from "@/components/settings/PipelinesConfig";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";

export default function AdminSettingsPipelines() {
  return (
    <PlatformCompanyProvider>
      <PaginaAzienda titolo="Pipeline di vendita" icona={GitBranch}
        azioni={
          <Button variant="outline" size="sm" asChild className={BOTTONE_SECONDARIO}>
            <Link to="/admin/marketing/opportunita">Apri le opportunità <ArrowUpRight aria-hidden="true" /></Link>
          </Button>
        }>
        <p className="text-xs text-muted-foreground max-sm:hidden">
          Gestisci pipeline e fasi del CRM interno. Le pipeline delle aziende clienti restano separate.
        </p>
        <AspettoImpostazioni><PipelinesConfig /></AspettoImpostazioni>
      </PaginaAzienda>
    </PlatformCompanyProvider>
  );
}
