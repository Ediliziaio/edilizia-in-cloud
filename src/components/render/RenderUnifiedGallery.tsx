import { BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ChevronRight, GalleryHorizontalEnd, Image, RefreshCw, RotateCcw, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { RenderBeforeAfterPreview } from "@/components/render/RenderBeforeAfterPreview";
import { useIsMobile } from "@/hooks/use-mobile";
import { CercaConFiltri, PannelloFiltri, PilloleFiltro, RigaMobile } from "@/components/mobile/FiltriMobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const GRIGLIA = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

export interface UnifiedRenderGalleryItem {
  id: string;
  title: string;
  date: string;
  detailPath: string | null;
  imageUrl: string | null;
  originalUrl?: string | null;
  tags?: string[];
  searchableText?: string;
  createdById?: string | null;
  createdByName?: string | null;
  contactId?: string | null;
  contactName?: string | null;
  opportunityId?: string | null;
  opportunityName?: string | null;
  imageFit?: "cover" | "contain";
}

interface RenderUnifiedGalleryProps {
  moduleName: string;
  backPath: string;
  newPath: string;
  items: UnifiedRenderGalleryItem[];
  isLoading: boolean;
  error?: unknown;
  isRefetching?: boolean;
  onRetry?: () => void | Promise<unknown>;
  emptyTitle: string;
  emptyDescription: string;
  searchPlaceholder?: string;
  emptyIcon?: LucideIcon;
}

const getDateValue = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatGalleryDate = (value: string, pattern = "d MMM yyyy, HH:mm") => {
  const date = getDateValue(value);
  return date ? format(date, pattern, { locale: dateFnsCampo() }) : null;
};

const normalizeInputDate = (value: string, endOfDay = false) => {
  if (!value) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const uniqueOptions = (items: UnifiedRenderGalleryItem[], idKey: "createdById" | "contactId" | "opportunityId", labelKey: "createdByName" | "contactName" | "opportunityName") =>
  [...new Map(
    items
      .filter((item) => item[idKey] && item[labelKey])
      .map((item) => [item[idKey] as string, item[labelKey] as string]),
  ).entries()];

export function RenderUnifiedGallery({
  moduleName,
  backPath,
  newPath,
  items,
  isLoading,
  error,
  isRefetching,
  onRetry,
  emptyTitle,
  emptyDescription,
  searchPlaceholder: searchPlaceholderProp,
  emptyIcon: EmptyIcon = Image,
}: RenderUnifiedGalleryProps) {
  const t = useT();
  const searchPlaceholder = searchPlaceholderProp ?? t("Cerca render, autore, contatto, opportunita...");
  const dataGalleria = (value: string, pattern?: string) => formatGalleryDate(value, pattern) ?? t("Data non disponibile");
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [creatorFilter, setCreatorFilter] = useState("all");
  const [contactFilter, setContactFilter] = useState("all");
  const [opportunityFilter, setOpportunityFilter] = useState("all");
  const [linkFilter, setLinkFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const from = normalizeInputDate(dateFrom);
    const to = normalizeInputDate(dateTo, true);

    return items.filter((item) => {
      const linked = Boolean(item.contactId || item.opportunityId);
      const itemDate = getDateValue(item.date);
      const dateMatches = (!from || (itemDate && itemDate >= from)) && (!to || (itemDate && itemDate <= to));
      const haystack = [
        item.title,
        item.tags?.join(" "),
        item.searchableText,
        item.createdByName,
        item.contactName,
        item.opportunityName,
        formatGalleryDate(item.date, "d MMMM yyyy") ?? "",
      ].filter(Boolean).join(" ").toLowerCase();

      return (!needle || haystack.includes(needle)) &&
        dateMatches &&
        (creatorFilter === "all" || item.createdById === creatorFilter) &&
        (contactFilter === "all" || item.contactId === contactFilter) &&
        (opportunityFilter === "all" || item.opportunityId === opportunityFilter) &&
        (linkFilter === "all" || (linkFilter === "linked" ? linked : !linked));
    });
  }, [contactFilter, creatorFilter, dateFrom, dateTo, items, linkFilter, opportunityFilter, search]);

  const creatorOptions = useMemo(() => uniqueOptions(items, "createdById", "createdByName"), [items]);
  const contactOptions = useMemo(() => uniqueOptions(items, "contactId", "contactName"), [items]);
  const opportunityOptions = useMemo(() => uniqueOptions(items, "opportunityId", "opportunityName"), [items]);

  const statsAvailable = !isLoading && !error;

  const stats = useMemo(() => ({
    total: items.length,
    visible: filtered.length,
    linked: items.filter((item) => item.contactId || item.opportunityId).length,
    contacts: new Set(items.map((item) => item.contactId).filter(Boolean)).size,
  }), [filtered.length, items]);

  const hasFilters = Boolean(search.trim()) ||
    creatorFilter !== "all" ||
    contactFilter !== "all" ||
    opportunityFilter !== "all" ||
    linkFilter !== "all" ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetFilters = () => {
    setSearch("");
    setCreatorFilter("all");
    setContactFilter("all");
    setOpportunityFilter("all");
    setLinkFilter("all");
    setDateFrom("");
    setDateTo("");
  };

  const isMobile = useIsMobile();
  const [filtriAperti, setFiltriAperti] = useState(false);

  // Telefono: titolo e «Nuovo» su una riga, ricerca con i filtri in un
  // pannello, una riga per render (miniatura, titolo, data e contatto). Prima:
  // titolo promozionale, quattro numeri a tutta larghezza, sette filtri e
  // schede con tre righe di etichette — 3.700 px per cinque render.
  if (isMobile) {
    const filtriAttivi = [creatorFilter, contactFilter, opportunityFilter, linkFilter].filter((f) => f !== "all").length
      + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);
    return (
      <div className="space-y-3">
        <TestataScheda titolo={t("Galleria {moduleName}", { moduleName: String(moduleName ?? "") })} icona={GalleryHorizontalEnd} nuovo={{ etichetta: t("Nuovo render"), onClick: () => navigate(newPath) }} />

        {items.length > 0 && (
          <>
            <CercaConFiltri
              valore={search}
              onCambia={setSearch}
              segnaposto={t("Cerca render, cliente…")}
              filtriAttivi={filtriAttivi}
              onApriFiltri={() => setFiltriAperti(true)}
            />
            <PannelloFiltri
              aperto={filtriAperti}
              onAperto={setFiltriAperti}
              attivi={filtriAttivi}
              onAzzera={resetFilters}
              risultati={filtered.length}
            >
              <PilloleFiltro
                titolo={t("Collegamento CRM")}
                valore={linkFilter}
                onScegli={setLinkFilter}
                scelte={[
                  { value: "all", label: t("Tutti") },
                  { value: "linked", label: t("Collegati") },
                  { value: "unlinked", label: t("Da collegare") },
                ]}
              />
              {creatorOptions.length > 1 && (
                <PilloleFiltro
                  titolo={t("Creato da")}
                  valore={creatorFilter}
                  onScegli={setCreatorFilter}
                  scelte={[{ value: "all", label: t("Tutti") }, ...creatorOptions.map(([id, label]) => ({ value: id, label }))]}
                />
              )}
              {contactOptions.length > 0 && (
                <PilloleFiltro
                  titolo={t("Contatto")}
                  valore={contactFilter}
                  onScegli={setContactFilter}
                  scelte={[{ value: "all", label: t("Tutti") }, ...contactOptions.map(([id, label]) => ({ value: id, label }))]}
                />
              )}
              {opportunityOptions.length > 0 && (
                <PilloleFiltro
                  titolo={t("Opportunità")}
                  valore={opportunityFilter}
                  onScegli={setOpportunityFilter}
                  scelte={[{ value: "all", label: t("Tutte") }, ...opportunityOptions.map(([id, label]) => ({ value: id, label }))]}
                />
              )}
            </PannelloFiltri>
          </>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((riga) => <Skeleton key={riga} className="h-[60px] rounded-lg" />)}
          </div>
        ) : error ? (
          <div className="rounded-lg border px-3 py-3 text-[13px]" role="alert" aria-live="assertive">
            <p className="font-medium">{t("Impossibile caricare la galleria")}</p>
            {onRetry && (
              <Button variant="outline" size="sm" className="mt-2 gap-2" onClick={() => void onRetry()} disabled={isRefetching}>
                <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} aria-hidden="true" />
                {t("Riprova")}
              </Button>
            )}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center">
            <EmptyIcon className="h-8 w-8 text-muted-foreground/40" />
            <p className="text-[13px] font-medium">{emptyTitle}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-6 text-center">
            <p className="text-[13px] font-medium">{t("Nessun render con questi filtri")}</p>
            <Button variant="outline" size="sm" className="mt-2 gap-2" onClick={resetFilters}>
              <RotateCcw className="h-3.5 w-3.5" />
              {t("Mostra tutto")}
            </Button>
          </div>
        ) : (
          <div className="divide-y overflow-hidden rounded-lg border bg-card">
            {filtered.map((item) => (
              <RigaMobile
                key={item.id}
                to={item.detailPath ?? undefined}
                sinistra={
                  <div className="h-11 w-14 shrink-0 overflow-hidden rounded-md bg-muted">
                    {item.imageUrl ? (
                      <img loading="lazy" src={item.imageUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Image className="h-4 w-4 text-muted-foreground/40" />
                      </div>
                    )}
                  </div>
                }
                titolo={item.title}
                sottotitolo={`${dataGalleria(item.date, "d MMM yyyy")} · ${item.contactName ?? t("da collegare")}`}
                stato={item.detailPath ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : undefined}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const tendine = [
    { valore: linkFilter, cambia: setLinkFilter, nome: t("Filtra render per collegamento CRM"), tutti: t("Tutti CRM"), voci: [["linked", t("Collegati")], ["unlinked", t("Non collegati")]] },
    { valore: contactFilter, cambia: setContactFilter, nome: t("Filtra render per contatto"), tutti: t("Tutti i contatti"), voci: contactOptions },
    { valore: opportunityFilter, cambia: setOpportunityFilter, nome: t("Filtra render per opportunità"), tutti: t("Tutte opportunita"), voci: opportunityOptions },
    { valore: creatorFilter, cambia: setCreatorFilter, nome: t("Filtra render per autore"), tutti: t("Tutti gli autori"), voci: creatorOptions },
  ].filter((tendina) => tendina.voci.length > 0);

  return (
    <PaginaAzienda
      titolo={t("Galleria {moduleName}", { moduleName: String(moduleName ?? "") })}
      icona={GalleryHorizontalEnd}
      nuovo={{ etichetta: t("Nuovo render"), onClick: () => navigate(newPath) }}
      azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate(backPath)}>{t("Panoramica")}</Button>}
    >
      <FasciaNumeri label={t("Numeri della galleria")}>
        <Dato nome={t("Totali")} valore={statsAvailable ? stats.total : "—"} />
        <Dato nome={t("Visibili")} valore={statsAvailable ? stats.visible : "—"} />
        <Dato nome={t("Collegati CRM")} valore={statsAvailable ? stats.linked : "—"} />
        <Dato nome={t("Contatti")} valore={statsAvailable ? stats.contacts : "—"} />
      </FasciaNumeri>

      {items.length > 0 && (
        <BarraElenco label={t("Filtri galleria")} destra={hasFilters && (
          <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={resetFilters}><RotateCcw />{t("Azzera")}</Button>
        )}>
          <div className={RICERCA_ELENCO}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={t("Cerca nella galleria render")} placeholder={searchPlaceholder} value={search} onChange={(event) => setSearch(event.target.value)} className="h-8 pl-8 text-xs" />
          </div>
          {tendine.map(({ valore, cambia, nome, tutti, voci }) => (
            <Select key={nome} value={valore} onValueChange={cambia}>
              <SelectTrigger aria-label={nome} className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tutti}</SelectItem>
                {voci.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t("Dal")}<Input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-label={t("Data da")} className="h-8 w-[140px] px-2 text-xs" />
            {t("Al")}<Input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-label={t("Data a")} className="h-8 w-[140px] px-2 text-xs" />
          </div>
        </BarraElenco>
      )}

      {isLoading ? (
        <div className={GRIGLIA}>{[1, 2, 3, 4].map((item) => <Skeleton key={item} className="aspect-[4/3] rounded-xl" />)}</div>
      ) : error ? (
        <div role="alert" aria-live="assertive" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-5">
          <AlertTriangle className="h-6 w-6 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{t("Impossibile caricare la galleria")}</p>
            <p className="text-sm text-muted-foreground">{t("Problema temporaneo. Riprova tra qualche secondo.")}</p>
          </div>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={() => void onRetry()} disabled={isRefetching}>
              <RefreshCw className={isRefetching ? "animate-spin" : ""} aria-hidden="true" />{t("Riprova")}
            </Button>
          )}
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed px-4 py-5">
          <EmptyIcon className="h-6 w-6 shrink-0 text-muted-foreground/60" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{emptyTitle}</p>
            <p className="text-sm text-muted-foreground">{emptyDescription}</p>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-5">
          <Search className="h-6 w-6 shrink-0 text-muted-foreground/60" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{t("Nessun render con questi filtri")}</p>
            <p className="text-sm text-muted-foreground">{t("Prova a rimuovere qualche filtro o cerca un altro cliente.")}</p>
          </div>
          <Button variant="outline" size="sm" onClick={resetFilters}><RotateCcw />{t("Mostra tutto")}</Button>
        </div>
      ) : (
        <div className={GRIGLIA}>
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={!item.detailPath}
              onClick={() => item.detailPath && navigate(item.detailPath)}
              className="group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors enabled:hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
                {item.imageUrl && item.originalUrl ? (
                  <RenderBeforeAfterPreview beforeUrl={item.originalUrl} afterUrl={item.imageUrl} title={item.title} imageFit={item.imageFit} />
                ) : item.imageUrl ? (
                  <img loading="lazy" src={item.imageUrl} alt={item.title} className={`h-full w-full ${item.imageFit === "contain" ? "object-contain p-2" : "object-cover"}`} />
                ) : (
                  <div className="flex h-full w-full items-center justify-center"><Image className="h-8 w-8 text-muted-foreground/40" /></div>
                )}
              </div>
              <div className="w-full min-w-0 space-y-1 p-3 text-xs text-muted-foreground">
                <h2 className="truncate text-sm font-semibold text-foreground">{item.title}</h2>
                <p className="truncate">{dataGalleria(item.date)}{item.createdByName && ` · ${item.createdByName}`}</p>
                <p className="truncate">
                  {item.contactName || item.opportunityName
                    ? <span className="text-foreground">{[item.contactName, item.opportunityName].filter(Boolean).join(" · ")}</span>
                    : item.contactId || item.opportunityId ? t("Collegato CRM") : t("Da collegare")}
                </p>
                {!!item.tags?.length && <p className="truncate">{item.tags.slice(0, 4).map((tag) => tag.replace(/_/g, " ")).join(" · ")}</p>}
              </div>
            </button>
          ))}
        </div>
      )}
    </PaginaAzienda>
  );
}
