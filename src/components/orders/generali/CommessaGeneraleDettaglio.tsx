import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { riepilogoIvaVendite, ALIQUOTE_IVA, lordoDi } from "@/lib/orders/generali/pianoIva";
import { venditeConfermate } from "@/lib/orders/generali/unitaConti";
import { FiltriQuadro } from "./piano/QuadroScenari";
import { InterruttoreIva } from "./piano/IvaPiano";
import { useConIvaRicordato, usePianoInVista } from "@/hooks/useIvaPiano";
import { EsitoVendite } from "./unita/EsitoVendite";
import { useAggiornamentiGenerale } from "@/hooks/useAggiornamentiGenerale";
import { euroPreciso } from "./unita/aspetto";
import "../commessa-workspace.css";
// src/components/orders/generali/CommessaGeneraleDettaglio.tsx
// La pagina di una commessa generale: la regia. In alto quanto del valore è assegnato,
// eseguito, fatturato e incassato; sotto le commesse che contiene. Le commesse dentro
// restano commesse normali: si aprono e si lavorano come sempre.
// Da telefono si legge soltanto: creare, collegare e modificare si fa da tablet o computer.
// I moduli (contratto, piano economico, unità, investitori, documenti) aggiungono le loro
// schede accanto a «Panoramica», solo quando sono pronti e accesi dal modello (schede.tsx).
import "./piano/direzione.css";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ArrowRightLeft, ArrowUpRight, Banknote, Building2, CalendarRange, ChartNoAxesCombined, ChevronDown, ClipboardList, CircleDollarSign, FileCheck2, FolderOpen, HardHat, Info, Landmark, LayoutDashboard, Link2, ListChecks, SlidersHorizontal, MoreHorizontal, Pencil, Plus, Search, TrendingUp, Unlink, Wallet } from "lucide-react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { ComposizioneCosti } from "@/components/orders/generali/design/ComposizioneCosti";
import { ProgettoOperazioneImmobiliare } from "@/components/orders/generali/ProgettoOperazioneImmobiliare";
import { GraficoSpesa } from "@/components/orders/generali/design/GraficoSpesa";
import { FattureOperazione } from "@/components/orders/generali/design/FattureOperazione";
import { QuadroPrevisionale } from "@/components/orders/generali/design/QuadroPrevisionale";
import { SpesaControLavori } from "@/components/orders/generali/design/SpesaControLavori";
import { numeriOperazione, superficieOperazione } from "@/lib/orders/generali/numeriOperazione";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { useAvanzamentoCantiere } from "@/hooks/useAvanzamentoCantiere";
import { AvvisiPiano } from "@/components/orders/generali/design/AvvisiPiano";
import { RiquadroCantiereOperazione } from "@/components/orders/generali/design/RiquadroCantiereOperazione";
import { STILE_STATO } from "@/components/orders/generali/unita/aspetto";
import { STATI_VENDITA, statoVenditaConfermato, type StatoVendita } from "@/lib/orders/generali/unita";
import "./design/commessa-generale.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TablePagination } from "@/components/ui/table-pagination";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CollegaCommesseDialog } from "@/components/orders/generali/CollegaCommesseDialog";
import { MacroManutenzione } from "@/components/orders/generali/MacroManutenzione";
import { CondominioDettaglio } from "@/components/orders/generali/condominio/CondominioDettaglio";
import { ModificaGeneraleDialog } from "@/components/orders/generali/ModificaGeneraleDialog";
import { BottoneRendiconto } from "@/components/orders/generali/rendiconto/RendicontoGenerale";
import { PerPartire } from "@/components/orders/generali/PerPartire";
import { PerLavorare } from "@/components/orders/generali/PerLavorare";
import { riquadriDelModello, schedeDelModello } from "@/components/orders/generali/schede";
import { GraficoUtileMensile } from "@/components/orders/generali/GraficoUtileMensile";
import { SpostaFigliaDialog, type AzioneFiglia } from "@/components/orders/generali/SpostaFigliaDialog";
import { useDatiContratto } from "@/hooks/useGeneraleContratto";
import { useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { useQuoteCostiComuni, type QuoteCostiComuni } from "@/hooks/useQuoteCostiComuni";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { usePermissions } from "@/hooks/usePermissions";
import { useRiepilogoGenerale } from "@/hooks/useCommesseGenerali";
import { useUnitaDalPiano } from "@/hooks/useUnitaDalPiano";
import { eImmobiliare,
  DEFINIZIONI_MODELLI, avvisiGenerale, formattaEuro, quota, totaliGenerale, valoreDaMostrare,
  type FigliaGenerale, type RiepilogoGenerale, type TotaliGenerale,
} from "@/lib/orders/commesseGenerali";
import { SEZIONI_CONTRATTO, fineAggiornata, giorniTra, oggiIso, penaleMaturata, totaliSal, valoreContratto } from "@/lib/orders/generali/contratto";
import { numeriChiave, pianoPerNumeri, type NumeroChiave } from "@/lib/orders/generali/numeriChiave";
import { cantiereInAmbito, cercaNellOperazione } from "@/lib/orders/generali/registroOperazione";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const euro = (n: number | null) => (n === null ? "—" : formattaEuro(n));
const dataIt = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);
const percento = (n: number | null) => (n === null ? "" : `${Math.round(n)}%`);
const NESSUNA_SIGLA: string[] = [];

const ControlliSviluppo = lazy(() => import("./ControlliSviluppo"));
const VerificaOperazione = lazy(() => import("./VerificaOperazione"));

