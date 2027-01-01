import { useIsMobile } from "@/hooks/use-mobile";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useRenderHistory } from "@/lib/render/renderHistory";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { RenderCreditsWidget } from "@/components/render/RenderCreditsWidget";
import { RecentRendersPanel } from "@/components/render/RecentRendersPanel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { ArrowUpRight, Image, LayoutPanelTop, Search } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type CategoryGroup = "all" | "interni" | "involucro" | "outdoor" | "aperture" | "multi";

interface RenderCategory {
  id: string;
  title: string;
  description: string;
  path: string;
  group: Exclude<CategoryGroup, "all">;
  groupLabel: string;
  tags: string[];
}

const categories: RenderCategory[] = [
  {
    id: "infissi",
    title: "Infissi",
    description: "Sostituisci finestre e porte mantenendo facciata e vano reali",
    path: "/azienda/render/infissi",
    group: "aperture",
    groupLabel: "Aperture",
    tags: ["finestre", "serramenti", "vetro", "cassonetto"],
  },
  {
    id: "bagno",
    title: "Bagno",
    description: "Rinnova piastrelle, sanitari, vasca, doccia, mobile e rubinetti",
    path: "/azienda/render/bagno",
    group: "interni",
    groupLabel: "Interni",
    tags: ["sanitari", "rivestimenti", "doccia", "vasca"],
  },
  {
    id: "stanza",
    title: "Stanza / Interni",
    description: "Restyling ambienti: pareti, arredo, luci, tende e cucina",
    path: "/azienda/render/stanza",
    group: "interni",
    groupLabel: "Interni",
    tags: ["soggiorno", "cucina", "arredo", "illuminazione"],
  },
  {
    id: "pavimento",
    title: "Pavimento",
    description: "Cambia pavimento, posa e battiscopa preservando la stanza",
    path: "/azienda/render/pavimento",
    group: "interni",
    groupLabel: "Interni",
    tags: ["gres", "parquet", "resina", "moquette"],
  },
  {
    id: "facciata",
    title: "Facciata",
    description: "Cappotto, colore, rivestimenti e dettagli sull'edificio reale",
    path: "/azienda/render/facciata",
    group: "involucro",
    groupLabel: "Involucro",
    tags: ["cappotto", "intonaco", "rivestimento", "balconi"],
  },
  {
    id: "persiane",
    title: "Persiane",
    description: "Aggiungi, sostituisci o rimuovi persiane, scuri e veneziane",
    path: "/azienda/render/persiane",
    group: "aperture",
    groupLabel: "Aperture",
    tags: ["oscuranti", "scuri", "veneziane", "colore"],
  },
  {
    id: "tetto",
    title: "Tetto",
    description: "Nuova copertura, gronde, lucernari e fotovoltaico",
    path: "/azienda/render/tetto",
    group: "involucro",
    groupLabel: "Involucro",
    tags: ["copertura", "lattonerie", "fotovoltaico", "lucernari"],
  },
  {
    id: "pergole",
    title: "Pergole",
    description: "Pergole addossate, bioclimatiche, ZIP, telo o vetro",
    path: "/azienda/render/pergole",
    group: "outdoor",
    groupLabel: "Outdoor",
    tags: ["bioclimatica", "lamelle", "screen zip", "patio"],
  },
  {
    id: "piscine",
    title: "Piscine",
    description: "Piscine, sfioro, infinity, coping, deck e acqua realistica",
    path: "/azienda/render/piscine",
    group: "outdoor",
    groupLabel: "Outdoor",
    tags: ["sfioro", "skimmer", "coping", "giardino"],
  },
  {
    id: "ristrutturazioni",
    title: "Ristrutturazioni",
    description: "Coordina più interventi nello stesso render",
    path: "/azienda/render/ristrutturazioni",
    group: "multi",
    groupLabel: "Multi-sistema",
    tags: ["bagno", "facciata", "pavimento", "coordinato"],
  },
  {
    id: "pavimenti-esterni",
    title: "Pavimenti esterni",
    description: "Patio, vialetti, coping piscina, gradini e drenaggio",
    path: "/azienda/render/pavimenti-esterni",
    group: "outdoor",
    groupLabel: "Outdoor",
    tags: ["gres outdoor", "deck", "carrabile", "coping"],
  },
  {
    id: "giardini",
    title: "Giardini",
    description: "Prato, aiuole, siepi, alberi, percorsi e luci outdoor",
    path: "/azienda/render/giardini",
    group: "outdoor",
    groupLabel: "Outdoor",
    tags: ["prato", "aiuole", "siepi", "camminamenti"],
  },
  {
    id: "porte-blindate",
    title: "Porte blindate",
    description: "Nuova porta d'ingresso con telaio, soglia e ferramenta reali",
    path: "/azienda/render/porte-blindate",
    group: "aperture",
    groupLabel: "Aperture",
    tags: ["blindata", "rasomuro", "fiancoluce", "maniglia"],
  },
  {
    id: "porte-interne",
    title: "Porte interne",
    description: "Battente, scorrevole, rasomuro, vetrata e tutta altezza",
    path: "/azienda/render/porte-interne",
    group: "aperture",
    groupLabel: "Aperture",
    tags: ["scorrevole", "rasomuro", "vetrata", "doppia anta"],
  },
];

