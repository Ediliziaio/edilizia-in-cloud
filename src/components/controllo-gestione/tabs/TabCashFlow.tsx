/**
 * Scheda Cash Flow del Controllo di gestione: il RENDICONTO DI CASSA in una sola tabella.
 *
 * Colonne: i 12 mesi dell'anno + totale. Mesi passati = consuntivo (prima nota), mese in corso =
 * registrato fino a oggi + previsto, mesi futuri = previsione (stesso motore e stesse ipotesi
 * della pagina Previsionale). Righe a gruppi: saldo iniziale, incassi, uscite della gestione,
 * flusso operativo, investimenti, finanziamenti, flusso netto, saldo finale.
 * Un clic su un importo apre i movimenti che lo compongono.
 *
 * Dal 15/11/2026 la tabella si legge per le CATEGORIE del catalogo dell'azienda
 * (lo standard dell'Excel, modificabile in Configurazione e in Tesoreria):
 * area → categoria → voce. La vista «Riassunto» mostra le righe di prima.
 */
import { Dato } from "@/components/shared/FasciaNumeri";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import type { Tabella } from "@/lib/controlloGestione/esportaTutto";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Plus, Tags } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { Risposta, type DatiRisposta } from "@/components/controllo-gestione/ui/Risposta";
import { ExportButton } from "@/components/controllo-gestione/ui/ExportButton";
import { CashFlowManualiEditor } from "@/components/controllo-gestione/CashFlowManualiEditor";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { euroIntero } from "@/lib/controlloGestione/formatoCG";
import { useRendicontoCassa } from "@/hooks/controlloGestione/useRendicontoCassa";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { ClassificaMovimentiDialog } from "@/components/controllo-gestione/ClassificaMovimentiDialog";
import { GraficiCassa } from "@/components/controllo-gestione/cashflow/GraficiCassa";
import { cn } from "@/lib/utils";
import {
  costruisciRendiconto,
  dettagliCella,
  etichettaVoce,
  righeEsportazione,
  vociDelGruppo,
  type DettaglioCella,
  type IpotesiRendiconto,
  type RendicontoCassa,
  type TipoColonna,
} from "@/lib/controlloGestione/rendicontoCassa";
import { GRUPPI_CASSA, VOCE_PER_CHIAVE, type GruppoCassa, type VoceCassa } from "@/lib/controlloGestione/vociCassa";
import { qualitaClassificazione, righeEsportazioneCategorie, totaliPerChiave, vistaPerCategorie, type AreaCassa } from "@/lib/controlloGestione/rendicontoCategorie";
import { useCatalogoCassa } from "@/lib/finance/cassaVoci";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { AVVISO, Button, StrisciaNumeri, FISSA_FORTE } from "@/components/controllo-gestione/ui/stile";

interface Props {
  anno: number;
}

const MESI = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];
const MESI_LUNGHI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const ETICHETTA_COLONNA: Record<TipoColonna, string> = {
  consuntivo: "Consuntivo",
  "in-corso": "In corso",
  previsione: "Previsione",
};
const SFONDO_COLONNA: Record<TipoColonna, string> = {
  consuntivo: "",
  "in-corso": "bg-primary/5",
  previsione: "bg-muted/40",
};

/** Stessa soglia di attenzione della pagina Previsionale (salvata su questo dispositivo). */
const SOGLIA_PREDEFINITA = 500000;
function sogliaSalvata(companyId: string | null | undefined): number {
  if (!companyId) return SOGLIA_PREDEFINITA;
  try {
    const v = localStorage.getItem(`forecast-threshold-v1:${companyId}`);
    if (v != null && Number(v) >= 0) return Number(v);
  } catch {
    /* preferenza facoltativa */
  }
  return SOGLIA_PREDEFINITA;
}

const euro = (cents: number | null | undefined) => (cents == null ? "—" : euroIntero(cents / 100));
const data = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(intlCampo());

/** Cosa mostra il pannello laterale. */
interface Selezione {
  titolo: string;
  voci: VoceCassa[];
  mese: number | null;
  /** Vista per categorie: i movimenti della riga, già scelti (si filtrano per mese). */
  righe?: DettaglioCella[];
  daClassificare?: boolean;
}

type Vista = "categorie" | "riassunto";
const CHIAVE_VISTA = "eic:cashflow-vista:v1";
function vistaSalvata(): Vista {
  try {
    return localStorage.getItem(CHIAVE_VISTA) === "riassunto" ? "riassunto" : "categorie";
  } catch {
    return "categorie";
  }
}

