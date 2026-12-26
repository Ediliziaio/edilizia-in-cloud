import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileEdit,
  Image as ImageIcon,
  LayoutPanelTop,
  Loader2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  getRenderDetailPath,
  renderDetailWithReturn,
} from "@/lib/render/renderNavigation";
import {
  formatRenderDate,
  isRenderStale,
  normalizeRenderStatus,
  renderStatusLabel,
} from "@/lib/render/renderStatus";
import {
  recentRenderImage,
  recentRenderTitle,
  type RecentRender,
} from "@/lib/render/recentRenders";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function RenderPreview({
  item,
  title,
  list,
}: {
  item: RecentRender;
  title: string;
  list: boolean;
}) {
  const t = useT();
  const url = recentRenderImage(item);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const status = normalizeRenderStatus(item.status);
  const active = status === "pending" || status === "processing";
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-muted ${list ? "h-24 w-28 rounded-lg sm:h-28 sm:w-44" : "aspect-[16/10] w-full border-b"}`}
    >
      {url && unavailable !== url ? (
        <img
          src={url}
          alt={title}
          className="h-full w-full object-contain"
          loading="lazy"
          decoding="async"
          onError={() => setUnavailable(url)}
        />
      ) : (
        <div className="flex flex-col items-center gap-2 px-2 text-center text-muted-foreground">
          {active ? (
            <Loader2
              className="h-7 w-7 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <ImageIcon className="h-7 w-7 opacity-50" aria-hidden="true" />
          )}
          <span className="text-xs">
            {active
              ? t("Render in preparazione")
              : status === "draft"
                ? t("Configurazione da completare")
                : status === "failed"
                  ? t("Generazione non riuscita")
                  : t("Anteprima non disponibile")}
          </span>
        </div>
      )}
    </div>
  );
}

export function RecentRenderCard({
  item,
  moduleName,
  list,
  returnTo,
  onOpen,
  selection,
  grouped,
}: {
  item: RecentRender;
  moduleName: string;
  list: boolean;
  returnTo?: string;
  onOpen?: () => void;
  selection?: { checked: boolean; disabled: boolean; toggle: () => void };
  grouped?: boolean;
}) {
  const t = useT();
  const title = recentRenderTitle(item, moduleName);
  const status = normalizeRenderStatus(item.status);
  const stale = isRenderStale(item.status, item.created_at);
  const StatusIcon =
    status === "completed"
      ? CheckCircle2
      : status === "failed" || stale
        ? AlertTriangle
        : status === "draft"
          ? FileEdit
          : Clock;
  const statusClass =
    status === "completed"
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
      : status === "failed"
        ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
        : status === "draft"
          ? "bg-muted text-muted-foreground"
          : "bg-orange-50 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300";
  const person = item.meta.contactName || item.meta.opportunityName;
  const Heading = grouped ? "h4" : "h3";
  return (
    <article
      className={`group relative overflow-hidden rounded-xl border bg-card transition-colors hover:border-primary/40 ${list ? "sm:flex sm:items-center" : "flex h-full flex-col"}`}
    >
      {selection && (
        <div
          className={
            list ? "px-3 pt-3 sm:py-3 sm:pr-0" : "absolute right-2 top-2 z-10"
          }
        >
          <label className="flex cursor-pointer items-center gap-1.5 rounded-md border bg-background/95 px-2 py-1 text-[11px]">
            <Checkbox
              aria-label={t("Seleziona {title} del {created_at} per confronto", { title: String(title ?? ""), created_at: formatRenderDate(item.created_at) })}
              checked={selection.checked}
              disabled={selection.disabled}
              onCheckedChange={selection.toggle}
            />
            {t("Confronta")}
          </label>
        </div>
      )}
      <Link
        to={
          returnTo
            ? renderDetailWithReturn(item.render_type, item.id, returnTo)
            : getRenderDetailPath(item.render_type, item.id)
        }
        onClick={onOpen}
        aria-label={title !== moduleName
          ? t("Apri render {titolo} · {modulo} · {data}", { titolo: title, modulo: moduleName, data: formatRenderDate(item.created_at) })
          : t("Apri render {titolo} · {data}", { titolo: title, data: formatRenderDate(item.created_at) })}
        className={`min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${list ? "flex items-center gap-3 p-3 sm:gap-5" : "block"}`}
      >
        <RenderPreview item={item} title={t("Render {title}", { title: String(title ?? "") })} list={list} />
        <div className={`min-w-0 space-y-2 ${list ? "flex-1 py-1" : "p-3"}`}>
          <div className="flex items-start justify-between gap-2">
            <Heading
              className="line-clamp-2 text-sm font-semibold leading-snug text-foreground"
              title={title}
            >
              {title}
            </Heading>
            <ArrowUpRight
              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
              aria-hidden="true"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {title !== moduleName && (
              <span className="text-xs font-medium text-muted-foreground">{moduleName}</span>
            )}
            <Badge
              variant="secondary"
              className={`gap-1 border-0 px-2 py-0.5 text-[11px] font-medium ${statusClass}`}
            >
              <StatusIcon className="h-3 w-3" aria-hidden="true" />
              {stale ? t("Da verificare") : t(renderStatusLabel(item.status))}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            <time dateTime={item.created_at}>
              {formatRenderDate(item.created_at)}
            </time>
            {item.meta.createdByName && (
              <span> · {item.meta.createdByName}</span>
            )}
          </p>
          {person && person !== title && (
            <p
              className="truncate text-xs text-muted-foreground"
              title={person}
            >
              {person}
            </p>
          )}
        </div>
      </Link>
      {item.planOrigin && (
        <div
          className={`border-t bg-muted/25 px-4 py-2.5 ${list ? "sm:w-56 sm:shrink-0 sm:border-l sm:border-t-0" : "mt-auto"}`}
        >
          {item.planOrigin.projectAvailable === false ? (
            <p className="text-xs text-muted-foreground">{t("Planimetria non disponibile · versione {version}", { version: String(item.planOrigin.version ?? "") })}</p>
          ) : (
            <Link
              to={item.planOrigin.projectPath}
              onClick={onOpen}
              className="flex min-w-0 items-start gap-2 rounded text-xs text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={item.planOrigin.projectTitle
                ? t("Apri planimetria {progetto} per {titolo}", { progetto: item.planOrigin.projectTitle, titolo: title })
                : t("Apri planimetria collegata per {titolo}", { titolo: title })}
            >
              <LayoutPanelTop
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span
                  className="block truncate font-medium text-foreground"
                  title={item.planOrigin.projectTitle}
                >
                  {item.planOrigin.projectTitle || t("Planimetria collegata")}
                </span>
                <span className="mt-0.5 block">{t("Versione {version}", { version: String(item.planOrigin.version ?? "") })}</span>
              </span>
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
