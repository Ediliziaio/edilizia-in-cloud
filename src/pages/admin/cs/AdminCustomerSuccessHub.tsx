/**
 * AdminCustomerSuccessHub — pagina hub per Customer Success Superadmin
 *
 * Apre la coda ticket e mantiene le altre sezioni raggiungibili dalle schede.
 *
 * Tab state via ?tab=... — le route legacy (/admin/cs-dashboard, /admin/ticket,
 * /admin/lifecycle, /admin/customer-success, /admin/playbooks) restano attive
 * come redirect verso il tab corrispondente.
 */
import { lazy, Suspense } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  TrendingUp,
  MessageSquare,
  LifeBuoy,
  Building,
  ListChecks,
  BookOpen,
  HeartHandshake,
  Brain,
  FileQuestion,
} from "lucide-react";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Skeleton } from "@/components/ui/skeleton";

import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import GlobalTickets from "@/pages/admin/GlobalTickets";

const AdminCSDashboard = lazy(() => import("@/pages/admin/AdminCSDashboard"));
const CompanyLifecycle = lazy(() => import("@/pages/admin/CompanyLifecycle"));
const CustomerSuccess = lazy(() => import("@/pages/admin/CustomerSuccess"));
const DomandeGuideTab = lazy(() => import("./DomandeGuideTab"));
const PlaybooksPage = lazy(() => import("@/pages/admin/PlaybooksPage"));
// Cockpit Customer OS — daily brief + at-risk + upsell + action queue
const CockpitTab = lazy(() => import("./CockpitTab").then((m) => ({ default: m.CockpitTab })));

type CSTab = "cockpit" | "dashboard" | "assistenza" | "domande" | "lifecycle" | "onboarding" | "playbook";

const VALID_TABS: readonly CSTab[] = ["cockpit", "dashboard", "assistenza", "domande", "lifecycle", "onboarding", "playbook"];

function isValidTab(value: string | null): value is CSTab {
  return value != null && (VALID_TABS as readonly string[]).includes(value);
}

export default function AdminCustomerSuccessHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions, isLoading } = useSuperAdminPermissions();
  const navigate = useNavigate();

  const tabParam = searchParams.get("tab");
  const requestedTab: CSTab = isValidTab(tabParam) ? tabParam : "assistenza";

  const tabs = [
    {
      id: "assistenza" as const,
      label: "Ticket",
      icon: MessageSquare,
      show: permissions.can_manage_tickets,
      description: "Richieste di supporto delle aziende",
    },
    {
      id: "cockpit" as const,
      label: "Priorità clienti",
      icon: Brain,
      show: permissions.can_manage_companies,
      description: "Clienti da seguire e proposte dell’intelligenza artificiale da verificare",
    },
    {
      id: "domande" as const,
      label: "Domande alle guide",
      icon: FileQuestion,
      show: permissions.can_manage_tickets,
      description: "Che cosa cercano le aziende nelle guide e dove non trovano risposta",
    },
    {
      id: "dashboard" as const,
      label: "Indicatori",
      icon: TrendingUp,
      show: permissions.impersonation,
      description: "Conteggi di assistenza e andamento delle aziende",
    },
    {
      id: "lifecycle" as const,
      label: "Aziende",
      icon: LifeBuoy,
      show: permissions.can_manage_companies && !permissions.super_admin,
      description: "Aziende attive, in prova, sospese e da ricontattare",
    },
    {
      id: "onboarding" as const,
      label: "Avvio clienti",
      icon: ListChecks,
      show: permissions.can_manage_companies,
      description: "Modelli e attività guidate per le nuove aziende",
    },
    {
      id: "playbook" as const,
      label: "Automazioni",
      icon: BookOpen,
      show: permissions.can_manage_companies,
      description: "Regole di assistenza ed esecuzioni",
    },
  ].filter((t) => t.show);

  if (isLoading) return <HubTabSkeleton />;
  if (requestedTab === "lifecycle" && permissions.super_admin) {
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    return <Navigate to={`/admin/aziende${next.size ? `?${next}` : ""}`} replace />;
  }
  if (!tabs.length) return <AccessDenied />;

  const activeTab = tabs.some((t) => t.id === requestedTab) ? requestedTab : tabs[0].id;

  const handleTabChange = (tab: CSTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === "assistenza") next.delete("tab");
        else next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <PaginaAzienda titolo="Assistenza Clienti" icona={HeartHandshake}
      altre={permissions.super_admin ? [{ etichetta: "Apri elenco clienti", icona: Building, onSelect: () => navigate("/admin/aziende") }] : undefined}
      schede={{ label: "Sezioni assistenza clienti", voci: tabs.map(({ id, label, icon, description }) => ({ id, label, icon, title: description })), scelta: activeTab, onCambia: (id) => handleTabChange(id as CSTab) }}>
      <TabsContent value={activeTab} className="mt-0 space-y-3">
        <Suspense fallback={<HubTabSkeleton />}>
          {activeTab === "cockpit" && <CockpitTab />}
          {activeTab === "dashboard" && <AdminCSDashboard />}
          {activeTab === "assistenza" && <GlobalTickets />}
          {activeTab === "domande" && <DomandeGuideTab />}
          {activeTab === "lifecycle" && <CompanyLifecycle />}
          {activeTab === "onboarding" && <CustomerSuccess />}
          {activeTab === "playbook" && <PlaybooksPage />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}

function HubTabSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
