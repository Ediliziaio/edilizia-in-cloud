import {useEmailRulesAccess} from "@/hooks/useEmailRulesAccess";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * EmailAiSettingsPage — Impostazioni AI della casella (livello azienda)
 *
 * Due aree:
 *  - Apprendimento: north-star L1% + KPI del feedback loop (MP-03)
 *  - Regole di instradamento: editor regole deterministiche L1 (MP-05)
 *
 * Raggiunta da /azienda/email/ai (link nella sidebar email) e, dal superadmin, da /admin/email/ai: lì `cornicePagina`
 * la mette nella cornice comune (titolo, ritorno alla casella e schede in testata).
 */
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataConSezioni } from "@/components/orders/TestataScheda";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Brain, Filter, Inbox, Sun, ShieldCheck, Send, Bot, Activity } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmailLearningDashboard } from "@/components/email-ai/EmailLearningDashboard";
import { EmailRulesSettings } from "@/components/email-ai/EmailRulesSettings";
import { BonificaPanel } from "@/components/email-ai/BonificaPanel";
import { DigestCard } from "@/components/email-ai/DigestCard";
import { DeliverabilityPanel } from "@/components/email-ai/DeliverabilityPanel";
import { SequenzeManager } from "@/components/email-ai/SequenzeManager";
import { SilvioHub } from "@/components/silvio/SilvioHub";
import { EmailPipelineStatus } from "@/components/email-ai/EmailPipelineStatus";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function EmailAiSettingsPage({ backPath = "/azienda/email", cornicePagina = false }: { backPath?: string; cornicePagina?: boolean } = {}) {
  const t = useT();
  const access=useEmailRulesAccess();
  const canManage = useNativeEmailAction("email_operativa.11");
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const [scheda, setScheda] = useState("giornata");
  // Dopo tutti gli hook: se il permesso cambia a pagina aperta, il loro numero deve restare lo stesso.
  if (!canManage) return <div role="status" className="p-6">{t("Non hai il permesso di gestire le regole e l’assistente email.")}</div>;
  // Chi ha solo l'azione «regole» vede le sue schede, non l'assistente né i pannelli di sistema.
  const soloRegole = access.positive && !access.nativeExtras;
  const sezioni = [
    { id: "giornata", label: t("Giornata"), icon: Sun, contenuto: <DigestCard /> },
    { id: "silvio", label: "Silvio", icon: Bot, contenuto: <SilvioHub /> },
    { id: "sequenze", label: t("Sequenze"), icon: Send, contenuto: <SequenzeManager /> },
    { id: "apprendimento", label: t("Apprendimento"), icon: Brain, contenuto: <EmailLearningDashboard days={30} /> },
    { id: "regole", label: t("Regole"), icon: Filter, contenuto: <EmailRulesSettings /> },
    { id: "bonifica", label: t("Bonifica"), icon: Inbox, contenuto: <BonificaPanel /> },
    { id: "recapito", label: t("Recapito"), icon: ShieldCheck, contenuto: <DeliverabilityPanel /> },
    { id: "sistema", label: t("Sistema"), icon: Activity, contenuto: <EmailPipelineStatus /> },
  ].filter(({ id }) => !soloRegole || !["silvio", "recapito", "sistema"].includes(id));
  const pannelli = sezioni.map(({ id, contenuto }) => <TabsContent key={id} value={id} className="mt-0">{contenuto}</TabsContent>);

  if (cornicePagina) return (
    <PaginaAzienda titolo={t("AI della casella email")} icona={Bot}
      azioni={<Button asChild variant="outline" size="sm"><Link to={backPath} aria-label={t("Torna alla casella")}><ArrowLeft className="h-3.5 w-3.5" /> {t("Email")}</Link></Button>}
      schede={{ label: t("AI della casella email"), voci: sezioni.map(({ contenuto: _contenuto, ...voce }) => voce), scelta: scheda, onCambia: setScheda, fitta: true }}>
      {pannelli}
    </PaginaAzienda>
  );

  // Da telefono la testata comune: il «Nuova…» di Sequenze e Regole sale nel «+».
  if (telefono) return (
    <div className="eic-workspace space-y-3">
      <TestataConSezioni titolo={t("AI della casella email")} icona={Brain} indietro={{ etichetta: t("Torna alla casella"), onClick: () => navigate(backPath) }}>
        <Tabs value={scheda} onValueChange={setScheda} className="w-full space-y-3">
          <div className="eic-barra-fissa"><WorkspaceTabs label={t("AI della casella email")} selected={scheda} onCambia={setScheda} items={sezioni.map(({ id, label }) => ({ id, label }))} /></div>
          {pannelli}
        </Tabs>
      </TestataConSezioni>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6">
      <div className="mb-4 flex items-center gap-3">
        <Link
          to={backPath}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-blue-100 text-blue-700 transition-colors hover:bg-blue-50"
          aria-label={t("Torna alla casella")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">{t("AI della casella email")}</h1>
          <p className="text-xs text-slate-500 sm:text-sm">
            {t("Apprendimento, metriche e regole di instradamento automatico.")}
          </p>
        </div>
      </div>

      <Tabs value={scheda} onValueChange={setScheda} className="w-full">
        <TabsList className="mb-4 grid h-auto w-full max-w-4xl grid-cols-2 gap-1 sm:grid-cols-4 xl:grid-cols-8">
          {sezioni.map(({ id, label, icon: Icona }) => (
            <TabsTrigger key={id} value={id} className="gap-1.5"><Icona className="h-4 w-4" /> {label}</TabsTrigger>
          ))}
        </TabsList>
        {pannelli}
      </Tabs>
    </div>
  );
}
