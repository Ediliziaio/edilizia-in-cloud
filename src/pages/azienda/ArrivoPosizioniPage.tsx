import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { ArrivoPosizioniPanel } from "@/components/ddt/ArrivoPosizioniPanel";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** La stessa spunta del cantiere, dall'ufficio: in più reclamo e riordino. */
export default function ArrivoPosizioniPage() {
  const t = useT();
  const { odaId } = useParams<{ odaId: string }>();
  const navigate = useNavigate();
  const telefono = useIsMobile();
  if (!odaId) return null;
  const ordine = `/azienda/ordini-acquisto/${odaId}`;
  return (
    <div className="mx-auto max-w-2xl space-y-3 md:p-4">
      {telefono
        ? <TestataScheda titolo={t("Arrivo merce per posizione")} icona={PackageCheck} indietro={{ etichetta: t("Torna all'ordine"), onClick: () => navigate(ordine) }} />
        : <>
          <Link to={ordine} className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Torna all'ordine")}
          </Link>
          <h1 className="text-xl font-bold">{t("Arrivo merce per posizione")}</h1>
        </>}
      <ArrivoPosizioniPanel odaId={odaId} />
    </div>
  );
}