export function TabCashFlow({ anno }: Props) {
  const t = useT();
  const q = useRendicontoCassa(anno);
  const companyId = useEffectiveCompanyId();
  const isMobile = useIsMobile();
  const [ipotesi, setIpotesi] = useState<IpotesiRendiconto>({
    includeOverdueIncome: false,
    includeOverdueExpense: false,
    includeEstimates: true,
  });
  const [chiusi, setChiusi] = useState<Set<GruppoCassa>>(() => new Set());
  const [selezione, setSelezione] = useState<Selezione | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [classifica, setClassifica] = useState(false);
  const [vista, setVistaStato] = useState<Vista>(vistaSalvata);
  const [aree, setAreeChiuse] = useState<Set<string>>(() => new Set());
  const setVista = (v: Vista) => {
    setVistaStato(v);
    try { localStorage.setItem(CHIAVE_VISTA, v); } catch { /* preferenza facoltativa */ }
  };
  const catalogo = useCatalogoCassa(companyId);
  const qPrima = useRendicontoCassa(anno - 1, !!q.data && vista === "categorie" && !!catalogo.data?.length);
  const permessi = usePermissions();
  const soglia = useMemo(() => sogliaSalvata(companyId), [companyId]);

  const r = useMemo<RendicontoCassa | null>(() => {
    if (!q.data) return null;
    return costruisciRendiconto({
      anno,
      today: q.data.today,
      saldoOggiCents: q.data.saldoOggiCents,
      saldoFonte: q.data.saldoFonte,
      saldoAggiornatoAl: q.data.saldoAggiornatoAl,
      registrati: q.data.registrati,
      flussoDopoAnnoCents: q.data.flussoDopoAnnoCents,
      previsti: q.data.previsti,
      manuali: q.data.manuali,
      mutui: q.data.mutui,
      ipotesi,
      sogliaCents: soglia,
      bancaNonRegistrati: q.data.bancaNonRegistrati,
    });
  }, [q.data, anno, ipotesi, soglia]);
  const perCategorie = useMemo<AreaCassa[] | null>(
    () => (r && catalogo.data?.length ? vistaPerCategorie(r, catalogo.data) : null),
    [r, catalogo.data],
  );
  const confronto = useMemo(() => {
    if (vista !== "categorie" || !qPrima.data || !catalogo.data?.length) return null;
    const rp = costruisciRendiconto({
      anno: anno - 1,
      today: qPrima.data.today,
      saldoOggiCents: qPrima.data.saldoOggiCents,
      saldoFonte: qPrima.data.saldoFonte,
      registrati: qPrima.data.registrati,
      flussoDopoAnnoCents: qPrima.data.flussoDopoAnnoCents,
      previsti: null,
      ipotesi,
      sogliaCents: soglia,
    });
    // Un anno senza movimenti non è un confronto: colonna nascosta.
    if (!rp.dettagli.size) return null;
    return { anno: anno - 1, totali: totaliPerChiave(vistaPerCategorie(rp, catalogo.data)), netto: rp.flussoNetto.reduce((x, c) => x + c, 0) };
  }, [vista, qPrima.data, catalogo.data, anno, ipotesi, soglia]);
  const qualita = useMemo(() => (r ? qualitaClassificazione(r) : null), [r]);
  // Senza catalogo (non ancora letto o non disponibile) resta il riassunto.
  const vistaAttiva: Vista = vista === "categorie" && perCategorie ? "categorie" : "riassunto";

  if (q.isLoading && q.anteprima) {
    const { bancaForseDoppi } = q.anteprima;
    const registrato = costruisciRendiconto({ ...q.anteprima, anno, ipotesi });
    if (!registrato.registratiScartati && (registrato.entrateRegistrate.some(Boolean) || registrato.usciteRegistrate.some(Boolean))) {
      const entrate = registrato.entrateRegistrate.reduce((a, b) => a + b, 0);
      const uscite = registrato.usciteRegistrate.reduce((a, b) => a + b, 0);
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
            <strong>{t("Consuntivo")} · {anno}</strong>
            <span className="text-muted-foreground">{t("Previsionale")} · {t("Aggiornamento in corso")}</span>
          </div>
          {bancaForseDoppi.numero > 0 && (
            <p role="alert" className={AVVISO}>
              {t("{numero} movimenti da verificare per una possibile doppia registrazione (netto {cents}). I totali includono entrambe le righe fino al collegamento.", { numero: String(bancaForseDoppi.numero ?? ""), cents: euro(bancaForseDoppi.cents) })}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Riquadro label={t("Entrate")} value={euro(entrate)} />
            <Riquadro label={t("Uscite")} value={euro(uscite)} />
            <Riquadro label={t("Flusso netto")} value={euro(entrate - uscite)} />
          </div>
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      );
    }
  }
  if (q.isLoading)
    return (
      <div className="space-y-3" role="status">
        <p className="text-sm text-muted-foreground">{t("Caricamento del rendiconto di cassa")} · {anno}</p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  if (q.isError)
    return (
      <div className="space-y-2">
        <ErrorBlock onRetry={() => q.refetch()} />
        <p className="text-sm text-muted-foreground">
          {q.error instanceof Error ? q.error.message : t("Riprova tra poco.")}
        </p>
      </div>
    );
  if (!r || !q.data) return null;

  const haPrevisione = r.colonne.some((c) => c.tipo !== "consuntivo");
  const linkPrevisionale = (() => {
    const p = new URLSearchParams();
    if (ipotesi.includeOverdueIncome) p.set("incassi-scaduti", "1");
    if (ipotesi.includeOverdueExpense) p.set("uscite-scadute", "1");
    if (!ipotesi.includeEstimates) p.set("stime", "0");
    const s = p.toString();
    return `/azienda/previsionale${s ? `?${s}` : ""}`;
  })();
  const apri = (titolo: string, voci: VoceCassa[], mese: number | null) => setSelezione({ titolo, voci, mese });
  const apriRighe = (titolo: string, righe: DettaglioCella[], mese: number | null, daClassificare = false) =>
    setSelezione({ titolo, voci: [], mese, righe, daClassificare });
  const toggleArea = (k: string) =>
    setAreeChiuse((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const toggleGruppo = (g: GruppoCassa) =>
    setChiusi((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });

  // Lo stesso prospetto per «Scarica» (CSV, PDF, JSON), come lo si vede.
  const tabelleCassa = (): Tabella[] => {
    const righe = vistaAttiva === "categorie" && perCategorie ? righeEsportazioneCategorie(r, perCategorie) : righeEsportazione(r);
    return [{
      titolo: `Rendiconto di cassa ${anno}`,
      colonne: [vistaAttiva === "categorie" ? "Categoria" : "Voce",
        ...r.colonne.map((c) => `${MESI[c.mese - 1]} (${ETICHETTA_COLONNA[c.tipo]})`), `Totale ${anno}`],
      righe: righe.map((riga) => [riga.voce, ...riga.valori, riga.totale]),
    }];
  };

  const esporta = async () => {
    const righe = vistaAttiva === "categorie" && perCategorie ? righeEsportazioneCategorie(r, perCategorie) : righeEsportazione(r);
    await exportXlsx({
      filename: `rendiconto_cassa_${anno}.xlsx`,
      brand: { title: "Rendiconto di cassa", subtitle: `Anno ${anno} · importi in euro` },
      sheets: [
        {
          name: `Cassa ${anno}`,
          columns: [
            { header: vistaAttiva === "categorie" ? "Categoria" : "Voce", key: "voce", width: 46 },
            ...r.colonne.map((c) => ({
              header: `${MESI[c.mese - 1]} (${ETICHETTA_COLONNA[c.tipo]})`,
              key: `m${c.mese}`,
              width: 16,
              type: "number" as const,
            })),
            { header: `Totale ${anno}`, key: "totale", width: 16, type: "number" as const },
          ],
          rows: righe.map((riga) => ({
            voce: riga.voce,
            ...Object.fromEntries(riga.valori.map((v, i) => [`m${i + 1}`, v])),
            totale: riga.totale,
          })),
        },
      ],
    });
  };

  return (
    <div className="space-y-4">
      {q.data.fontiNonLette.length > 0 && (
        <p role="alert" className={AVVISO}>{t("Non è stato possibile leggere: {fontiNonLette}. I numeri riguardano solo il resto.", { fontiNonLette: q.data.fontiNonLette.join(", ") })}</p>
      )}
      {q.data.avvisoSaldo && <p role="alert" className={AVVISO}>{q.data.avvisoSaldo}</p>}

      <Risposta {...rispostaCassa(r, haPrevisione, t)} />
      <Riquadri r={r} haPrevisione={haPrevisione} dopo={q.data.saldoDopoMovimenti ? { cents: q.data.saldoDopoCents ?? 0, n: q.data.saldoDopoMovimenti, banca: q.data.saldoBancaCents ?? null } : null} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {haPrevisione ? (
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <legend className="sr-only">{t("Ipotesi della previsione")}</legend>
            <Interruttore
              id="cf-incassi-scaduti"
              label={t("Includi incassi scaduti")}
              checked={ipotesi.includeOverdueIncome}
              onChange={(v) => setIpotesi((i) => ({ ...i, includeOverdueIncome: v }))}
            />
            <Interruttore
              id="cf-uscite-scadute"
              label={t("Includi uscite scadute")}
              checked={ipotesi.includeOverdueExpense}
              onChange={(v) => setIpotesi((i) => ({ ...i, includeOverdueExpense: v }))}
            />
            <Interruttore
              id="cf-stime"
              label={t("Includi stime")}
              checked={ipotesi.includeEstimates}
              onChange={(v) => setIpotesi((i) => ({ ...i, includeEstimates: v }))}
            />
          </fieldset>
        ) : (
          <p className="text-sm text-muted-foreground">{t("Il {anno} è chiuso: tutti i mesi sono a consuntivo.", { anno: String(anno ?? "") })}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {perCategorie && !isMobile && (
            <div role="group" aria-label={t("Come leggere la tabella")} className="inline-flex rounded-lg bg-muted p-0.5">
              {([["categorie", "Per categorie"], ["riassunto", "Riassunto"]] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={vistaAttiva === k}
                  onClick={() => setVista(k)}
                  className={cn("h-7 rounded-md px-3 text-xs font-medium transition-colors", vistaAttiva === k ? "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/40" : "text-muted-foreground hover:text-foreground")}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          )}
          {companyId && permessi.canViewTesoreria && (
            <Button
              size="sm"
              variant={r.nonClassificati.numero ? "default" : "outline"}
              onClick={() => setClassifica(true)}
              title={t("Assegna le categorie ai movimenti di banca")}
            >
              <Tags className="h-4 w-4" />
              {t("Classifica movimenti")}
              {r.nonClassificati.numero > 0 && (
                <span className="ml-2 rounded-full bg-background/20 px-1.5 text-xs tabular-nums">{r.nonClassificati.numero}</span>
              )}
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to={linkPrevisionale}>
              <ExternalLink className="h-4 w-4" />
              {t("Apri il previsionale completo")}
            </Link>
          </Button>
          <span className="contents max-sm:hidden">
            <ExportButton onExport={esporta} />
            <EsportaMenu anno={anno} sezioni={[]} titolo="Rendiconto di cassa" tabelleExtra={tabelleCassa} />
          </span>
          {haPrevisione && (
            <Button size="sm" variant="outline" onClick={() => setEditorOpen(true)} className="max-sm:hidden">
              <Plus className="h-4 w-4" />
              {t("Voci manuali")}
            </Button>
          )}
        </div>
      </div>

      <Avvisi r={r} onIncludiGiaInBanca={() => setIpotesi((i) => ({ ...i, includeGiaInBanca: true }))} daBanca={q.data.daBanca} bancaForseDoppi={q.data.bancaForseDoppi} onClassifica={permessi.canViewTesoreria ? () => setClassifica(true) : undefined} />

      <GraficiCassa r={r} onApriMese={(mese) => apri(t("Movimenti di {mese} {anno}", { mese: t(MESI_LUNGHI[mese - 1]), anno: r.anno }), r.vociVisibili, mese)} />

      {isMobile ? (
        <VistaMese r={r} onApri={apri} />
      ) : vistaAttiva === "categorie" && perCategorie ? (
        <>
          {qualita && qualita.totale > 0 && (
            <QualitaClassificazione q={qualita} onClassifica={permessi.canViewTesoreria && companyId ? () => setClassifica(true) : undefined} />
          )}
          <TabellaCategorie r={r} aree={perCategorie} chiuse={aree} onToggle={toggleArea} onApri={apriRighe} confronto={confronto} />
        </>
      ) : (
        <TabellaRendiconto r={r} chiusi={chiusi} onToggle={toggleGruppo} onApri={apri} />
      )}

      <DettaglioSheet
        r={r}
        selezione={selezione}
        onClose={() => setSelezione(null)}
        onClassifica={permessi.canViewTesoreria ? () => { setSelezione(null); setClassifica(true); } : undefined}
      />
      {classifica && companyId && (
        <ClassificaMovimentiDialog
          open={classifica}
          onOpenChange={setClassifica}
          company={companyId}
          anno={anno}
          puoModificare={permessi.canReconcileBankTransactions}
        />
      )}
      {haPrevisione && <CashFlowManualiEditor open={editorOpen} onOpenChange={setEditorOpen} anno={anno} />}
    </div>
  );
}

/** «Quanti soldi ho e quanti ne avrò?» in una frase, coi numeri della fascia. */
function rispostaCassa(r: RendicontoCassa, haPrevisione: boolean, t: (testo: string, valori?: Record<string, string | number>) => string): DatiRisposta {
  const { saldoOggi, saldoFineAnno, minimo } = r.kpi;
  if (!haPrevisione) return saldoFineAnno == null
    ? { tono: "manca", frase: t("Manca il saldo dei conti."), to: "/azienda/tesoreria", cta: t("Inseriscilo in Tesoreria") }
    : { tono: saldoFineAnno < 0 ? "male" : "bene", frase: t("Il {anno} si è chiuso con {importo} in cassa.", { anno: r.anno, importo: euro(saldoFineAnno) }) };
  if (saldoOggi == null) return { tono: "manca", frase: t("Manca il saldo dei conti."), to: "/azienda/tesoreria", cta: t("Inseriscilo in Tesoreria") };
  const sotto = minimo != null && minimo.cents < 0;
  return {
    tono: saldoOggi < 0 || sotto ? "male" : minimo != null && minimo.cents < r.sogliaCents ? "attenzione" : "bene",
    frase: saldoOggi < 0 ? t("Oggi i conti sono sotto di {importo}.", { importo: euro(-saldoOggi) })
      : sotto ? t("Oggi hai {importo}, ma il {data} vai sotto di {sotto}.", { importo: euro(saldoOggi), data: data(minimo.data), sotto: euro(-minimo.cents) })
      : t("Oggi hai {importo} sui conti.", { importo: euro(saldoOggi) }),
    perche: saldoFineAnno != null ? t("A fine anno ne prevedi {importo}.", { importo: euro(saldoFineAnno) }) : undefined,
  };
}

function Interruttore({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

// ── Riquadri ────────────────────────────────────────────────────────────────

function Riquadri({ r, haPrevisione, dopo }: { r: RendicontoCassa; haPrevisione: boolean; dopo: { cents: number; n: number; banca: number | null } | null }) {
  const t = useT();
  const { kpi, saldo } = r;
  const fonte =
    saldo.fonte === "banca"
      ? dopo && saldo.aggiornatoAl
        // 15/11/2026: il saldo dei conti è vecchio: si dice da dove viene il numero di oggi.
        ? t("Conti al {data} {banca} {segno} {importo} registrati dopo ({n})", { data: data(saldo.aggiornatoAl.slice(0, 10)), banca: euro(dopo.banca), segno: dopo.cents >= 0 ? "+" : "−", importo: euro(Math.abs(dopo.cents)), n: dopo.n })
        : saldo.aggiornatoAl ? t("Conti in Tesoreria · al {data}", { data: data(saldo.aggiornatoAl.slice(0, 10)) }) : t("Conti in Tesoreria")
      : saldo.fonte === "prima-nota"
        ? t("Dalla prima nota (nessun conto)")
        : t("Manca il saldo dei conti");
  const sottoSoglia = kpi.minimo != null && kpi.minimo.cents < r.sogliaCents;
  return (
    <StrisciaNumeri>
      <Riquadro label={t("Saldo di cassa oggi")} value={euro(kpi.saldoOggi)} sub={fonte} />
      <Riquadro
        label={t("Flusso operativo {anno}", { anno: String(r.anno ?? "") })}
        value={euro(kpi.flussoOperativoAnno)}
        sub={t("Incassi meno uscite della gestione")}
        tone={kpi.flussoOperativoAnno < 0 ? "red" : "neutral"}
      />
      <Riquadro
        label={haPrevisione ? t("Punto più basso previsto") : t("Saldo più basso a fine mese")}
        value={kpi.minimo ? euro(kpi.minimo.cents) : "—"}
        sub={kpi.minimo
          ? `${kpi.minimo.giornaliero ? t("il {data}", { data: data(kpi.minimo.data) }) : t("a fine {mese}", { mese: t(MESI_LUNGHI[Number(kpi.minimo.data.slice(5, 7)) - 1]) })}${sottoSoglia ? ` ${t("· sotto la soglia di {importo}", { importo: euro(r.sogliaCents) })}` : ""}`
          : t("Saldo non disponibile")}
        tone={kpi.minimo && kpi.minimo.cents < 0 ? "red" : sottoSoglia ? "amber" : "neutral"}
      />
      <Riquadro
        label={haPrevisione ? t("Saldo previsto a fine {anno}", { anno: String(r.anno ?? "") }) : t("Saldo a fine {anno}", { anno: String(r.anno ?? "") })}
        value={euro(kpi.saldoFineAnno)}
        sub={saldo.ricostruito && !haPrevisione ? t("Ricostruito dal saldo di oggi") : undefined}
        tone={kpi.saldoFineAnno != null && kpi.saldoFineAnno < 0 ? "red" : "neutral"}
      />
    </StrisciaNumeri>
  );
}

function Riquadro({ label, value, sub, tone = "neutral" }: { label: string; value: string; sub?: string; tone?: "neutral" | "red" | "amber" }) {
  return <Dato nome={label} valore={value} nota={sub} tono={tone === "red" ? "urgente" : tone === "amber" ? "fare" : undefined} />;
}

// ── Avvisi ──────────────────────────────────────────────────────────────────

function Avvisi({ r, daBanca, bancaForseDoppi, onClassifica, onIncludiGiaInBanca }: {
  r: RendicontoCassa;
  onIncludiGiaInBanca?: () => void;
  daBanca?: number;
  bancaForseDoppi?: { numero: number; cents: number };
  onClassifica?: () => void;
}) {
  const t = useT();
  const righe: { chiave: string; testo: ReactNode }[] = [];
  if (r.saldo.avviso) righe.push({ chiave: "saldo", testo: r.saldo.avviso });
  else if (r.saldo.ricostruito)
    righe.push({
      chiave: "ricostruito",
      testo: t(
        "Il saldo dei mesi passati è ricostruito all'indietro: saldo dei conti di oggi meno i movimenti registrati in prima nota dopo quella data. Se in prima nota manca qualche movimento di banca, è un valore indicativo."),
    });
  const e = r.esclusi;
  if (e.incassiScaduti.numero)
    righe.push({ chiave: "inc", testo: <>{t("{numero} incassi già scaduti per {cents} sono fuori dalla previsione: li conti solo se accendi «Includi incassi scaduti».", { numero: String(e.incassiScaduti.numero ?? ""), cents: euro(e.incassiScaduti.cents) })}</> });
  if (e.usciteScadute.numero)
    righe.push({ chiave: "usc", testo: <>{t("{n} pagamenti scaduti e non segnati pagati per {importo}: spesso sono già pagati, controllali nel", { n: e.usciteScadute.numero, importo: euro(-e.usciteScadute.cents) })} <Link className="font-medium underline" to="/azienda/previsionale?uscite-scadute=1">{t("Previsionale")}</Link>.</> });
  if (e.stime.numero)
    righe.push({ chiave: "stime", testo: <>{t("{numero} stime (netto {cents}) sono fuori perché hai spento «Includi stime».", { numero: String(e.stime.numero ?? ""), cents: euro(e.stime.cents) })}</> });
  if (e.senzaData.numero)
    righe.push({ chiave: "data", testo: <>{t("{numero} movimenti senza data (netto {cents}): mettigli una data per vederli nel mese giusto.", { numero: String(e.senzaData.numero ?? ""), cents: euro(e.senzaData.cents) })}</> });
  if (e.giaInBanca.numero)
    righe.push({
      chiave: "gia-in-banca",
      testo: (
        <>
          {(e.giaInBanca.numero === 1 ? t("{n} previsto sembra già arrivato in banca (netto {importo}): stesso importo e stessa controparte di un movimento non ancora registrato. Non li conto due volte", { n: e.giaInBanca.numero, importo: euro(e.giaInBanca.cents) }) : t("{n} previsti sembrano già arrivati in banca (netto {importo}): stesso importo e stessa controparte di un movimento non ancora registrato. Non li conto due volte", { n: e.giaInBanca.numero, importo: euro(e.giaInBanca.cents) }))}
          {": "}
          {e.giaInBanca.coppie.slice(0, 5).map((c, i) => (
            <span key={c.previsto.id}>
              {i ? "; " : ""}«{c.previsto.descrizione}» ↔ <Link className="underline" to={`/azienda/tesoreria?tab=transazioni&movimento=${c.banca.id}`}>{t("movimento del {data}", { data: String(data(c.banca.data) ?? "") })}</Link>
            </span>
          ))}
          {e.giaInBanca.numero > 5 ? "…" : ""}.{" "}{t("Collegali in Tesoreria per chiudere la scadenza.")}{" "}
          {onIncludiGiaInBanca && <button type="button" className="font-medium underline" onClick={onIncludiGiaInBanca}>{t("Contali lo stesso")}</button>}
        </>
      ),
    });
  if (e.forseDoppi.numero)
    righe.push({ chiave: "doppi", testo: <>{t("{numero} movimenti da verificare per una possibile doppia registrazione (netto {cents}). I totali includono entrambe le righe fino al collegamento.", { numero: String(e.forseDoppi.numero ?? ""), cents: euro(e.forseDoppi.cents) })}</> });
  if (r.nonClassificati.numero)
    righe.push({
      chiave: "nc",
      testo: (
        <>
          {t("{n} movimenti senza categoria ({importo}) sono nelle righe «Da classificare»: contano nel saldo e nei totali, ma non in una categoria.", { n: r.nonClassificati.numero, importo: euro(r.nonClassificati.cents) })}{" "}
          {onClassifica ? (
            <button type="button" className="font-medium underline" onClick={onClassifica}>{t("Classificali")}</button>
          ) : (
            <Link className="font-medium underline" to="/azienda/prima-nota">{t("Dagli una categoria in Prima nota")}</Link>
          )}.
        </>
      ),
    });
  if (daBanca)
    righe.push({ chiave: "banca", testo: t("{n} movimenti di banca non ancora registrati in prima nota sono contati nel consuntivo: sono soldi già passati dal conto.", { n: daBanca }) });
  if (bancaForseDoppi?.numero)
    righe.push({ chiave: "banca-doppi", testo: <>{t("{numero} movimenti da verificare per una possibile doppia registrazione (netto {cents}). I totali includono entrambe le righe fino al collegamento.", { numero: String(bancaForseDoppi.numero ?? ""), cents: euro(bancaForseDoppi.cents) })}</> });
  if (r.registratiScartati)
    righe.push({ chiave: "scartati", testo: t("{n} movimenti di prima nota con importo o data da verificare non sono contati.", { n: r.registratiScartati }) });
  if (r.registratiFuturi)
    righe.push({ chiave: "futuri", testo: t("{n} movimenti di prima nota con data futura non sono contati come registrati.", { n: r.registratiFuturi }) });
  if (r.mutuiGiaPrevisti)
    righe.push({ chiave: "mutui", testo: t("Le rate dei mutui sembrano già tra le spese previste: non le aggiungo una seconda volta.") });
  if (!righe.length) return null;
  return (
    <details className="rounded-lg border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("Come leggere i numeri ({n})", { n: righe.length })}</summary>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-muted-foreground">
        {righe.map((x) => <li key={x.chiave}>{x.testo}</li>)}
      </ul>
    </details>
  );
}

// ── Tabella (da scrivania) ──────────────────────────────────────────────────

function TabellaRendiconto({ r, chiusi, onToggle, onApri }: {
  r: RendicontoCassa;
  chiusi: Set<GruppoCassa>;
  onToggle: (g: GruppoCassa) => void;
  onApri: (titolo: string, voci: VoceCassa[], mese: number | null) => void;
}) {
  const t = useT();
  const totale = (a: number[]) => a.reduce((s, c) => s + c, 0);
  const cellaImporto = (cents: number, label: string, onClick?: () => void) => (
    <span className={cn("tabular-nums", cents < 0 && "text-red-700")}>
      {cents === 0 ? <span className="text-muted-foreground">—</span> : onClick ? (
        <button type="button" aria-label={t("Apri il dettaglio di {label}: {cents}", { label: t(label), cents: euro(cents) })} onClick={onClick} className="rounded px-0.5 hover:bg-muted hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          {euro(cents)}
        </button>
      ) : euro(cents)}
    </span>
  );
  const td = (tipo: TipoColonna, extra?: string) => cn("whitespace-nowrap px-2 py-1.5 text-right text-xs", SFONDO_COLONNA[tipo], extra);
  const prima = "sticky left-0 z-10 min-w-[220px] max-w-[280px] px-3 py-1.5 text-left";

  const rigaImporti = (label: string, valori: number[], voci: VoceCassa[], classe: string, primaClasse: string, forte = false) => (
    <tr className={cn("border-t", classe)}>
      <th scope="row" className={cn(prima, "font-normal", primaClasse)}>{t(label)}</th>
      {r.colonne.map((c, i) => (
        <td key={c.mese} className={td(c.tipo, forte ? "font-semibold" : undefined)}>
          {cellaImporto(valori[i], `${t(label)} · ${t(MESI_LUNGHI[c.mese - 1])} ${r.anno}`, voci.length ? () => onApri(`${t(label)} · ${t(MESI_LUNGHI[c.mese - 1])} ${r.anno}`, voci, c.mese) : undefined)}
        </td>
      ))}
      <td className="whitespace-nowrap bg-muted/50 px-2 py-1.5 text-right text-xs font-semibold">
        {cellaImporto(totale(valori), `${t(label)} · ${r.anno}`, voci.length ? () => onApri(`${t(label)} · ${r.anno}`, voci, null) : undefined)}
      </td>
    </tr>
  );
  const rigaSaldo = (label: string, valori: (number | null)[], totaleAnno: number | null, fine = false) => (
    <tr className={cn(fine ? "border-t-2 border-foreground/30 font-semibold" : "border-t font-semibold", "bg-muted/60")}>
      <th scope="row" className={cn(prima, FISSA_FORTE)}>{t(label)}</th>
      {r.colonne.map((c, i) => {
        const v = valori[i];
        return (
          <td
            key={c.mese}
            className={cn(
              td(c.tipo),
              v != null && v < 0 ? "font-medium text-red-700 dark:text-red-400" : v != null && fine && v < r.sogliaCents ? "text-orange-700 dark:text-orange-400" : "",
            )}
            title={v == null ? r.saldo.avviso ?? undefined : undefined}
          >
            <span className="tabular-nums">{euro(v)}</span>
          </td>
        );
      })}
      <td className={cn("whitespace-nowrap bg-muted px-2 py-1.5 text-right text-xs tabular-nums", totaleAnno != null && totaleAnno < 0 && "text-red-700")}>
        {euro(totaleAnno)}
      </td>
    </tr>
  );

  return (
    <div className="max-w-full overflow-x-auto rounded-xl border bg-card">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{t("Rendiconto di cassa {anno}: saldo, incassi, uscite, investimenti e finanziamenti per mese", { anno: String(r.anno ?? "") })}</caption>
        <thead>
          <tr className="border-b">
            <th scope="col" className={cn(prima, "z-20 bg-card py-2 text-xs font-medium text-muted-foreground")}>
              {t("Importi in euro, IVA compresa")}
            </th>
            {r.colonne.map((c) => (
              <th key={c.mese} scope="col" className={cn("min-w-[96px] px-2 py-2 text-right text-xs font-semibold", SFONDO_COLONNA[c.tipo])}>
                <span className="block">{t(MESI[c.mese - 1])}</span>
                <span className={cn("block text-[10px] font-normal", c.tipo === "consuntivo" ? "text-muted-foreground" : c.tipo === "in-corso" ? "text-orange-800" : "text-sky-800")}>
                  {t(ETICHETTA_COLONNA[c.tipo])}
                </span>
              </th>
            ))}
            <th scope="col" className="min-w-[108px] bg-muted/50 px-2 py-2 text-right text-xs font-semibold">{t("Totale {anno}", { anno: String(r.anno ?? "") })}</th>
          </tr>
        </thead>
        <tbody>
          {rigaSaldo("Saldo di cassa a inizio mese", r.saldoInizio, r.saldoInizio[0])}
          {GRUPPI_CASSA.map((g) => {
            const aperto = !chiusi.has(g.key);
            const voci = r.vociVisibili.filter((v) => VOCE_PER_CHIAVE.get(v)?.gruppo === g.key);
            return (
              <Fragment key={g.key}>
                <tr className="border-t bg-muted/20">
                  <th scope="rowgroup" colSpan={r.colonne.length + 2} className="p-0 text-left">
                    <button
                      type="button"
                      onClick={() => onToggle(g.key)}
                      aria-expanded={aperto}
                      className="sticky left-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground/80 hover:text-foreground"
                    >
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !aperto && "-rotate-90")} aria-hidden />
                      {g.label}
                    </button>
                  </th>
                </tr>
                {aperto &&
                  voci.map((v) => (
                    <Fragment key={v}>
                      {VOCE_PER_CHIAVE.get(v)?.daClassificare
                        ? rigaImporti(`⚠ ${etichettaVoce(v)}`, r.righe[v], [v], "", "bg-card pl-7 font-medium text-orange-700 dark:text-orange-200")
                        : rigaImporti(etichettaVoce(v), r.righe[v], [v], "", "bg-card pl-7")}
                    </Fragment>
                  ))}
                {rigaImporti(g.totale, r.gruppi[g.key], vociDelGruppo(g.key), "bg-muted/60", cn(FISSA_FORTE, "font-semibold"), true)}
                {g.key === "uscite" &&
                  rigaImporti(
                    "Flusso della gestione operativa",
                    r.flussoOperativo,
                    [...vociDelGruppo("incassi"), ...vociDelGruppo("uscite")],
                    "border-t bg-muted/60",
                    cn(FISSA_FORTE, "font-semibold"),
                    true,
                  )}
              </Fragment>
            );
          })}
          {rigaImporti(
            "Flusso netto del mese",
            r.flussoNetto,
            GRUPPI_CASSA.flatMap((g) => vociDelGruppo(g.key)),
            "border-t bg-muted/60",
            cn(FISSA_FORTE, "font-semibold"),
            true,
          )}
          {rigaSaldo("Saldo di cassa a fine mese", r.saldoFine, r.saldoFine[11], true)}
        </tbody>
      </table>
    </div>
  );
}

// ── Tabella per categorie del catalogo ──────────────────────────────────────

/** Quanto del consuntivo ha una voce precisa, quanto è stimato dalla prima nota, quanto è da classificare. */
function QualitaClassificazione({ q, onClassifica }: { q: { precisa: number; stimata: number; daClassificare: number; totale: number }; onClassifica?: () => void }) {
  const t = useT();
  const pct = (x: number) => Math.round((x / q.totale) * 100);
  const parti = [
    { k: "precisa", label: t("con voce precisa"), v: q.precisa, classe: "bg-primary" },
    { k: "stimata", label: t("stimato dalla prima nota"), v: q.stimata, classe: "bg-primary/40" },
    { k: "da", label: t("da classificare"), v: q.daClassificare, classe: "bg-orange-500" },
  ];
  return (
    <section aria-label={t("Qualità della classificazione del consuntivo")} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-3 py-2 text-xs">
      <span className="font-medium">{t("Consuntivo classificato")}</span>
      <div className="flex h-1.5 w-40 overflow-hidden rounded-full bg-muted" role="img" aria-label={parti.map((p) => `${pct(p.v)}% ${p.label}`).join(", ")}>
        {parti.map((p) => p.v > 0 && <span key={p.k} className={p.classe} style={{ width: `${(p.v / q.totale) * 100}%` }} />)}
      </div>
      {parti.map((p) => (
        <span key={p.k} className="inline-flex items-center gap-1 text-muted-foreground">
          <span className={cn("h-2 w-2 rounded-full", p.classe)} aria-hidden />
          <strong className="tabular-nums text-foreground">{pct(p.v)}%</strong> {p.label}
        </span>
      ))}
      {onClassifica && q.daClassificare + q.stimata > 0 && (
        <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" onClick={onClassifica}>
          <Tags className="mr-1 h-3.5 w-3.5" /> {t("Migliora la classificazione")}
        </Button>
      )}
    </section>
  );
}

function TabellaCategorie({ r, aree, chiuse, onToggle, onApri, confronto = null }: {
  r: RendicontoCassa;
  aree: AreaCassa[];
  chiuse: Set<string>;
  onToggle: (chiave: string) => void;
  onApri: (titolo: string, righe: DettaglioCella[], mese: number | null, daClassificare?: boolean) => void;
  /** Totali dell'anno prima per categoria (chiave) e area (`area:chiave`). */
  confronto?: { anno: number; totali: Map<string, number>; netto: number } | null;
}) {
  const t = useT();
  const extra = confronto ? 2 : 0;
  const colonneConfronto = (attuale: number, prima: number | null | undefined, forte = false) => {
    if (!confronto) return null;
    const p = prima ?? 0;
    const variazione = p === 0 ? null : Math.round(((Math.abs(attuale) - Math.abs(p)) / Math.abs(p)) * 100);
    return (
      <>
        <td className={cn("whitespace-nowrap border-l px-2 py-1.5 text-right text-xs tabular-nums text-muted-foreground", forte && "font-semibold", p < 0 && "text-red-700/80")}>
          {p === 0 ? "—" : euro(p)}
        </td>
        <td
          className="whitespace-nowrap px-2 py-1.5 text-right text-xs tabular-nums text-muted-foreground"
          title={t("Variazione dell'importo (in valore assoluto) rispetto all'anno prima")}
        >
          {variazione == null ? (attuale === 0 ? "—" : t("nuova")) : `${variazione > 0 ? "+" : ""}${variazione}%`}
        </td>
      </>
    );
  };
  const [aperte, setAperte] = useState<Set<string>>(() => new Set());
  const totale = (a: number[]) => a.reduce((s, c) => s + c, 0);
  const td = (tipo: TipoColonna, extra?: string) => cn("whitespace-nowrap px-2 py-1.5 text-right text-xs", SFONDO_COLONNA[tipo], extra);
  const prima = "sticky left-0 z-10 min-w-[240px] max-w-[300px] px-3 py-1.5 text-left";
  const importo = (cents: number, label: string, righe: DettaglioCella[], mese: number | null, daClassificare: boolean) => (
    <span className={cn("tabular-nums", cents < 0 && "text-red-700")}>
      {cents === 0 && !righe.some((d) => mese == null || Number(d.data.slice(5, 7)) === mese) ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <button
          type="button"
          aria-label={t("Apri il dettaglio di {label}: {cents}", { label, cents: euro(cents) })}
          onClick={() => onApri(label, righe, mese, daClassificare)}
          className="rounded px-0.5 hover:bg-muted hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {euro(cents)}
        </button>
      )}
    </span>
  );
  const celle = (nome: string, valori: number[], righe: DettaglioCella[], daClassificare: boolean, forte = false, prima?: number | null | false) => (
    <>
      {r.colonne.map((c, i) => (
        <td key={c.mese} className={td(c.tipo, forte ? "font-semibold" : undefined)}>
          {importo(valori[i], `${t(nome)} · ${t(MESI_LUNGHI[c.mese - 1])} ${r.anno}`, righe, c.mese, daClassificare)}
        </td>
      ))}
      <td className="whitespace-nowrap bg-muted/50 px-2 py-1.5 text-right text-xs font-semibold">
        {importo(totale(valori), `${t(nome)} · ${r.anno}`, righe, null, daClassificare)}
      </td>
      {confronto && (prima === false ? <><td className="border-l" /><td /></> : colonneConfronto(totale(valori), prima, forte))}
    </>
  );
  const saldo = (label: string, valori: (number | null)[], totaleAnno: number | null, fine = false) => (
    <tr className={cn(fine ? "border-t-2 border-foreground/30 font-semibold" : "border-t font-semibold", "bg-muted/60")}>
      <th scope="row" className={cn(prima, FISSA_FORTE)}>{t(label)}</th>
      {r.colonne.map((c, i) => {
        const v = valori[i];
        return (
          <td
            key={c.mese}
            className={cn(td(c.tipo), v != null && v < 0 ? "font-medium text-red-700 dark:text-red-400" : v != null && fine && v < r.sogliaCents ? "text-orange-700 dark:text-orange-400" : "")}
            title={v == null ? r.saldo.avviso ?? undefined : undefined}
          >
            <span className="tabular-nums">{euro(v)}</span>
          </td>
        );
      })}
      <td className={cn("whitespace-nowrap bg-muted px-2 py-1.5 text-right text-xs tabular-nums", totaleAnno != null && totaleAnno < 0 && "text-red-700")}>{euro(totaleAnno)}</td>
      {confronto && <><td className="border-l bg-muted/40" /><td className="bg-muted/40" /></>}
    </tr>
  );
  const tutte = aree.flatMap((a) => a.categorie.flatMap((c) => c.dettagli));

  return (
    <div className="max-w-full overflow-x-auto rounded-xl border bg-card">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{t("Cash flow {anno} per area, categoria e voce, mese per mese", { anno: String(r.anno ?? "") })}</caption>
        <thead>
          <tr className="border-b">
            <th scope="col" className={cn(prima, "z-20 bg-card py-2 text-xs font-medium text-muted-foreground")}>{t("Categorie · euro, IVA compresa")}</th>
            {r.colonne.map((c) => (
              <th key={c.mese} scope="col" className={cn("min-w-[96px] px-2 py-2 text-right text-xs font-semibold", SFONDO_COLONNA[c.tipo])}>
                <span className="block">{t(MESI[c.mese - 1])}</span>
                <span className={cn("block text-[10px] font-normal", c.tipo === "consuntivo" ? "text-muted-foreground" : c.tipo === "in-corso" ? "text-orange-800" : "text-sky-800")}>
                  {t(ETICHETTA_COLONNA[c.tipo])}
                </span>
              </th>
            ))}
            <th scope="col" className="min-w-[108px] bg-muted/50 px-2 py-2 text-right text-xs font-semibold">{t("Totale {anno}", { anno: String(r.anno ?? "") })}</th>
            {confronto && (
              <>
                <th scope="col" className="min-w-[100px] border-l px-2 py-2 text-right text-xs font-semibold text-muted-foreground">{t("Totale {anno}", { anno: String(confronto.anno ?? "") })}</th>
                <th scope="col" className="min-w-[72px] px-2 py-2 text-right text-xs font-semibold text-muted-foreground">{t("Variazione")}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {saldo("Saldo di cassa a inizio mese", r.saldoInizio, r.saldoInizio[0])}
          {aree.map((a) => {
            const aperta = !chiuse.has(a.chiave);
            return (
              <Fragment key={a.chiave}>
                <tr className="border-t bg-muted/20">
                  <th scope="rowgroup" colSpan={r.colonne.length + 2 + extra} className="p-0 text-left">
                    <button
                      type="button"
                      onClick={() => onToggle(a.chiave)}
                      aria-expanded={aperta}
                      className="sticky left-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground/80 hover:text-foreground"
                    >
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !aperta && "-rotate-90")} aria-hidden />
                      {a.nome}
                    </button>
                  </th>
                </tr>
                {aperta &&
                  a.categorie.map((c) => {
                    const dettagliabile = c.voci.length > 1 || !!c.voci[0]?.codice;
                    const espansa = aperte.has(c.chiave);
                    return (
                      <Fragment key={c.chiave}>
                        <tr className={cn("border-t", c.daClassificare && "text-orange-700 dark:text-orange-400")}>
                          <th scope="row" className={cn(prima, "font-normal", c.daClassificare ? "bg-card font-medium text-orange-700 dark:text-orange-400" : "bg-card")}>
                            <span className="flex items-center gap-1.5 pl-3">
                              {dettagliabile ? (
                                <button
                                  type="button"
                                  aria-expanded={espansa}
                                  aria-label={(espansa ? t("Chiudi le voci di {nome}", { nome: c.nome }) : t("Apri le voci di {nome}", { nome: c.nome }))}
                                  onClick={() => setAperte((p) => { const n = new Set(p); if (n.has(c.chiave)) n.delete(c.chiave); else n.add(c.chiave); return n; })}
                                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                >
                                  <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", espansa && "rotate-90")} aria-hidden />
                                </button>
                              ) : (
                                <span className="w-[18px]" aria-hidden />
                              )}
                              {c.codice && <span className="w-6 shrink-0 font-mono text-[10px] text-muted-foreground">{c.codice}</span>}
                              <span className="truncate" title={c.nome}>{c.daClassificare ? `⚠ ${c.nome}` : c.nome}</span>
                            </span>
                          </th>
                          {celle(c.nome, c.valori, c.dettagli, c.daClassificare, false, confronto?.totali.get(c.chiave))}
                        </tr>
                        {espansa &&
                          c.voci.map((v) => (
                            <tr key={v.chiave} className="border-t border-dashed text-muted-foreground">
                              <th scope="row" className={cn(prima, "bg-card pl-14 text-xs font-normal")}>
                                <span className="flex items-center gap-1.5">
                                  {v.codice && <span className="shrink-0 font-mono text-[10px]">{v.codice}</span>}
                                  <span className={cn("truncate", !v.codice && "italic")} title={v.nome}>{v.nome}</span>
                                </span>
                              </th>
                              {celle(`${c.nome} · ${v.nome}`, v.valori, v.dettagli, c.daClassificare, false, false)}
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
                <tr className="border-t bg-muted/60">
                  <th scope="row" className={cn(prima, FISSA_FORTE, "font-semibold")}>{t("Totale {nome}", { nome: a.nome.toLocaleLowerCase("it-IT") })}</th>
                  {celle(t("Totale {nome}", { nome: a.nome }), a.valori, a.categorie.flatMap((c) => c.dettagli), false, true, confronto?.totali.get(`area:${a.chiave}`))}
                </tr>
              </Fragment>
            );
          })}
          <tr className="border-t bg-muted/60">
            <th scope="row" className={cn(prima, FISSA_FORTE, "font-semibold")}>{t("Flusso netto del mese")}</th>
            {celle("Flusso netto del mese", r.flussoNetto, tutte, false, true, confronto?.netto)}
          </tr>
          {saldo("Saldo di cassa a fine mese", r.saldoFine, r.saldoFine[11], true)}
        </tbody>
      </table>
    </div>
  );
}

// ── Vista per mese (telefono) ───────────────────────────────────────────────

function VistaMese({ r, onApri }: { r: RendicontoCassa; onApri: (titolo: string, voci: VoceCassa[], mese: number | null) => void }) {
  const t = useT();
  const meseIniziale = r.anno === Number(r.today.slice(0, 4)) ? Number(r.today.slice(5, 7)) : 1;
  const [mese, setMese] = useState(meseIniziale);
  const i = mese - 1;
  const col = r.colonne[i];
  const riga = (label: string, cents: number | null, voci: VoceCassa[], forte = false, rientro = false) => (
    <li key={label} className={cn("flex items-center justify-between gap-3 px-3 py-2", forte && "bg-muted/40 font-semibold", rientro && "pl-6")}>
      <span className="min-w-0 text-[13px]">{t(label)}</span>
      {cents == null || cents === 0 || !voci.length ? (
        <span className={cn("shrink-0 text-[13px] tabular-nums", cents != null && cents < 0 && "text-red-700")}>{cents === 0 ? "—" : euro(cents)}</span>
      ) : (
        <button
          type="button"
          aria-label={t("Apri il dettaglio di {label} · {valore} {anno}: {cents}", { label: t(label), valore: String(MESI_LUNGHI[i] ?? ""), anno: String(r.anno ?? ""), cents: euro(cents) })}
          onClick={() => onApri(`${t(label)} · ${t(MESI_LUNGHI[i])} ${r.anno}`, voci, mese)}
          className={cn("shrink-0 text-[13px] tabular-nums underline-offset-2 hover:underline", cents < 0 && "text-red-700")}
        >
          {euro(cents)}
        </button>
      )}
    </li>
  );
  const fine = r.saldoFine[i];
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className={cn("flex items-center gap-2 border-b px-2 py-2", SFONDO_COLONNA[col.tipo])}>
        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={mese === 1} onClick={() => setMese(mese - 1)} aria-label={t("Mese precedente")}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Select value={String(mese)} onValueChange={(v) => setMese(Number(v))}>
          <SelectTrigger className="h-8 flex-1" aria-label={t("Mese")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {r.colonne.map((c) => (
              <SelectItem key={c.mese} value={String(c.mese)}>
                {t(MESI_LUNGHI[c.mese - 1])} · {t(ETICHETTA_COLONNA[c.tipo])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={mese === 12} onClick={() => setMese(mese + 1)} aria-label={t("Mese successivo")}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <ul className="divide-y">
        {riga("Saldo a inizio mese", r.saldoInizio[i], [], true)}
        {GRUPPI_CASSA.map((g) => (
          <Fragment key={g.key}>
            {r.vociVisibili
              .filter((v) => VOCE_PER_CHIAVE.get(v)?.gruppo === g.key)
              .map((v) => riga(etichettaVoce(v), r.righe[v][i], [v], false, true))}
            {riga(g.totale, r.gruppi[g.key][i], vociDelGruppo(g.key), true)}
            {g.key === "uscite" && riga("Flusso della gestione operativa", r.flussoOperativo[i], [...vociDelGruppo("incassi"), ...vociDelGruppo("uscite")], true)}
          </Fragment>
        ))}
        {riga("Flusso netto del mese", r.flussoNetto[i], GRUPPI_CASSA.flatMap((g) => vociDelGruppo(g.key)), true)}
        <li className={cn("flex items-center justify-between gap-3 px-3 py-2.5 font-semibold", fine != null && fine < 0 ? "font-medium text-red-700 dark:text-red-400" : "bg-muted/60")}>
          <span>{t("Saldo a fine mese")}</span>
          <span className="tabular-nums">{euro(fine)}</span>
        </li>
      </ul>
    </div>
  );
}

// ── Pannello dei movimenti ──────────────────────────────────────────────────

function DettaglioSheet({ r, selezione, onClose, onClassifica }: { r: RendicontoCassa; selezione: Selezione | null; onClose: () => void; onClassifica?: () => void }) {
  const t = useT();
  const focusReturn = useDialogFocusReturn();
  const righe: DettaglioCella[] = !selezione
    ? []
    : selezione.righe
      ? selezione.righe
          .filter((d) => selezione.mese == null || Number(d.data.slice(5, 7)) === selezione.mese)
          .sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id))
      : dettagliCella(r, selezione.voci, selezione.mese);
  const totale = righe.reduce((s, d) => s + d.cents, 0);
  return (
    <Sheet open={!!selezione} onOpenChange={(o) => !o && onClose()}>
      <SheetContent {...focusReturn} side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="pr-6 text-base">{selezione?.titolo}</SheetTitle>
          <SheetDescription>
            {t("{n} movimenti · totale", { n: righe.length })} <span className={cn("font-semibold tabular-nums", totale < 0 && "text-red-700")}>{euro(totale)}</span>
          </SheetDescription>
        </SheetHeader>
        {onClassifica && (selezione?.daClassificare || selezione?.voci.some((v) => VOCE_PER_CHIAVE.get(v)?.daClassificare)) && righe.some((d) => d.bankTransactionId) && (
          <Button size="sm" className="mt-3" onClick={onClassifica}>
            <Tags className="h-4 w-4" /> {t("Classifica questi movimenti")}
          </Button>
        )}
        {righe.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">{t("Nessun movimento.")}</p>
        ) : (
          <ul className="mt-4 divide-y rounded-lg border">
            {righe.map((d) => (
              <li key={`${d.id}:${d.data}`} className="space-y-1 p-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-medium">{d.descrizione}</p>
                  <p className={cn("shrink-0 font-semibold tabular-nums", d.cents < 0 && "text-red-700")}>{euro(d.cents)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">{data(d.data)}</span>
                  {d.controparte && <span>· {d.controparte}</span>}
                  <span>· {d.fonte}</span>
                  <Badge variant="outline" className={cn("h-5 px-1.5 text-[10px]", d.tipo === "previsto" ? "border-sky-300 text-sky-800" : "")}>
                    {d.tipo === "registrato" ? t("Registrato") : d.stimato ? t("Stima") : t("Previsto")}
                  </Badge>
                  {d.href && (
                    <Link to={d.href} className="font-medium text-blue-700 underline">
                      {t("Apri")}
                    </Link>
                  )}
                </div>
                {d.nota && <p className="text-[11px] text-muted-foreground">{d.nota}</p>}
              </li>
            ))}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default TabCashFlow;