export function CommessaGeneraleDettaglio({ generaleId }: { generaleId: string }) {
  const { data: r, isLoading, isError, refetch } = useRiepilogoGenerale(generaleId);
  useAggiornamentiGenerale(generaleId, r?.figlie);
  const costiComuni = useQuoteCostiComuni(r);
  const { quote } = costiComuni;
  const permissions = usePermissions();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const t = useT();
  const [verifica, setVerifica] = useState(false);
  const [collega, setCollega] = useState(false);
  const [modifica, setModifica] = useState(false);
  const [analisiUnita, setAnalisiUnita] = useState(false);
  const [collegamentiVisibili, setCollegamentiVisibili] = useState(false);
  const [dettaglioLavori, setDettaglioLavori] = useState(false);
  const [cercaFiglie, setCercaFiglie] = useState("");
  const [paginaFiglie, setPaginaFiglie] = useState(1);
  const [righeFiglie, setRigheFiglie] = useState(25);
  const [parametri, setParametri] = useSearchParams();
  const sogliaSchede = useRef<HTMLDivElement>(null);
  const navigazioneSchede = useRef<HTMLDivElement>(null);
  const schedaUrl = parametri.get("scheda");
  useEffect(() => {
    if (!isMobile) return;
    const soglia = sogliaSchede.current;
    const rail = navigazioneSchede.current;
    const area = soglia?.closest("main");
    const attiva = rail?.querySelector('[aria-selected="true"]');
    if (rail && attiva) {
      const bordo = rail.getBoundingClientRect();
      const voce = attiva.getBoundingClientRect();
      if (voce.right > bordo.right) rail.scrollLeft += voce.right - bordo.right;
      else if (voce.left < bordo.left) rail.scrollLeft += voce.left - bordo.left;
    }
    if (area && soglia) {
      const bordoSuperiore = area.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(area).paddingTop);
      const distanza = soglia.getBoundingClientRect().top - bordoSuperiore;
      if (distanza < -1) area.scrollTop += distanza;
    }
  }, [isMobile, schedaUrl, isLoading]);
  const puoModificare = !!permissions.canEditOrders && !isMobile;

  const totali = useMemo(() => (r ? totaliGenerale(r) : null), [r]);
  // Un'operazione immobiliare appena nata da un business plan: le unità sono già scritte nelle vendite del piano.
  const senzaUnita = !!r && eImmobiliare(r.generale.modello) && r.figlie.length === 0;
  const dalPiano = useUnitaDalPiano(generaleId, NESSUNA_SIGLA, puoModificare && senzaUnita && !!r?.permessi.margini);

  if (isLoading) {
    return (
      <div className="space-y-4 p-1">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }
  // Rilettura fallita con dati già letti: si resta su quelli, i pop-up aperti qui sotto non si smontano (18/12/2026).
  if ((isError && !r) || !r || !totali) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border p-6">
        <p>{t("Non riesco a leggere questa commessa generale.")}</p>
        <div className="flex gap-2">
          <Button onClick={() => void refetch()}>{t("Riprova")}</Button>
          <Button variant="outline" onClick={() => navigate("/azienda/ordini")}>{t("Torna alle commesse")}</Button>
        </div>
      </div>
    );
  }

  if (r.generale.modello === "manutenzione") return <MacroManutenzione riepilogo={r} />;
  if (r.generale.modello === "condominio") return <CondominioDettaglio riepilogo={r} />;

  const def = DEFINIZIONI_MODELLI[r.generale.modello];
  const immobiliare = eImmobiliare(r.generale.modello);
  const nomeNuovaFiglia = immobiliare ? t(def.figlia.nuova) : t("Nuovo lavoro collegato");
  const avvisi = avvisiGenerale(r, totali).filter(a => a.id !== "vuota");
  // Un'unità divisa non è più un'unità: si contano le sue parti.
  const quanteVive = r.figlie.filter((f) => !f.divisa).length;
  const filtrate = cercaFiglie.trim() ? r.figlie.filter(f => cercaNellOperazione(cercaFiglie, [f.codice, f.nome, f.indirizzo, f.statoNome])) : r.figlie;
  const pagineFiglie = Math.max(1, Math.ceil(filtrate.length / righeFiglie));
  const paginaVisibile = Math.min(pagineFiglie, paginaFiglie);
  const figlieVisibili = filtrate.slice((paginaVisibile - 1) * righeFiglie, paginaVisibile * righeFiglie);
  const urlAmbito = (id: string) => cantiereInAmbito(parametri, id);
  // Il cliente della generale arriva già scelto nella commessa nuova (customer_id è letto da CreateOrder).
  const nuovaFiglia = () => navigate(`/azienda/ordini/nuovo?generale=${generaleId}${r.generale.clienteId ? `&customer_id=${r.generale.clienteId}` : ""}`);
  const schede = schedeDelModello(r.generale.modello, isMobile);
  // Finché non si vende, il lavoro di un'operazione immobiliare sta nel cantiere: il bottone
  // principale porta lì, «nuova unità» va fra le altre azioni (stessa regola della testata).
  const inCostruzione = immobiliare && schede.some((s) => s.id === "cantiere")
    && !r.figlie.some((f) => !f.divisa && (r.generale.modello === "sviluppo" ? statoVenditaConfermato(f.statoVendita) : !!f.statoVendita && f.statoVendita !== "libera")) && (totali.fatturato ?? 0) <= 0 && (totali.incassato ?? 0) <= 0;
  const riquadri = riquadriDelModello(r.generale.modello);
  const propsScheda = { riepilogo: r, totali, puoModificare };
  const iconeSchede = { dati: ClipboardList, unita: Building2, contratto: FileCheck2, piano: ChartNoAxesCombined, cantiere: HardHat, investitori: Landmark, documenti: FolderOpen };
  // La scheda aperta sta nell'indirizzo (?scheda=piano): si può mandare un link e tornare indietro.
  const richiesta = schedaUrl ?? (
    r.generale.modello === "appalto" && (SEZIONI_CONTRATTO as readonly string[]).includes(parametri.get("sezione") ?? "")
      ? "contratto" : null
  );
  const schedaAttiva = schede.some((x) => x.id === richiesta) ? richiesta! : "panoramica";
  const apriScheda = (id: string, vistaCantiere?: "da-seguire" | "cronoprogramma") => {
    const dopo = new URLSearchParams(parametri);
    if (id === "panoramica") {
      dopo.delete("scheda");
      dopo.delete("sezione");
    } else dopo.set("scheda", id);
    if (vistaCantiere) {
      dopo.set("vista-cantiere", vistaCantiere);
      dopo.delete("ambito-cantiere");
      dopo.delete("fase-cantiere");
      dopo.delete("rapportino-cantiere");
    }
    setParametri(dopo, { replace: true });
  };

  const elencoCommesse = (
      <section aria-labelledby="figlie-titolo" className={cn("generale-panel generale-children", !immobiliare && "generale-tinta generale-tinta--azzurro")}>
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
          <h2 id="figlie-titolo" className="flex items-center gap-2 text-base font-semibold">
            <span className="generale-section-icon">{immobiliare ? <Building2 aria-hidden="true" /> : <HardHat aria-hidden="true" />}</span>
            {immobiliare ? r.figlie.length ? t(def.figlia.tante) : t("Gestione dell'operazione") : t("Lavori collegati")}
            {r.figlie.length > 0 && <span className="generale-count">{quanteVive}</span>}
          </h2>
          {r.figlie.length > 0 && (immobiliare ? (
            <Button size="sm" variant="ghost" aria-pressed={analisiUnita} onClick={() => setAnalisiUnita(v => !v)}>{analisiUnita ? t("Torna alle vendite") : t("Analisi per unità")}</Button>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => apriScheda("cantiere", "cronoprogramma")}><CalendarRange className="size-4" aria-hidden="true" /> {t("Cronoprogramma")}</Button>
              {!isMobile && (r.permessi.importi || r.permessi.margini) && (
                <Button size="sm" variant="outline" aria-expanded={dettaglioLavori} onClick={() => setDettaglioLavori(v => !v)}>
                  <ChartNoAxesCombined className="size-4" aria-hidden="true" /> {dettaglioLavori ? t("Riduci dettaglio") : t("Importi per lavoro")}
                </Button>
              )}
              {puoModificare && <Button size="sm" variant="brand" onClick={nuovaFiglia}><Plus className="size-4" aria-hidden="true" /> {nomeNuovaFiglia}</Button>}
            </div>
          ))}
        </header>
        {r.figlie.length > 0 && <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
          <div className="relative min-w-40 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label={immobiliare ? t("Cerca nelle unità collegate") : t("Cerca nei lavori collegati")}
              placeholder={t("Cerca nome o codice…")} className="h-8 pl-8 text-xs" value={cercaFiglie}
              onChange={e => { setCercaFiglie(e.target.value); setPaginaFiglie(1); }} />
          </div>
          {cercaFiglie.trim() && <span role="status" className="text-xs tabular-nums text-muted-foreground">{t("{n} di {totale}", { n: filtrate.length, totale: r.figlie.length })}</span>}
        </div>}
        {immobiliare && analisiUnita && <p className="border-b bg-muted/20 px-3 py-2 text-xs text-muted-foreground">{t("La ripartizione dei costi registrati per unità è indicativa. Il margine complessivo è nel piano economico.")}</p>}
        {r.figlie.length === 0 && dalPiano ? (
          <div className="space-y-3 px-4 py-7 text-center">
            <div>
              <p className="text-sm">{t("Il piano economico elenca {composizione}.", { composizione: dalPiano.composizione })}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("Creale per seguire disponibilità, acquirenti e incassi. Nomi e prezzi vengono dal piano; prima di confermare li controlli.")}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="brand" onClick={() => { const p = new URLSearchParams(parametri); p.set("scheda", "unita"); p.set("dal-piano", "1"); setParametri(p, { replace: true }); }}>
                <ListChecks className="mr-1.5 h-3.5 w-3.5" /> {t("Crea le unità dal piano")}
              </Button>
              {schede.some(s => s.id === "cantiere") && <Button size="sm" variant="outline" onClick={() => apriScheda("cantiere")}><HardHat className="mr-1.5 h-3.5 w-3.5" /> {t("Apri il cantiere generale")}</Button>}
              <Button size="sm" variant="ghost" onClick={() => setCollega(true)}><Link2 className="mr-1.5 h-3.5 w-3.5" /> {t("Collega commesse esistenti")}</Button>
            </div>
          </div>
        ) : r.figlie.length === 0 ? (
          <div className="space-y-3 px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{t("Puoi lavorare direttamente sulla commessa generale.")} {immobiliare ? t("Le unità sono facoltative.") : t("Gli ordini di lavoro collegati sono facoltativi.")}</p>
            {!isMobile && schede.some(s => s.id === "cantiere") && <Button size="sm" onClick={() => apriScheda("cantiere")}><HardHat className="mr-1.5 h-3.5 w-3.5" /> {t("Apri il cantiere generale")}</Button>}
            {puoModificare && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="outline" onClick={nuovaFiglia}><Plus className="mr-1.5 h-3.5 w-3.5" /> {nomeNuovaFiglia}</Button>
                <Button size="sm" variant="outline" onClick={() => setCollega(true)}><Link2 className="mr-1.5 h-3.5 w-3.5" /> {t("Collega commesse esistenti")}</Button>
              </div>
            )}
          </div>
        ) : !figlieVisibili.length ? (
          <p className="px-4 py-5 text-sm text-muted-foreground">{t("Nessun risultato per questa ricerca.")}</p>
        ) : isMobile ? (
          <ul className="divide-y">
            {figlieVisibili.map((f) => <FigliaCard key={f.id} f={f} permessi={r.permessi} commerciale={immobiliare} />)}
          </ul>
        ) : (
          <TabellaFiglie r={r} t={totali} figlie={figlieVisibili} urlAmbito={urlAmbito} puoModificare={puoModificare}
            quote={quote} costiInAttesa={costiComuni.inAttesa} analisi={!immobiliare || analisiUnita} compatta={!immobiliare && !dettaglioLavori} />
        )}
        {filtrate.length > 25 && <div className="border-t px-3 pb-3 sm:px-4">
          <TablePagination currentPage={paginaVisibile} totalPages={pagineFiglie} totalItems={filtrate.length} pageSize={righeFiglie}
            onPageChange={setPaginaFiglie} onPageSizeChange={n => { setRigheFiglie(n); setPaginaFiglie(1); }} />
        </div>}
      </section>
  );

  const riquadro = (id: string) => {
    const Riquadro = riquadri.find(scheda => scheda.id === id)?.Riquadro;
    return Riquadro ? <Riquadro {...propsScheda} /> : null;
  };
  const apriAvviso = (id: string) => {
    if (id === "titolo") return () => apriScheda("dati");
    if ((id === "oltre" || id === "perdita") && immobiliare) return () => apriScheda("unita");
    return undefined;
  };
  const etichettaAvviso: Record<string, string> = { titolo: t("Apri i dati"), oltre: t("Apri le vendite"), perdita: t("Apri le unità") };

  const conUnita = immobiliare && r.figlie.length > 0;
  // Nell'appalto il contratto ha molti numeri e sta nella parte larga; il grafico passa a sinistra, sotto «Da fare».
  const conContratto = riquadri.some(s => s.id === "contratto" && s.Riquadro);
  const graficoUtile = <GraficoUtileMensile riepilogo={r} conSchedaPiano={schede.some(s => s.id === "piano")} />;
  const panoramica = (
    <div className="generale-panoramica">
      {/* A sinistra cosa resta da fare e a che punto si è, a destra i lavori e i conti. */}
      <div className={cn("generale-panoramica-lato", conContratto && "generale-panoramica-lato--piena")}>
      <section className="generale-priorita-panoramica generale-panel generale-tinta generale-tinta--arancio" aria-labelledby="generale-da-seguire">
        <h2 id="generale-da-seguire" className="generale-tinta-testa text-sm font-semibold">
          <span className="generale-section-icon"><ListChecks aria-hidden="true" /></span> {t("Da fare")}
        </h2>
        <ul className="generale-priorita-panoramica-lista">
          {avvisi.filter(a => a.tono === "attenzione").map(a => {
            const azione = apriAvviso(a.id);
            return <li key={a.id} className="generale-priorita-avviso">
              <AlertTriangle className="size-4 shrink-0 text-orange-600" aria-hidden="true" />
              <span className="min-w-0 flex-1">{a.testo}</span>
              {azione && <button type="button" className="generale-text-link" onClick={azione}>{etichettaAvviso[a.id]}</button>}
            </li>;
          })}
          <li>{riquadro("documenti")}</li>
          <li><AvvisiPiano riepilogo={r} dalPiano={dalPiano} puoModificare={puoModificare} inLista /></li>
          {puoModificare && <>
            <li><PerPartire riepilogo={r} nuovaFiglia={nuovaFiglia} /></li>
            <li><PerLavorare riepilogo={r} /></li>
          </>}
          {/* «Costi aziendali da attribuire» non sta più qui (07/12/2026): sono di tutta l'azienda,
              non di questa commessa. */}
          {avvisi.filter(a => a.tono === "info").map(a => (
            <li key={a.id} className="generale-priorita-avviso">
              <Info className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1">{a.testo}</span>
              {a.id === "valore" && puoModificare && <button type="button" className="generale-text-link" onClick={() => setModifica(true)}>{t("Modifica commessa")}</button>}
            </li>
          ))}
        </ul>
      </section>

      {r.generale.modello === "sviluppo" && r.permessi.margini && r.permessi.costi && r.permessi.importi && schede.some(s=>s.id==="piano") &&
        <Suspense fallback={<p role="status">Controllo del piano…</p>}>
          <ControlliSviluppo key={generaleId} r={r} telefono={isMobile} modifica={puoModificare} />
        </Suspense>}
      {immobiliare && <ProgettoOperazioneImmobiliare dati={r.generale.dati} generaleId={generaleId} puoDocumenti={schede.some(s => s.id === "documenti")} />}

        {conUnita && riquadro("unita")}
        {conContratto && graficoUtile}
      </div>
      <div className="generale-panoramica-corpo">
        {/* «Documenti dell'operazione» tolto dalla Panoramica (07/12/2026): ripeteva la riga di «Da fare». */}
        {!conUnita && elencoCommesse}
      {/* L'utile mese per mese sta in vista, non dentro «Andamento e analisi economica» (18/12/2026). */}
      {conContratto ? riquadro("contratto") : graficoUtile}
      {immobiliare && schede.some(s => s.id === "cantiere") && <RiquadroCantiereOperazione riepilogo={r} puoModificare={puoModificare} />}

      <FattureOperazione key={generaleId} riepilogo={r} modifica={puoModificare} />
      </div>
      {/* I dettagli che si aprono stanno sotto, a tutta larghezza: dentro ci sono tabelle e grafici. */}
      <div className="generale-panoramica-sotto">
        {conUnita && puoModificare && (
          <details className="generale-panel generale-panoramica-dettagli" open={collegamentiVisibili}
            onToggle={event => setCollegamentiVisibili(event.currentTarget.open)}>
            <summary>{t("Commesse delle singole unità")}</summary>
            {collegamentiVisibili && elencoCommesse}
          </details>
        )}

      {(r.permessi.costi || r.permessi.importi || r.permessi.margini) && (
        <details className="generale-panel generale-panoramica-dettagli">
          <summary>{t("Andamento e analisi economica")}</summary>
          <div className="space-y-3 p-3">
            {(r.permessi.costi || r.permessi.importi) && <GraficoSpesa riepilogo={r} />}
            {r.permessi.costi && r.permessi.margini && <ComposizioneCosti riepilogo={r} />}
            <div className="grid gap-3 lg:grid-cols-2">
              {riquadro("piano")}
              {riquadro("investitori")}
            </div>
          </div>
        </details>
      )}
      {immobiliare && r.permessi.margini && r.permessi.costi && r.permessi.importi &&
        <details className="generale-panel generale-panoramica-dettagli text-sm" open={verifica} onToggle={e => setVerifica(e.currentTarget.open)}>
          <summary>{t("Verifica operazione e chiusura")}</summary>
          {verifica && <div className="p-3"><Suspense fallback={<p>{t("Caricamento…")}</p>}><VerificaOperazione key={generaleId} r={r} telefono={isMobile} puoModificare={puoModificare} /></Suspense></div>}
        </details>}

      </div>
    </div>
  );

  // Da telefono, come nella commessa singola: testata, barra delle schede, poi codice, committente e numeri.
  const quadro = schedaAttiva !== "piano" && <QuadroGenerale key={generaleId} inPanoramica={schedaAttiva === "panoramica"} telefono={isMobile}
    r={r} t={totali} costiComuni={costiComuni} puoModificare={puoModificare} />;
  const datiInRiga = (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-xs text-muted-foreground">
      <span className="font-semibold text-foreground">{t(def.nome)}</span>
      {r.generale.codice && <span className="font-mono">{r.generale.codice}</span>}
      <span dir="auto">
        {r.generale.cliente ? t("{etichetta}: {nome} · ", { etichetta: t(def.cliente.etichetta), nome: r.generale.cliente }) : ""}
        {immobiliare
          ? (quanteVive === 1 ? t("1 {tipo}", { tipo: t(def.figlia.una) }) : t("{n} {tipo}", { n: quanteVive, tipo: t(def.figlia.tante).toLowerCase() }))
          : t(quanteVive === 1 ? "{n} lavoro collegato" : "{n} lavori collegati", { n: quanteVive })}
      </span>
    </p>
  );

  return (
    <div className="commessa-workspace generale-design space-y-3">
      {/* Testata */}
      {isMobile ? <TestataScheda titolo={<span dir="auto">{r.generale.nome}</span>} icona={Building2} azioni={<BottoneRendiconto riepilogo={r} />} /> : <header className="generale-page-heading commessa-page-heading">
        <Link to="/azienda/ordini" className="generale-back-link inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> {t("Commesse")}
        </Link>
        <div className="generale-title-row">
          <div className="generale-title-copy">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="generale-type-badge font-normal">{isMobile ? t(def.nome) : t("Commessa generale · {tipo}", { tipo: t(def.nome) })}</Badge>
              {r.generale.codice && <span className="text-xs text-muted-foreground">{r.generale.codice}</span>}
              <span className="generale-title-meta">
                {r.generale.cliente ? t("{etichetta}: {nome} · ", { etichetta: t(def.cliente.etichetta), nome: r.generale.cliente }) : ""}
                {immobiliare
                  ? (quanteVive === 1 ? t("1 {tipo}", { tipo: t(def.figlia.una) }) : t("{n} {tipo}", { n: quanteVive, tipo: t(def.figlia.tante).toLowerCase() }))
                  : t(quanteVive === 1 ? "{n} lavoro collegato" : "{n} lavori collegati", { n: quanteVive })}
              </span>
            </div>
            <h1 className="generale-page-title" dir="auto">{r.generale.nome}</h1>
          </div>
          <div className="generale-page-actions commessa-page-actions">
            <BottoneRendiconto riepilogo={r} />
            {puoModificare && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" aria-label={t("Altre azioni della commessa")}>
                      <MoreHorizontal aria-hidden="true" /> {t("Altre azioni")}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setModifica(true)}><Pencil aria-hidden="true" /> {t("Modifica commessa")}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCollega(true)}><Link2 aria-hidden="true" /> {t("Collega commesse")}</DropdownMenuItem>
                    {(!immobiliare || inCostruzione) && <DropdownMenuItem onSelect={nuovaFiglia}><Plus aria-hidden="true" /> {nomeNuovaFiglia}</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
                {immobiliare && (inCostruzione ? (
                  <Button variant="brand" size="sm" onClick={() => apriScheda("cantiere")}>
                    <HardHat className="mr-1.5 h-3.5 w-3.5" /> {t("Apri il cantiere")}
                  </Button>
                ) : (
                  <Button variant="brand" size="sm" onClick={nuovaFiglia}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" /> {nomeNuovaFiglia}
                  </Button>
                ))}
              </>
            )}
          </div>
        </div>
      </header>}

      {/* Nel Piano economico le stesse cifre stanno in grande nelle caselle del piano (07/12/2026). */}
      {schede.length === 0 && <>{isMobile && datiInRiga}{quadro}</>}
      {schede.length === 0 ? panoramica : (
        <Tabs value={schedaAttiva} onValueChange={apriScheda}>
          <div ref={sogliaSchede} className="generale-nav-soglia" aria-hidden="true" />
          {isMobile ? <>
            <div className="eic-workspace"><div className="eic-barra-fissa"><WorkspaceTabs label={t("Schede della commessa")} selected={schedaAttiva} onCambia={(id) => apriScheda(id)} items={[
              { id: "panoramica", label: t("Panoramica"), icon: LayoutDashboard },
              ...schede.map((x) => ({ id: x.id, label: x.id === "unita" ? t("Unità") : x.id === "piano" ? t("Piano") : t(x.titolo), icon: iconeSchede[x.id] })),
            ]} /></div></div>
            <div className="mt-3 space-y-3">{datiInRiga}{quadro}</div>
          </> : <div className="generale-nav-schede">
            <TabsList ref={navigazioneSchede} aria-label={t("Schede della commessa")} className="generale-tabs commessa-main-tabs h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="panoramica"><LayoutDashboard aria-hidden="true" />{t("Panoramica")}</TabsTrigger>
              {schede.map((x) => { const Icona = iconeSchede[x.id]; return <TabsTrigger key={x.id} value={x.id} aria-label={t(x.titolo)}>
                <Icona aria-hidden="true" />{t(x.titolo)}
              </TabsTrigger>; })}
            </TabsList>
          </div>}
          {!isMobile && quadro && <div className="mt-2.5">{quadro}</div>}
          <TabsContent value="panoramica" className="mt-2.5 space-y-3">{panoramica}</TabsContent>
          {schede.map((x) => (
            <TabsContent key={x.id} value={x.id} className="mt-2.5">
              {x.id === "unita" && <EsitoVendite key={generaleId} r={r} modifica={puoModificare}/>}
              <x.Scheda {...propsScheda} />
            </TabsContent>
          ))}
        </Tabs>
      )}

      {puoModificare && (
        <>
          <CollegaCommesseDialog open={collega} onOpenChange={setCollega} riepilogo={r} />
          <ModificaGeneraleDialog open={modifica || parametri.get("modifica-generale") === "1"} onOpenChange={aperta => {
            setModifica(aperta);
            if (!aperta && parametri.has("modifica-generale")) {
              const dopo = new URLSearchParams(parametri);
              dopo.delete("modifica-generale");
              setParametri(dopo, { replace: true });
            }
          }} riepilogo={r} />
        </>
      )}
    </div>
  );
}

