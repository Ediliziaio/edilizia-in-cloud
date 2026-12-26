import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { LeadImportCard } from "@/components/admin/outreach/LeadImportCard";
import { SuppressionAddCard } from "@/components/admin/outreach/SuppressionAddCard";
import { OutreachDitteEscluse } from "@/components/admin/outreach/OutreachDitteEscluse";
import { OutreachSenderPool } from "@/components/admin/outreach/OutreachSenderPool";
import { OutreachWarmupDashboard } from "@/components/admin/outreach/OutreachWarmupDashboard";
import { OutreachSetupChecklist } from "@/components/admin/outreach/OutreachSetupChecklist";
import { OutreachLaunchReadiness } from "@/components/admin/outreach/OutreachLaunchReadiness";
import { OutreachBrands } from "@/components/admin/outreach/OutreachBrands";
import { OutreachDeliverabilityScore } from "@/components/admin/outreach/OutreachDeliverabilityScore";
import { OutreachInviiFermi } from "@/components/admin/outreach/OutreachInviiFermi";
import { OutreachQueueStatus } from "@/components/admin/outreach/OutreachQueueStatus";
import { OutreachPilotPulse } from "@/components/admin/outreach/OutreachPilotPulse";
import { OutreachSequences } from "@/components/admin/outreach/OutreachSequences";
import { OutreachMailClient, PostaUnreadBadge } from "@/components/admin/outreach/OutreachMailClient";
import { OutreachTodayTasks } from "@/components/admin/outreach/OutreachTodayTasks";
import { OutreachLists } from "@/components/admin/outreach/OutreachLists";
import { OutreachCallTasks } from "@/components/admin/outreach/OutreachCallTasks";
import { OutreachRubricaCard } from "@/components/admin/outreach/OutreachRubricaCard";
import { OutreachComposeDialog } from "@/components/admin/outreach/OutreachComposeDialog";
import { OutreachMessagePlayground } from "@/components/admin/outreach/OutreachMessagePlayground";
import { OutreachPipelineAnalytics } from "@/components/admin/outreach/OutreachPipelineAnalytics";
import { PipelineCampagne, StatisticheCampagne } from "@/components/admin/outreach/campagne/SezioniCampagne";
import { useCampagnaScelta } from "@/components/admin/outreach/campagne/useCampagneOutreach";
import { OutreachConvertContactDialog } from "@/components/admin/outreach/OutreachConvertContactDialog";
import { OutreachOverdueFollowups } from "@/components/admin/outreach/OutreachOverdueFollowups";
import { EmailSuppressionsTable } from "@/components/admin/settings/EmailSuppressionsTable";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { CrmChannelResultsCard } from "@/components/admin/crm-dashboard/CrmChannelResultsCard";
import { CrmSpeedToLead } from "@/components/admin/crm-dashboard/CrmSpeedToLead";
import {
  Loader2, LayoutDashboard, Flame, Users, Send, Briefcase, ShieldCheck,
  Radar, Mail, MessageSquare, Smartphone, Phone, Workflow, ArrowRight, Inbox, BarChart3, type LucideIcon,
} from "lucide-react";

/**
 * Outreach Engine — console quotidiana del cold outreach multi-canale (admin), a schede.
 * Vedi docs/superpowers/specs/2026-06-14-outreach-engine-design.md
 */

/** Conta righe in modo resiliente: se la query fallisce (RLS, tabella assente) ritorna null, mai un throw che rompe la UI. */
async function safeCount(
  builder: PromiseLike<{ count: number | null; error: unknown }>,
): Promise<number | null> {
  try {
    const { count, error } = await builder;
    return error ? null : count ?? 0;
  } catch {
    return null;
  }
}

/** Titolo di una sezione, con le sue azioni a destra. */
function Sezione({ titolo, destra, children }: { titolo: ReactNode; destra?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{titolo}</h2>
        {destra}
      </div>
      {children}
    </section>
  );
}

type Scorciatoia = { to: string; icon: LucideIcon; label: string; desc: string };

