import { Badge } from "@/components/ui/badge";
import { MessageSquare, Globe, Smartphone } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const sourceConfig: Record<string, { label: string; variant: "default" | "secondary" | "outline"; icon: any; className: string }> = {
  whatsapp: { label: "WhatsApp", variant: "outline", icon: MessageSquare, className: "border-transparent bg-transparent px-0 font-normal text-emerald-700 dark:text-emerald-400" },
  campo: { label: "Campo", variant: "outline", icon: Smartphone, className: "border-transparent bg-transparent px-0 font-normal text-muted-foreground" },
  api: { label: "API", variant: "outline", icon: Globe, className: "border-transparent bg-transparent px-0 font-normal text-muted-foreground" },
};

interface SourceBadgeProps {
  source?: string | null;
  className?: string;
}

export function SourceBadge({ source, className = "" }: SourceBadgeProps) {
  const t = useT();
  if (!source || source === "manual") return null;

  const config = sourceConfig[source];
  if (!config) return null;

  const Icon = config.icon;

  return (
    <Badge variant={config.variant} className={`shrink-0 gap-1 text-[11px] ${config.className} ${className}`}>
      <Icon className="h-3 w-3" />
      {source === "campo" ? t("Campo") : config.label}
    </Badge>
  );
}
