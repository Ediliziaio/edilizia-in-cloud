import { useState } from "react";
import { Archive, ArrowLeft, Check, CircleAlert, FlaskConical, Loader2, Pause, Pencil, Play, Redo2, Save, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AutomationFlow } from "@/types/automationBuilder";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type BuilderTab = "builder" | "impostazioni" | "cronologia" | "registro";

interface FlowBuilderHeaderProps {
  flow: AutomationFlow | null | undefined;
  /** Mai salvata: non c'è ancora niente da archiviare. */
  nuova?: boolean;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  canUndo: boolean;
  canRedo: boolean;
  activeTab: BuilderTab;
  onTabChange: (tab: BuilderTab) => void;
  onPublishDraft?: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePublish: () => void;
  onUpdateName: (name: string) => void;
  onArchive: () => void;
  onTest: () => void;
  onBack: () => void;
  tabBadges?: { cronologia?: number; registro?: number };
}

const TABS: { key: BuilderTab; label: string }[] = [
  { key: "builder", label: "Disegno" },
  { key: "impostazioni", label: "Impostazioni" },
  { key: "cronologia", label: "Cronologia" },
  { key: "registro", label: "Registro" },
];

const STATI: Record<string, { nome: string; punto: string }> = {
  published: { nome: "Accesa", punto: "bg-emerald-500" },
  archived: { nome: "Archiviata", punto: "bg-muted-foreground" },
  draft: { nome: "Spenta", punto: "bg-muted-foreground" },
};

export function FlowBuilderHeader({
  flow, nuova, isSaving, hasUnsavedChanges, canUndo, canRedo, activeTab, onTabChange, onPublishDraft, onSave, onUndo, onRedo, onTogglePublish, onUpdateName, onArchive, onTest, onBack, tabBadges,
}: FlowBuilderHeaderProps) {
  const tr = useT();
  const accesa = flow?.status === "published";
  const stato = STATI[flow?.status ?? "draft"] ?? STATI.draft;
  const [nome, setNome] = useState<string | null>(null);
  const salvaNome = () => {
    const pulito = nome?.trim();
    if (pulito && pulito !== flow?.name) onUpdateName(pulito);
    setNome(null);
  };
  const icona = (etichetta: string, Icona: typeof Undo2, onClick: () => void, disabled = false) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={etichetta} onClick={onClick} disabled={disabled}><Icona className="h-4 w-4" /></Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-xs">{etichetta}</TooltipContent>
    </Tooltip>
  );

  return (
    <header className="flex min-h-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-3 py-1.5">
      <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 text-xs text-muted-foreground" onClick={onBack}>
        <ArrowLeft className="h-4 w-4" /><span className="max-xl:sr-only">{tr("Automazioni")}</span>
      </Button>

      <div className="flex min-w-0 flex-1 basis-40 items-center">
        {nome !== null ? (
          <div className="flex min-w-0 items-center gap-1">
            <Input aria-label={tr("Nome dell'automazione")} value={nome} onChange={(e) => setNome(e.target.value)} autoFocus className="h-9 w-64 min-w-0 text-sm font-medium"
              onKeyDown={(e) => { if (e.key === "Enter") salvaNome(); if (e.key === "Escape") setNome(null); }} />
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("Conferma il nome")} onClick={salvaNome}><Check className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("Lascia il nome com'era")} onClick={() => setNome(null)}><X className="h-4 w-4" /></Button>
          </div>
        ) : (
          <button type="button" onClick={() => setNome(flow?.name ?? "")} title={tr("Cambia nome")} className="flex min-h-9 min-w-0 items-center gap-1.5 rounded px-1 text-left text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="truncate">{flow?.name || tr("Nuova Automazione")}</span>
            <Pencil aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </button>
        )}
        {nome === null && <span className="ml-2 flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden="true" className={cn("h-2 w-2 rounded-full", stato.punto)} />{tr(stato.nome)}{accesa && flow?.version ? " · v" + flow.version : ""}</span>}
      </div>

      <nav aria-label={tr("Parti dell'automazione")} className="flex min-h-0 shrink-0 items-center rounded-lg bg-muted p-0.5 max-lg:order-last max-lg:w-full">
        {TABS.map((t) => {
          const badge = tabBadges?.[t.key as keyof typeof tabBadges];
          return (
            <button type="button" key={t.key} aria-current={activeTab === t.key ? "page" : undefined} onClick={() => onTabChange(t.key)}
              className={cn("flex min-h-8 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium max-lg:flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                activeTab === t.key ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:text-foreground")}>
              {tr(t.label)}{!!badge && <span className="tabular-nums opacity-80">{badge > 99 ? "99+" : badge}</span>}
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center justify-end gap-1">
        {/* Largo sempre uguale: lo stato cambia mentre si scrive e i comandi accanto non devono muoversi. */}
        <span role="status" className={cn("flex w-28 items-center justify-end gap-1 text-right text-xs", hasUnsavedChanges ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
          {isSaving ? <><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />{tr("Salvo…")}</>
            : hasUnsavedChanges ? <><CircleAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{tr("Da salvare")}</>
            : flow?.draft_graph ? tr("Bozza salvata")
            : nuova ? tr("Non salvata")
            : <><Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{tr("Tutto salvato")}</>}
        </span>
        {icona(tr("Annulla (Ctrl+Z)"), Undo2, onUndo, !canUndo)}
        {icona(tr("Ripeti (Ctrl+Y)"), Redo2, onRedo, !canRedo)}
        {icona(tr("Archivia"), Archive, onArchive, nuova)}
        <Button variant="outline" size="sm" className="h-9 text-xs" onClick={onSave} disabled={isSaving || !hasUnsavedChanges}><Save className="h-4 w-4" /><span className="max-sm:sr-only">{accesa || flow?.draft_graph ? tr("Salva bozza") : tr("Salva")}</span></Button>
        {accesa && (hasUnsavedChanges || flow?.draft_graph) && onPublishDraft &&
          <Button size="sm" onClick={onPublishDraft} disabled={isSaving}>{tr("Pubblica modifiche")}</Button>}
        <Button variant="outline" size="sm" className="h-9 text-xs" onClick={onTest} title={tr("Fa vedere il percorso senza mandare niente")}><FlaskConical className="h-4 w-4" />{tr("Prova")}</Button>
        <Button size="sm" className="h-9 text-xs" variant={accesa ? "outline" : "default"} onClick={onTogglePublish} disabled={isSaving}>
          {accesa ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{accesa ? tr("Spegni") : tr("Accendi")}
        </Button>
      </div>
    </header>
  );
}
