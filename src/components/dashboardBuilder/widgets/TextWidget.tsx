/**
 * TextWidget — widget per contenuti testuali e markdown.
 *
 * ⚠️  L'HTML lo costruisce `lib/dashboardBuilder/markdown`: ogni testo utente
 * passa da `escapeHtml` prima del rimpiazzo inline per evitare XSS.
 */
import { useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { renderMarkdown } from "@/lib/dashboardBuilder/markdown";
import type { DashboardWidget } from "@/lib/dashboardBuilder/types";

interface Props {
  widget: DashboardWidget;
}

export function TextWidget({ widget }: Props) {
  const cfg = widget.config ?? {};
  const title = cfg.title;
  // `markdown` ha priorità; fallback a `text` / `subtitle` per retrocompat.
  const source = cfg.markdown ?? cfg.text ?? cfg.subtitle ?? "";

  const html = useMemo(() => renderMarkdown(source), [source]);

  return (
    <Card className="h-full flex flex-col">
      <CardContent className="flex-1 p-4 overflow-auto">
        {title && <h3 className="text-sm font-semibold mb-2">{title}</h3>}
        <div
          className="text-xs text-foreground/80 space-y-2 [&_a]:text-primary [&_a]:underline"
          // La stringa è passata da `renderMarkdown` che escapa l'input
          // utente: è sicuro iniettarla.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </CardContent>
    </Card>
  );
}

/**
 * DividerWidget — separatore / intestazione di sezione.
 *
 * In stile cruscotto Executive ("SALES CONTROL", "PIPELINE & FORECAST"):
 *   • titolo uppercase tracking-widest piccolo grigio scuro
 *   • sottotitolo opzionale 1 linea
 *   • linea fine sotto come baseline
 *
 * Senza titolo è una semplice hr di separazione.
 */
export function DividerWidget({ widget }: Props) {
  const cfg = widget.config ?? {};
  const label = cfg.title?.trim();
  const subtitle = cfg.subtitle?.trim();

  if (!label) {
    return (
      <div className="h-full flex items-center">
        <div className="flex-1 h-px bg-border" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col justify-center">
      <div className="flex items-baseline gap-3">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-foreground/80 shrink-0">
          {label}
        </h3>
        {subtitle && (
          <span className="text-[11px] text-muted-foreground truncate">
            {subtitle}
          </span>
        )}
        <div className="flex-1 h-px bg-border/80" />
      </div>
    </div>
  );
}
