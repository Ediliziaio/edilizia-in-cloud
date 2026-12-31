import { messaggioErrore } from "@/lib/messaggioErrore";
import CompanyWhatsappLocalAutomations from "@/components/whatsapp-locale/CompanyWhatsappLocalAutomations";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CreateFolderDialog } from "@/components/email-marketing/CreateFolderDialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus, Search, FolderPlus,
  Users, Megaphone, ClipboardList, Coins, Package, HardHat,
  Headphones, Warehouse, UserCog, CheckSquare, Bell, Settings, Zap, MoreHorizontal, Workflow, LayoutTemplate,
} from "lucide-react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { AutomationFlowsList } from "@/components/marketing/automations/AutomationFlowsList";
import { CentroAutomazioni } from "@/components/automazioni/CentroAutomazioni";
import { AutomationOverviewStats } from "@/components/marketing/automations/AutomationOverviewStats";
import { AutomazioniTemplateGallery } from "@/components/automazioni/AutomazioniTemplateGallery";
import { BulkScheduleWizard } from "@/components/automazioni/BulkScheduleWizard";
import { CreaAutomazioneAIDialog } from "@/components/automazioni/CreaAutomazioneAIDialog";
import { NuovaAutomazione } from "@/components/automazioni/NuovaAutomazione";
import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, RICERCA_BARRA, TENDINA_STATO_BARRA, TestataScheda } from "@/components/orders/TestataScheda";

type CategoriaFiltro = "tutte" | "crm" | "marketing" | "cantieri" | "task" | "generale" | "notifiche" | "preventivi" | "fatturazione" | "assistenza" | "ordini" | "magazzino" | "hr";

const CATEGORIE: { value: CategoriaFiltro; label: string; icon: ReactNode }[] = [
  { value: "tutte", label: "Tutte le categorie", icon: <Zap className="h-4 w-4" /> },
  { value: "crm", label: "CRM & Vendite", icon: <Users className="h-4 w-4" /> },
  { value: "marketing", label: "Marketing", icon: <Megaphone className="h-4 w-4" /> },
  { value: "preventivi", label: "Preventivi", icon: <ClipboardList className="h-4 w-4" /> },
  { value: "fatturazione", label: "Fatturazione", icon: <Coins className="h-4 w-4" /> },
  { value: "ordini", label: "Ordini", icon: <Package className="h-4 w-4" /> },
  { value: "cantieri", label: "Cantieri", icon: <HardHat className="h-4 w-4" /> },
  { value: "assistenza", label: "Assistenza", icon: <Headphones className="h-4 w-4" /> },
  { value: "magazzino", label: "Magazzino", icon: <Warehouse className="h-4 w-4" /> },
  { value: "hr", label: "HR", icon: <UserCog className="h-4 w-4" /> },
  { value: "task", label: "Task", icon: <CheckSquare className="h-4 w-4" /> },
  { value: "notifiche", label: "Notifiche", icon: <Bell className="h-4 w-4" /> },
  { value: "generale", label: "Generale", icon: <Settings className="h-4 w-4" /> },
];

