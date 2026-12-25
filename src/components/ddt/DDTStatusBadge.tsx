// ============================================================================
// DDTStatusBadge — Badge visuale con icona per ogni stato DDT
// ----------------------------------------------------------------------------
// Stati supportati: atteso · attesa · parziale · ricevuto · verificato · non_conforme
// ============================================================================

import { Badge } from "@/components/ui/badge";
import {
  CircleHelp, Clock, Hourglass, Package, PackageCheck, ShieldCheck, AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DDTStato } from "@/hooks/useDDTRicezione";
import { inAttesaDiArrivo, type ArrivoBolla } from "@/lib/ddt/arrivoBolla";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface StatoMeta {
  label: string;
  icon: LucideIcon;
  className: string;
  dotColor: string;
}

export const DDT_STATO_META: Record<DDTStato, StatoMeta> = {
  atteso: {
    label: "In arrivo",
    icon: Hourglass,
    className:
      "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-900",
    dotColor: "bg-sky-500",
  },
  attesa: {
    label: "In attesa",
    icon: Clock,
    className:
      "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    dotColor: "bg-slate-400",
  },
  parziale: {
    label: "Parziale",
    icon: Package,
    className:
      "bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-500/40",
    dotColor: "bg-orange-500",
  },
  ricevuto: {
    label: "Da verificare",
    icon: PackageCheck,
    className:
      "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900",
    dotColor: "bg-rose-500",
  },
  verificato: {
    label: "Verificata",
    icon: ShieldCheck,
    className:
      "bg-green-100 text-green-800 border-green-300 hover:bg-green-200 dark:bg-green-950 dark:text-green-300 dark:border-green-800",
    dotColor: "bg-green-600",
  },
  non_conforme: {
    label: "Non conforme",
    icon: AlertTriangle,
    className:
      "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900",
    dotColor: "bg-rose-500",
  },
};

/** La merce confermata dice più di «Atteso», che in testata resta scritto anche dopo. */
const META_ARRIVO: Record<Exclude<ArrivoBolla, null>, StatoMeta> = {
  tutta: { ...DDT_STATO_META.verificato, label: "Arrivata", icon: PackageCheck },
  in_parte: { ...DDT_STATO_META.parziale, label: "Arrivata in parte" },
  in_lettura: { ...DDT_STATO_META.attesa, label: "Lettura…" },
  non_letto: { ...DDT_STATO_META.attesa, label: "Stato non letto", icon: CircleHelp },
};
export const metaStatoDDT = (stato: DDTStato, arrivo?: ArrivoBolla): StatoMeta =>
  arrivo && inAttesaDiArrivo(stato) ? META_ARRIVO[arrivo] : DDT_STATO_META[stato] ?? DDT_STATO_META.atteso;

interface DDTStatusBadgeProps {
  stato: DDTStato;
  /** Quanto della merce è già stato confermato (`arrivoBolla`). */
  arrivo?: ArrivoBolla;
  size?: "sm" | "md";
  withIcon?: boolean;
  className?: string;
}

export function DDTStatusBadge({
  stato,
  arrivo,
  size = "md",
  withIcon = true,
  className,
}: DDTStatusBadgeProps) {
  const t = useT();
  const meta = metaStatoDDT(stato, arrivo);
  const Icon = meta.icon;

  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1 font-medium border",
        size === "sm" ? "text-[10px] py-0 px-1.5 h-5" : "text-xs py-0.5 px-2",
        meta.className,
        className,
      )}
    >
      {withIcon && <Icon className={size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3"} />}
      {t(meta.label)}
    </Badge>
  );
}

/**
 * Dot-only variant per contesti minimali (es. sidebar, liste compatte).
 */
export function DDTStatusDot({ stato, className }: { stato: DDTStato; className?: string }) {
  const t = useT();
  const meta = DDT_STATO_META[stato] ?? DDT_STATO_META.atteso;
  return (
    <span
      className={cn("inline-block h-2 w-2 rounded-full", meta.dotColor, className)}
      title={t(meta.label)}
    />
  );
}
