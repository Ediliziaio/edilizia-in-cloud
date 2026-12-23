import { settore, specializzazione } from "@/lib/moduli-vendita/settori";
import { sports, sportPhoto } from "@/lib/moduli-vendita/sportCatalog";
import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, FileText, History, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useModuliVendita, useModuliVisibilita } from "@/lib/moduli-vendita";
import { useSerramentiModelSupport } from "@/hooks/useSerramentiModelSupport";
import { useTettiModelSupport } from "@/hooks/useTettiModelSupport";
import { useSupportoModelliPreventivo } from "@/hooks/useSupportoModelliPreventivo";
import { MODULI_CON_MODELLI, eModuloConModelloPreventivo } from "@/lib/moduli/modelloPreventivo";
import { SALES_AREAS, type SalesArea } from "@/lib/moduli-vendita/areas";
import { hasAreaAccess, matchesIntervention, pilotHref, quoteCreationHref } from "./salesSelector";
import { quoteAiWorkflow } from '@/lib/moduli-vendita/quoteAiWorkflow';
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { GRUPPI_AREE, leggiRecenti, ricordaScelta } from "./sceltaPreventivo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  params: URLSearchParams;
  trigger?: ReactNode;
  fonti?: ReactNode;
  ai?: boolean;
}

/** I preventivatori che salvano il modello dell'intervento, Fotovoltaico compreso. */
const MODULI_CON_MODELLI_E_FV = [...MODULI_CON_MODELLI, "fotovoltaico"] as const;

/** One entry point, on top of the quote list. No template-editing destinations. */
export function NewQuoteDialog({ open, onOpenChange, params, trigger, fonti, ai = false }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
    {open && <QuoteChooser fonti={fonti} ai={ai} params={params} onSelect={() => onOpenChange(false)} />}
  </Dialog>;
}

function AreaImage({ area }: { area: SalesArea }) {
  const [failed, setFailed] = useState(false);
  const src = settore(area.id) ? `/quote-picker/area-${area.id}.webp` : area.id === "sport" ? sportPhoto(19) : `/quote-picker/${area.id}-${area.interventions[0].id}.webp`;
  return src && !failed
    ? <img src={src} alt="" width={320} height={120} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
    : <span className="flex h-full items-center justify-center bg-orange-50 text-orange-600"><FileText aria-hidden="true" className="h-5 w-5" /></span>;
}