export default function AutomazioniUnified() {
  return import.meta.env.DEV && import.meta.env.VITE_COMPANY_OPENWA_LOCAL === "1"
    ? <CompanyWhatsappLocalAutomations />
    : <HostedAutomazioniUnified />;
}
function HostedAutomazioniUnified() {
  const t = useT();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const routePrefix = useMarketingRoutePrefix();
  const [categoriaAttiva, setCategoriaAttiva] = useState<CategoriaFiltro>("tutte");
  const [searchQuery, setSearchQuery] = useState("");
  // 07/12/2026: two clear tabs, «Le mie automazioni» and «Modelli pronti», remembered in the address.
  const [parametri, setParametri] = useSearchParams();
  // Templates are for creating: on the phone only the list exists, even when arriving from a link.
  const vistaTemplates = !isMobile && parametri.get("vista") === "modelli";
  const setVistaTemplates = (modelli: boolean) => setParametri(p => { const n = new URLSearchParams(p); if (modelli) n.set("vista", "modelli"); else n.delete("vista"); return n; }, { replace: true });
  const [cercaTemplate, setCercaTemplate] = useState("");
  const [livelloTemplate, setLivelloTemplate] = useState("tutti");
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [bulkScheduleWizardOpen, setBulkScheduleWizardOpen] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  // Prima si sceglie come partire: aprire subito l'editor lasciava una bozza vuota a ogni ripensamento.
  const [nuovaAperta, setNuovaAperta] = useState(false);

  const createFolderMutation = useMutation({
    mutationFn: async (name: string) => {
      if (!effectiveCompany?.id) throw new Error(t("Azienda non disponibile. Riprova dopo il caricamento."));
      const safeName = name.trim().slice(0, 100);
      if (!safeName) throw new Error(t("Il nome della cartella non può essere vuoto."));
      const { error } = await supabase.from("automation_folders").insert({
        company_id: effectiveCompany!.id,
        name: safeName,
        parent_id: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["automation-folders-all"] });
      toast({ title: t("Cartella creata") });
      setFolderDialogOpen(false);
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });

  return (
    <div className="eic-workspace space-y-3">
      {/* 09/09/2026 — L'intestazione occupava mezzo schermo: un badge, un
          titolo grande, due righe di descrizione, due chip decorativi e
          QUATTRO bottoni affiancati che andavano a capo. Chi apre questa
          pagina vuole vedere i suoi flussi. Restano il titolo, una riga di
          spiegazione e il tasto che serve davvero; le altre tre azioni stanno
          in un menu, dove non rubano spazio e non vanno mai a capo. */}
      {/* 25/09/2026 — Telefono: le automazioni si guardano, non si creano né si
          modificano (regola dell'utente). Al posto della descrizione, dove si fanno. */}
      {isMobile ? (
        <TestataScheda titolo={t("Automazioni")} icona={Workflow}
          filtri={<p className="text-xs text-muted-foreground">{t("si creano e si modificano da computer o tablet")}</p>} />
      ) : (
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="eic-workspace-icon eic-icona-pagina"><Workflow aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight tracking-tight max-md:text-lg">{t("Automazioni")}</h1>
            {/* 25/11/2026 — Testata come Commesse: da computer niente frase sotto il titolo
                (resta per i lettori di schermo). */}
            <p className="sr-only">
              {t("Automazioni per CRM, cantieri, preventivi e notifiche.")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" className={BOTTONE_NUOVO} onClick={() => setNuovaAperta(true)}>
            <Plus />
            {t("Nuova automazione")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="h-8 w-8 px-0" aria-label={t("Altre azioni")} disabled={!effectiveCompany?.id}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => setFolderDialogOpen(true)}>
                <FolderPlus className="mr-2 h-4 w-4" />
                {t("Nuova cartella")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      )}

      <Tabs value={vistaTemplates ? "modelli" : "flussi"} onValueChange={(v) => setVistaTemplates(v === "modelli")} className="space-y-3">
      {!isMobile && (
        <div className="eic-barra-fissa">
          <WorkspaceTabs label={t("Automazioni")} selected={vistaTemplates ? "modelli" : "flussi"} items={[
            { id: "flussi", label: t("Le mie automazioni"), icon: Workflow },
            { id: "modelli", label: t("Modelli pronti"), icon: LayoutTemplate },
          ]} />
        </div>
      )}

      {/* I numeri del motore, coi riquadri di Centralino e Agenti AI. Solo da tablet: sul telefono
          le query di conteggio non valgono lo spazio. */}
      {effectiveCompany?.id && !isMobile && !vistaTemplates && (
        <AutomationOverviewStats companyId={effectiveCompany.id} />
      )}

      {effectiveCompany?.id && !vistaTemplates && <CentroAutomazioni companyId={effectiveCompany.id} />}

      {/* Filters row — vale anche per i template: ricerca, categoria e livello
          stanno in questa riga. Prima la galleria aggiungeva sotto un secondo
          titolo, una frase e un'altra casella di ricerca. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className={cn(RICERCA_BARRA, "max-sm:w-full")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={vistaTemplates ? t("Cerca modello") : t("Cerca automazione")}
            placeholder={vistaTemplates ? t("Cerca modello") : t("Cerca automazione…")}
            className="h-8 pl-8 text-xs"
            value={vistaTemplates ? cercaTemplate : searchQuery}
            onChange={(e) => (vistaTemplates ? setCercaTemplate : setSearchQuery)(e.target.value)}
          />
        </div>

        <Select
          value={categoriaAttiva}
          onValueChange={(v) => setCategoriaAttiva(v as CategoriaFiltro)}
        >
          <SelectTrigger aria-label={t("Categoria automazioni")} className={cn(TENDINA_STATO_BARRA, "max-md:hidden")}>
            <SelectValue placeholder={t("Categoria")} />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIE.map((cat) => (
              <SelectItem key={cat.value} value={cat.value}>
                <span className="flex items-center gap-2">
                  {cat.icon}
                  <span>{t(cat.label)}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {vistaTemplates && (
          <Select value={livelloTemplate} onValueChange={setLivelloTemplate}>
            <SelectTrigger className="h-8 w-[150px] shrink-0 text-xs max-md:hidden" aria-label={t("Livello")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti i livelli")}</SelectItem>
              <SelectItem value="base">{t("Base")}</SelectItem>
              <SelectItem value="intermedio">{t("Intermedio")}</SelectItem>
              <SelectItem value="avanzato">{t("Avanzato")}</SelectItem>
            </SelectContent>
          </Select>
        )}

        {(categoriaAttiva !== "tutte" || (vistaTemplates ? cercaTemplate.trim() || livelloTemplate !== "tutti" : searchQuery.trim())) && (
          <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { setCategoriaAttiva("tutte"); setSearchQuery(""); setCercaTemplate(""); setLivelloTemplate("tutti"); }}>{t("Azzera filtri")}</Button>
        )}
        <div className="flex-1" />


      </div>

      {/* Content — i modelli servono a creare: sul telefono resta l'elenco */}
      <TabsContent value="modelli" className="mt-0">
        <AutomazioniTemplateGallery
          categoriaFiltro={categoriaAttiva === "tutte" ? null : categoriaAttiva}
          cerca={cercaTemplate}
          livello={livelloTemplate === "tutti" ? null : livelloTemplate}
        />
      </TabsContent>
      <TabsContent value="flussi" className="mt-0">
        <AutomationFlowsList
          searchQuery={searchQuery}
          categoryFilter={categoriaAttiva === "tutte" ? null : categoriaAttiva}
          onResetFilters={() => { setCategoriaAttiva("tutte"); setSearchQuery(""); }}
        />
        {/* Le altre cose che partono da sole hanno il loro interruttore altrove: qui si dice dove. */}
        {routePrefix.startsWith("/azienda") && (
          <p className="mt-4 text-[13px] text-muted-foreground">
            {t("Altre cose che partono da sole:")}{" "}
            <Link className="font-medium text-primary hover:underline" to="/azienda/impostazioni/automazioni">{t("acquisti e materiali")}</Link>{" · "}
            <Link className="font-medium text-primary hover:underline" to="/azienda/impostazioni/ai-automazioni">{t("Silvio, solleciti e promemoria al cliente")}</Link>
          </p>
        )}
      </TabsContent>
      </Tabs>

      <NuovaAutomazione
        aperta={nuovaAperta}
        onChiudi={() => setNuovaAperta(false)}
        onScelta={(modo) => {
          setNuovaAperta(false);
          if (modo === "modello") setVistaTemplates(true);
          else if (modo === "parole") setAiDialogOpen(true);
          else if (modo === "orario") setBulkScheduleWizardOpen(true);
          else navigate(`${routePrefix}/automazioni/nuova`);
        }}
      />

      <CreateFolderDialog
        open={folderDialogOpen}
        onOpenChange={setFolderDialogOpen}
        onConfirm={(name) => createFolderMutation.mutate(name)}
        isPending={createFolderMutation.isPending}
      />

      <BulkScheduleWizard
        open={bulkScheduleWizardOpen}
        onClose={() => setBulkScheduleWizardOpen(false)}
      />

      <CreaAutomazioneAIDialog
        open={aiDialogOpen}
        onOpenChange={setAiDialogOpen}
      />
    </div>
  );
}
