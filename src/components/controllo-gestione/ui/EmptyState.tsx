import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/controllo-gestione/ui/stile";

interface EmptyStateProps {
  title: string;
  description?: string;
  ctaLabel?: string;
  onCta?: () => void;
  icon?: ReactNode;
}

export function EmptyState({ title, description, ctaLabel, onCta, icon }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center">
      <div className="flex items-center justify-center text-muted-foreground [&_svg]:h-5 [&_svg]:w-5">
        {icon ?? <Inbox className="h-6 w-6 text-muted-foreground" />}
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && (
          <p className="max-w-md text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {ctaLabel && onCta && (
        <Button size="sm" onClick={onCta}>{ctaLabel}</Button>
      )}
    </div>
  );
}