function InterventionImage({ area, modelId }: { area: SalesArea; modelId: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <AreaImage area={area} /> : <img src={specializzazione(modelId)?.cover.startsWith("/pdf-stock/settori/") ? `/quote-picker/area-${area.id}.webp` : area.id === "sport" ? sportPhoto(sports.find(s => s.id === modelId)?.cover ?? 19) : `/quote-picker/${area.id}-${modelId}.webp`} alt="" width={640} height={360} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />;
}

function QuoteChooser({ params, onSelect, ai, fonti }: { fonti?: ReactNode; params: URLSearchParams; onSelect: () => void; ai: boolean }) {
  const t = useT();
  const permissions = usePermissions();
  const hrefComputo = quoteCreationHref("/azienda/marketing/preventivi/nuovo", params);
  const hrefComputoAi = `${hrefComputo}${hrefComputo.includes("?") ? "&" : "?"}ai=1`;
  const { moduli, isLoading, isError } = useModuliVendita();
  const { isAreaVisibile, isLoading: visibilityLoading } = useModuliVisibilita();
  const srSupport = useSerramentiModelSupport();
  const tetSupport = useTettiModelSupport();
  const modelliSupport = useSupportoModelliPreventivo(MODULI_CON_MODELLI_E_FV);
  const [areaId, setAreaId] = useState(params.get("area") ?? "");
  const [query, setQuery] = useState("");
  const [gruppo, setGruppo] = useState("");
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id ?? "", utente = user?.id ?? "";
  const [recenti] = useState(() => leggiRecenti(azienda, utente));
  const scelto = (areaScelta: string, intervento = "") => { ricordaScelta(azienda, utente, { area: areaScelta, intervento }); onSelect(); };
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const canCreate = (area: SalesArea) => area.sourceModule === "fotovoltaico" ? permissions.canEditPreventivi : permissions.canEditMarketingOpportunities;
  const areas = SALES_AREAS.filter(area => canCreate(area) && isAreaVisibile(area) && hasAreaAccess(moduli.find(view => view.modulo.slug === area.sourceModule)));
  const area = areas.find(item => item.id === areaId);
  const searching = query.trim().length > 0;
  const results = (area ? [area] : areas).flatMap(item => item.interventions.filter(intervention => matchesIntervention(item, intervention, query)).map(intervention => ({ area: item, intervention })));
  const waiting = isLoading || visibilityLoading;
  const cerca = (value: string) => {
    setQuery(value);
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  const selectArea = (id: string) => { setAreaId(id); cerca(""); heading.current?.focus(); };
  const view = area ? moduli.find(item => item.modulo.slug === area.sourceModule) : undefined;
  // Telefono: le schede «in preparazione» non si toccano e non portano da
  // nessuna parte, quindi restano fuori. Un'area che ha solo quelle apre
  // subito il suo preventivo generale; in ricerca, al posto delle schede
  // spente, c'è il generale dell'area trovata.
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const generaleHref = (item: SalesArea) => {
    const modulo = moduli.find(candidate => candidate.modulo.slug === item.sourceModule);
    return modulo ? quoteCreationHref(`${modulo.modulo.href}/nuovo`, params) : null;
  };
  const collegato = (item: SalesArea, intervention: SalesArea["interventions"][number]) => !!pilotHref(item, intervention, params);
  const haModelli = (item: SalesArea) => item.interventions.some(intervention => collegato(item, intervention));
  const scegliArea = (item: SalesArea) => {
    const href = generaleHref(item);
    if (isMobile && href && !haModelli(item)) { scelto(item.id); navigate(href); return; }
    selectArea(item.id);
  };
  const hrefIntervento = (item: SalesArea, intervention: SalesArea["interventions"][number]) => {
    const href = pilotHref(item, intervention, params);
    return ai && href && quoteAiWorkflow(item, intervention).kind === "native-ai" ? `${href}${href.includes("?") ? "&" : "?"}ai=1` : href;
  };
  // Le ultime scelte ancora aperte a questo utente: un tocco e si è nel preventivatore.
  const ultime = recenti.flatMap(recente => {
    const item = areas.find(candidate => candidate.id === recente.area);
    const intervention = item?.interventions.find(candidate => candidate.id === recente.intervento);
    if (!item || (recente.intervento && !intervention) || (!intervention && ai)) return [];
    const href = intervention ? hrefIntervento(item, intervention) : generaleHref(item);
    return href ? [{ item, intervention, href }] : [];
  });
  const gruppi = GRUPPI_AREE.filter(candidate => areas.some(item => (candidate.aree as readonly string[]).includes(item.id)));
  const areeGruppo = gruppi.find(candidate => candidate.id === gruppo)?.aree as readonly string[] | undefined;
  const areeMostrate = areeGruppo ? areas.filter(item => areeGruppo.includes(item.id)) : areas;
  const mostrati = isMobile ? results.filter(result => collegato(result.area, result.intervention)) : results;
  const areeSenzaModello = isMobile && searching && !area
    ? areas.filter(item => results.some(result => result.area.id === item.id) && !mostrati.some(result => result.area.id === item.id))
    : [];
  const ricercaInutile = isMobile && !!area && !haModelli(area);

  return <DialogContent onOpenAutoFocus={event => { event.preventDefault(); heading.current?.focus(); }}
    /* Con molte aree l'altezza è fissa: cercando o filtrando la finestra non si restringe né salta. */
    className={cn(areas.length > 16 && "sm:h-[88dvh]", "flex max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-h-[88dvh] max-sm:top-0 max-sm:translate-y-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:pt-[env(safe-area-inset-top)] [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:right-2 [&>button]:top-2 max-sm:w-full max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)] max-sm:[&>button]:top-1.5")}>
    {/* Telefono: resta solo il titolo. */}
    <DialogHeader className="shrink-0 border-b space-y-0.5 px-4 pb-3 pt-4 text-left sm:px-6">
      <DialogTitle ref={heading} tabIndex={-1} className="pr-7 text-lg font-semibold tracking-tight outline-none sm:text-xl">{area ? t("Preventivo {numero}", { numero: String(area.title ?? "") }) : ai ? t("Preventivo AI · scegli come partire") : t("Che preventivo vuoi creare?")}</DialogTitle>
      <DialogDescription className="pr-3 max-sm:sr-only">{ai ? t("Scegli prima il modello. Nel relativo wizard puoi aprire Silvio AI con chat, voci modificabili e anteprima del preventivo. Il nuovo popup è in prova locale su Demo Azienda 2.") : area ? t("Scegli l’intervento e apri il relativo preventivatore.") : t("Parti da un’offerta libera o scegli una delle aree abilitate per la tua azienda.")}</DialogDescription>
    </DialogHeader>
    {!area && !searching && fonti && <div className="max-h-[24dvh] shrink-0 overflow-auto border-b pt-3">{fonti}</div>}

    <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2 sm:px-6">
        {area && (
          <Button variant="outline" size="sm" aria-label={t("Tutte le aree")} className="h-11 shrink-0 gap-1.5 sm:h-10 max-sm:w-11 max-sm:px-0" onClick={() => selectArea("")}>
            <ArrowLeft className="h-4 w-4" /><span className="max-sm:hidden">{t("Tutte le aree")}</span>
          </Button>
        )}
        {!ricercaInutile && (
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label={t("Cerca un intervento")} placeholder={area ? t("Cerca in questa area…") : t("Cerca un intervento")} value={query} onChange={event => cerca(event.target.value)} className="h-11 pl-9 text-base sm:h-10 sm:text-sm" />
          </div>
        )}
    </div>
    <div ref={scroll} className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:pb-5" data-testid="quote-chooser-scroll">
      {!area && !searching && permissions.canEditPreventivi && <Link onClick={onSelect} to={ai ? hrefComputoAi : hrefComputo}
        className="mb-3 flex items-center gap-3 rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2.5 transition-colors hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-orange-600 shadow-sm"><FileText aria-hidden="true" className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t("Preventivo / computo metrico")}</span><span className="block text-xs text-muted-foreground max-sm:hidden">{ai ? t("Descrivi il lavoro in chat. Le voci si costruiscono nel preventivo e restano modificabili nell’editor.") : t("Inserisci le lavorazioni con quantità e prezzi.")}</span></span>
        <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
      </Link>}

      {ai && area && <p role="note" className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{area.sourceModule === 'fotovoltaico'
        ? t("Scegli il modello e compila i dati del progetto. Nella fase Configurazione apri Silvio AI: dopo la conferma ritrovi componenti, manodopera e servizi nel configuratore modificabile.")
        : area.sourceModule === 'serramenti'
          ? t("Scegli il modello e apri Silvio AI nel preventivatore Serramenti. Immagini, varianti e schede restano quelle del modello e dei prodotti selezionati; le proposte entrano solo dopo la conferma.")
          : t("Scegli il modello e compila il wizard. Nel passo Computo apri Silvio AI: chat e PDF usano quel modello. Le modifiche entrano nel computo solo dopo la conferma.")}</p>}
      {waiting ? <p role="status" className="py-8 text-center text-sm text-muted-foreground">{t("Verifico le aree abilitate…")}</p>
        : isError ? <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">{t("Non è stato possibile verificare i moduli aziendali. Chiudi e riprova: nessun accesso viene dato per confermato.")}</p>
        : !area && !searching ? <>
          {ultime.length > 0 && <div className="mb-3 flex items-center gap-2 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 sm:flex-wrap">
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><History aria-hidden="true" className="h-3.5 w-3.5" />{t("Usati di recente")}</span>
            {ultime.map(({ item, intervention, href }) => <Link key={`${item.id}/${intervention?.id ?? ""}`} to={href} onClick={() => scelto(item.id, intervention?.id)} title={item.title}
              className="tap-compact inline-flex h-9 max-w-64 shrink-0 items-center rounded-full border bg-card px-3 text-[13px] font-medium transition-colors hover:border-orange-400 hover:text-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-8"><span className="truncate">{intervention?.title ?? item.title}</span></Link>)}
          </div>}
          <div className="mb-2.5 flex items-center justify-between gap-x-4 gap-y-2 sm:flex-wrap">
            <h3 className="shrink-0 text-sm font-semibold max-sm:sr-only">{t("Preventivi per area")} <span className="ml-0.5 font-normal text-muted-foreground">{t("· {n} disponibili", { n: areeMostrate.length })}</span></h3>
            {gruppi.length > 1 && <div role="group" aria-label={t("Filtra per categoria")} className="flex min-w-0 gap-1 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4">
              {[{ id: "", label: "Tutte" }, ...gruppi].map(voce => <button type="button" key={voce.id} aria-pressed={gruppo === voce.id} onClick={() => setGruppo(voce.id)}
                className={cn("tap-compact h-9 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-7 sm:px-2.5 sm:text-xs",
                  gruppo === voce.id ? "bg-orange-100 text-orange-800" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>{t(voce.label)}</button>)}
            </div>}
          </div>
          {areas.length === 0 && <p className="py-4 text-sm text-muted-foreground">{t("Nessun modulo specifico abilitato per il tuo ruolo e la tua azienda.")} {permissions.canEditSettingsPricing && <Link className="font-semibold text-primary underline" onClick={onSelect} to="/azienda/impostazioni/template-preventivi?tab=moduli-vendita">{t("Gestisci settori attivi")}</Link>}</p>}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">{areeMostrate.map(item => <button type="button" key={item.id} onClick={() => scegliArea(item)}
            className="tap-compact group flex h-16 min-w-0 items-center overflow-hidden rounded-xl border bg-card text-left transition-colors hover:border-orange-400 hover:bg-orange-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary max-sm:h-14" aria-label={t("Scegli area {title}", { title: String(item.title ?? "") })}>
            <span className="block h-full w-16 shrink-0 bg-muted max-sm:w-11"><AreaImage area={item} /></span>
            <span lang="it" className="min-w-0 flex-1 hyphens-auto break-words px-2.5 text-[13px] font-semibold leading-tight group-hover:text-orange-700 max-sm:px-2 max-sm:text-xs">{item.title}</span>
          </button>)}</div>
        </> : <>
          {area && !searching && view && !(ai && area.sourceModule === 'bagni') && <Link onClick={() => scelto(area.id)} to={quoteCreationHref(`${view.modulo.href}/nuovo`, params)} className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2.5 text-sm transition-colors hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <span><span className="block font-semibold">{t("Preventivo {title} generale", { title: String(area.title ?? "") })}</span><span className="block text-xs text-muted-foreground max-sm:hidden">{t("Per lavori misti, senza un modello d’intervento specifico.")}</span></span><ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>}
          {areeSenzaModello.map(item => { const href = generaleHref(item); return href && <Link key={item.id} onClick={() => scelto(item.id)} to={href} className="mb-2 flex items-center justify-between gap-3 rounded-xl border bg-muted/20 px-3 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {t("Preventivo")} {item.title} {t("generale")}<ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </Link>; })}
          <p role="status" className="mb-2 text-xs text-muted-foreground">{mostrati.length} {t("interventi")} {area ? t("in questa area") : t("trovati")}</p>
          {mostrati.length === 0 && areeSenzaModello.length === 0 && (searching || !isMobile) && <div className="py-6 text-center"><p className="text-sm">{t("Nessun intervento trovato.")}</p><Button variant="ghost" className="mt-2" onClick={() => cerca("")}>{t("Cancella ricerca")}</Button></div>}
          <div className="grid gap-2 sm:grid-cols-2">{mostrati.map(({ area: item, intervention }) => {
            const workflow = quoteAiWorkflow(item, intervention);
            const href = hrefIntervento(item, intervention);
            const support = item.sourceModule === "tetti" ? tetSupport
              : eModuloConModelloPreventivo(item.sourceModule)
                ? { supported: modelliSupport.supportato(item.sourceModule), isLoading: modelliSupport.isLoading, isError: modelliSupport.isError }
                : srSupport;
            const ready = href && support.supported && !support.isLoading && !support.isError;
            const spec = specializzazione(intervention.id);
            const misura = spec && ({mq:"m²",mc:"m³",ml:"m",cad:"cad.",kg:"kg",h:"ore",corpo:"a corpo"} as const)[spec.unit];
            const sopra = [!area && item.title, misura].filter(Boolean).join(" · ");
            // Il pronto non si annuncia: si scrive solo quando qualcosa manca.
            const avviso = !href ? t("Collegamento in preparazione") : !ready ? t("Salvataggio da attivare")
              : ai && workflow.kind === "manual-only" ? t("Editor manuale · AI da collegare") : "";
            const content = <>
              <span className="relative block w-24 shrink-0 self-stretch bg-muted max-sm:w-16"><span className="absolute inset-0"><InterventionImage area={item} modelId={intervention.id} /></span></span>
              <span className="block min-w-0 flex-1 px-3 py-2">
                {sopra && <span className="block truncate text-[11px] text-muted-foreground">{sopra}</span>}
                <span className="block break-words font-semibold leading-snug">{intervention.title}</span>
                <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground max-sm:hidden">{intervention.summary}</span>
                {avviso && <span className="mt-1 block text-xs text-amber-800">{avviso}</span>}
              </span>
              {href && <ArrowRight className="mr-3 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-orange-600" aria-hidden="true" />}
            </>;
            const scheda = "group flex min-h-[4.75rem] items-center overflow-hidden rounded-xl border bg-card text-sm max-sm:min-h-16";
            return href ? <Link key={`${item.id}/${intervention.id}`} onClick={() => scelto(item.id, intervention.id)} to={href} aria-label={t("Apri preventivatore {title}", { title: String(intervention.title ?? "") })} className={`${scheda} transition-colors hover:border-orange-400 hover:bg-orange-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>{content}</Link>
              : <div key={`${item.id}/${intervention.id}`} aria-label={t("Intervento non disponibile: {title}", { title: String(intervention.title ?? "") })} className={`${scheda} bg-muted/20`}>{content}</div>;
          })}</div>
          {results.some(result => !pilotHref(result.area, result.intervention, params)) && <p className="mt-4 text-xs text-muted-foreground max-sm:hidden">{t("I percorsi in preparazione non aprono un preventivatore diverso al posto del modello scelto.")}</p>}
        </>}
    </div>
    {ai && <footer className="shrink-0 border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground sm:px-6 max-sm:hidden">{t("Il modello si sceglie qui, le lavorazioni si compongono nel suo wizard. Chat AI e anteprima restano una bozza separata fino alla conferma. Il normale salvataggio del wizard non cambia; nessun invio automatico ai clienti.")}</footer>}
  </DialogContent>;
}
