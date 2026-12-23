import { useEffect, useId, useRef } from "react";
import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { seguiLuce } from "@/lib/luceVetro";
import "./fish-agent-pipeline.css";

type WorkspaceTab = { id: string; label: string; shortLabel?: string; icon: LucideIcon; disabled?: boolean; title?: string };

export function WorkspaceTabs({ items, selected, label, className }: {
  items: readonly WorkspaceTab[];
  selected: string;
  label: string;
  className?: string;
}) {
  const group = useId();
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current?.closest<HTMLElement>(".eic-workspace") ?? null), []);
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={group}>
        <TabsList ref={barra} aria-label={label} className={cn("eic-workspace-tabs flex h-auto w-full flex-wrap justify-start max-sm:flex-nowrap", className)}>
          {items.map(({ id, label, shortLabel, icon: Icon, disabled, title }) => (
            <TabsTrigger key={id} value={id} disabled={disabled} title={title} className="eic-workspace-tab relative isolate shrink-0 gap-1.5 px-3 sm:py-2 sm:px-3">
              {selected === id && (
                <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="current-tab"
                  transition={{ type: "spring", stiffness: 500, damping: 38, mass: 0.65 }} />
              )}
              <Icon aria-hidden="true" className={"relative hidden size-4 shrink-0 sm:block"} />
              <span className={shortLabel ? "relative hidden xl:inline" : "relative"}><span className="eic-scheda-testo" data-testo={label}>{label}</span></span>
              {shortLabel && <span className="relative xl:hidden"><span className="eic-scheda-testo" data-testo={shortLabel}>{shortLabel}</span></span>}
            </TabsTrigger>
          ))}
        </TabsList>
      </LayoutGroup>
    </MotionConfig>
  );
}