const ICONE_NUMERI = { valore: CircleDollarSign, incasso: Banknote, capitale: Wallet, margine: TrendingUp, avanzamento: HardHat, fatturato: FileCheck2 };

/** Una casella della fascia dei numeri, la stessa della commessa singola. */
function Numero({ etichetta, valore, nota, tono, href, tipo = "valore" }: { etichetta: string; valore: string; nota?: string; href?: string; tono?: "rosso" | "verde"; tipo?: keyof typeof ICONE_NUMERI }) {
  return <Dato className="generale-kpi" icona={ICONE_NUMERI[tipo]} nome={etichetta} nota={nota} to={href} tono={tono === "rosso" ? "urgente" : undefined}
    valore={tono === "verde" ? <span className="generale-positive">{valore}</span> : valore} />;
}

/**
 * In Panoramica i numeri sono completi. Nelle schede operative si parte dal riepilogo.
 */
function QuadroGenerale({ r, t, costiComuni, puoModificare, inPanoramica, telefono }: {
  r: RiepilogoGenerale; t: TotaliGenerale; inPanoramica: boolean; telefono: boolean;
  costiComuni: ReturnType<typeof useQuoteCostiComuni>; puoModificare: boolean;
}) {
  const tr = useT();
  const { quote, inAttesa: costiInAttesa } = costiComuni;
  const [apertoInPanoramica, setApertoInPanoramica] = useState<boolean | null>(null);
  const [apertoNelleSchede, setApertoNelleSchede] = useState(false);
  const def = DEFINIZIONI_MODELLI[r.generale.modello];
  const appalto = r.generale.modello === "appalto";
  const base = `/azienda/ordini/${r.generale.id}`;
  const immobiliare = eImmobiliare(r.generale.modello);
  const linkUnita = immobiliare ? `${base}?scheda=unita&vista-unita=tabella` : undefined;
  const linkCosti = r.permessi.costi ? `${base}?scheda=cantiere&vista-cantiere=contabilita` : undefined;
  const linkPiano = r.permessi.margini ? `${base}?scheda=piano&vista-piano=voci` : undefined;
  // Un'operazione immobiliare che non ha ancora venduto né fatturato sta costruendo: la testata
  // parla di spesa contro budget, non di «da incassare 0 €» e barre di vendita vuote (14/11/2026).
  const inVendita = r.figlie.some((f) => !f.divisa && (r.generale.modello === "sviluppo" ? statoVenditaConfermato(f.statoVendita) : !!f.statoVendita && f.statoVendita !== "libera")) || (t.fatturato ?? 0) > 0 || (t.incassato ?? 0) > 0;
  const sviluppo = r.generale.modello === "sviluppo";
  const costruzione = immobiliare && !inVendita;
  const mostraDettaglio = r.permessi.importi || r.permessi.margini || (costruzione && r.permessi.costi);
  const compatto = telefono && !inPanoramica;
  const aperto = inPanoramica ? apertoInPanoramica ?? !telefono : apertoNelleSchede;
  const dettagliAperti = mostraDettaglio && aperto;
  const alterna = () => {
    if (inPanoramica) setApertoInPanoramica(!aperto);
    else setApertoNelleSchede(!aperto);
  };
  const n = useGeneralePianoNumeri(r, { enabled: dettagliAperti || immobiliare });
  const piano = pianoPerNumeri(n.piano);
  // Il SAL è del contratto: senza il valore del contratto non c'è né la riga né il residuo.
  const contratto = useDatiContratto(r.generale.id, appalto && dettagliAperti && r.permessi.importi);
  const valoreAppalto = appalto && r.permessi.importi && contratto.data?.permessi?.importi && !contratto.isError
    ? valoreContratto(contratto.data.contratto, contratto.data.atti)?.aggiornato : null;
  const aSal = contratto.data && valoreAppalto != null ? totaliSal(contratto.data.sal).aSal : null;
  const quotaSal = aSal !== null && valoreAppalto && valoreAppalto > 0
    ? (100 * aSal / valoreAppalto).toLocaleString("it-IT", { maximumFractionDigits: 2 }) + "%" : null;
  const numeri = numeriChiave(r.generale.modello, t, piano, { costiComuni: quote?.totale ?? 0, aSal });
  const di = (id: NumeroChiave["id"]) => numeri.find((x) => x.id === id)?.valore ?? null;
  // Senza un costo registrato il margine sarebbe tutto il ricavo: un numero verde che non dice niente.
  const senzaCosti = !piano && r.permessi.margini && (t.costo ?? 0) === 0 && (quote?.totale ?? 0) === 0;
  const margine = (!piano && !quote) || senzaCosti ? null : di("margine");
  const budget = r.permessi.costi && n.piano ? n.piano.confronto.totali.costi.previsto : null;
  const spesoReale = n.piano?.confronto.totali.costi.reale ?? (quote ? (t.costo ?? 0) + quote.totale : null);
  const speso = r.permessi.costi ? spesoReale : null;
  const budgetCompleto = n.piano?.budgetCompleto !== false;
  const budgetInBozza = n.inVista?.stato === "bozza";
  const conCapitale = numeri.some((x) => x.id === "capitale") && r.permessi.margini && n.piano?.calendarioCompleto !== false;
  // Appalto: quanto manca alla fine contrattuale (con le proroghe) e la penale se si è in ritardo (T3, 14/11/2026).
  const oggi = oggiIso();
  const fineContratto = appalto && contratto.data ? fineAggiornata(contratto.data.contratto, contratto.data.atti).data : null;
  const ultimati = appalto ? contratto.data?.contratto?.dataUltimazione ?? null : null;
  const penale = appalto && contratto.data ? penaleMaturata(contratto.data.contratto, contratto.data.atti, oggi) : null;
  const giorniAllaFine = fineContratto && !ultimati ? giorniTra(oggi, fineContratto) : null;

  // ── Previsionale e reale, col €/m² (16/11/2026) ──────────────────────────
  // I metri quadri: la somma delle unità (si aggiorna da sola), se no quelli scritti a mano
  // nella scheda Dati, se no la superficie dell'immobile comprato.
  const unita = useUnitaGenerale((aperto || sviluppo) && immobiliare && r.permessi.importi ? r.generale.id : undefined);
  // «Lavori fatti»: dalle fasi di cantiere, non da `percentuale_avanzamento` delle figlie — su
  // un'operazione immobiliare le figlie sono le unità in vendita, e lì quella percentuale è
  // zero per tutti (16/11/2026).
  const lavori = useAvanzamentoCantiere(r.generale.id, r.figlie.map((f) => f.id), immobiliare);
  const superficie = superficieOperazione({
    unitaMq: unita.data?.unita?.filter(u => !u.divisaIl).map((u) => u.mq),
    mqVendibili: r.generale.dati?.area?.mq_vendibili,
    immobileMq: r.generale.dati?.immobile?.mq,
  });
  const confermate = r.figlie.filter(f => !f.divisa && statoVenditaConfermato(f.statoVendita));
  const daFatture = appalto || (confermate.length === 0 && (t.fatturato ?? 0) > 0);
  const nomeVendite = daFatture ? tr("Fatturato") : tr("Vendite confermate");
  const contratti = sviluppo && !unita.isError && unita.data?.permessi?.importi
    ? venditeConfermate(unita.data.unita) : null;
  const venduto = !r.permessi.importi ? null : daFatture
    ? t.fatturato
    : sviluppo && confermate.length ? contratti?.totale ?? null
    : confermate.reduce((somma, f) => somma + (f.importo ?? 0), 0);
  // Una caparra di prenotazione può essere incassata, ma il saldo entra tra i crediti al preliminare.
  const daIncassare = appalto ? t.daIncassare : totaliGenerale({
    ...r,
    figlie: r.figlie.filter(f => !f.divisa).map(f => f.statoVendita === "prenotata" ? { ...f, residuoUnita: 0 } : f),
  }).daIncassare;
  const ricavoBudget = sviluppo && r.permessi.importi && n.piano ? n.piano.confronto.totali.ricavi.previsto : null;
  const baseSviluppo = sviluppo ? {
    mqConfermati: daFatture ? null : contratti?.mq ?? null,
    pianoCompleto: budgetCompleto && (budget ?? 0) > 0 && (ricavoBudget ?? 0) > 0,
  } : undefined;
  const numeriPrevReale = numeriOperazione({
    sviluppo: baseSviluppo,
    venditaPrevista: ricavoBudget ?? (r.permessi.importi ? valoreDaMostrare(r.generale.valore, t.assegnato) : null),
    costiPrevisti: sviluppo && !budget ? null : budget,
    venduto,
    speso,
    superficie,
  });
  // Il quadro si mostra quando c'è qualcosa da confrontare: commesse dentro, un budget nel piano
  // o qualcosa di speso. Su una generale appena nata vale di più il prossimo passo di una
  // tabella di trattini. Serve comunque almeno una colonna piena.
  const conPrevReale = r.permessi.importi
    && (r.figlie.length > 0 || budget !== null || (speso ?? 0) > 0)
    && (numeriPrevReale.previsionale.vendita !== null || numeriPrevReale.previsionale.costi !== null
      || numeriPrevReale.reale.vendita !== null || numeriPrevReale.reale.costi !== null);

  const righe = [
    ...(appalto || r.figlie.length ? [{ etichetta: appalto ? tr("Assegnato") : tr("Prezzi delle unità"), valore: t.assegnato, tono: "bg-blue-300" }] : []),
    ...(appalto ? [{ etichetta: tr("Eseguito"), valore: t.eseguito, tono: "bg-sky-400" }] : []),
    ...(appalto && aSal !== null ? [{ etichetta: tr("A SAL"), valore: aSal, tono: "bg-orange-400" }] : []),
    { etichetta: tr("Fatturato"), valore: t.fatturato, tono: "bg-blue-400" },
    { etichetta: tr("Incassato"), valore: t.incassato, tono: "bg-emerald-400" },
  ];
  // In costruzione lo speso si legge contro il budget E contro i lavori fatti
  // (SpesaControLavori, 16/11/2026): le due barre di prima dicevano il budget — sempre al
  // 100%, è la base — e il resto da spendere.
  const conBudget = (costruzione || sviluppo) && speso !== null && budget !== null && budget > 0;
  // Compravendita: la catena acquisto → lavori → rivendita sulla stessa base (T4, 14/11/2026).
  const prezzoDati = r.generale.dati?.immobile?.prezzo;
  const prezzoAcquisto = typeof prezzoDati === "number" ? prezzoDati
    : n.piano ? n.piano.confronto.costi.filter((x) => x.categoria === "terreno").reduce((s, x) => s + x.previsto, 0) || null : null;
  const rivendita = valoreDaMostrare(r.generale.valore, t.assegnato);
  const catena = r.generale.modello === "compravendita" && costruzione && r.permessi.importi && r.permessi.costi
    && prezzoAcquisto !== null && prezzoAcquisto > 0 && rivendita !== null && rivendita > 0;
  const righeCatena = catena ? [
    { etichetta: tr("Acquisto"), valore: prezzoAcquisto, tono: "bg-slate-400" },
    ...(budget !== null && budget > prezzoAcquisto! ? [{ etichetta: budgetCompleto ? tr("Lavori e spese") : tr("Lavori e spese (stime da completare)"), valore: budget - prezzoAcquisto!, tono: "bg-orange-400" }] : []),
    { etichetta: tr("Rivendita"), valore: rivendita, tono: "bg-emerald-400" },
  ] : [];
  const barre = sviluppo ? (!costruzione && !conBudget && r.figlie.length ? righe.slice(0, 1) : []) : catena ? righeCatena : costruzione ? [] : righe;
  const baseBarre = catena ? rivendita : costruzione ? budget : t.base;
  const colonne = barre.length === 5 ? "lg:grid-cols-5" : barre.length === 3 ? "lg:grid-cols-3" : barre.length === 2 ? "lg:grid-cols-2" : barre.length === 1 ? "lg:grid-cols-1" : "lg:grid-cols-4";
  const nomeValore = appalto && r.generale.valore === null ? tr("Importo dei lavori collegati") : tr(def.valore.etichetta);
  const notaValore = r.generale.valore === null ? (!appalto && !t.assegnato ? tr("da inserire") : appalto ? tr("Valore del contratto principale non indicato") : tr("somma delle {tipo}", { tipo: tr(def.figlia.tante).toLowerCase() })) : undefined;

  const avanzamento = appalto ? t.avanzamento : lavori.percento;
  // Un solo blocco di numeri (07/12/2026): col quadro «Previsionale e reale» aperto, le caselle di
  // sintesi che lo ripetono si tolgono. Prima Via Callimaco 28 mostrava 2.496.000 € e 739.837 €
  // due volte, e il margine «—» in alto e 578.391 € sotto. Restano le caselle con numeri propri.
  // Solo per l'operazione immobiliare in costruzione: nell'appalto e con le vendite avviate il
  // quadro parla di fatturato e le caselle dicono cose che lì non ci sono (valore del contratto,
  // da incassare).
  const quadroCompleto = dettagliAperti && conPrevReale && (costruzione || sviluppo);
  const barraLavori = conBudget && !catena;
  const mostraValore = !quadroCompleto;
  // Senza fasi l'avanzamento non c'è: lo dice il riquadro Cantiere, una fascia intera con un trattino non serve.
  const senzaAvanzamento = barraLavori || avanzamento === null;
  const mostraAvanzamento = !(quadroCompleto && senzaAvanzamento);
  const mostraSpeso = !quadroCompleto;
  const mostraVendite = !quadroCompleto;
  const mostraMargine = !quadroCompleto && (!sviluppo || !!piano);
  // Il confronto del margine (sotto) e il fabbisogno stanno in una riga sola: il fabbisogno non ha più
  // una riga intera con un solo numero (19/12/2026).
  const confrontoMargine = immobiliare && !n.isError && !n.isLoading && !!linkPiano && r.permessi.costi && r.permessi.importi && !!n.piano;
  const fabbisognoNelMargine = !sviluppo && quadroCompleto && confrontoMargine && conCapitale
    && n.piano!.confronto.totali.ricavi.stima > 0 && n.piano!.confronto.totali.costi.stima > 0;
  const sintesiVuota = quadroCompleto && senzaAvanzamento && (fabbisognoNelMargine || (sviluppo && costruzione))
    && !numeri.some((x) => x.id === "residuo" || x.id === "assegnare");

  const [, , pref] = useConIvaRicordato(r.generale.modello, r.generale.id);
  const filtri = conPrevReale && inPanoramica && dettagliAperti && r.permessi.margini && r.permessi.costi && r.permessi.importi
    && n.reale?.permessi.costi !== false && n.reale?.permessi.importi !== false && !n.isError && !n.isLoading && n.piano && pref;
  const opzioni = filtri ? pref.scelte : null;
  const iva = usePianoInVista(n.piano, r.generale.id, !!opzioni?.iva);
  const lordo = iva.conIva && riepilogoIvaVendite(iva.conIva, opzioni?.simulazione);
  const stimaFinale = opzioni?.vista === "stima";
  const totali = n.piano?.confronto.totali;
  const valori = stimaFinale && totali ? numeriOperazione({
    sviluppo: baseSviluppo, venditaPrevista: totali.ricavi.stima, costiPrevisti: totali.costi.stima, venduto, speso, superficie,
  }) : numeriPrevReale;
  // Le vendite con IVA. Di solito l'IVA viene dal piano; se il valore della commessa non è quello del piano si può
  // applicare solo l'aliquota scelta, e solo quando nel piano nessuna vendita ne ha una sua.
  const nettoPiano = totali?.ricavi[stimaFinale ? "stima" : "previsto"];
  const venditaMostrata = valori.previsionale.vendita;
  const soloAliquotaScelta = !!iva.conIva && iva.conIva.ricavi.every(x => (!x.previsto && !x.stima)
    || (x.ivaMancante && x.voce?.categoria === "vendite" && x.voce.aliquotaIva == null && !x.reale));
  const simulata = opzioni?.simulazione ?? null;
  const ivaVendite = opzioni?.iva && nettoPiano !== undefined
    ? venditaMostrata !== null && venditaMostrata !== nettoPiano && simulata !== null && soloAliquotaScelta
      ? { netto: venditaMostrata, lordo: lordoDi(venditaMostrata, simulata), simulazione: simulata, errore: false }
      : {
        netto: nettoPiano,
        lordo: lordo?.totali.ricavi[stimaFinale ? "stima" : "previsto"],
        simulazione: lordo !== iva.conIva ? simulata : null,
        errore: iva.errore,
        parziale: lordo?.ricavi.some(x => x.ivaMancante && x.aliquota == null),
      }
    : undefined;
  const mostraPicco = !sviluppo && opzioni?.picco !== false;
  const [sintesiId, setSintesiId] = useState<string | null>(null);
  const puoSintetizzare = confrontoMargine && r.permessi.margini && r.generale.modello === "sviluppo" && dettagliAperti;
  const sintetica = puoSintetizzare && sintesiId === r.generale.id;
  const titolo = tr("La commessa in numeri");
  const chiusoDaTelefono = compatto && !aperto;
  const bottone = (mostraDettaglio || compatto) ? (
    <button type="button" className="generale-kpi-toggle"
      aria-label={aperto ? tr("Riduci i numeri") : compatto ? tr("Mostra i numeri") : tr("Dettaglio dei numeri")} aria-expanded={aperto}
      aria-controls={compatto ? "generale-numeri-sintesi generale-numeri-dettaglio" : "generale-numeri-dettaglio"}
      onClick={alterna}>
      <span>{aperto ? tr("Riduci") : compatto ? tr("Mostra") : tr("Dettaglio")}<span className="generale-kpi-toggle-suffisso"> {aperto || compatto ? tr("i numeri") : tr("dei numeri")}</span></span><ChevronDown className={cn("size-3.5", aperto && "rotate-180")} aria-hidden="true" />
      </button>
  ) : undefined;
  const rischioAppalto = appalto && !!linkPiano && r.permessi.costi && r.permessi.importi && !n.isError && !n.isLoading && !!n.piano;
  const conDettaglio = dettagliAperti && (conPrevReale || confrontoMargine || rischioAppalto || conBudget || !!costiComuni.errore || (r.permessi.importi && barre.length > 0));
  const conLato = conPrevReale && (confrontoMargine || rischioAppalto);

  return (
    <section aria-label={titolo} className="generale-numeri">
      {!conDettaglio && !chiusoDaTelefono && <h2 className="sr-only">{titolo}</h2>}
      <div id="generale-numeri-sintesi">
      {!sintesiVuota && <FasciaNumeri titolo={chiusoDaTelefono ? titolo : undefined} destra={bottone}>
        {!chiusoDaTelefono && <>
        {r.permessi.importi
          ? mostraValore && <Numero etichetta={ricavoBudget !== null ? tr("Ricavi a budget") : nomeValore} valore={euro(ricavoBudget ?? valoreDaMostrare(r.generale.valore, t.assegnato))} nota={ricavoBudget !== null ? undefined : notaValore} href={linkUnita} />
          : <Numero etichetta={tr(def.figlia.tante)} valore={String(t.figlie)} />}
        {mostraAvanzamento && <Numero tipo="avanzamento" etichetta={appalto ? tr("Avanzamento lavori") : tr("Avanzamento")} href={quotaSal ? base + "?scheda=contratto&sezione=sal" : undefined} valore={avanzamento === null ? "—" : percento(avanzamento)} nota={quotaSal ? tr("A SAL") + " · " + quotaSal : avanzamento === null ? tr("Dalle fasi di cantiere") : undefined} />}
        {costruzione ? (
          <>
            {r.permessi.costi && mostraSpeso && <Numero tipo="capitale" etichetta={sviluppo ? tr("Costi registrati") : tr("Speso finora")} valore={euro(speso)} href={linkCosti}
              nota={budget !== null && budget > 0 ? `${budgetInBozza ? tr("su {importo} di costi in bozza", { importo: euro(budget) }) : tr("su {importo} di budget", { importo: euro(budget) })}${budgetCompleto ? "" : ` · ${tr("stime da completare")}`}` : undefined} />}
            {r.permessi.importi && conCapitale && mostraPicco && !fabbisognoNelMargine && <Numero tipo="capitale" etichetta={tr("Fabbisogno stimato")} valore={euro(di("capitale"))} nota={tr("picco di capitale previsto")} />}
          </>
        ) : r.permessi.importi && (
          <>
            {mostraVendite && <Numero tipo="fatturato" etichetta={nomeVendite} valore={euro(venduto)} href={linkUnita}
              nota={t.incassato !== null ? tr("Incassato {importo}", { importo: euro(t.incassato) }) : undefined} />}
            <Numero tipo="incasso" etichetta={tr("Da incassare")} valore={euro(daIncassare)} />
          </>
        )}
          {dettagliAperti && <>
            {r.permessi.importi && <>
              {numeri.some((x) => x.id === "residuo") && <Numero etichetta={tr("Residuo del contratto")} valore={euro(di("residuo"))} nota={tr("non ancora a SAL")} />}
              {appalto && ultimati && <Numero etichetta={tr("Fine lavori")} valore={tr("Ultimati")} nota={penale ? tr("il {data} · penale {importo}", { data: dataIt(ultimati), importo: euro(penale.importo) }) : tr("il {data}", { data: dataIt(ultimati) })} tono={penale ? "rosso" : undefined} />}
              {appalto && !ultimati && giorniAllaFine !== null && (
                <Numero
                  etichetta={tr("Fine lavori")}
                  valore={giorniAllaFine >= 0 ? tr(giorniAllaFine === 1 ? "tra {n} giorno" : "tra {n} giorni", { n: giorniAllaFine }) : tr("{n} giorni di ritardo", { n: -giorniAllaFine })}
                  tono={giorniAllaFine < 0 ? "rosso" : undefined}
                  nota={giorniAllaFine >= 0 ? tr("scadenza contrattuale {data}", { data: String(dataIt(fineContratto!) ?? "") }) : penale ? (penale.alTetto ? tr("penale maturata {importo} (al tetto)", { importo: euro(penale.importo) }) : tr("penale maturata {importo}", { importo: euro(penale.importo) })) : tr("scadenza {data}, penale non indicata", { data: String(dataIt(fineContratto!) ?? "") })}
                />
              )}
              {!costruzione && mostraPicco && numeri.some((x) => x.id === "capitale") && r.permessi.margini && <Numero tipo="capitale" etichetta={tr("Fabbisogno stimato")} valore={euro(di("capitale"))} nota={n.piano?.calendarioCompleto === false ? (n.voci.some((v) => v.importo > 0 && !v.mese) ? tr("completa il calendario del piano") : tr("completa le stime del piano")) : tr("picco di capitale previsto")} />}
              {numeri.some((x) => x.id === "assegnare") && (
                <Numero
                  etichetta={appalto ? tr("Da assegnare") : tr("Stima meno prezzi unità")}
                  valore={euro(t.daAssegnare)}
                  tono={t.daAssegnare !== null && t.daAssegnare < 0 ? "rosso" : undefined}
                  nota={t.daAssegnare === null ? tr("manca il valore") : undefined}
                />
              )}
            </>}
            {r.permessi.margini && mostraMargine && (
              <Numero
                tipo="margine"
                etichetta={piano ? tr("Margine a finire") : tr("Margine dell'operazione")}
                valore={euro(margine)}
                tono={margine !== null && margine < 0 ? "rosso" : margine !== null && margine > 0 ? "verde" : undefined}
                nota={!piano && !quote
                  ? (costiInAttesa ? tr("costi comuni in caricamento") : tr("costi comuni non disponibili"))
                  : senzaCosti
                  ? tr("nessun costo registrato")
                  : piano
                    ? budgetInBozza ? tr("stima dal piano in bozza") : tr("stima dal piano economico")
                    : quote
                      ? (quote.totale > 0 ? tr("{tipo} {margine} − costi comuni {comuni}", { tipo: tr(def.figlia.tante).toLowerCase(), margine: euro(t.margine), comuni: euro(quote.totale) }) : tr("ricavi meno costi registrati"))
                      : undefined}
              />
            )}
          </>}
        </>}
      </FasciaNumeri>}
      </div>
      <div id="generale-numeri-dettaglio" className="generale-hero" hidden={!conDettaglio}>
        {conDettaglio && <>
          <div className="generale-hero-heading">
            <div><h2>{titolo}</h2>{budgetInBozza && <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{tr("Piano in bozza")}</span>}</div>
            <div className="ml-auto flex-wrap justify-end">
          {puoSintetizzare && (
            <button type="button" className={cn("generale-kpi-toggle min-w-28 justify-center", sintetica && "!border-orange-200 !bg-orange-50 !text-orange-700 dark:!bg-orange-500/15 dark:!text-orange-300")}
              aria-controls="generale-numeri-dettaglio"
              onClick={() => setSintesiId(sintetica ? null : r.generale.id)}>
              {sintetica ? tr("Vista completa") : tr("Vista sintetica")}
            </button>
          )}
          {filtri && <InterruttoreIva conIva={pref.scelte.iva} onCambia={iva => pref.cambia({ iva })} etichetta={tr("Importi: con o senza IVA")} />}
          {filtri && immobiliare && pref.scelte.iva && <label className="generale-iva-aliquota">
            {tr("IVA vendite")}
            <select value={pref.scelte.simulazione ?? ""} onChange={e => pref.cambia({ simulazione: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">{tr("dal piano")}</option>
              {ALIQUOTE_IVA.map(a => <option key={a} value={a}>{a}%</option>)}
            </select>
          </label>}
          {filtri && <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="generale-kpi-toggle">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" /> {tr("Opzioni")} <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-[min(80vh,var(--radix-popover-content-available-height))] max-w-[calc(100vw-24px)] overflow-y-auto">
              <FiltriQuadro pref={pref} modello={r.generale.modello} compatto ivaFuori />
            </PopoverContent>
          </Popover>}
          {sintesiVuota && bottone}
            </div>
          </div>
          {costiComuni.errore && (
            <div role="alert" className="generale-kpi-avviso">
              <p>{tr("Costi comuni non disponibili. Il margine complessivo è in attesa di aggiornamento.")}</p>
              <button type="button" className="generale-kpi-toggle" disabled={costiComuni.ricarica} onClick={() => void costiComuni.riprova()}>{tr("Riprova")}</button>
            </div>
          )}

          <div className={cn("generale-numeri-corpo", conLato && "generale-numeri-corpo--due")}>
          {conPrevReale && (
            <QuadroPrevisionale
              n={valori}
              sintetica={sintetica}
              stima={stimaFinale}
              suiCosti={opzioni?.base === "costi"}
              ivaVendite={ivaVendite}
              sviluppo={sviluppo}
              etichettaVendita={nomeVendite}
              incassato={t.incassato}
              origineVendita={ricavoBudget !== null ? tr("dal piano") : r.generale.valore === null ? tr("dalle commesse") : tr("dalla commessa generale")}
              budgetParziale={!budgetCompleto} budgetInBozza={budgetInBozza}
              notaCostiPrevisti={r.permessi.costi ? tr("il piano non ha ancora un budget") : tr("costi non visibili")}
              appalto={appalto}
              spesoInBarra={conBudget && !catena}
              pagatiCosti={n.piano && n.piano.pagatoNoto !== false ? n.piano.confronto.totali.costi.pagato : null}
              linkVendite={linkUnita} linkCosti={linkCosti} linkPiano={linkPiano}
              superficieAMano={puoModificare ? { generaleId: r.generale.id, area: r.generale.dati?.area } : undefined}
            />
          )}
          {(confrontoMargine || rischioAppalto) && <div className="generale-numeri-lato">
          {rischioAppalto && (
            <details open={!telefono} className="text-sm tabular-nums">
              <summary className="cursor-pointer font-medium">Costi e rischio sul margine · {budgetInBozza || !budgetCompleto ? "Stima provvisoria" : "Stima finale"}</summary>
              <div className="my-3 grid gap-2 sm:grid-cols-3">
                <div>Registrati <strong className="block">{euroPreciso(n.piano!.confronto.totali.costi.reale)}</strong></div>
                <div>Da sostenere <strong className="block">{euroPreciso(n.piano!.confronto.totali.costi.aFinire)}</strong></div>
                <div>Stima finale <strong className="block">{euroPreciso(n.piano!.confronto.totali.costi.stima)}</strong></div>
              </div>
              <p className="text-xs">Margine se aumentano solo i costi residui, a ricavi invariati · IVA esclusa</p>
              <div className="my-2 flex flex-wrap gap-2">{[0,5,10,20].map(pct => {
                const tot = n.piano!.confronto.totali;
                const margine = (Math.round(tot.margine.stima*100)-Math.round(tot.costi.aFinire*pct))/100;
                return <span key={pct} className="rounded-md bg-muted px-2 py-1">{pct ? "+"+pct+"%" : "Base"} · <strong>{euroPreciso(margine)}</strong>{margine < 0 ? " · Perdita" : ""}</span>;
              })}</div>
              <Link className="underline" to={base+"?scheda=piano&vista-piano=cassa"}>Simula ritardi negli incassi e fabbisogno di cassa →</Link>
            </details>
          )}
          {confrontoMargine && (() => {
            const tot = n.piano!.confronto.totali;
            const scost = tot.margine.scostamento;
            const pagatiCosti = n.piano!.pagatoNoto !== false ? tot.costi.pagato : null;
            const ripartizione = n.inVista?.criteri && Object.keys(n.inVista.criteri).length ? "Residui comuni ripartiti per categoria." : n.piano!.costiComuni.ripartizione.motivo;
            return (
              <Link to={linkPiano!} title={ripartizione} className="block rounded-md text-sm hover:bg-muted/50 focus-visible:outline focus-visible:outline-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <strong>Margine a fine operazione · {budgetInBozza ? "Bozza" : "Piano"}</strong>
                  <span className="text-xs">Apri il dettaglio del piano →</span>
                </div>
                {sviluppo && budgetCompleto && !baseSviluppo?.pianoCompleto && <p>Completa ricavi e costi a budget per valutare il margine.</p>}
                {!budgetCompleto && <p className="mt-1 text-xs font-medium">Stima provvisoria · mancano voci da quantificare. Il margine può cambiare.</p>}
                {sviluppo && ricavoBudget !== null && r.generale.valore !== null && Math.abs(ricavoBudget - r.generale.valore) >= 0.005 &&
                  <p className="my-2 text-sm">Ricavi a budget {euro(ricavoBudget)} · riferimento generale {euro(r.generale.valore)} · differenza {euro(ricavoBudget - r.generale.valore)}. Verifica le vendite nel piano.</p>}
                {(!sviluppo || baseSviluppo?.pianoCompleto) && tot.ricavi.stima > 0 && tot.costi.stima > 0 &&
                  <div className={cn("mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 tabular-nums", sviluppo || fabbisognoNelMargine && mostraPicco ? "" : "sm:grid-cols-3")}>
                    {(!sviluppo || stimaFinale) && <div><span className="block text-xs">Margine a budget</span>{euro(tot.margine.previsto)}</div>}
                    {(!sviluppo || !stimaFinale) && <div><span className="block text-xs">Stima aggiornata</span><strong>{euro(tot.margine.stima)}</strong></div>}
                    <div><span className="block text-xs">Variazione sul budget</span>
                      <span className={cn(scost < 0 && "generale-negative", scost > 0 && "generale-positive")}>{scost > 0 ? "+" : ""}{euro(scost)}</span></div>
                    {fabbisognoNelMargine && mostraPicco && <div><span className="block text-xs">{tr("Fabbisogno stimato")}</span>{euro(di("capitale"))}</div>}
                  </div>}
                {!sintetica && <p className="mt-1.5 text-xs tabular-nums">Costi registrati {euro(tot.costi.reale)}{pagatiCosti !== null && <> ({tr("di cui pagati {importo}", { importo: euro(pagatiCosti) })})</>} + a finire {euro(tot.costi.aFinire)} = {euro(tot.costi.stima)}.</p>}
              </Link>
            );
          })()}
          </div>}
          </div>

          {/* In costruzione: speso contro lavori fatti, non due barre di cui una sempre al 100%. */}
          {/* La compravendita tiene la sua catena acquisto → lavori → rivendita. */}
          {sintetica ? null : conBudget && !catena ? (
            <SpesaControLavori speso={speso!} budget={budget!} avanzamento={lavori.percento} fasi={lavori.fasi} avviate={lavori.avviate} budgetParziale={!budgetCompleto} budgetInBozza={budgetInBozza} linkCosti={linkCosti} linkPiano={linkPiano} />
          ) : r.permessi.importi && barre.length > 0 && (
            <div className="generale-hero-progress">
              <dl className={cn("space-y-1 lg:grid lg:gap-4 lg:space-y-0", colonne)}>
                {barre.map((riga) => {
                  const q = quota(riga.valore, baseBarre);
                  return (
                    <div key={riga.etichetta} className="grid min-w-0 grid-cols-[6.5rem_1fr] items-center gap-2 text-xs lg:flex lg:flex-col lg:items-stretch lg:gap-0.5">
                      <dt className="generale-progress-label lg:order-1">{riga.etichetta}</dt>
                      <dd className="text-right tabular-nums lg:order-2 lg:flex lg:items-baseline lg:justify-between lg:text-left">
                        <span className="font-medium">{euro(riga.valore)}</span> <span className="generale-progress-percent">{percento(riga.valore !== null && baseBarre !== null && baseBarre > 0 ? riga.valore / baseBarre * 100 : null)}</span>
                      </dd>
                      {/* Da telefono bastano i numeri: la riga resta densa. */}
                      <div className="generale-progress-track h-1.5 overflow-hidden rounded-full max-lg:hidden lg:order-3" aria-hidden="true">
                        <div className={cn("h-full rounded-full", riga.tono)} style={{ width: `${q ?? 0}%` }} />
                      </div>
                    </div>
                  );
                })}
              </dl>
              <div className="generale-hero-note flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px]">
                <span>{tr("Importi al netto dell'IVA.")}</span>
                {immobiliare && !costruzione && t.daAssegnare !== null && r.figlie.length > 0 && (
                  <span>{tr("Differenza ricavi previsti / prezzi unità: {importo}", { importo: euro(t.daAssegnare) })}</span>
                )}
              </div>
            </div>
          )}
        </>}
      </div>
    </section>
  );
}

function Stato({ f }: { f: FigliaGenerale }) {
  if (!f.statoNome) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: f.statoColore ?? "hsl(var(--muted-foreground))" }} aria-hidden="true" />
      <span className="truncate">{f.statoNome}</span>
    </span>
  );
}

