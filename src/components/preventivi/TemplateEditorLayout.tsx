import { VerificaModello } from "./VerificaModello";
import { SectionRequest } from "@/components/shared/livePreview/sectionRequest";
import { StudioDocumento } from "./StudioDocumento";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { SceltaVistaDocumento, type VistaEditorDocumento } from "@/components/shared/DocumentEditorWorkspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Shared visual contract. Sector editors keep their own data and save handlers. */
export const templateEditorLayout = {
  grid: "grid grid-cols-12 items-start gap-4",
  // Compact view controls stay in document flow. The sidebar and preview leave
  // room for the app header/impersonation banner, without covering the editor.
  navigation: "col-span-12 md:col-span-3 lg:col-span-2 min-w-0 md:sticky md:top-[112px] md:self-start",
  navigationPanel: "rounded-xl border bg-card p-2 max-h-[calc(100vh-90px)] overflow-y-auto",
  content: "col-span-12 md:col-span-9 lg:col-span-6 min-w-0 space-y-4",
  // Sticky belongs on the grid item, not a child constrained by a short parent.
  preview: "col-span-12 lg:col-span-4 min-w-0 lg:sticky lg:top-[112px] lg:self-start",
  previewPanel: "lg:h-[calc(100vh-140px)] h-[75vh] min-h-[360px]",
  // La barra di salvataggio non è più fissa: sta in cima al pannello del modulo
  // e scorre con la pagina (scelta del titolare). Mantiene il layout flex e gli
  // stessi selettori sui figli (stato a tutta larghezza, bottoni a destra).
  saveBar: "flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/95 px-3 py-2.5 shadow-sm [&>span]:w-full [&>[role=status]]:w-full [&>div]:ml-auto [&>div]:flex-wrap [&>div]:max-w-full [&_button]:whitespace-normal [&_button]:h-auto [&_button]:min-h-10 [&_button]:py-2",
} as const;

export function TemplateEditorSaveBar({ children }: { children: ReactNode }) {
  return <div data-template-save-bar className={templateEditorLayout.saveBar}>{children}</div>;
}

const LocalModuleContext = createContext<string | undefined>(undefined);
/** Only the editor's trusted local-module route may identify older saved blocks. */
export const useTemplateEditorModuleId = () => useContext(LocalModuleContext);

/** Keeps one mounted preview: switching the compact view must not reset drafts or zoom. */
export function TemplateEditorWorkspace({ children, moduleId, azioni, modello, navigazioneFv }: { navigazioneFv?: ReactNode; modello?: object | null; children: ReactNode; moduleId?: string; azioni?: ReactNode }) {
  const [view, setView] = useState<VistaEditorDocumento>("modifica");
  const [request, setRequest] = useState(0);
  const [wide, setWide] = useState(false);
  const [normalOpen, setNormalOpen] = useState(!!navigazioneFv);
  const [wideOpen, setWideOpen] = useState(true);
  const setSideOpen = wide ? setWideOpen : setNormalOpen;
  const idVista = useId();
  const t = useT();
  return <LocalModuleContext.Provider value={moduleId}><StudioDocumento navigazioneFv={navigazioneFv} sidePreview={{
    open: wide ? wideOpen : normalOpen,
    toggle: () => setSideOpen(open => !open),
    onWideChange: next => {
      setWide(next);
      if (next) setWideOpen(true);
    },
  }} azioni={<>{modello && <VerificaModello modello={modello} />}{azioni}</>} titolo={t("Studio preventivi")}><div className="space-y-3" data-template-workspace onClickCapture={event => {
    const section = (event.target as HTMLElement).closest<HTMLElement>("[data-studio-section]");
    if (section) {
      setView("modifica");
      if (section.getAttribute("aria-current") === "page") setRequest(n => n + 1);
      if (section.dataset.studioSection !== "page_ordine" && window.matchMedia("(min-width: 1024px)").matches) {
        setSideOpen(true);
      }
    }
    if (!(event.target as HTMLElement).closest("[data-show-template-preview]")) return;
    const workspace = event.currentTarget;
    setSideOpen(true);
    setView("anteprima");
    requestAnimationFrame(() => {
      const preview = workspace.querySelector<HTMLElement>("[data-template-preview]");
      preview?.scrollIntoView({ block: "start", behavior: "smooth" });
      preview?.focus({ preventScroll: true });
    });
  }}>
    <SceltaVistaDocumento vista={view} onChange={setView} controls={idVista} className="lg:hidden" />
    <div id={idVista} className={cn(templateEditorLayout.grid, view === "modifica"
      ? "[&>[data-template-preview]]:hidden lg:[&>[data-template-preview]]:block"
      : "[&>[data-template-navigation]]:hidden lg:[&>[data-template-navigation]]:block [&>[data-template-content]]:hidden lg:[&>[data-template-content]]:block")}><SectionRequest.Provider value={request}>{children}</SectionRequest.Provider></div>
  </div></StudioDocumento></LocalModuleContext.Provider>;
}

export function TemplateEditorNavigation({ children }: { children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  return <aside data-template-navigation className={templateEditorLayout.navigation}>
    <Button type="button" variant="outline" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="w-full justify-between md:hidden">{t("Scegli la pagina da modificare")}<ChevronDown className={cn("h-4 w-4", open && "rotate-180")} /></Button>
    <div id={id} className={cn(open ? "mt-2 block" : "hidden", "md:mt-0 md:block")} onClick={event => { if ((event.target as HTMLElement).closest("button")) setOpen(false); }}>{children}</div>
  </aside>;
}
