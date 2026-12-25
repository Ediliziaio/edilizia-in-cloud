import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft, Save, Undo2, Redo2, Loader2, Edit2, Check, X,
  Archive, FlaskConical, Play, Pause,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import type { AutomationFlow } from "@/types/automationBuilder";
import { useLatestFlowExecution } from "@/hooks/useFlowExecutions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type BuilderTab = "builder" | "impostazioni" | "cronologia" | "registro";

interface FlowBuilderHeaderProps {
  flow: AutomationFlow | null | undefined;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  canUndo: boolean;
  canRedo: boolean;
  activeTab: BuilderTab;
  onTabChange: (tab: BuilderTab) => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePublish: () => void;
  onUpdateName: (name: string) => void;
  onArchive: () => void;
  onTest: () => void;
  onBack?: () => void;
  tabBadges?: { cronologia?: number; registro?: number };
}

const TABS: { key: BuilderTab; label: string }[] = [
  { key: "builder", label: "Disegno" },
  { key: "impostazioni", label: "Impostazioni" },
  { key: "cronologia", label: "Cronologia" },
  { key: "registro", label: "Registro" },
];

export function FlowBuilderHeader({
  flow,
  isSaving,
  hasUnsavedChanges,
  canUndo,
  canRedo,
  activeTab,
  onTabChange,
  onSave,
  onUndo,
  onRedo,
  onTogglePublish,
  onUpdateName,
  onArchive,
  onTest,
  onBack,
  tabBadges,
}: FlowBuilderHeaderProps) {
  const tr = useT();
  const navigate = useNavigate();
  const routePrefix = useMarketingRoutePrefix();
  const isPublished = flow?.status === "published";
  const { data: lastRun } = useLatestFlowExecution(flow?.id);

  const [editingName, setEditingName] = useState(false);
  const [nameTemp, setNameTemp] = useState("");

  const startEditing = () => {
    setNameTemp(flow?.name || "");
    setEditingName(true);
  };

  const saveName = () => {
    const trimmed = nameTemp.trim();
    if (trimmed) onUpdateName(trimmed);
    setEditingName(false);
  };

  return (
    <div className="flex h-12 items-center border-b bg-background px-3 gap-2 max-md:overflow-x-auto">
      {/* Left: back + name */}
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground gap-1.5 shrink-0"
        onClick={() => onBack ? onBack() : navigate(`${routePrefix}/automazioni`)}
      >
        <ArrowLeft className="h-4 w-4" />
        <span className="max-lg:sr-only text-xs">{tr("Flussi")}</span>
      </Button>

      <div className="h-5 w-px bg-border shrink-0" />

      {/* Editable name */}
      {editingName ? (
        <div className="flex items-center gap-1">
          <Input
            value={nameTemp}
            onChange={(e) => setNameTemp(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveName();
              if (e.key === "Escape") setEditingName(false);
            }}
            autoFocus
            className="h-7 text-sm font-medium w-[200px] border-primary"
          />
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={saveName}>
            <Check className="h-3.5 w-3.5 text-primary" />
          </Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setEditingName(false)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <button
          onClick={startEditing}
          className="flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary transition-colors group min-w-0 max-md:shrink-0"
        >
          <span className="min-w-0 truncate max-w-[180px]">{flow?.name || tr("Nuova Automazione")}</span>
          <Edit2 className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
        </button>
      )}

      {/* Center: tabs */}
      <div className="flex items-center lg:ml-4 bg-muted rounded-lg p-0.5 shrink-0">
        {TABS.map((t) => {
          const badge = tabBadges?.[t.key as keyof typeof tabBadges];
          return (
            <button
              key={t.key}
              onClick={() => onTabChange(t.key)}
              className={`relative px-2 lg:px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                activeTab === t.key
                  ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tr(t.label)}
              {badge != null && badge > 0 && (
                <span className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-0.5 rounded-full text-[9px] font-bold flex items-center justify-center ${
                  activeTab === t.key ? "bg-orange-600 text-white" : "bg-primary text-primary-foreground"
                }`}>
                  {badge > 99 ? "99+" : badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Spacer (nascosto su mobile: l'header diventa scroll-x e gli item si impacchettano) */}
      <div className="flex-1 max-md:hidden" />

      {/* Right actions */}
      <div className="flex shrink-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onUndo} disabled={!canUndo}>
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">{tr("Annulla (Ctrl+Z)")}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onRedo} disabled={!canRedo}>
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">{tr("Ripeti (Ctrl+Y)")}</TooltipContent>
        </Tooltip>

        <div className="h-5 w-px bg-border mx-1" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={onTest}>
              <FlaskConical className="h-3.5 w-3.5" />
              <span className="max-lg:sr-only">{tr("Verifica flusso")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">{tr("Anteprima senza invii o modifiche ai dati")}</TooltipContent>
        </Tooltip>

        <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 relative" onClick={onSave} disabled={isSaving} title={tr("Salva")}>
          {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span className="max-lg:sr-only">{tr("Salva")}</span>
          {hasUnsavedChanges && (
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-orange-500 border-2 border-background" />
          )}
        </Button>

        <Button
          size="sm"
          className="h-7 text-xs gap-1.5"
          variant={isPublished ? "secondary" : "default"}
          onClick={onTogglePublish}
          disabled={isSaving}
        >
          {isPublished ? (
            <>
              <Pause className="h-3.5 w-3.5" />
              {tr("Metti in bozza")}
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              {tr("Pubblica")}
            </>
          )}
        </Button>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onArchive}>
              <Archive className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">{tr("Archivia")}</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