function Avanzamento({ valore, fasi, aMisura }: { valore: number; fasi?: number | null; aMisura?: boolean }) {
  // A misura, la barra è il misurato (quello che si fattura); le fasi si dicono accanto se diverse.
  const t = useT();
  const diverse = aMisura && fasi != null && Math.abs(fasi - valore) >= 5;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="h-full rounded-full bg-primary" style={{ width: `${valore}%` }} />
        </div>
        <span className="tabular-nums text-xs">{Math.round(valore)}%{aMisura && <span className="text-muted-foreground"> {t("misurato")}</span>}</span>
      </div>
      {diverse && <span className="text-[11px] text-orange-700" title={t("Le fasi del cantiere dicono un avanzamento diverso dalle misure contabilizzate")}>{t("fasi in cantiere {perc}%", { perc: Math.round(fasi!) })}</span>}
    </div>
  );
}

function TabellaFiglie({ r, t, figlie, urlAmbito, puoModificare, quote, costiInAttesa, analisi, compatta }: {
  r: RiepilogoGenerale; t: TotaliGenerale; figlie: FigliaGenerale[]; urlAmbito: (id: string) => string;
  puoModificare: boolean; quote: QuoteCostiComuni | null; costiInAttesa: boolean; analisi: boolean; compatta: boolean;
}) {
  // Il margine di ogni commessa è «pieno»: meno la sua quota dei costi comuni, se ce ne sono.
  const tr = useT();
  const conQuote = !!quote && quote.totale > 0;
  const pieno = (f: FigliaGenerale) => (!quote || f.margine === null ? null : f.margine - (quote.perFiglia.get(f.id)?.importo ?? 0));
  const statoMargine = costiInAttesa ? tr("In caricamento") : tr("Non disponibile");
  const [azione, setAzione] = useState<{ figlia: FigliaGenerale; tipo: AzioneFiglia } | null>(null);
  const def = DEFINIZIONI_MODELLI[r.generale.modello];
  const importi = !compatta && r.permessi.importi;
  const margini = !compatta && analisi && r.permessi.margini;
  return (
    <div className="overflow-x-auto">
      {azione && (
        <SpostaFigliaDialog riepilogo={r} totali={t} figlia={azione.figlia} azione={azione.tipo} onClose={() => setAzione(null)} />
      )}
      <table className={cn("w-full text-sm", compatta && "generale-lavori-compatti")}>
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-3 py-1.5 font-medium">{r.generale.modello === "appalto" ? tr("Commessa") : tr(def.figlia.tante)}</th>
            <th className="px-2 py-2 font-medium">{analisi ? tr("Stato") : tr("Stato vendita")}</th>
            <th className="px-2 py-2 font-medium">{tr("Cantiere")}</th>
            {analisi && <th className="px-2 py-2 font-medium">{tr("Avanzamento")}</th>}
            {importi && <th className="px-2 py-2 text-right font-medium">{tr("Importo")}</th>}
            {importi && analisi && <th className="px-2 py-2 text-right font-medium">{tr("Eseguito")}</th>}
            {importi && <th className="px-2 py-2 text-right font-medium">{tr("Fatturato")}</th>}
            {importi && <th className="px-2 py-2 text-right font-medium">{tr("Incassato")}</th>}
            {margini && <th className="px-2 py-2 text-right font-medium" title={conQuote ? tr("Ricavi meno i costi registrati finora. {motivo}", { motivo: quote!.motivo }) : tr("Ricavi meno i costi registrati finora")}>{tr("Margine a oggi")}</th>}
            {puoModificare && <th className="w-10 px-2 py-2"><span className="sr-only">{tr("Azioni")}</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {figlie.map((f) => (
            <tr key={f.id} className="hover:bg-muted/40">
              <td className="max-w-[22rem] px-3 py-1">
                <Link to={`/azienda/ordini/${f.id}`} title={f.indirizzo ?? undefined} className={cn("flex min-w-0 items-baseline gap-1.5 whitespace-nowrap hover:underline", compatta && "generale-link-lavoro")}>
                  <span className="truncate font-medium" dir="auto">{f.nome}</span>
                  {f.codice && <span className="shrink-0 text-xs text-muted-foreground">{f.codice}</span>}
                  {compatta && <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />}
                </Link>
              </td>
              <td className="max-w-[10rem] px-2 py-1 text-xs">{analisi ? <Stato f={f} /> : <StatoCommerciale stato={f.statoVendita} />}</td>
              <td className="px-2 py-1">
                <Link to={urlAmbito(f.id)} aria-label={tr("Cantiere di {nome}", { nome: String(f.nome ?? "") })}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  <HardHat className="size-3" aria-hidden="true" /> {tr("Cantiere")}
                </Link>
              </td>
              {analisi && <td className="px-2 py-1"><Avanzamento valore={f.avanzamento} fasi={f.avanzamentoFasi} aMisura={f.aMisura} /></td>}
              {importi && <td className="px-2 py-1 text-right tabular-nums">{euro(f.importo)}</td>}
              {importi && analisi && <td className="px-2 py-1 text-right tabular-nums">{euro(f.eseguito)}</td>}
              {importi && <td className="px-2 py-1 text-right tabular-nums">{euro(f.fatturato)}</td>}
              {importi && <td className="px-2 py-1 text-right tabular-nums">{euro(f.incassato)}</td>}
              {margini && (
                <td
                  className={cn("px-2 py-1 text-right tabular-nums", (pieno(f) ?? 0) < 0 && "text-destructive")}
                  title={conQuote && f.margine !== null ? tr("Margine diretto {margine} − quota costi comuni {quota}", { margine: euro(f.margine), quota: euro(quote!.perFiglia.get(f.id)?.importo ?? 0) }) : undefined}
                >
                  {/* Senza costi registrati il margine sarebbe tutto il ricavo: meglio dirlo. */}
                  {!quote
                    ? <span className="text-xs text-muted-foreground">{statoMargine}</span>
                    : f.costo === 0 && !conQuote ? <span className="text-xs text-muted-foreground">{tr("costi da registrare")}</span> : euro(pieno(f))}
                  {conQuote && f.margine !== null && !f.divisa && (
                    <span className="block text-[11px] text-muted-foreground">{tr("quota comuni −{importo}", { importo: euro(quote!.perFiglia.get(f.id)?.importo ?? 0) })}</span>
                  )}
                </td>
              )}
              {puoModificare && (
                <td className="px-2 py-1">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={tr("Azioni per {nome}", { nome: f.codice ?? f.nome })}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild><Link to={`/azienda/ordini/${f.id}`}>{tr("Apri")}</Link></DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setAzione({ figlia: f, tipo: "sposta" })}>
                        <ArrowRightLeft className="mr-2 h-4 w-4" /> {tr("Sposta in un'altra generale")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setAzione({ figlia: f, tipo: "togli" })}>
                        <Unlink className="mr-2 h-4 w-4" /> {tr("Togli da questa generale")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {!compatta && r.figlie.length > 1 && (
          <tfoot>
            <tr className="border-t bg-muted/30 text-sm font-medium">
              <td className="px-4 py-2">{figlie.length < r.figlie.length ? tr("Totale dell’operazione") : tr("Totale")}</td>
              <td className="px-2 py-2" />
              {analisi && <td className="px-2 py-2"><Avanzamento valore={t.avanzamento} /></td>}
              {importi && <td className="px-2 py-2 text-right tabular-nums">{euro(t.assegnato)}</td>}
              {importi && analisi && <td className="px-2 py-2 text-right tabular-nums">{euro(t.eseguito)}</td>}
              {importi && <td className="px-2 py-2 text-right tabular-nums">{euro(t.fatturato)}</td>}
              {importi && <td className="px-2 py-2 text-right tabular-nums">{euro(t.incassato)}</td>}
              {margini && (() => {
                if (!quote) return <td className="px-2 py-2 text-right text-xs font-normal text-muted-foreground">{statoMargine}</td>;
                const totale = t.margine !== null && conQuote ? t.margine - quote!.totale : t.margine;
                if (t.costo === 0 && !conQuote) return <td className="px-2 py-2 text-right text-xs font-normal text-muted-foreground">—</td>;
                return <td className={cn("px-2 py-2 text-right tabular-nums", totale !== null && totale < 0 && "text-destructive")}>{euro(totale)}</td>;
              })()}
              {puoModificare && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function StatoCommerciale({ stato }: { stato?: string | null }) {
  const t = useT();
  const nomi: Record<string, string> = { libera: "Libera", prenotata: "Prenotata", compromesso: "Compromesso", rogitata: "Rogitata", divisa: "Divisa" };
  const stile = STATI_VENDITA.includes(stato as StatoVendita) ? STILE_STATO[stato as StatoVendita] : null;
  return <span className={cn("generale-sale-badge", stile?.casella ?? "bg-muted text-muted-foreground")}><span className={cn("h-1.5 w-1.5 rounded-full", stile?.punto ?? "bg-muted-foreground")} aria-hidden="true" />{stato ? (nomi[stato] ? t(nomi[stato]) : t("Da verificare")) : t("Da definire")}</span>;
}

/** Da telefono: una riga per commessa, con i due numeri che servono. */
function FigliaCard({ f, permessi, commerciale = false }: { f: FigliaGenerale; permessi: RiepilogoGenerale["permessi"]; commerciale?: boolean }) {
  return (
    <li>
      <Link to={`/azienda/ordini/${f.id}`} className="flex items-center gap-3 px-4 py-2.5 active:bg-muted/60">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{f.nome}</p>
          <p className="truncate text-xs text-muted-foreground">
            {[f.codice, commerciale ? null : f.statoNome].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {commerciale && permessi.importi && <p className="text-sm tabular-nums">{euro(f.importo)}</p>}
          {commerciale ? <StatoCommerciale stato={f.statoVendita} /> : <p className="text-xs tabular-nums text-muted-foreground">{Math.round(f.avanzamento)}%</p>}
        </div>
        {!commerciale && <ArrowUpRight className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
      </Link>
    </li>
  );
}
