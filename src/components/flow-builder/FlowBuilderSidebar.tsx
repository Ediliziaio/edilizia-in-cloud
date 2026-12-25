import {
  MessageSquare, AlertCircle, Clock, BarChart2, Lightbulb, Search, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Node } from "@xyflow/react";
import { WorkflowNodeSearch } from "./panels/WorkflowNodeSearch";
import { WorkflowStatsPanel } from "./panels/WorkflowStatsPanel";
import { WorkflowNotesPanel } from "./panels/WorkflowNotesPanel";
import { WorkflowErrorsPanel, type WorkflowError } from "./panels/WorkflowErrorsPanel";
import { WorkflowVersionsPanel } from "./panels/WorkflowVersionsPanel";
import type { RestoredAutomationGraph } from "@/types/automationBuilder";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type LeftPanel = "none" | "search" | "notes" | "errors" | "versions" | "history" | "stats" | "ai";

interface SidebarItem {
  key: LeftPanel;
  icon: React.ReactNode;
  label: string;
  badgeCount?: number;
}

interface FlowBuilderSidebarProps {
  activePanel: LeftPanel;
  onPanelChange: (p: LeftPanel) => void;
  flowId?: string;
  companyId?: string;
  nodes?: Node[];
  onFocusNode?: (id: string) => void;
  errors?: WorkflowError[];
  onVersionRestored?: (snapshot: RestoredAutomationGraph) => void;
  isSaving?: boolean;
}

export function FlowBuilderSidebar({ activePanel, onPanelChange, flowId, errors = [], onVersionRestored, isSaving, companyId, nodes = [], onFocusNode }: FlowBuilderSidebarProps) {
  const t = useT();
  const toggle = (key: LeftPanel) => onPanelChange(activePanel === key ? "none" : key);

  const erroriCount = errors.filter(e => e.tipo === "errore").length;

  const ITEMS: SidebarItem[] = [
    { key: "search", icon: <Search className="h-4 w-4" />, label: t("Cerca passi") },
    { key: "notes", icon: <MessageSquare className="h-4 w-4" />, label: t("Note") },
    { key: "errors", icon: <AlertCircle className="h-4 w-4" />, label: t("Cosa manca"), badgeCount: erroriCount },
    { key: "versions", icon: <Clock className="h-4 w-4" />, label: t("Versioni") },
    { key: "stats", icon: <BarChart2 className="h-4 w-4" />, label: t("Statistiche") },
    { key: "ai", icon: <Lightbulb className="h-4 w-4" />, label: t("Consigli") },
  ];

  return (
    <div className="flex h-full shrink-0">
      {/* Icon bar */}
      <div className="flex w-12 flex-col items-center gap-1 border-r bg-muted/30 py-2">
        {ITEMS.map((item) => (
          <button
            type="button"
            key={item.key}
            onClick={() => toggle(item.key)}
            title={item.label}
            aria-label={item.label}
            aria-pressed={activePanel === item.key}
            className={cn(
              "relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              activePanel === item.key
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {item.icon}
            {item.badgeCount != null && item.badgeCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[9px] font-bold text-destructive-foreground">
                {item.badgeCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Sliding panel */}
      {activePanel !== "none" && (
        <div className="w-[280px] border-r bg-background flex flex-col max-lg:absolute max-lg:inset-y-0 max-lg:left-12 max-lg:z-30 max-lg:shadow-xl max-md:w-[min(80vw,300px)]">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <h3 className="text-sm font-semibold">
              {ITEMS.find((i) => i.key === activePanel)?.label}
            </h3>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onPanelChange("none")} aria-label={t("Chiudi pannello")}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Render real panels */}
          {activePanel === "notes" && flowId && (
            <WorkflowNotesPanel flowId={flowId} />
          )}
          {activePanel === "errors" && (
            <WorkflowErrorsPanel errors={errors} onFocusNode={onFocusNode} />
          )}
          {activePanel === "versions" && flowId && (
            <WorkflowVersionsPanel flowId={flowId} onRestored={onVersionRestored} isSaving={isSaving} />
          )}
          {activePanel === "search" && onFocusNode && <WorkflowNodeSearch nodes={nodes} onFocusNode={onFocusNode} />}
          {activePanel === "stats" && <WorkflowStatsPanel flowId={flowId} companyId={companyId} />}
          {activePanel === "ai" && (
            <div className="flex-1 space-y-3 p-4 text-sm">
              <ol className="list-decimal space-y-2 pl-4">
                <li>{t("Scegli da cosa parte: una cosa sola, chiara.")}</li>
                <li>{t("Se non vale per tutti, metti la condizione prima del messaggio.")}</li>
                <li>{t("Scrivi il messaggio e inserisci i dati per nome.")}</li>
                <li>{t("Guarda il percorso con «Prova»: non parte niente.")}</li>
                <li>{t("Accendi quando «Cosa manca» è vuoto.")}</li>
              </ol>
              <p className="border-t pt-3 text-xs text-muted-foreground">
                {t("Per avere una bozza già scritta partendo da una descrizione, usa «Crea con AI» nell'elenco delle automazioni.")}
              </p>
            </div>
          )}
          {/* Fallback for panels without flowId */}
          {(activePanel === "notes" || activePanel === "versions") && !flowId && (
            <div className="flex-1 flex items-center justify-center p-4">
              <p className="text-xs text-muted-foreground text-center">
                {t("Salva il flusso per accedere a questa funzione.")}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
