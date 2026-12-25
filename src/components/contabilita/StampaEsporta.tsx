import { Link } from "react-router-dom";
import { ChevronDown, Printer } from "lucide-react";
import { BOTTONE_SECONDARIO, MenuAltre, type VoceAltre } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Stampe ed esportazioni della vista aperta, sempre nello stesso punto e col loro nome (25/12/2026): dentro «⋯» il
 * commercialista non le trovava. Da telefono restano nel menu della testata.
 */
export function StampaEsporta({ voci }: { voci: VoceAltre[] }) {
  const t = useT();
  const telefono = useIsMobile();
  if (telefono) return <MenuAltre etichetta={t("Stampa ed esporta")} voci={voci} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} aria-label={t("Stampa ed esporta")}>
          <Printer aria-hidden="true" /><span className="max-lg:hidden">{t("Stampa ed esporta")}</span><ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {voci.map((v) => {
          const Icona = v.icona;
          const dentro = <>{Icona && <Icona className="mr-2 h-4 w-4" aria-hidden="true" />}{v.etichetta}</>;
          return v.href
            ? <DropdownMenuItem key={v.etichetta} asChild><Link to={v.href} title={v.title}>{dentro}</Link></DropdownMenuItem>
            : <DropdownMenuItem key={v.etichetta} disabled={v.disabled} title={v.title} onSelect={v.onSelect}>{dentro}</DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
