import { useEffect, useId, useRef, type ReactNode } from "react";
import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { seguiLuce } from "@/lib/luceVetro";
import "./fish-agent-pipeline.css";

/** `icon` resta nei dati (la usa il titolo della pagina), ma nella barra non si disegna: solo il nome (24/12/2026). */
type WorkspaceTab = { id: string; label: string; shortLabel?: string; icon?: LucideIcon; disabled?: boolean; title?: string; /** Un numero accanto al nome (es. da leggere). */ badge?: ReactNode };

/** Le schede che non stanno sulla riga, a gruppi, dietro un'ultima voce della barra. Se una è aperta, la voce ne prende il nome. */
export type MenuSchede = { etichetta: string; gruppi: readonly { titolo?: string; voci: readonly { id: string; label: string }[] }[]; onCambia: (id: string) => void };

const SEGNO = { type: "spring", stiffness: 500, damping: 38, mass: 0.65 } as const;

export function WorkspaceTabs({ items, selected, label, className, menu }: {
  items: readonly WorkspaceTab[];
  selected: string;
  label: string;
  className?: string;
  menu?: MenuSchede;
}) {
  const nelMenu = menu?.gruppi.flatMap((g) => g.voci).find((v) => v.id === selected);
  const group = useId();
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current?.closest<HTMLElement>(".eic-workspace") ?? null), []);
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={group}>
        <TabsList ref={barra} aria-label={label} className={cn("eic-workspace-tabs flex h-auto w-full flex-wrap justify-start max-sm:flex-nowrap", className)}>
          {items.map(({ id, label, shortLabel, disabled, title, badge }) => (
            <TabsTrigger key={id} value={id} disabled={disabled} title={title} className="eic-workspace-tab relative isolate shrink-0 gap-1.5 px-3 sm:px-3.5 sm:py-2">
              {selected === id && (
                <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="current-tab"
                  transition={SEGNO} />
              )}
              <span className={shortLabel ? "relative hidden xl:inline" : "relative"}><span className="eic-scheda-testo" data-testo={label}>{label}</span></span>
              {shortLabel && <span className="relative xl:hidden"><span className="eic-scheda-testo" data-testo={shortLabel}>{shortLabel}</span></span>}
              {badge && <span className="relative inline-flex empty:hidden">{badge}</span>}
            </TabsTrigger>
          ))}
          {menu && menu.gruppi.some((g) => g.voci.length > 0) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" data-state-scheda={nelMenu ? "active" : "inactive"}
                  className="eic-workspace-tab eic-scheda-altro relative isolate inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:py-2">
                  {nelMenu && <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="current-tab" transition={SEGNO} />}
                  <span className="relative">{nelMenu?.label ?? menu.etichetta}</span>
                  <ChevronDown aria-hidden="true" className="relative size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-52">
                {menu.gruppi.filter((g) => g.voci.length > 0).map((g, i) => (
                  <DropdownMenuGroup key={g.titolo ?? i}>
                    {g.titolo && <DropdownMenuLabel className="text-xs text-muted-foreground">{g.titolo}</DropdownMenuLabel>}
                    {g.voci.map((v) => (
                      <DropdownMenuItem key={v.id} className={cn(v.id === selected && "font-semibold text-foreground")} onSelect={() => menu.onCambia(v.id)}>{v.label}</DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </TabsList>
      </LayoutGroup>
    </MotionConfig>
  );
}