const groupLabels: Record<CategoryGroup, string> = {
  all: "Tutte",
  interni: "Interni",
  involucro: "Involucro",
  outdoor: "Outdoor",
  aperture: "Aperture",
  multi: "Multi-sistema",
};

/** La foto del modulo: si sceglie guardando, non leggendo. */
function FotoModulo({ id, className }: { id: string; className?: string }) {
  return <img src={`/images/render-moduli/${id}.webp`} alt="" width={480} height={320} loading="lazy" decoding="async"
    className={cn("aspect-[3/2] w-full bg-muted object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none", className)} />;
}

const RIQUADRO = "group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500";
const NOME_RIQUADRO = "flex flex-1 items-center px-2.5 py-2 text-[13px] font-semibold leading-tight [overflow-wrap:anywhere] hyphens-auto max-sm:px-2 max-sm:py-1.5 max-sm:text-xs";

export default function RenderCategoryHub() {
  const t = useT();
  // Sotto i 1024 «Planimetrie e progetti» è l'ultimo riquadro (14 + 1 riempiono le righe); da computer sta in testata.
  const stretto = useIsMobile(1024);
  const permessi = usePermissions();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const categorySearchRef = useRef<HTMLInputElement>(null);
  const [modulePicker, setModulePicker] = useState(false);
  const [categorySearch, setCategorySearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<CategoryGroup>("all");

  const history = useRenderHistory(companyId, undefined, !isScopriPlan);
  const recentRenders = history.items;
  const recentStatsAvailable = Boolean(companyId) && !history.isLoading && !history.isError;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of recentRenders) counts[item.render_type] = (counts[item.render_type] ?? 0) + 1;
    return counts;
  }, [recentRenders]);
  const filteredCategories = categories.filter((category) =>
    (groupFilter === "all" || category.group === groupFilter) &&
    [category.title, category.description, category.groupLabel, t(category.title), t(category.description), t(category.groupLabel), ...category.tags].join(" ").toLowerCase().includes(categorySearch.trim().toLowerCase()));
  const openModulePicker = () => {
    setCategorySearch("");
    setGroupFilter("all");
    setModulePicker(true);
  };

  if (isScopriPlan) return <UpgradeScopriWall type="render_ai" inline />;

  return <PaginaAzienda titolo={t("Render AI")} icona={Image}
    filtri={<RenderCreditsWidget />}
    nuovo={{ etichetta: t("Nuovo render"), onClick: openModulePicker }}
    azioni={<>
      {!stretto && (
        <Button asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}>
          <Link to={percorsiPlanimetrie.elenco}><LayoutPanelTop aria-hidden="true" />{t("Planimetrie e progetti")}</Link>
        </Button>
      )}
      {(permessi.isAdmin || permessi.canViewSettingsCustomization) && (
        <Button aria-label={t("Catalogo render")} asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}>
          <Link to="/azienda/impostazioni/catalogo-render" aria-label={t("Catalogo render")} title={t("Catalogo render")}>
            <Image aria-hidden="true" />
            <span className="hidden sm:inline">{t("Catalogo render")}</span>
          </Link>
        </Button>
      )}
    </>}>
      <nav aria-label={t("Che cosa vuoi trasformare?")} className="grid grid-cols-3 gap-2 md:grid-cols-5 lg:grid-cols-7">
        {categories.map((modulo) => (
          <Link key={modulo.id} to={modulo.path} title={t(modulo.description)} className={RIQUADRO}>
            <span className="overflow-hidden"><FotoModulo id={modulo.id} /></span>
            <span className={NOME_RIQUADRO}>{t(modulo.title)}</span>
          </Link>
        ))}
        {stretto && (
          <Link to={percorsiPlanimetrie.elenco} className={RIQUADRO}>
            <span className="grid aspect-[3/2] place-items-center bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300"><LayoutPanelTop className="h-7 w-7" aria-hidden="true" /></span>
            <span className={NOME_RIQUADRO}>{t("Planimetrie e progetti")}</span>
          </Link>
        )}
      </nav>
    <RecentRendersPanel key={companyId} title={t("Archivio render")} items={recentRenders} modules={categories} isLoading={history.isLoading} isFetching={history.isFetching} error={history.isError && !history.items.length ? history.error : null} onRefresh={() => { void history.refetch(); }} companyId={companyId} total={history.total} hasMore={history.hasNextPage} loadingMore={history.isFetchingNextPage} moreError={history.isFetchNextPageError} scanning={history.scanAll} onLoadMore={() => { void history.fetchNextPage(); }} onExpandHistory={history.expandHistory} />
    <Dialog open={modulePicker} onOpenChange={setModulePicker}>
      <DialogContent className="max-h-[85dvh] max-w-4xl overflow-y-auto">
        <DialogHeader><DialogTitle>{t("Che cosa vuoi trasformare?")}</DialogTitle><DialogDescription>{t("Scegli un ambiente o un intervento per iniziare il render.")}</DialogDescription></DialogHeader>
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" /><Input ref={categorySearchRef} aria-label={t("Cerca modulo render")} value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} placeholder={t("Cerca bagno, cucina, infissi, giardino…")} className="pl-9" /></div>
        <div role="group" aria-label={t("Categorie dei moduli")} className="flex flex-wrap gap-1.5 max-md:[&_button]:h-11">
          {(Object.keys(groupLabels) as CategoryGroup[]).map((group) => <Button key={group} size="sm" variant={groupFilter === group ? "secondary" : "ghost"} aria-pressed={groupFilter === group} onClick={() => setGroupFilter(group)}>{t(groupLabels[group])}</Button>)}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCategories.map((category) => {
            return <Link key={category.id} to={category.path} aria-label={t(category.title)} onClick={() => setModulePicker(false)} className="group flex items-stretch overflow-hidden rounded-xl border bg-card transition-colors hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">
<span className="w-28 shrink-0 overflow-hidden max-sm:w-24"><FotoModulo id={category.id} className="aspect-auto h-full" /></span>
              <span className="min-w-0 flex-1 px-3 py-2.5"><span className="flex items-center justify-between gap-2 text-sm font-semibold">{t(category.title)}<ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-orange-600" /></span><span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{t(category.description)}</span><span className="mt-1 block text-[11px] text-muted-foreground">{t("{n} render recenti", { n: recentStatsAvailable ? categoryCounts[category.id] ?? 0 : "—" })}</span></span>
            </Link>;
          })}
        </div>
        {!filteredCategories.length && <div className="py-8 text-center"><p role="status" className="text-sm text-muted-foreground">{t("Nessun modulo trovato.")}</p><Button size="sm" variant="ghost" onClick={() => { setCategorySearch(""); setGroupFilter("all"); categorySearchRef.current?.focus(); }}>{t("Mostra tutti i moduli")}</Button></div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-xs text-muted-foreground"><span>{t("Vuoi partire dal disegno di una casa?")}</span><Button variant="link" size="sm" asChild><Link to={percorsiPlanimetrie.elenco} onClick={() => setModulePicker(false)}>{t("Apri Planimetrie e progetti")}<ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link></Button></div>
      </DialogContent>
    </Dialog>
  </PaginaAzienda>;
}
