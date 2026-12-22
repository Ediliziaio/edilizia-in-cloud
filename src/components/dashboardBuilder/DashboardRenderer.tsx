import type {
  DashboardLayout,
  DashboardWidget,
  ResolveDashboardResult,
  ResolvedWidget,
  WidgetFilter,
} from "@/lib/dashboardBuilder/types";
import { useWidgetArricchiti } from "@/lib/dashboardBuilder/useWidgetArricchiti";
import { KpiCard } from "./widgets/KpiCard";
import { ChartWidget } from "./widgets/ChartWidget";
import { TableWidget } from "./widgets/TableWidget";
import { GaugeWidget, ProgressWidget } from "./widgets/ProgressWidget";
import { DividerWidget, TextWidget } from "./widgets/TextWidget";
import { StatTileWidget } from "./widgets/StatTileWidget";
import { AlertListWidget } from "./widgets/AlertListWidget";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  layout: DashboardLayout;
  resolved?: ResolveDashboardResult["widgets"];
  /** Il periodo scelto da chi guarda: serve a confronti, KPI calcolati e periodi bloccati. */
  overrideFilters?: WidgetFilter | null;
  className?: string;
  rowHeight?: number;
  columns?: number;
  /** Disegna come sul telefono (una colonna) qualunque sia lo schermo: serve all'anteprima dell'editor. */
  impilato?: boolean;
}

/** Il testo del widget non riconosciuto, nella lingua di chi guarda. */
function WidgetSconosciuto({ tipo }: { tipo: string }) {
  const t = useT();
  return <>{t("Widget sconosciuto: {tipo}", { tipo })}</>;
}

function renderWidget(widget: DashboardWidget, resolved: ResolvedWidget | undefined) {
  switch (widget.type) {
    case "kpi_card":
      return <KpiCard widget={widget} resolved={resolved} />;
    case "stat_tile":
      return <StatTileWidget widget={widget} resolved={resolved} />;
    case "alert_list":
      return <AlertListWidget widget={widget} resolved={resolved} />;
    case "chart_line":
    case "chart_bar":
    case "chart_pie":
    case "chart_area":
      return <ChartWidget widget={widget} resolved={resolved} />;
    case "table":
      return <TableWidget widget={widget} resolved={resolved} />;
    case "progress":
      return <ProgressWidget widget={widget} resolved={resolved} />;
    case "gauge":
      return <GaugeWidget widget={widget} resolved={resolved} />;
    case "text_markdown":
      return <TextWidget widget={widget} />;
    case "divider":
      return <DividerWidget widget={widget} />;
    default:
      return (
        <div className="h-full flex items-center justify-center text-xs text-muted-foreground border border-dashed rounded-md">
          <WidgetSconosciuto tipo={(widget as DashboardWidget).type} />
        </div>
      );
  }
}

export function DashboardRenderer({
  layout,
  resolved: risoltiDalDatabase,
  overrideFilters,
  className,
  rowHeight = 80,
  columns = 12,
  impilato = false,
}: Props) {
  const t = useT();
  const { widgets: resolved } = useWidgetArricchiti({ layout, resolved: risoltiDalDatabase, overrideFilters });
  const widgets = layout?.widgets ?? [];
  const schermoStretto = useIsMobile();
  const isMobile = schermoStretto || impilato;
  const orderedWidgets = isMobile
    ? [...widgets].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    : widgets;
  const effectiveColumns = isMobile ? 1 : columns;
  const effectiveRowHeight = isMobile ? Math.min(rowHeight, 76) : rowHeight;

  if (widgets.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-sm text-muted-foreground border border-dashed rounded-lg">
        {t("Nessun widget in questa dashboard")}
      </div>
    );
  }

  return (
    <div
      className={className}
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${effectiveColumns}, minmax(0, 1fr))`,
        gridAutoRows: `${effectiveRowHeight}px`,
        gap: isMobile ? "0.75rem" : "1rem",
      }}
    >
      {orderedWidgets.map((widget) => {
        const x = Math.max(0, Math.min(columns - 1, widget.x ?? 0));
        const w = Math.max(1, Math.min(columns - x, widget.w ?? 1));
        const y = Math.max(0, widget.y ?? 0);
        const h = Math.max(1, widget.h ?? 1);
        const mobileH = widget.type === "divider" ? 1 : Math.max(2, h);
        const resolvedWidget = resolved?.[widget.id];
        return (
          <div
            key={widget.id}
            style={{
              gridColumn: isMobile ? "1 / -1" : `${x + 1} / span ${w}`,
              gridRow: isMobile ? `span ${mobileH}` : `${y + 1} / span ${h}`,
              minHeight: 0,
              minWidth: 0,
            }}
          >
            {renderWidget(widget, resolvedWidget)}
          </div>
        );
      })}
    </div>
  );
}
