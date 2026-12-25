import {useEmailConfirmationAccess} from "@/hooks/useEmailConfirmationAccess";
/**
 * /azienda/email/documenti — i documenti che l'AI ha letto dagli allegati delle email e che
 * aspettano una persona. Ci si arriva dal numero in home (Attività e Panoramica operativa) e
 * dalla barra laterale delle email. L'elenco e le sue regole: DocumentiDaConfermareLista.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Link } from "react-router-dom";
import { ArrowLeft, FileCheck2 } from "lucide-react";
import { DocumentiDaConfermareLista } from "@/components/email-ai/DocumentiDaConfermareLista";
import { useAuth } from "@/contexts/AuthContext";
import { conteggioCompatto } from "@/lib/email-ai/documentiDaConfermare";
import { useDocumentiDaConfermareCount } from "@/lib/email-ai/hooks";
import { StatoCodaAllegati } from "@/components/email-ai/StatoCodaAllegati";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function DocumentiDaConfermarePage() {
  const t = useT();
  const access=useEmailConfirmationAccess();
  const telefono = useIsMobile();
  const { effectiveCompany } = useAuth();
  const numero = useDocumentiDaConfermareCount(effectiveCompany?.id);
  if(!access.company)return <div role="status" className="p-6">{t("Seleziona un’azienda prima di continuare.")}</div>;
  if(!access.allowed)return <div role="status" className="p-6">{t("Non hai il permesso di consultare questa sezione.")}</div>;
  const conteggio = !!numero.data && <span className="ml-1.5 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800 md:ml-0">{conteggioCompatto(numero.data)}</span>;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      {telefono ? <TestataScheda titolo={<>{t("Documenti da confermare")}{conteggio}</>} icona={FileCheck2} /> : <div className="flex items-center gap-2">
        <Link to="/azienda/email" aria-label={t("Torna alle email")} className="-ml-2 flex items-center justify-center rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">{t("Documenti da confermare")}</h1>
        {conteggio}
      </div>}
      <StatoCodaAllegati />
      <DocumentiDaConfermareLista />
    </div>
  );
}
