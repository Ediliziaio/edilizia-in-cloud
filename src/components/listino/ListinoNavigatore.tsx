import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Il listino come si naviga: area → tipologia → linea → prodotti.
 *
 * In alto il cappello delle aree (Serramenti, Fotovoltaico…), che dice anche a
 * quale preventivatore arrivano i prodotti. A sinistra le tipologie dell'area,
 * con in fondo quelle standard che mancano. Al centro le linee della tipologia
 * scelta e i prodotti della linea, ciascuno col prezzo di quella linea.
 *
 * Componente di sola presentazione: dati e azioni arrivano da fuori, così la
 * stessa pagina gira con i dati veri (FamilyCatalog) e con quelli d'esempio
 * (/dev/listino).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  Bath,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  FileText,
  FolderSymlink,
  ImagePlus,
  Layers3,
  Link2,
  Link2Off,
  MoreVertical,
  Package,
  PackageOpen,
  Palette,
  Percent,
  Plus,
  Power,
  PowerOff,
  Sun,
  Trash2,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { FamilyWithAxes } from "@/types/articleFamily";
import type { TipologiaStandard } from "@/lib/listino/areeStandard";
import { formattaMaggiorazione } from "@/lib/listino/maggiorazione";
import { SOGLIA_MARGINE_LISTINO, statoMargine } from "@/lib/listino/filtriListino";
import { MiniaturaDisegnoFamiglia } from "@/components/serramenti/AnteprimaDisegnoFamiglia";
import { haDisegno } from "@/lib/serramenti/disegnoDaFamiglia";
import { datiTecniciScheda, schedaVuota, type SchedaLinea } from "@/lib/listino/schedeLinea";
import { eLineaBaseDeiModelli, haLineeDaAsse, prodottiSenzaLinee, riepilogoVarianti } from "@/lib/listino/organizzaListino";
import {
  economiaRiga,
  lineaDiRiferimento,
  risolviSelezione,
  type AreaListino,
  type EconomiaRiga,
  type LineaListino,
  type RigaListino,
  type SelezioneListino,
  type TipologiaListino,
} from "@/lib/listino/lineeListino";
import type { VistaListino } from "./ListinoBarra";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const EURO = { format: (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR" }).format(n) };

const ICONE_AREA: Record<string, LucideIcon> = {
  serramenti: AppWindow,
  fotovoltaico: Sun,
  bagni: Bath,
  generale: Package,
};

type CampoProdotto = "descrizione" | "foto" | "schede";
export interface AzioniProdotto {
  globale?: boolean;
  cambiaAmbito?: (tutti: boolean) => void;
  filtroDati?: string | null;
  cambiaFiltroDati?: (valore: string) => void;
  schede?: { data?: Record<string, number>; isError: boolean; refetch: () => unknown };
  onCompleta?: (f: FamilyWithAxes, campo: CampoProdotto) => void;
  onApri: (famiglia: FamilyWithAxes) => void;
  onDuplica?: (famiglia: FamilyWithAxes) => void;
  onSposta?: (famiglia: FamilyWithAxes) => void;
  onElimina?: (famiglia: FamilyWithAxes) => void;
  onAttivo?: (famiglia: FamilyWithAxes) => void;
  onPreventivo?: (famiglia: FamilyWithAxes) => void;
}

export interface ListinoNavigatoreProps {
  aree: AreaListino[];
  selezione: SelezioneListino;
  onSelezione: (selezione: SelezioneListino) => void;
  vista: VistaListino;
  /** Ricerca o filtri attivi: si vedono i risultati raggruppati invece della navigazione. */
  cercando: boolean;
  isAdmin: boolean;
  azioni: AzioniProdotto;
  inAttesa?: Set<string>;
  onAzzera?: () => void;
  onCreaTipologia?: (area: AreaListino, standard: TipologiaStandard) => void;
  onCreaTutteStandard?: (area: AreaListino) => void;
  /** «+ Area»: un'area standard che l'azienda non ha ancora. */
  onNuovaArea?: () => void;
  /** «+ Tipologia» in un'area: standard, su misura o copia di una che c'è. */
  onNuovaTipologia?: (area: AreaListino) => void;
  onCopiaTipologia?: (area: AreaListino, tipologia: TipologiaListino) => void;
  /** Toglie la tipologia dai preventivi o ce la rimette (attivo della macrocategoria). */
  onAttivaTipologia?: (area: AreaListino, tipologia: TipologiaListino) => void;
  /** Dà le linee della tipologia ai prodotti che non le hanno. */
  onAllineaLinee?: (area: AreaListino, tipologia: TipologiaListino) => void;
  onNuovaLinea?: (area: AreaListino, tipologia: TipologiaListino) => void;
  onNuovoProdotto?: (area: AreaListino | null, tipologia: TipologiaListino | null, linea: LineaListino | null) => void;
  onPrezziLinee?: (tipologia: TipologiaListino) => void;
  /** Colori e varianti uguali in tutti i prodotti della tipologia. */
  onVariantiTipologia?: (tipologia: TipologiaListino) => void;
  onCollega?: (area: AreaListino, tipologia: TipologiaListino) => void;
  /** Mette fra gli accessori della finestra una tipologia che lo standard vuole accessorio (tapparelle, zanzariere). */
  onAccessorio?: (area: AreaListino, tipologia: TipologiaListino) => void;
  /** La scheda di una linea (foto, descrizione, dati tecnici), se c'è. */
  schedaDi?: (tipologia: TipologiaListino, linea: LineaListino) => SchedaLinea | null;
  onSchedaLinea?: (area: AreaListino, tipologia: TipologiaListino, linea: LineaListino) => void;
}

export function ListinoNavigatore(props: ListinoNavigatoreProps) {
  const tr = useT();
  const { aree, selezione, onSelezione, cercando, isAdmin } = props;
  const { area, tipologia, linea } = useMemo(() => risolviSelezione(aree, selezione), [aree, selezione]);

  const elenco = useMemo(() => {
    if (!props.azioni.globale) return null;
    const unici = new Map<string, RigaListino>();
    const percorsi = new Map<string, string[]>();
    for (const area of aree) for (const tipo of area.tipologie) for (const linea of tipo.linee) {
      for (const riga of linea.righe) {
        const id = riga.famiglia.id;
        if (!unici.has(id)) unici.set(id, riga);
        const nomi = percorsi.get(id) ?? [];
        nomi.push([area.nome, tipo.nome, linea.nome].filter(Boolean).join(" / "));
        percorsi.set(id, nomi);
      }
    }
    return { righe: [...unici.values()], percorsi };
  }, [aree, props.azioni.globale]);
  const ambito = props.azioni.cambiaAmbito && (
    <button type="button" className="shrink-0 rounded-md border bg-background px-3 py-2 text-xs font-medium hover:bg-muted"
      onClick={() => props.azioni.cambiaAmbito?.(!elenco)}>
      {elenco ? "Torna alle aree" : "Tutti i prodotti"}
    </button>
  );
  if (elenco) return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2 text-sm"><strong>Tutte le aree · {elenco.righe.length} prodotti distinti</strong>{ambito}</div>
    <TabellaProdotti {...elenco} isAdmin={isAdmin} azioni={props.azioni} inAttesa={props.inAttesa} />
  </div>;

  if (aree.length === 0) {
    return cercando ? (
      <StatoVuoto
        titolo={tr("Nessun prodotto trovato")}
        testo={tr("Nessun prodotto del listino corrisponde a ricerca e filtri.")}
        azione={props.onAzzera ? { etichetta: tr("Azzera ricerca e filtri"), onClick: props.onAzzera } : undefined}
      />
    ) : (
      <StatoVuoto
        titolo={tr("Il listino è vuoto")}
        testo={tr("Parti da un'area con le sue tipologie standard, oppure crea il primo prodotto: tipologia e area decidono in quale preventivatore comparirà.")}
        azione={
          isAdmin && props.onNuovaArea
            ? { etichetta: tr("Aggiungi un'area"), onClick: props.onNuovaArea }
            : isAdmin && props.onNuovoProdotto
              ? { etichetta: tr("Nuovo prodotto"), onClick: () => props.onNuovoProdotto?.(null, null, null) }
              : undefined
        }
      />
    );
  }

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border bg-card">
      <CappelloAree
        ambito={ambito}
        aree={aree}
        attiva={area}
        cercando={cercando}
        onScegli={(chiave) => onSelezione({ area: chiave })}
        onNuovaArea={isAdmin ? props.onNuovaArea : undefined}
      />

      {area && cercando ? (
        <div className="space-y-6 p-3 sm:p-4">
          {area.tipologie.map((t) => (
            <RisultatiTipologia key={t.chiave} tipologia={t} {...props} largo />
          ))}
        </div>
      ) : area ? (
        <div className="flex flex-col lg:flex-row">
          <ColonnaTipologie
            area={area}
            attiva={tipologia}
            isAdmin={isAdmin}
            onScegli={(chiave) => onSelezione({ area: area.chiave, tipologia: chiave })}
            onCreaTipologia={props.onCreaTipologia}
            onCreaTutteStandard={props.onCreaTutteStandard}
            onNuovaTipologia={props.onNuovaTipologia}
          />
          <div className="min-w-0 flex-1 p-3 sm:p-4">
            {tipologia ? (
              <ContenutoTipologia area={area} tipologia={tipologia} linea={linea} {...props} />
            ) : (
              <StatoVuoto titolo={tr("Nessuna tipologia")} testo={tr("Aggiungi una tipologia con «+ Tipologia», sotto l'elenco delle tipologie.")} />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CappelloAree({
  ambito,
  aree,
  attiva,
  cercando,
  onScegli,
  onNuovaArea,
}: {
  ambito?: React.ReactNode;
  aree: AreaListino[];
  attiva: AreaListino | null;
  cercando: boolean;
  onScegli: (chiave: string) => void;
  onNuovaArea?: () => void;
}) {
  const tr = useT();
  const barra = useRef<HTMLDivElement>(null);
  const [scorrimento, setScorrimento] = useState({ prima: false, dopo: false });
  const chiaviAree = aree.map((a) => a.chiave).join("|");

  useEffect(() => {
    const el = barra.current;
    if (!el) return;
    const aggiorna = () => setScorrimento({
      prima: el.scrollLeft > 1,
      dopo: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
    });
    aggiorna();
    el.addEventListener("scroll", aggiorna, { passive: true });
    const observer = new ResizeObserver(aggiorna);
    observer.observe(el);
    Array.from(el.children).forEach((child) => observer.observe(child));
    return () => { el.removeEventListener("scroll", aggiorna); observer.disconnect(); };
  }, [chiaviAree]);

  useEffect(() => {
    const el = barra.current;
    const selezionata = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !selezionata) return;
    const contenitore = el.getBoundingClientRect();
    const scheda = selezionata.getBoundingClientRect();
    if (scheda.left < contenitore.left) el.scrollLeft += scheda.left - contenitore.left - 8;
    else if (scheda.right > contenitore.right) el.scrollLeft += scheda.right - contenitore.right + 8;
    setScorrimento({ prima: el.scrollLeft > 1, dopo: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, [attiva?.chiave, chiaviAree]);

  const scorri = (direzione: number) => {
    const el = barra.current;
    if (el) el.scrollBy({ left: direzione * Math.max(180, el.clientWidth * 0.75), behavior: "smooth" });
  };
  const preventivatore = attiva?.standard?.preventivatore;
  // Le tipologie dell'area che non arrivano al suo preventivatore: prima la
  // riga diceva «Collegata» anche quando qualcuna non lo era.
  const nonCollegate = attiva
    ? attiva.tipologie.filter((t) => t.fonte === "macrocategoria" && t.collegamento === "nessuno").length
    : 0;
  return (
    <div className="border-b bg-muted/30">
      <div className="flex min-w-0 items-center gap-2 px-2 py-1">
        <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:hidden">
          {tr("Scegli area")}
          <UniformSelect
            aria-label={tr("Scegli area del listino")}
            value={attiva?.chiave ?? ""}
            onChange={(event) => onScegli(event.target.value)}
            className="h-10 min-w-0 max-w-full flex-1 rounded-md border bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-xs"
          >
            {!attiva && <option value="" disabled>{tr("Seleziona un'area")}</option>}
            {aree.map((a) => <option key={a.chiave} value={a.chiave}>{a.nome} ({a.articoli})</option>)}
          </UniformSelect>
        </label>
      <div className="hidden min-w-0 items-center gap-1 px-1 sm:flex">
      <Button type="button" variant="ghost" size="icon" className="h-11 w-9 shrink-0" aria-label={tr("Scorri aree a sinistra")} disabled={!scorrimento.prima} onClick={() => scorri(-1)}>
        <ChevronLeft className="h-5 w-5" aria-hidden="true" />
      </Button>
      <div ref={barra} role="tablist" aria-label={tr("Aree del listino")} className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain px-2 pb-1">
        {aree.map((a) => {
          const Icona = ICONE_AREA[a.chiave] ?? Layers3;
          const selezionata = a.chiave === attiva?.chiave;
          return (
            <button
              key={a.chiave}
              type="button"
              role="tab"
              aria-selected={selezionata}
              tabIndex={selezionata ? 0 : -1}
              onClick={() => onScegli(a.chiave)}
              onKeyDown={(event) => {
                const index = aree.findIndex((voce) => voce.chiave === a.chiave);
                const destinazione = event.key === "ArrowRight" ? (index + 1) % aree.length
                  : event.key === "ArrowLeft" ? (index - 1 + aree.length) % aree.length
                  : event.key === "Home" ? 0 : event.key === "End" ? aree.length - 1 : -1;
                if (destinazione < 0) return;
                event.preventDefault();
                onScegli(aree[destinazione].chiave);
                (barra.current?.children[destinazione] as HTMLElement | undefined)?.focus({ preventScroll: true });
              }}
              className={cn(
                "flex shrink-0 items-center gap-2.5 rounded-xl border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selezionata
                  ? "border-orange-100 bg-orange-50 text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-lg",
                  selezionata ? "segno-marchio border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-background ring-1 ring-border",
                )}
              >
                <Icona className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="leading-tight">
                <span className="sr-only">{tr("Area")} </span>
                <span className="block text-sm font-semibold">{a.nome}</span>
              </span>
              <span className="rounded-full bg-background px-2 py-0.5 text-xs tabular-nums ring-1 ring-border">
                {a.articoli}
              </span>
            </button>
          );
        })}
      </div>
      <Button type="button" variant="ghost" size="icon" className="h-11 w-9 shrink-0" aria-label={tr("Scorri aree a destra")} disabled={!scorrimento.dopo} onClick={() => scorri(1)}>
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </Button>
      </div>
        {ambito}
        {onNuovaArea && !cercando && (
          <Button variant="outline" size="sm" className="h-10 shrink-0 gap-1 border-dashed" onClick={onNuovaArea}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {tr("Area")}
          </Button>
        )}
      </div>
      {attiva && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t bg-background/60 px-4 py-1.5 text-xs text-muted-foreground">
          <span>
            {cercando ? `${tr("Risultati:")} ` : ""}
            {attiva.tipologie.length} {attiva.tipologie.length === 1 ? tr("tipologia") : tr("tipologie")} · {attiva.articoli}{" "}
            {attiva.articoli === 1 ? tr("prodotto") : tr("prodotti")}
          </span>
          {preventivatore ? (
            nonCollegate > 0 ? (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                {nonCollegate === 1
                  ? tr("1 tipologia non arriva al {preventivatore}", { preventivatore: preventivatore.toLowerCase() })
                  : tr("{n} tipologie non arrivano al {preventivatore}", { n: nonCollegate, preventivatore: preventivatore.toLowerCase() })}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {tr("Collegata al {preventivatore}", { preventivatore: preventivatore.toLowerCase() })}
              </span>
            )
          ) : null}
        </p>
      )}
    </div>
  );
}

function ColonnaTipologie({
  area,
  attiva,
  isAdmin,
  onScegli,
  onCreaTipologia,
  onCreaTutteStandard,
  onNuovaTipologia,
}: {
  area: AreaListino;
  attiva: TipologiaListino | null;
  isAdmin: boolean;
  onScegli: (chiave: string) => void;
  onCreaTipologia?: (area: AreaListino, standard: TipologiaStandard) => void;
  onCreaTutteStandard?: (area: AreaListino) => void;
  onNuovaTipologia?: (area: AreaListino) => void;
}) {
  const tr = useT();
  const puoiCreare = isAdmin && !!onCreaTipologia && area.mancanti.length > 0;
  return (
    <nav
      aria-label={tr("Tipologie dell'area {nome}", { nome: area.nome })}
      className="border-b p-2 lg:w-60 lg:shrink-0 lg:border-b-0 lg:border-r"
    >
      <p className="hidden px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:block">
        {tr("Tipologie")}
      </p>
      <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        {area.tipologie.map((t) => {
          const selezionata = t.chiave === attiva?.chiave;
          return (
            <li key={t.chiave} className="shrink-0">
              <button
                type="button"
                onClick={() => onScegli(t.chiave)}
                aria-current={selezionata ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selezionata ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted",
                  t.articoli === 0 && !selezionata && "text-muted-foreground",
                )}
              >
                <span className="truncate">{t.nome}</span>
                {t.collegamento === "nessuno" && (
                  <Link2Off className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-label={tr("Non compare nei preventivi")} />
                )}
                {!t.attiva && (
                  <PowerOff className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={tr("Tolta dai preventivi")} />
                )}
                <span className="ml-auto pl-2 text-xs tabular-nums text-muted-foreground">{t.articoli}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {isAdmin && onNuovaTipologia && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 h-8 w-full justify-start gap-1.5 px-2.5 text-primary"
          onClick={() => onNuovaTipologia(area)}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {tr("Tipologia")}
        </Button>
      )}
      {puoiCreare && (
        <div className="mt-2 hidden border-t pt-2 lg:block">
          <p className="px-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {tr("Standard da aggiungere")}
          </p>
          <ul>
            {area.mancanti.map((s) => (
              <li key={s.nome}>
                <button
                  type="button"
                  onClick={() => onCreaTipologia?.(area, s)}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{s.nome}</span>
                </button>
              </li>
            ))}
          </ul>
          {area.mancanti.length > 1 && onCreaTutteStandard && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 h-8 w-full justify-start px-2.5 text-xs text-primary"
              onClick={() => onCreaTutteStandard(area)}
            >
              {tr("Aggiungile tutte ({n})", { n: area.mancanti.length })}
            </Button>
          )}
        </div>
      )}
    </nav>
  );
}

function ContenutoTipologia({
  area,
  tipologia,
  linea,
  onSelezione,
  isAdmin,
  vista,
  azioni,
  inAttesa,
  onNuovaLinea,
  onNuovoProdotto,
  onPrezziLinee,
  onVariantiTipologia,
  onCollega,
  onAccessorio,
  onCopiaTipologia,
  onAttivaTipologia,
  onAllineaLinee,
  schedaDi,
  onSchedaLinea,
}: ListinoNavigatoreProps & { area: AreaListino; tipologia: TipologiaListino; linea: LineaListino | null }) {
  const tr = useT();
  // Una linea sola che non è una linea (i prodotti senza linea) non merita una linguetta.
  const linguette = tipologia.linee.length === 1 && tipologia.linee[0].fonte === "altri" ? [] : tipologia.linee;
  const puoiAggiungereLinea = isAdmin && !!onNuovaLinea && tipologia.fonte === "macrocategoria";
  const riferimento = lineaDiRiferimento(tipologia);
  const lineaContenitore = linea?.fonte === "categoria" ? linea : null;
  const senzaLinee = prodottiSenzaLinee(tipologia);
  // Colori e varianti si possono anche aggiungere (maniglia, soglia). Nel fotovoltaico no: lì si
  // aggiungono prodotto per prodotto, e il menu serve solo se le varianti ci sono già.
  const conVarianti =
    !!onVariantiTipologia &&
    (area.chiave === "fotovoltaico" ? riepilogoVarianti(tipologia).assi.length > 0 : tipologia.articoli > 0);
  // La scheda della linea la leggono il preventivatore e il PDF dei serramenti.
  const lineaConScheda =
    area.chiave === "serramenti" && linea && linea.fonte !== "altri" && (schedaDi || onSchedaLinea) ? linea : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-lg font-semibold leading-tight">{tipologia.nome}</h3>
        <span className="text-sm tabular-nums text-muted-foreground">
          {tipologia.articoli} {tipologia.articoli === 1 ? tr("prodotto") : tr("prodotti")}
        </span>
        <Collegamento
          area={area}
          tipologia={tipologia}
          isAdmin={isAdmin}
          onCollega={onCollega}
          onAccessorio={onAccessorio}
        />
        {!tipologia.attiva && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            <PowerOff className="h-3 w-3" aria-hidden="true" />
            {tr("Tolta dai preventivi")}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {isAdmin && onNuovoProdotto && tipologia.fonte !== "senza" && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => onNuovoProdotto(area, tipologia, lineaContenitore)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {tr("Prodotto in")} {lineaContenitore?.nome ?? tipologia.nome}
            </Button>
          )}
          {isAdmin && tipologia.fonte === "macrocategoria" && (
            <MenuTipologia
              tipologia={tipologia}
              senzaLinee={senzaLinee}
              onVarianti={onVariantiTipologia && conVarianti ? () => onVariantiTipologia(tipologia) : undefined}
              onPrezzi={onPrezziLinee && haLineeDaAsse(tipologia) ? () => onPrezziLinee(tipologia) : undefined}
              onAllinea={onAllineaLinee && senzaLinee > 0 ? () => onAllineaLinee(area, tipologia) : undefined}
              onCopia={
                onCopiaTipologia && area.chiave !== "fotovoltaico" ? () => onCopiaTipologia(area, tipologia) : undefined
              }
              onAttiva={onAttivaTipologia ? () => onAttivaTipologia(area, tipologia) : undefined}
            />
          )}
        </div>
      </div>

      {(linguette.length > 0 || puoiAggiungereLinea) && (
        <div role="tablist" aria-label={tr("Linee di {nome}", { nome: tipologia.nome })} className="flex flex-wrap items-center gap-1.5">
          {linguette.map((l) => {
            const selezionata = l.chiave === linea?.chiave;
            const scostamento = l.fonte === "asse" && !l.base ? formattaMaggiorazione("percentuale", l.scostamentoPct) : "";
            return (
              <button
                key={l.chiave}
                type="button"
                role="tab"
                aria-selected={selezionata}
                onClick={() => onSelezione({ area: area.chiave, tipologia: tipologia.chiave, linea: l.chiave })}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selezionata
                    ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                    : "bg-background hover:border-primary/50 hover:bg-muted",
                  l.fonte === "altri" && !selezionata && "border-dashed",
                )}
              >
                <span className="max-w-[16rem] truncate">{l.nome}</span>
                {scostamento && (
                  <span
                    className={cn(
                      "rounded px-1 text-[11px] font-semibold tabular-nums",
                      selezionata ? "bg-orange-100 dark:bg-orange-500/25" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {scostamento}
                  </span>
                )}
                <span className={cn("text-xs tabular-nums", selezionata ? "opacity-80" : "text-muted-foreground")}>
                  {l.righe.length}
                </span>
              </button>
            );
          })}
          {puoiAggiungereLinea && (
            <button
              type="button"
              onClick={() => onNuovaLinea?.(area, tipologia)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed px-3 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {tr("Linea")}
            </button>
          )}
        </div>
      )}

      {linea?.fonte === "asse" && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>
            {riferimento && !linea.base && linea.scostamentoPct != null
              ? tr("Stessi modelli in ogni linea: prezzi di {riferimento} {scostamento}.", { riferimento: riferimento.nome, scostamento: formattaMaggiorazione("percentuale", linea.scostamentoPct) })
              : linea.base && riferimento
                ? tr("Stessi modelli in ogni linea: questa è la linea di riferimento dei prezzi.")
                : `${tr("Stessi modelli in ogni linea")}.`}
          </span>
          {isAdmin && onPrezziLinee && (
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => onPrezziLinee(tipologia)}>
              {tr("Cambia i prezzi delle linee")}
            </button>
          )}
        </p>
      )}

      {senzaLinee > 0 && linea && (linea.fonte === "altri" || eLineaBaseDeiModelli(linea.nome)) && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            {senzaLinee === 1
              ? tr("Un prodotto non ha le linee di {tipologia}: nel preventivo non si sceglie la linea e resta il prezzo base.", { tipologia: tipologia.nome })
              : tr("{n} prodotti non hanno le linee di {tipologia}: nel preventivo non si sceglie la linea e resta il prezzo base.", { n: senzaLinee, tipologia: tipologia.nome })}
          </span>
          {isAdmin && onAllineaLinee && (
            <button
              type="button"
              className="font-medium underline-offset-2 hover:underline"
              onClick={() => onAllineaLinee(area, tipologia)}
            >
              {tr("Dagli le linee")}
            </button>
          )}
        </p>
      )}

      {lineaConScheda && (
        <RigaSchedaLinea
          linea={lineaConScheda}
          scheda={schedaDi?.(tipologia, lineaConScheda) ?? null}
          isAdmin={isAdmin}
          onApri={onSchedaLinea ? () => onSchedaLinea(area, tipologia, lineaConScheda) : undefined}
        />
      )}

      {linea && linea.righe.length > 0 ? (
        <Prodotti righe={linea.righe} vista={vista} isAdmin={isAdmin} azioni={azioni} inAttesa={inAttesa} />
      ) : (
        <StatoVuoto
          compatto
          titolo={tipologia.articoli === 0 ? tr("Nessun prodotto in {nome}", { nome: tipologia.nome }) : tr("Nessun prodotto in questa linea")}
          testo={
            tipologia.articoli === 0
              ? tr("Crea il primo prodotto di questa tipologia, oppure spostaci quelli che hai già.")
              : tr("Crea un prodotto in questa linea, oppure spostaci quelli che hai già.")
          }
          azione={
            isAdmin && onNuovoProdotto
              ? {
                  etichetta: tr("Nuovo prodotto"),
                  onClick: () => onNuovoProdotto(area, tipologia, lineaContenitore),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** La scheda della linea sotto le linguette: una riga sola, così i prodotti restano in vista. */
function RigaSchedaLinea({
  linea,
  scheda,
  isAdmin,
  onApri,
}: {
  linea: LineaListino;
  scheda: SchedaLinea | null;
  isAdmin: boolean;
  onApri?: () => void;
}) {
  const tr = useT();
  const puoiModificare = isAdmin && !!onApri;
  if (!scheda || schedaVuota(scheda)) {
    if (!puoiModificare) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed px-3 py-2">
        <ImagePlus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{tr("Scheda di {nome}", { nome: linea.nome })}</span>{tr(": foto, descrizione e dati tecnici, scritti una volta per tutti i prodotti della linea. Compare nel preventivatore e nel PDF.")}
        </p>
        <Button variant="outline" size="sm" className="h-8" onClick={onApri}>
          {tr("Compila la scheda")}
        </Button>
      </div>
    );
  }
  const dati = datiTecniciScheda(scheda);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/20 p-2 sm:flex-nowrap">
      <div className="relative h-14 w-[4.5rem] shrink-0 overflow-hidden rounded-md border bg-white">
        {scheda.immagine_url ? (
          <img
            src={scheda.immagine_url}
            alt={tr("Profilo {nome}", { nome: linea.nome })}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-contain p-1"
          />
        ) : (
          <ImagePlus
            className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-slate-300"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="min-w-0 flex-1 basis-48">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
          <span className="font-medium">{tr("Scheda di {nome}", { nome: linea.nome })}</span>
          {dati.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">{dati.map((d) => d.breve).join(" · ")}</span>
          )}
        </p>
        {scheda.descrizione && (
          <details className="mt-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-primary">{tr("Descrizione e verifiche della linea")}</summary>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{scheda.descrizione}</p>
          </details>
        )}
      </div>
      {scheda.scheda_tecnica_url && (
        <a
          href={scheda.scheda_tecnica_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          {tr("Scheda del produttore")}
        </a>
      )}
      {puoiModificare && (
        <Button variant="ghost" size="sm" className="h-8 shrink-0" onClick={onApri}>
          {tr("Modifica")}
        </Button>
      )}
    </div>
  );
}

function RisultatiTipologia({
  tipologia,
  vista,
  isAdmin,
  azioni,
  inAttesa,
  largo,
}: ListinoNavigatoreProps & { tipologia: TipologiaListino; largo?: boolean }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-baseline gap-2 text-base font-semibold">
        {tipologia.nome}
        <span className="text-xs font-normal tabular-nums text-muted-foreground">{tipologia.articoli}</span>
      </h3>
      {tipologia.linee.map((l) => (
        <div key={l.chiave} className="space-y-2">
          {tipologia.linee.length > 1 && (
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{l.nome}</p>
          )}
          <Prodotti righe={l.righe} vista={vista} isAdmin={isAdmin} azioni={azioni} inAttesa={inAttesa} largo={largo} />
        </div>
      ))}
    </section>
  );
}

function Prodotti({
  righe,
  vista,
  isAdmin,
  azioni,
  inAttesa,
  largo = false,
}: {
  righe: RigaListino[];
  vista: VistaListino;
  isAdmin: boolean;
  azioni: AzioniProdotto;
  inAttesa?: Set<string>;
  /** Senza la colonna delle tipologie c'è posto per una colonna di schede in più. */
  largo?: boolean;
}) {
  if (vista === "table") {
    return <TabellaProdotti righe={righe} isAdmin={isAdmin} azioni={azioni} inAttesa={inAttesa} />;
  }
  return (
    <ul
      className={cn(
        "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4",
        largo ? "lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7" : "xl:grid-cols-5 2xl:grid-cols-6",
      )}
    >
      {righe.map((r) => (
        <li key={r.chiave}>
          <SchedaProdotto riga={r} isAdmin={isAdmin} azioni={azioni} />
        </li>
      ))}
    </ul>
  );
}

function SchedaProdotto({ riga, isAdmin, azioni }: { riga: RigaListino; isAdmin: boolean; azioni: AzioniProdotto }) {
  const f = riga.famiglia;
  const economia = economiaRiga(riga);
  return (
    <article
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-lg border bg-card transition-shadow focus-within:ring-2 focus-within:ring-ring hover:border-primary/50 hover:shadow-sm",
        !f.attivo && "border-dashed opacity-60",
      )}
    >
      <div className="relative aspect-[4/3] shrink-0 border-b bg-white">
        {haDisegno(f) ? (
          // L'articolo si disegna da solo (tipologia + apertura di serie): niente foto da caricare.
          <div className="absolute inset-0 p-2">
            <MiniaturaDisegnoFamiglia family={f} className="h-full w-full" />
          </div>
        ) : f.immagine_url ? (
          <img src={f.immagine_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-2" />
        ) : (
          <Package className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 text-slate-300" aria-hidden="true" />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        {/* Si apre anche per chi può solo consultare: l'editor, per lui, è in sola lettura. */}
        <button
          type="button"
          onClick={() => azioni.onApri(f)}
          className="text-left text-sm font-medium leading-snug after:absolute after:inset-0 focus-visible:outline-none"
          title={f.nome}
        >
          <span className="line-clamp-2">{f.nome}</span>
        </button>
        <Segnali famiglia={f} />
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          <Prezzo economia={economia} />
          <Margine economia={economia} />
        </div>
      </div>
      {/* Sempre visibile, anche da computer: prima compariva solo al passaggio del mouse, e «Attivo» e «Proposto nei
          preventivi» si cambiano da qui. */}
      {isAdmin && (
        <div className="absolute right-1.5 top-1.5 z-10">
          <MenuProdotto famiglia={f} azioni={azioni} className="bg-background/90 shadow-sm ring-1 ring-border" />
        </div>
      )}
    </article>
  );
}

function TabellaProdotti({
  percorsi,
  righe,
  isAdmin,
  azioni,
  inAttesa,
}: {
  righe: RigaListino[];
  percorsi?: Map<string, string[]>;
  isAdmin: boolean;
  azioni: AzioniProdotto;
  inAttesa?: Set<string>;
}) {
  const tr = useT();
  const [locale, setLocale] = useState("tutti");
  const scelta = azioni.cambiaFiltroDati ? azioni.filtroDati : locale;
  const setFiltro = azioni.cambiaFiltroDati ?? setLocale;
  const documenti = azioni.schede?.isError ? undefined : azioni.schede?.data;
  const [ordine, setOrdine] = useState<"base" | "prezzo" | "margine">("base");
  const [colonne, setColonne] = useState({ codice: false, descrizione: true, foto: true, schede: true, costo: true, margine: true });
  const codici = new Map<string, Set<string>>();
  for (const { famiglia } of righe) {
    const codice = famiglia.codice?.trim().toUpperCase();
    if (!codice) continue;
    if (!codici.has(codice)) codici.set(codice, new Set());
    codici.get(codice)!.add(famiglia.id);
  }
  const prodotti = righe.map(r => {
    const f = r.famiglia;
    const pdf = f.custom_field_values?.fv_descrizione_pdf;
    const descrizione = typeof pdf === "string" && pdf.trim() ? "Testo FV" : f.descrizione?.trim() ? "Standard" : null;
    const foto = f.immagine_url?.trim() ? "Presente" : haDisegno(f) ? "Disegno" : null;
    const n = documenti?.[f.id] ?? 0;
    const schede = documenti ? (n ? n + " PDF" : null) : undefined;
    const economia = economiaRiga(r);
    const singolo = !economia.griglia && (percorsi?.get(f.id)?.length ?? 0) <= 1;
    const prezzo = singolo ? economia.vendita || null : null;
    const margine = singolo ? economia.marginePct : null;
    const duplicato = (codici.get(f.codice?.trim().toUpperCase() ?? "")?.size ?? 0) > 1;
    return { r, economia, prezzo, margine, singolo, duplicato, descrizione, foto, schede, mancanti: !descrizione || !foto || schede === null };
  });
  const filtri = [
    ["tutti", "Tutti"], ["mancanti", "Da completare"], ["descrizione", "Senza descrizione"],
    ["foto", "Senza foto"], ["schede", "Senza scheda"],
    ["prezzo", "Senza prezzo"], ["costo", "Senza costo"], ["margine", `Margine < ${SOGLIA_MARGINE_LISTINO}%`], ["duplicato", "SKU ripetuto"],
  ] as const;
  const filtro = filtri.find(([key]) => key === scelta)?.[0] ?? "tutti";
  const passa = (p: typeof prodotti[number], k: typeof filtro) =>
    k === "duplicato" ? p.duplicato :
    k === "prezzo" ? p.singolo && p.prezzo === null :
    k === "costo" ? p.singolo && p.economia.acquisto === null :
    k === "margine" ? statoMargine(p.margine) === "low" :
    k === "tutti" || (k === "mancanti" ? p.mancanti : p[k] === null);
  const attivo = filtro === "schede" && !documenti ? "tutti" : filtro;
  const visibili = prodotti.filter(p => passa(p, attivo));
  if (ordine !== "base") {
    visibili.sort((a,b) => (a[ordine] ?? Infinity) - (b[ordine] ?? Infinity));
  }
  return (
    <div className="overflow-x-auto rounded-lg border">
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/20 p-2 text-xs">
        {filtri.map(([key, label]) => (
          <button type="button" key={key} aria-pressed={attivo === key}
            disabled={key === "schede" && !documenti}
            className="rounded-md px-2.5 py-1.5 hover:bg-muted aria-pressed:bg-orange-50 dark:aria-pressed:bg-orange-500/15 aria-pressed:text-orange-700 dark:aria-pressed:text-orange-300 disabled:opacity-50"
            onClick={() => setFiltro(key)}>
            {label} · {key === "schede" && !documenti ? "—" : prodotti.filter(p => passa(p, key)).length}
          </button>
        ))}
        <UniformSelect aria-label="Ordina prodotti" className="ml-auto h-8 rounded-md border bg-background px-2"
          value={ordine} onChange={e => setOrdine(e.target.value as typeof ordine)}>
          <option value="base">Ordine listino</option>
          <option value="margine">Margine crescente</option>
          <option value="prezzo">Prezzo crescente</option>
        </UniformSelect>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="h-8 rounded-md border bg-background px-3">Colonne</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {([["codice","SKU"],["descrizione","Descrizione"],["foto","Foto"],["schede","Schede PDF"],["costo","Costo"],["margine","Margine"]] as const).map(([key,label]) =>
              <DropdownMenuCheckboxItem key={key} checked={colonne[key]} onSelect={e => e.preventDefault()}
                onCheckedChange={v => setColonne(prev => ({ ...prev, [key]: v === true }))}>{label}</DropdownMenuCheckboxItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {azioni.schede?.isError && <button type="button" className="text-amber-800 underline" onClick={() => azioni.schede?.refetch()}>Schede non disponibili · Riprova</button>}
      </div>
      <Table wrapperClassName="max-h-[70vh]">
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>
            <TableHead className="min-w-52">{tr("Prodotto")}</TableHead>
            {(colonne.codice || attivo === "duplicato") && <TableHead>SKU</TableHead>}
            {colonne.descrizione && <TableHead className="text-center">Descrizione</TableHead>}
            {colonne.foto && <TableHead className="text-center">Foto</TableHead>}
            {colonne.schede && <TableHead className="whitespace-nowrap text-center" title="Schede del prodotto, escluse quelle delle singole varianti">Schede PDF</TableHead>}
            <TableHead className="text-right">{tr("Prezzo")}</TableHead>
            {colonne.costo && <TableHead className="text-right">{tr("Costo")}</TableHead>}
            {colonne.margine && <TableHead className="text-right">{tr("Margine")}</TableHead>}
            <TableHead className="hidden w-[72px] text-center sm:table-cell">{tr("Attivo")}</TableHead>
            <TableHead className="hidden w-[96px] text-center sm:table-cell">{tr("Preventivi")}</TableHead>
            {isAdmin && <TableHead className="w-[44px]" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {!visibili.length && <TableRow><TableCell colSpan={isAdmin ? 10 : 9} className="text-center">
            Nessun prodotto per questo filtro. <button type="button" className="underline" onClick={() => setFiltro("tutti")}>Mostra tutti</button>
          </TableCell></TableRow>}
          {visibili.map(({ r, economia, descrizione, foto, schede }) => {
            const f = r.famiglia;
            const nomi = percorsi?.get(f.id) ?? [];
            const multiplo = nomi.length > 1;

            const bloccato = inAttesa?.has(f.id) ?? false;
            // La stessa tipologia sta in ogni linea: accenderla o spegnerla vale per tutte.
            const nota = r.linea ? tr("Vale per la tipologia in tutte le sue linee") : undefined;
            return (
              <TableRow
                key={r.chiave}
                className={cn("cursor-pointer", !f.attivo && "opacity-60")}
                onClick={() => azioni.onApri(f)}
              >
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-white">
                      {haDisegno(f) ? (
                        <MiniaturaDisegnoFamiglia family={f} className="h-full w-full" />
                      ) : f.immagine_url ? (
                        <img src={f.immagine_url} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />
                      ) : (
                        <Package className="h-4 w-4 text-slate-300" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="max-w-[22rem] truncate text-sm font-medium" title={f.nome}>
                        {f.nome}
                      </p>
                      {nomi.length > 0 && <p title={nomi.join("\n")} className="max-w-72 truncate text-xs text-muted-foreground">
                        {multiplo ? nomi.length + " linee · " : ""}{nomi[0]}
                      </p>}
                      <Segnali famiglia={f} />
                      {/* Sotto i 640 px le due colonne «Attivo» e «Preventivi» spariscono: qui restano a un tocco. */}
                      <div
                        className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 sm:hidden"
                        onClick={(e) => e.stopPropagation()}
                        title={nota}
                      >
                        <label className="flex min-h-[44px] items-center gap-2 text-xs text-muted-foreground">
                          <Switch
                            checked={f.attivo}
                            onCheckedChange={() => azioni.onAttivo?.(f)}
                            disabled={!isAdmin || !azioni.onAttivo || bloccato}
                            aria-label={tr("Prodotto attivo: {nome}", { nome: f.nome })}
                          />
                          {tr("Attivo")}
                        </label>
                        <label className="flex min-h-[44px] items-center gap-2 text-xs text-muted-foreground">
                          <Switch
                            checked={f.mostra_preventivo !== false}
                            onCheckedChange={() => azioni.onPreventivo?.(f)}
                            disabled={!isAdmin || !azioni.onPreventivo || bloccato}
                            aria-label={tr("Proposto nei preventivi: {nome}", { nome: f.nome })}
                          />
                          {tr("Nei preventivi")}
                        </label>
                      </div>
                    </div>
                  </div>
                </TableCell>
                {(colonne.codice || attivo === "duplicato") && <TableCell className="whitespace-nowrap text-xs">{f.codice || "—"}</TableCell>}
                {(["descrizione", "foto", "schede"] as const).map(campo => {
                  if (!colonne[campo]) return null;
                  const stato = { descrizione, foto, schede }[campo];
                  const testo = stato === undefined ? (azioni.schede?.isError ? "Da verificare" : "…")
                    : stato ?? (isAdmin && azioni.onCompleta ? "+ Aggiungi" : "Assente");
                  const stile = cn("inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium",
                    stato === undefined ? "text-muted-foreground" : stato === null ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800");
                  return <TableCell key={campo} className="px-1 text-center">
                    {isAdmin && azioni.onCompleta && stato !== undefined && stato !== "Disegno" ?
                      <button type="button" className={cn(stile, "hover:underline")}
                        aria-label={testo + " · " + campo + " · " + f.nome}
                        onClick={e => { e.stopPropagation(); azioni.onCompleta?.(f, campo); }}>{testo}</button>
                      : <span className={stile}>{testo}</span>}
                  </TableCell>;
                })}
                <TableCell className="text-right">
                  {multiplo ? "Per linea" : <Prezzo economia={economia} />}
                </TableCell>
                {colonne.costo && <TableCell className="text-right text-sm tabular-nums text-muted-foreground">
                  {!multiplo && economia.acquisto != null ? EURO.format(economia.acquisto) : "—"}
                </TableCell>}
                {colonne.margine && <TableCell className="text-right">
                  {multiplo ? "—" : <Margine economia={economia} />}
                </TableCell>}
                <TableCell className="hidden text-center sm:table-cell" onClick={(e) => e.stopPropagation()} title={nota}>
                  <Switch
                    checked={f.attivo}
                    onCheckedChange={() => azioni.onAttivo?.(f)}
                    disabled={!isAdmin || !azioni.onAttivo || bloccato}
                    aria-label={tr("Prodotto attivo: {nome}", { nome: f.nome })}
                  />
                </TableCell>
                <TableCell className="hidden text-center sm:table-cell" onClick={(e) => e.stopPropagation()} title={nota}>
                  <Switch
                    checked={f.mostra_preventivo !== false}
                    onCheckedChange={() => azioni.onPreventivo?.(f)}
                    disabled={!isAdmin || !azioni.onPreventivo || bloccato}
                    aria-label={tr("Proposto nei preventivi: {nome}", { nome: f.nome })}
                  />
                </TableCell>
                {isAdmin && (
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <MenuProdotto famiglia={f} azioni={azioni} />
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function Prezzo({ economia }: { economia: EconomiaRiga }) {
  const tr = useT();
  if (economia.griglia) return <span className="text-xs text-muted-foreground">{tr("Prezzo a griglia L×H")}</span>;
  if (!economia.vendita) {
    return <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{tr("Prezzo da impostare")}</span>;
  }
  return (
    <span className="whitespace-nowrap text-sm font-semibold tabular-nums">
      {EURO.format(economia.vendita)}
      <span className="ml-0.5 text-xs font-normal text-muted-foreground">/{economia.unita}</span>
    </span>
  );
}

function Margine({ economia }: { economia: EconomiaRiga }) {
  const tr = useT();
  if (economia.griglia || !economia.vendita) return null;
  const stato = statoMargine(economia.marginePct);
  if (stato === "missing") {
    return <span className="whitespace-nowrap text-[11px] text-muted-foreground">{tr("Costo mancante")}</span>;
  }
  const pct = economia.marginePct ?? 0;
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
        pct < 0
          ? "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
          : stato === "low"
            ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
            : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
      )}
      title={tr("Margine sul prezzo di vendita")}
    >
      {Math.round(pct)}%
    </span>
  );
}

function Segnali({ famiglia }: { famiglia: FamilyWithAxes }) {
  const tr = useT();
  const segnali: Array<{ testo: string; icona: LucideIcon; classe: string }> = [];
  const baseStandard = !!famiglia.custom_field_values?._catalog_standard;
  if (!famiglia.attivo) segnali.push({ testo: baseStandard ? tr("Base standard · da completare") : tr("Disattivato"), icona: PowerOff, classe: "text-amber-700 dark:text-amber-400" });
  if (famiglia.mostra_preventivo === false) {
    segnali.push({ testo: tr("Fuori dai preventivi"), icona: EyeOff, classe: "text-muted-foreground" });
  }
  if (segnali.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-0.5">
      {segnali.map(({ testo, icona: Icona, classe }) => (
        <span key={testo} className={cn("inline-flex items-center gap-1 text-[11px]", classe)}>
          <Icona className="h-3 w-3" aria-hidden="true" />
          {testo}
        </span>
      ))}
    </div>
  );
}

function Collegamento({
  area,
  tipologia,
  isAdmin,
  onCollega,
  onAccessorio,
}: {
  area: AreaListino;
  tipologia: TipologiaListino;
  isAdmin: boolean;
  onCollega?: (area: AreaListino, tipologia: TipologiaListino) => void;
  onAccessorio?: (area: AreaListino, tipologia: TipologiaListino) => void;
}) {
  const tr = useT();
  const preventivatore = area.standard?.preventivatore?.toLowerCase();
  const puoiCollegare = isAdmin && !!onCollega && !!preventivatore && tipologia.fonte === "macrocategoria";
  if (tipologia.collegamento === "area") {
    if (!preventivatore) return null;
    // Nel preventivatore serramenti un accessorio si aggiunge alla finestra, un prodotto principale sta da solo.
    const accessorio = tipologia.categoriaTipo === "accessorio";
    const daMettereFraGliAccessori =
      area.chiave === "serramenti" && !accessorio && !!tipologia.standard?.accessorio && isAdmin && !!onAccessorio;
    return (
      <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
        {accessorio ? tr("Tra gli accessori del {preventivatore}", { preventivatore }) : tr("Nel {preventivatore}", { preventivatore })}
        {daMettereFraGliAccessori && (
          <button
            type="button"
            className="font-medium text-primary hover:underline"
            onClick={() => onAccessorio?.(area, tipologia)}
          >
            · {tr("aggiungila agli accessori della finestra")}
          </button>
        )}
      </span>
    );
  }
  if (tipologia.collegamento === "tutte") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
        {tr("In tutti i preventivatori")}
        {puoiCollegare && (
          <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCollega?.(area, tipologia)}>
            {tr("· solo nel {preventivatore}", { preventivatore })}
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
      <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
      {tr("Non compare nei preventivi: si trova solo cercando")}
      {puoiCollegare && (
        <button type="button" className="font-medium text-primary hover:underline" onClick={() => onCollega?.(area, tipologia)}>
          {tr("· collega al {preventivatore}", { preventivatore })}
        </button>
      )}
    </span>
  );
}

function MenuProdotto({
  famiglia,
  azioni,
  className,
}: {
  famiglia: FamilyWithAxes;
  azioni: AzioniProdotto;
  className?: string;
}) {
  const tr = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-7 w-7 rounded-full", className)}
          aria-label={tr("Azioni per {nome}", { nome: famiglia.nome })}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onClick={() => azioni.onApri(famiglia)}>
          <Wrench className="mr-2 h-4 w-4" aria-hidden="true" />
          {tr("Modifica")}
        </DropdownMenuItem>
        {azioni.onDuplica && (
          <DropdownMenuItem onClick={() => azioni.onDuplica?.(famiglia)}>
            <CopyPlus className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr("Duplica")}
          </DropdownMenuItem>
        )}
        {azioni.onSposta && (
          <DropdownMenuItem onClick={() => azioni.onSposta?.(famiglia)}>
            <FolderSymlink className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr("Sposta in un'altra tipologia")}
          </DropdownMenuItem>
        )}
        {(azioni.onPreventivo || azioni.onAttivo) && <DropdownMenuSeparator />}
        {azioni.onPreventivo && (
          <DropdownMenuItem onClick={() => azioni.onPreventivo?.(famiglia)}>
            {famiglia.mostra_preventivo !== false ? (
              <EyeOff className="mr-2 h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            {famiglia.mostra_preventivo !== false ? tr("Nascondi dai preventivi") : tr("Proponi nei preventivi")}
          </DropdownMenuItem>
        )}
        {azioni.onAttivo && (
          <DropdownMenuItem onClick={() => azioni.onAttivo?.(famiglia)}>
            {famiglia.attivo ? (
              <PowerOff className="mr-2 h-4 w-4" aria-hidden="true" />
            ) : (
              <Power className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            {famiglia.attivo ? tr("Disattiva") : tr("Riattiva")}
          </DropdownMenuItem>
        )}
        {azioni.onElimina && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => azioni.onElimina?.(famiglia)}
              className="text-destructive focus:bg-destructive/10 focus:text-destructive"
            >
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              {tr("Elimina")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Le azioni sulla tipologia intera: varianti, prezzi e linee, copia, fuori dai preventivi. */
function MenuTipologia({
  tipologia,
  senzaLinee,
  onVarianti,
  onPrezzi,
  onAllinea,
  onCopia,
  onAttiva,
}: {
  tipologia: TipologiaListino;
  senzaLinee: number;
  onVarianti?: () => void;
  onPrezzi?: () => void;
  onAllinea?: () => void;
  onCopia?: () => void;
  onAttiva?: () => void;
}) {
  const tr = useT();
  if (!onVarianti && !onPrezzi && !onAllinea && !onCopia && !onAttiva) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="h-8 w-8" aria-label={tr("Altre azioni su {nome}", { nome: tipologia.nome })}>
          <MoreVertical className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {onVarianti && (
          <DropdownMenuItem onClick={onVarianti}>
            <Palette className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr("Colori e varianti")}
          </DropdownMenuItem>
        )}
        {onPrezzi && (
          <DropdownMenuItem onClick={onPrezzi}>
            <Percent className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr("Prezzi delle linee")}
          </DropdownMenuItem>
        )}
        {onAllinea && (
          <DropdownMenuItem onClick={onAllinea}>
            <Layers3 className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr(senzaLinee === 1 ? "Dai le linee a {n} prodotto" : "Dai le linee a {n} prodotti", { n: senzaLinee })}
          </DropdownMenuItem>
        )}
        {onCopia && (
          <DropdownMenuItem onClick={onCopia}>
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            {tr("Copia tipologia")}
          </DropdownMenuItem>
        )}
        {onAttiva && (
          <>
            {(onVarianti || onPrezzi || onAllinea || onCopia) && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={onAttiva}>
              {tipologia.attiva ? (
                <PowerOff className="mr-2 h-4 w-4" aria-hidden="true" />
              ) : (
                <Power className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              {tipologia.attiva ? tr("Togli dai preventivi") : tr("Rimetti nei preventivi")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StatoVuoto({
  titolo,
  testo,
  azione,
  compatto = false,
}: {
  titolo: string;
  testo: string;
  azione?: { etichetta: string; onClick: () => void };
  compatto?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border border-dashed text-center", compatto ? "px-4 py-8" : "bg-card px-4 py-14")}>
      <PackageOpen className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="font-medium">{titolo}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{testo}</p>
      {azione && (
        <Button size="sm" variant="outline" className="mt-4" onClick={azione.onClick}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {azione.etichetta}
        </Button>
      )}
    </div>
  );
}
