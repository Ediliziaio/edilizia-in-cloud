/**
 * Singolo item della checklist sicurezza.
 * Touch target >= 48px, feedback visivo immediato al tap.
 * Tema chiaro con supporto dark mode via Tailwind.
 */
import {
  HardHat,
  ShieldAlert,
  TriangleAlert,
  Flame,
  HeartPulse,
  DoorOpen,
  Layers,
  Cloud,
  Shirt,
  Hand,
  Link2,
  Check,
  Camera,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ChecklistItemDef } from "@/lib/campo/checklist-items";
import type { JSX } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const ICON_MAP: Record<string, LucideIcon> = {
  "hard-hat": HardHat,
  boot: ShieldAlert,
  hand: Hand,
  link: Link2,
  shirt: Shirt,
  "triangle-alert": TriangleAlert,
  sign: ShieldAlert,
  flame: Flame,
  "heart-pulse": HeartPulse,
  "door-open": DoorOpen,
  layers: Layers,
  cloud: Cloud,
};

interface CampoChecklistItemProps {
  item: ChecklistItemDef;
  checked: boolean;
  fotoUrl?: string;
  onToggle: () => void;
  onFotoClick?: () => void;
}

export default function CampoChecklistItem({
  item,
  checked,
  fotoUrl,
  onToggle,
  onFotoClick,
}: CampoChecklistItemProps): JSX.Element {
  const t = useT();
  const Icon = ICON_MAP[item.iconKey] ?? ShieldAlert;

  return (
    <div className={cn("flex items-stretch", checked && "bg-emerald-50 dark:bg-emerald-500/10")}>
      {/* La riga intera è il pulsante: si spunta col pollice, anche coi guanti. */}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={checked}
        aria-label={checked ? t("Togli spunta: {voce}", { voce: t(item.label) }) : t("Spunta: {voce}", { voce: t(item.label) })}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-start active:bg-muted/60"
      >
        <span aria-hidden="true" className={cn("flex size-8 flex-none items-center justify-center rounded-full border-2",
          checked ? "border-emerald-600 bg-emerald-600 text-white" : "border-muted-foreground/40 bg-background text-transparent")}>
          <Check className="size-5" strokeWidth={3} />
        </span>
        <Icon aria-hidden="true" className="size-5 flex-none text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-tight text-foreground">{t(item.label)}</span>
          {!item.critico && <span className="mt-0.5 block text-xs text-muted-foreground">{t("Facoltativo")}</span>}
          {fotoUrl && <span className="mt-0.5 block truncate text-xs text-emerald-700 dark:text-emerald-400">{t("Foto allegata")}</span>}
        </span>
      </button>
      {item.fotoRichiesta && onFotoClick && (
        <button
          type="button"
          onClick={onFotoClick}
          aria-label={t("Scatta foto")}
          className={`
            my-1 me-2 flex-none w-12 h-12 rounded-xl flex items-center justify-center
            transition-all active:scale-95
            ${fotoUrl
              ? "bg-emerald-50 border border-emerald-500 text-emerald-600"
              : "bg-background border border-border text-muted-foreground"
            }
          `}
        >
          <Camera className="w-5 h-5" />
        </button>
      )}
    </div>
  );
}