/** Porte verso le altre pagine: una riga per ognuna. */
function Scorciatoie({ voci, titolo, className }: { voci: readonly Scorciatoia[]; titolo?: string; className?: string }) {
  return (
    <nav aria-label={titolo ?? "Pagine collegate"} className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      {titolo && <h2 className="border-b px-3 py-2 text-sm font-semibold">{titolo}</h2>}
      <ul className="divide-y">
        {voci.map((v) => (
          <li key={v.to}>
            <Link to={v.to} className="flex items-center gap-2.5 px-3 py-2 text-[13px] hover:bg-muted/40">
              <v.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="shrink-0 font-medium">{v.label}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={v.desc}>{v.desc}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Due WhatsApp diversi: Meta = API ufficiale con template; dal telefono = numeri collegati col QR. */
const CANALI: readonly Scorciatoia[] = [
  { to: "/admin/marketing/email", icon: Mail, label: "Email", desc: "Campagne e template" },
  { to: "/admin/marketing/sms", icon: Phone, label: "SMS", desc: "Campagne SMS (Telnyx)" },
  { to: "/admin/marketing/whatsapp", icon: MessageSquare, label: "WhatsApp (Meta)", desc: "API ufficiale: broadcast e template" },
  { to: "/admin/marketing/whatsapp-locale", icon: Smartphone, label: "WhatsApp dal telefono", desc: "Numeri collegati col QR: campagne e chat" },
];
const STRUMENTI: readonly Scorciatoia[] = [
  { to: "/admin/marketing/lead-scraper", icon: Radar, label: "Trova imprese", desc: "Trova nuovi lead (6 sorgenti + AI)" },
  { to: "/admin/marketing/opportunita", icon: Briefcase, label: "Pipeline opportunità", desc: "Le risposte calde diventano deal" },
  { to: "/admin/marketing/automazioni", icon: Workflow, label: "Automazioni", desc: "Flussi e sequenze" },
  { to: "/admin/marketing/dashboard", icon: BarChart3, label: "Dashboard CRM", desc: "Trattative, vinte e canali" },
];
const AGGIUNGI: readonly Scorciatoia[] = [
  { to: "/admin/marketing/lead-scraper", icon: Radar, label: "Trova imprese", desc: "Genera lead da Maps, LinkedIn, Apollo, Registro Imprese…" },
  { to: "/admin/marketing/contatti", icon: Users, label: "Contatti CRM", desc: "Rubrica, tag, segmenti" },
];

function OutreachCockpit() {
  const { companyId } = useAdminMarketing();
  const [params, setParams] = useSearchParams();
  const chiamata = params.get("chiamata");
  // La campagna scelta è la stessa in Pipeline e Statistiche.
  const campagne = useCampagnaScelta(companyId);

  const contacts = useQuery({
    queryKey: ["outreach-count", "contacts", companyId],
    queryFn: () => safeCount(supabase.from("marketing_contacts").select("*", { count: "exact", head: true }).eq("company_id", companyId)),
    staleTime: 60_000,
  });
  // I contatori di rubrica (contattabili/soppressi/campagne) vivono ora dentro
  // OutreachRubricaCard con le STESSE queryKey → cache condivisa, zero doppioni.


  const tabs = [
    { id: "oggi", icon: Flame, label: "Oggi" },
    { id: "posta", icon: Inbox, label: "Posta", badge: <PostaUnreadBadge companyId={companyId} /> },
    { id: "lead", icon: Users, label: "Lead & Liste" },
    { id: "sequenze", icon: Send, label: "Sequenze" },
    { id: "pipeline", icon: Briefcase, label: "Pipeline" },
    { id: "statistiche", icon: BarChart3, label: "Statistiche" },
    { id: "deliverability", icon: ShieldCheck, label: "Deliverability" },
  ];
  const tab = tabs.find((entry) => entry.id === params.get("tab"))?.id ?? "oggi";
  const setTab = (value: string) => {
    if (value === tab) return;
    const next = new URLSearchParams(params);
    if (value === "oggi") next.delete("tab");
    else next.set("tab", value);
    if (value !== "posta") next.delete("risposta");
    if (value !== "lead") next.delete("chiamata");
    setParams(next);
  };

  return (
    <PaginaAzienda titolo="Contatto a freddo" icona={Radar} schede={{ label: "Sezioni dell'outreach", voci: tabs, scelta: tab, onCambia: setTab }}
      nuovo={<OutreachComposeDialog companyId={companyId} />}>
      <TabsContent value="oggi" className="mt-0 space-y-3">
        <OutreachInviiFermi companyId={companyId} />
        <OutreachQueueStatus companyId={companyId} />
        <OutreachTodayTasks companyId={companyId} />
        <OutreachSetupChecklist companyId={companyId} />
        <OutreachLaunchReadiness companyId={companyId} />
        <OutreachPilotPulse companyId={companyId} />
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <CrmChannelResultsCard companyId={companyId} days={7} />
          <OutreachRubricaCard companyId={companyId} />
        </div>
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <Scorciatoie titolo="Canali" voci={CANALI} />
          <Scorciatoie titolo="Strumenti" voci={STRUMENTI} />
        </div>
      </TabsContent>

      <TabsContent value="posta" className="mt-0">
        <OutreachMailClient companyId={companyId} />
      </TabsContent>

      {/* Le liste a sinistra (si arruola da qui), chiamate da fare e import a destra. */}
      <TabsContent value="lead" className="mt-0 space-y-3">
        {chiamata && <OutreachCallTasks companyId={companyId} focusId={chiamata} />}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
          <OutreachLists companyId={companyId} />
          <div className="min-w-0 space-y-3">
            {!chiamata && <OutreachCallTasks companyId={companyId} />}
            <LeadImportCard companyId={companyId} onImported={() => contacts.refetch()} />
            <Scorciatoie titolo="Aggiungi contatti" voci={AGGIUNGI} />
          </div>
        </div>
        <OutreachMessagePlayground companyId={companyId} />
      </TabsContent>

      <TabsContent value="sequenze" className="mt-0 space-y-3">
        <OutreachSequences companyId={companyId} />
        <Scorciatoie voci={[{ to: "/admin/marketing/automazioni", icon: Workflow, label: "Automazioni", desc: "Flussi che partono da un evento, accanto alle sequenze" }]} />
      </TabsContent>

      {/* Ogni campagna ha la SUA pipeline (da contattare → email 1…N → finito, più risposte e uscite).
          Sotto, quello che succede DOPO una risposta: le opportunità commerciali. */}
      <TabsContent value="pipeline" className="mt-0 space-y-3">
        <PipelineCampagne companyId={companyId} sc={campagne} onVaiSequenze={() => setTab("sequenze")} />
        <Sezione titolo="Dopo la risposta — opportunità" destra={<OutreachConvertContactDialog companyId={companyId} />}>
          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <OutreachOverdueFollowups companyId={companyId} />
            <OutreachPipelineAnalytics companyId={companyId} />
          </div>
          <Scorciatoie voci={[{ to: "/admin/marketing/opportunita", icon: Briefcase, label: "Apri la pipeline opportunità (kanban)", desc: "Trascina le opportunità tra gli stage" }]} />
        </Sezione>
      </TabsContent>

      <TabsContent value="statistiche" className="mt-0 space-y-3">
        <StatisticheCampagne companyId={companyId} sc={campagne} onVaiSequenze={() => setTab("sequenze")} />
        <CrmSpeedToLead companyId={companyId} days={30} />
      </TabsContent>

      {/* Raggruppate per domanda reale: da chi parto, quanto posso spingere, chi non devo contattare. */}
      <TabsContent value="deliverability" className="mt-0 space-y-3">
        <OutreachDeliverabilityScore companyId={companyId} />
        <OutreachBrands companyId={companyId} />
        <OutreachSenderPool companyId={companyId} />
        {/* Gli orari d'invio li decide ogni brand (scheda qui sopra, riga «Orari»):
            la finestra di piattaforma fermava il motore prima di guardarli. */}
        <OutreachWarmupDashboard companyId={companyId} />
        <Sezione titolo="Blocklist — chi non va contattato">
          <SuppressionAddCard companyId={companyId} />
          <EmailSuppressionsTable aziendaOutreach={companyId} />
          <OutreachDitteEscluse companyId={companyId} />
        </Sezione>
      </TabsContent>
    </PaginaAzienda>
  );
}

export default function AdminMarketingDashboard() {
  const { hasAccess, permLoading } = useAdminMarketing();

  if (permLoading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <LayoutDashboard className="mb-4 h-12 w-12 text-muted-foreground/40" />
        <h2 className="text-lg font-semibold text-muted-foreground">Accesso negato</h2>
      </div>
    );
  }

  return (
    <PlatformCompanyProvider>
      <OutreachCockpit />
    </PlatformCompanyProvider>
  );
}
