import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { NATURE } from "./natureContabili";
import { NuovoContoVeloce } from "./NuovoContoVeloce";
export { NuovoContoVeloce };
import { ControlloMese } from "./ControlloMese";
import { QuadraturaBanca } from "./QuadraturaBanca";
import { BOTTONE_SECONDARIO, type VoceAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { AccantoPagina, ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { DaSistemare } from "@/components/shared/DaSistemare";
import { cn } from "@/lib/utils";
import { RigheAFinestra, TabellaContabile } from "./TabellaContabile";
import { StampaEsporta } from "./StampaEsporta";
import { SituazioneConti, useDaSistemareContati } from "./SituazioneConti";
import { CostiSenzaConto } from "./CostiSenzaConto";
import { RiepilogoConti } from "./RiepilogoConti";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { DEF_SCRITTURE, SCRITTURE_A_DESTRA, SCRITTURE_TITOLI } from "@/lib/contabilita/colonneScritture";
/**
 * Contabilità generale in partita doppia (10/11/2026), sezione dell'area fiscale.
 *
 * Tre viste: le scritture (con la nuova scrittura in dare e avere e lo storno),
 * il piano dei conti con la voce CEE di ogni conto, il libro giornale da
 * stampare. Le regole stanno nel database (contabilita_*): qui si legge e si
 * chiamano le funzioni, niente scritture dirette sulle tabelle.
 */
import { Link } from "react-router-dom";
import { Suspense, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { COLORI_GRAFICO, StatGrafico, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, idSvg } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, BookOpenCheck, CalendarCheck, ChevronDown, ClipboardCheck, Copy, Download, FileInput, FileSpreadsheet, Library, Lock, NotebookPen, Percent, Plus, Printer, ReceiptText, Scale, Search, Trash2, Undo2, X, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CatalogoCosti } from "./CatalogoCosti";
import { PagheScoperte } from "@/components/personale/PagheScoperte";
import { usePagheScoperte } from "@/hooks/usePagheScoperte";
import { useAuth } from "@/contexts/AuthContext";
import { useFiscalPeriod } from "@/hooks/useFiscalPeriod";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useRicercaUrl } from "@/hooks/useRicercaUrl";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useIntestazioneAzienda } from "@/hooks/useIntestazioneAzienda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useSelezioneRighe } from "@/hooks/useSelezioneRighe";
import { eseguiPerRiga, messaggioErroreOperazione } from "@/lib/operazioniPerRiga";
import { BarraSelezioneRighe, ErroriOperazioneRighe } from "@/components/shared/BarraSelezioneRighe";
import { dalGiroAutomatico, dataPropostaScrittura, dataPropostaStorno, dopoLAnnullo, doveSiAnnulla, percheScritturaNonCorreggibile, percheScritturaNonRettificabile, scritturaProvvisoria } from "@/lib/contabilita/rettificaScrittura";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { scaricaCsv } from "@/lib/csv";
import { FiscalSourceViewer } from "@/components/fatturazione/FiscalSourceViewer";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import { RateiRiscontiFineAnno } from "@/components/contabilita/RateiRiscontiFineAnno";
import { RegistroCespiti } from "@/components/contabilita/RegistroCespiti";
import { ImposteFineAnno } from "@/components/contabilita/ImposteFineAnno";
import { ContiPerRuolo, type RuoloConto } from "@/components/contabilita/ContiPerRuolo";

/** I conti dell'accantonamento TFR, da scegliere in Fine anno quando il piano non ha i codici standard. */
const RUOLI_TFR: readonly RuoloConto[] = [
  { ruolo: "30.12", etichetta: "Accantonamento TFR (conto economico, B.9.c)", natura: "costo" },
  { ruolo: "12.01", etichetta: "Fondo TFR (stato patrimoniale, C)", natura: "passivo" },
];
/** Dove va il risultato dell'anno chiuso all'apertura dell'anno dopo. */
const RUOLI_UTILI_A_NUOVO: RuoloConto = { ruolo: "10.04", etichetta: "Utili (perdite) portati a nuovo (A.VIII): ci va il risultato dell'anno chiuso", natura: "passivo" };
const RUOLI_UTILE: RuoloConto = { ruolo: "10.05", etichetta: "Utile (perdita) dell'esercizio (A.IX): ci va il risultato della chiusura", natura: "passivo" };
import { RimanenzeFineAnno } from "@/components/contabilita/RimanenzeFineAnno";
import { FiscalPeriodFilters } from "@/components/fatturazione/FiscalPeriodFilters";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { FattureSenzaImporti } from "./FattureSenzaImporti";
import { arretratiIva, COLONNE_EXCEL_LIQUIDAZIONE_CONTABILE, creditoResiduo, csvLiquidazioneContabile, differenzaLipe, htmlLiquidazioneContabile, importiPerPeriodo, righeExcelLiquidazioneContabile, righeLiquidazione, type EsitoLiquidazione } from "@/lib/contabilita/liquidazioneContabile";
import { avvisoPeriodo, incompletiPerPeriodo, type DocumentoSenzaImporti } from "@/lib/contabilita/controlloIva";
import { useControlloIva } from "@/hooks/useControlloIva";
import { VerificaCollisioniFatture } from "@/components/fatturazione/VerificaCollisioniFatture";
import { PercorsoIva } from "@/components/contabilita/ControlloIva";
import type { DestinazionePasso } from "@/lib/contabilita/percorsoIva";
// Gli stessi strumenti IVA di Fatture → Fiscalità (23/11/2026): registri, liquidazione e LIPE, F24, impostazioni.
const RegistroIVA = lazy(() => import("@/pages/azienda/fatturazione/RegistroIVA"));
const LiquidazioneIvaEF24 = lazy(() => import("@/pages/azienda/ContabilitaFiscale").then((m) => ({ default: m.LiquidazioneIvaEF24 })));
import { bilancioASezioni, bilancioCee, bilancioDiVerifica, htmlBilancioCee, htmlBilancioSezioni, htmlBilancioVerifica, ricaviECostiPerMese, saldiPerConto, type LatoBilancio, type MastroInBilancio, type ParteBilancio } from "@/lib/contabilita/bilancioCee";
import { GraficoRicaviCosti } from "@/components/charts/grafici/GraficoRicaviCosti";
import { useIsMobile } from "@/hooks/use-mobile";
import { conSoggetti, contoAPartite, htmlMastrino, mastrino, partitario, type EsitoPartite } from "@/lib/contabilita/mastrini";
import { chiave, testoSaldiMancanti, useConti, useEsercizio, useSaldiMancanti, useScritture, type StatoEsercizioRiga } from "@/hooks/useContabilitaGenerale";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";
import {
  controllaBozza,
  costruisciGiornale,
  csvGiornale,
  csvPianoDeiConti,
  htmlLibroGiornale,
  importo,
  numeriGiornale,
  riferimentoDocumento,
  type ContoContabile,
  type RigaBozza,
  type Scrittura,
} from "@/lib/contabilita/libroGiornale";
import { importoNelCampo, mancaPerQuadrare, pareggia, proponiConti, type Lato } from "@/lib/contabilita/proposteCausale";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { italiano, type Traduttore } from "@/lib/campo/lingua/traduttore";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Le tabelle sono nuove: i tipi generati non le conoscono ancora.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// «always»: in italiano 4000 resterebbe senza il punto delle migliaia.
const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(Math.abs(n) < 0.005 ? 0 : n);
const dataIt = (d: string) => d.split("-").reverse().join("/");
const oggi = () => new Date().toLocaleDateString("en-CA");
/** Il giorno in Italia di un'ora scritta in UTC: chiuso alle 00:30 del 16, il primo pezzo del testo dice ancora 15. */
const giornoItaliano = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
const rigaVuota = (): RigaBozza => ({ conto_id: "", dare: "", avere: "", descrizione: "" });

const CAUSALI = [
  "Giroconto",
  "Pagamento F24",
  "Stipendi",
  "Ammortamento",
  "Rateo",
  "Risconto",
  "Accantonamento",
  "Apertura conti",
  "Chiusura conti",
  "Rettifica",
];



type Vista = "situazione" | "scritture" | "giornale" | "riepilogo" | "mastrini" | "conti" | "iva" | "bilancio" | "fine";

/** Le viste (il valore di `vista` nell'indirizzo), con una riga che dice a che cosa servono a chi non è contabile. */
const VISTE: Record<Vista, { nome: string; spiega?: string }> = {
  situazione: { nome: "Situazione" },
  scritture: { nome: "Elenco", spiega: "Ogni fatto dell'azienda, dalla fattura allo stipendio, diventa una scrittura: da una parte il dare, dall'altra l'avere." },
  giornale: { nome: "Libro giornale", spiega: "Tutte le scritture dell'anno in ordine di data, riga per riga: è il registro obbligatorio da stampare e conservare." },
  riepilogo: { nome: "Costi e incassi", spiega: "Quanto è stato speso, venduto e incassato, conto per conto. Tocca un conto per vedere i suoi movimenti." },
  mastrini: { nome: "Mastrini e partitari", spiega: "La storia di un conto, movimento per movimento; per clienti e fornitori, quanto deve o avanza ognuno. D = dare, A = avere." },
  conti: { nome: "Piano dei conti", spiega: "L'elenco dei conti su cui si registra. La voce CEE dice in che riga del bilancio finisce ognuno." },
  iva: { nome: "IVA" },
  bilancio: { nome: "Bilancio", spiega: "Stato patrimoniale: quello che l'azienda ha e deve. Conto economico: quello che ha guadagnato e speso. Tocca una voce per arrivare ai conti e ai movimenti." },
  fine: { nome: "Chiusure", spiega: "Le registrazioni di fine anno, un passo alla volta, e poi la chiusura dell'esercizio." },
};

/** Le sezioni della barra: poche, ognuna con le sue viste accanto al titolo (25/12/2026). */
const SEZIONI: ReadonlyArray<{ id: Vista; nome: string; icona: LucideIcon; viste: readonly Vista[] }> = [
  { id: "situazione", nome: "Situazione", icona: ClipboardCheck, viste: ["situazione"] },
  { id: "scritture", nome: "Scritture", icona: NotebookPen, viste: ["scritture", "giornale"] },
  { id: "riepilogo", nome: "Conti", icona: Library, viste: ["riepilogo", "mastrini", "conti"] },
  { id: "iva", nome: "IVA", icona: Percent, viste: ["iva"] },
  { id: "bilancio", nome: "Bilancio", icona: Scale, viste: ["bilancio"] },
  { id: "fine", nome: "Chiusure", icona: CalendarCheck, viste: ["fine"] },
];

export default function ContabilitaGenerale() {
  const t = useT();
  const p = useFiscalPeriod();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  /**
   * Vista, esercizio e conto del mastrino stavano già nell'indirizzo, ma tornando qui dal
   * menu — o rientrando da una fattura aperta dall'elenco — si ripartiva da «Scritture» e
   * dall'anno corrente (01/12/2026). «Nuova scrittura» non si ricorda: è una finestra che si
   * apre, non un filtro, e riaprirebbe il modulo vuoto ogni volta che si entra.
   */
  useOperationalViewMemory("contabilita", ["vista", "anno", "conto", "iva"]);
  const richiesta = p.params.get("vista");
  // Senza vista si parte dalla situazione; chi arriva con «Nuova scrittura» o coi filtri delle scritture va lì.
  const vista: Vista = richiesta && richiesta in VISTE ? richiesta as Vista
    : p.params.get("nuova") || [...p.params.keys()].some((k) => k.startsWith("cg_")) ? "scritture" : "situazione";
  const sezione = SEZIONI.find((s) => s.viste.includes(vista))!;
  // Tornando su una sezione si ritrova la vista che si stava guardando.
  const ultime = useRef<Partial<Record<Vista, Vista>>>({});
  useEffect(() => { ultime.current[sezione.id] = vista; }, [sezione.id, vista]);
  const vai = (v: Vista) => p.set({ vista: v, ...(p.params.get("da") ? { da: "" } : {}) });
  const conti = useConti(companyId);
  const puoScrivere = useContabilitaPuoScrivere(companyId);
  const daSistemare = useDaSistemareContati(companyId, p.anno);
  const qc = useQueryClient();
  const [saldiIniziali, setSaldiIniziali] = useState(false);

  return (
    <PaginaAzienda
      titolo={t("Contabilità generale")}
      icona={BookOpenCheck}
      schede={{
        label: t("Viste della contabilità"),
        voci: SEZIONI.map(({ id, nome, icona }) => ({ id, label: t(nome), icon: icona,
          badge: id === "situazione" && daSistemare ? <span className="rounded-full bg-orange-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{daSistemare}</span> : undefined })),
        scelta: sezione.id,
        onCambia: (v) => vai(ultime.current[v as Vista] ?? v as Vista),
      }}
      filtri={
        <Select value={String(p.anno)} onValueChange={(v) => p.set({ anno: v })}>
          <SelectTrigger className="h-8 w-auto gap-2 text-xs" aria-label={t("Esercizio")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() + 1 - i).map((a) => (
              <SelectItem key={a} value={String(a)}>{t("Esercizio {a}", { a })}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    >
      <TabsContent value={sezione.id} className="mt-0 space-y-3">
      {sezione.viste.length > 1 && <AccantoPagina>
        <VisteElenco label={t("Viste di {sezione}", { sezione: t(sezione.nome) })} valore={vista} onCambia={vai} viste={sezione.viste.map((id) => ({ id, nome: t(VISTE[id].nome) }))} />
      </AccantoPagina>}
      <StatoEsercizio accanto companyId={companyId} anno={p.anno} />
      {VISTE[vista].spiega && <p className="text-xs text-muted-foreground">{t(VISTE[vista].spiega!)}</p>}
      {!companyId ? <FiscalQueryState loading error={false} onRetry={() => void conti.refetch()} /> : conti.isLoading || conti.isError ? (
        <FiscalQueryState loading={conti.isLoading} error={conti.isError} onRetry={() => void conti.refetch()} />
      ) : (conti.data ?? []).length === 0 ? (
        <PianoVuoto companyId={companyId!} puoScrivere={puoScrivere} />
      ) : vista === "situazione" ? (
        <><ControlloMese key={companyId+":"+p.anno} company={companyId} anno={p.anno} scrive={!!puoScrivere} />
        <SituazioneConti companyId={companyId} anno={p.anno} conti={conti.data!} puoScrivere={puoScrivere} saldiIniziali={() => setSaldiIniziali(true)} /></>
      ) : vista === "riepilogo" ? (
        <RiepilogoContiCaricato companyId={companyId} anno={p.anno} conti={conti.data!} puoScrivere={puoScrivere} />
      ) : vista === "conti" ? (
        <PianoDeiConti companyId={companyId!} conti={conti.data!} puoScrivere={puoScrivere} />
      ) : vista === "mastrini" ? (
        <Mastrini companyId={companyId!} anno={p.anno} conti={conti.data!} puoScrivere={puoScrivere} />
      ) : vista === "iva" ? (
        <IvaContabilita companyId={companyId!} anno={p.anno} puoScrivere={puoScrivere} />
      ) : vista === "fine" ? (
        <FineAnno companyId={companyId!} anno={p.anno} puoScrivere={puoScrivere} />
      ) : vista === "bilancio" ? (
        <Bilancio companyId={companyId!} anno={p.anno} conti={conti.data!} puoScrivere={puoScrivere} />
      ) : (
        <Scritture companyId={companyId!} anno={p.anno} conti={conti.data!} giornale={vista === "giornale"} puoScrivere={puoScrivere} />
      )}
      {saldiIniziali && companyId && conti.data && <NuovaScrittura open onOpenChange={setSaldiIniziali} companyId={companyId} conti={conti.data} apertura={p.anno}
        onFatto={() => void qc.invalidateQueries({ queryKey: chiave(companyId) })} />}
      </TabsContent>
    </PaginaAzienda>
  );
}

function RiepilogoContiCaricato({ companyId, anno, conti, puoScrivere }: { companyId: string; anno: number; conti: ContoContabile[]; puoScrivere: boolean }) {
  const scritture = useScritture(companyId, anno);
  const qc = useQueryClient();
  if (scritture.isLoading || scritture.isError) return <FiscalQueryState loading={scritture.isLoading} error={scritture.isError} onRetry={() => void scritture.refetch()} />;
  return <>
    <AccantoPagina>
      <CostiSenzaConto companyId={companyId} anno={anno} conti={conti} puoScrivere={puoScrivere} />
    </AccantoPagina>
    <RiepilogoConti key={`${companyId}:${anno}`} scritture={scritture.data ?? []} conti={conti} anno={anno} onRiprova={() => { void scritture.refetch(); void qc.invalidateQueries({ queryKey: chiave(companyId, "conti") }); }} />
  </>;
}

function PianoVuoto({ companyId, puoScrivere }: { companyId: string; puoScrivere: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const carica = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("contabilita_piano_standard", { p_company: companyId });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (n) => {
      toast.success(t("Piano dei conti caricato: {n} conti", { n: String(n ?? "") }));
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
    },
    onError: (e) => toast.error(t("Piano dei conti non caricato"), { description: messaggioErrore(e) }),
  });
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <p className="font-medium">{t("Il piano dei conti è vuoto.")}</p>
      <p className="text-muted-foreground">
        {t("Carica il piano standard per l'edilizia: mastri e conti già collegati alle voci del bilancio CEE (artt. 2424 e 2425 del codice civile). Dopo puoi aggiungere i conti che ti servono.")}
      </p>
      {puoScrivere ? (
        <Button size="sm" onClick={() => carica.mutate()} disabled={carica.isPending}>
          {carica.isPending ? t("Caricamento…") : t("Carica il piano standard")}
        </Button>
      ) : <SoloConsultazione />}
    </div>
  );
}

/** Chi può solo leggere lo sa subito, invece di premere un pulsante e ricevere un divieto. */
function SoloConsultazione() {
  const t = useT();
  return <p className="text-xs text-muted-foreground">{t("Hai la sola consultazione: per registrare o correggere serve chi amministra l'azienda.")}</p>;
}

function PianoDeiConti({ companyId, conti, puoScrivere }: { companyId: string; conti: ContoContabile[]; puoScrivere: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [apri, setApri] = useState(false);
  const [codice, setCodice] = useState("");
  const [descrizione, setDescrizione] = useState("");
  const [natura, setNatura] = useState<ContoContabile["natura"]>("costo");
  const [voce, setVoce] = useState("");
  const [mastro, setMastro] = useState("");
  const mastri = conti.filter((c) => !c.movimentabile);
  const nomeMastro = new Map(mastri.map((m) => [m.id, `${m.codice} ${m.descrizione}`]));
  const [modifica, setModifica] = useState<ContoContabile | null>(null);
  // Ricerca e «solo da confermare» nell'indirizzo, con la memoria della scheda (01/12/2026).
  const filtriUrl = useFiltriUrl("cg-conti", { pc_cerca: "", pc_daconf: "0" });
  const soloDaConfermare = filtriUrl.valori.pc_daconf === "1";
  const setSoloDaConfermare = (v: boolean) => filtriUrl.imposta("pc_daconf", v ? "1" : "0");
  const daConfermare = conti.filter((c) => c.nota);
  const { testo: ricerca, scriviTesto: setRicerca } = useRicercaUrl(
    filtriUrl.valori.pc_cerca,
    (testo) => filtriUrl.imposta("pc_cerca", testo),
  );
  const termine = ricerca.trim().toLocaleLowerCase("it");
  const apriMastrino = useApriMastrino("conti");
  const visibili = (soloDaConfermare ? daConfermare : conti).filter(c =>
    [c.codice, c.descrizione, c.natura, c.voce_cee, c.codice_standard].some(v => v?.toLowerCase().includes(termine)));
  const crea = useMutation({
    mutationFn: async () => {
      const sezione = NATURE.find((n) => n.value === natura)!.sezione;
      const { error } = await db.rpc("contabilita_crea_conto", {
        p_company: companyId, p_codice: codice, p_descrizione: descrizione, p_natura: natura,
        p_sezione_cee: sezione, p_voce_cee: voce, p_mastro: mastro || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Conto creato"));
      setApri(false);
      setCodice(""); setDescrizione(""); setVoce(""); setMastro("");
      void qc.invalidateQueries({ queryKey: chiave(companyId, "conti") });
    },
    onError: (e) => toast.error(t("Conto non creato"), { description: messaggioErrore(e) }),
  });
  return (
    <div className="space-y-3">
      <ComandiPagina
        azioni={<>
          {puoScrivere && <CatalogoCosti key={companyId} companyId={companyId} conti={conti} />}
          <StampaEsporta voci={[{ etichetta: t("Esporta il piano dei conti (CSV)"), icona: Download, onSelect: () => scaricaCsv("piano-dei-conti", csvPianoDeiConti(conti)) }]} />
        </>}
        nuovo={puoScrivere ? { etichetta: t("Nuovo conto"), breve: t("Nuovo"), onClick: () => setApri(true) } : undefined}
      />
      <BarraElenco
        label={t("Cerca nel piano dei conti")}
        destra={<span className="flex h-8 items-center text-xs text-muted-foreground">{t("{n} conti", { n: visibili.length })}</span>}
      >
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" className="h-8 pl-8 text-xs" aria-label={t("Cerca nel piano dei conti")} placeholder={t("Cerca codice, descrizione o voce CEE…")} value={ricerca} onChange={e => setRicerca(e.target.value)} />
        </div>
        {daConfermare.length > 0 ? (
          <label className="flex h-8 items-center gap-2 text-xs">
            <input type="checkbox" checked={soloDaConfermare} onChange={(e) => setSoloDaConfermare(e.target.checked)} />
            {t("Solo i conti da confermare ({n})", { n: daConfermare.length })}
          </label>
        ) : null}
      </BarraElenco>
      <TabellaContabile alta posizione={`conti:${companyId}:${soloDaConfermare}:${termine}`}>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-2">{t("Codice")}</th><th className="p-2">{t("Descrizione")}</th><th className="p-2">{t("Natura")}</th><th className="p-2">{t("Voce CEE")}</th><th className="p-2" /></tr>
          </thead>
          <tbody>
            {visibili.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">{t("Nessun conto con questi filtri.")}</td></tr>}
            {visibili.map((c) => (
              <tr key={c.id} className={c.movimentabile ? "border-t" : "border-t bg-muted/30 font-semibold"}>
                <td className="p-2 font-mono text-xs">{c.movimentabile
                  ? <button type="button" className="text-primary hover:underline" title={t("Apri i movimenti di questo conto")} onClick={() => apriMastrino(c.id)}>{c.codice}</button> : c.codice}</td>
                <td className="p-2">
                  {c.descrizione}
                  {c.codice_standard ? <span className="ml-2 rounded bg-blue-50 px-1.5 text-xs font-normal text-blue-800" title={t("Lo usano le scritture dai documenti")}>{t("ruolo {codice_standard}", { codice_standard: String(c.codice_standard ?? "") })}</span> : null}
                  {c.nota ? <span className="ml-2 text-xs font-normal text-orange-700 dark:text-orange-300">{c.nota}</span> : null}
                </td>
                <td className="p-2 text-muted-foreground">{t(NATURE.find((n) => n.value === c.natura)?.label ?? c.natura)}</td>
                <td className="p-2 text-muted-foreground">{c.sezione_cee ? `${c.sezione_cee === "SPA" ? t("Attivo") : c.sezione_cee === "SPP" ? t("Passivo") : "C.E."} ${c.voce_cee ?? ""}` : ""}</td>
                <td className="px-2 py-1 text-right">{puoScrivere ? <Button size="sm" variant="ghost" className="h-7" onClick={() => setModifica(c)}>{t("Modifica")}</Button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TabellaContabile>
      <Dialog open={apri} onOpenChange={setApri}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("Nuovo conto")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1"><Label>{t("Codice")}</Label><Input value={codice} onChange={(e) => setCodice(e.target.value)} placeholder="30.08" /></div>
              <div className="col-span-2 space-y-1"><Label>{t("Descrizione")}</Label><Input value={descrizione} onChange={(e) => setDescrizione(e.target.value)} /></div>
            </div>
            <div className="space-y-1">
              <Label>{t("Natura")}</Label>
              <Select value={natura} onValueChange={(v) => setNatura(v as ContoContabile["natura"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{NATURE.map((n) => <SelectItem key={n.value} value={n.value}>{t(n.label)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>{t("Mastro")}</Label>
                <Select value={mastro || "nessuno"} onValueChange={(v) => setMastro(v === "nessuno" ? "" : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nessuno">{t("Nessuno")}</SelectItem>
                    {mastri.map((m) => <SelectItem key={m.id} value={m.id}>{nomeMastro.get(m.id)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label>{t("Voce CEE")}</Label><Input value={voce} onChange={(e) => setVoce(e.target.value)} placeholder="B.7" /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApri(false)}>{t("Annulla")}</Button>
            <Button onClick={() => crea.mutate()} disabled={crea.isPending || !codice.trim() || !descrizione.trim()}>{t("Crea")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ModificaConto conto={modifica} onClose={() => setModifica(null)}
        onFatto={() => void qc.invalidateQueries({ queryKey: chiave(companyId, "conti") })} />
    </div>
  );
}

/**
 * Da dove viene una scrittura, per leggere separati i costi delle fatture ricevute e i ricavi
 * delle emesse (richiesta dello studio, 11/11/2026).
 */
const GRUPPI_ORIGINE = [
  ["ricevute", "Fatture ricevute (costi)", ["fattura_ricevuta"]],
  ["emesse", "Fatture emesse (ricavi)", ["fattura_emessa"]],
  ["movimenti", "Incassi, pagamenti e F24", ["incasso", "incasso_fattura", "incasso_documento", "incasso_banca", "pagamento", "pagamento_banca", "prima_nota", "f24", "giroconto", "ritenuta_subita"]],
] as const;
type GruppoOrigine = (typeof GRUPPI_ORIGINE)[number][0] | "tutte" | "altre";
function gruppoDi(origine: string | null | undefined): Exclude<GruppoOrigine, "tutte"> {
  for (const [k, , origini] of GRUPPI_ORIGINE) if ((origini as readonly string[]).includes(origine ?? "")) return k;
  return "altre";
}

interface DocumentoEscluso {
  origine: string;
  origine_id: string;
  esercizio: number | null;
  documento_numero: string | null;
  descrizione: string | null;
  motivo: string;
  created_at: string;
}

function Scritture({ companyId, anno, conti, giornale, puoScrivere }: { companyId: string; anno: number; conti: ContoContabile[]; giornale: boolean; puoScrivere: boolean }) {
  const tTesto = useT();
  const periodo = useFiscalPeriod();
  const qc = useQueryClient();
  const scritture = useScritture(companyId, anno);
  const esercizio = useEsercizio(companyId, anno).data;
  const intestazione = useIntestazioneAzienda();
  const [nuova, setNuova] = useState(() => periodo.params.get("nuova") === "scrittura");
  const [stampa, setStampa] = useState<string | null>(null);
  const [dettaglioId, setDettaglioId] = useState<string | null>(null);
  const [storno, setStorno] = useState<Scrittura | null>(null);
  const [rettifica, setRettifica] = useState<Scrittura | null>(null);
  const [daEliminare, setDaEliminare] = useState<Scrittura | null>(null);
  const [motivoEliminazione, setMotivoEliminazione] = useState("");
  const elimina = useMutation({
    mutationFn: async () => {
      if (!daEliminare) return;
      const { error } = await db.rpc("contabilita_elimina_scrittura", { p_scrittura: daEliminare.id, p_revisione: daEliminare.revisione ?? 1, p_motivo: motivoEliminazione.trim() });
      if (error) throw error;
    },
    onSuccess: () => { setDaEliminare(null); setMotivoEliminazione(""); toast.success(tTesto("Scrittura provvisoria eliminata")); void qc.invalidateQueries({ queryKey: chiave(companyId) }); },
    onError: (e) => toast.error(tTesto("Scrittura non eliminata"), { description: messaggioErroreOperazione(e) }),
  });
  // I documenti tenuti fuori dal giornale dopo l'eliminazione della loro scrittura.
  const escluseDocumenti = useQuery({
    queryKey: chiave(companyId, "escluse", anno),
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await db
        .from("contabilita_escluse")
        .select("origine, origine_id, esercizio, documento_numero, descrizione, motivo, created_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DocumentoEscluso[];
    },
  });
  const riprendi = useMutation({
    mutationFn: async (d: DocumentoEscluso) => {
      const { error } = await db.rpc("contabilita_riprendi_documento", { p_company: companyId, p_origine: d.origine, p_origine_id: d.origine_id });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(tTesto("Documento ripreso: il prossimo aggiornamento lo registra di nuovo")); void qc.invalidateQueries({ queryKey: chiave(companyId) }); },
    onError: (e) => toast.error(tTesto("Documento non ripreso"), { description: messaggioErroreOperazione(e) }),
  });
  // Una scrittura corretta a mano torna sotto la generazione automatica quando lo si chiede.
  const riallinea = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc("contabilita_riallinea_scrittura", { p_scrittura: id });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(tTesto("Scrittura riallineata al documento: il prossimo aggiornamento la riscrive")); void qc.invalidateQueries({ queryKey: chiave(companyId) }); },
    onError: (e) => toast.error(tTesto("Scrittura non riallineata"), { description: messaggioErroreOperazione(e) }),
  });
  const [storniAperti, setStorniAperti] = useState(false);
  const [dataStorni, setDataStorni] = useState(oggi());
  const [motivoStorni, setMotivoStorni] = useState("");
  const [erroriStorni, setErroriStorni] = useState<Array<{ nome: string; motivo: string }>>([]);
  // Un esercizio vero ha migliaia di scritture: a video le prime, la stampa le ha tutte.
  const [mostra, setMostra] = useState(300);
  const [copia, setCopia] = useState<Scrittura | null>(null);
  const apriMastrino = useApriMastrino(giornale ? "giornale" : "scritture");
  const colonneScritture = useColonneTabella("contabilita-scritture", DEF_SCRITTURE);
  const [definitiva, setDefinitiva] = useState(false);
  /**
   * Ricerca, mese, origine e storni stanno nell'indirizzo e si ricordano (01/12/2026): prima
   * erano `useState`, e chi apriva la fattura di una scrittura e tornava indietro trovava
   * l'elenco intero da rifiltrare. I nomi hanno il prefisso `cg_` perché «mese» nell'indirizzo
   * è già il mese fiscale (1-12) di tutte le altre viste: due filtri diversi, stesso nome.
   */
  const filtriUrl = useFiltriUrl("cg-scritture", {
    cg_cerca: "", cg_mese: "", cg_origine: "tutte", cg_storico: "0",
  });
  const filtro = filtriUrl.valori.cg_origine as GruppoOrigine;
  const setFiltro = (v: GruppoOrigine) => filtriUrl.imposta("cg_origine", v);
  const mostraStorico = filtriUrl.valori.cg_storico === "1";
  const setMostraStorico = (v: boolean) => filtriUrl.imposta("cg_storico", v ? "1" : "0");
  const mese = filtriUrl.valori.cg_mese;
  const setMese = (v: string) => filtriUrl.imposta("cg_mese", v);
  // Ricerca e mese (16/11/2026): con un migliaio di scritture l'elenco senza filtri non si legge.
  const { testo: cerca, scriviTesto: setCerca } = useRicercaUrl(
    filtriUrl.valori.cg_cerca,
    (testo) => filtriUrl.imposta("cg_cerca", testo),
  );
  const nomi = useMemo(() => new Map(conti.map((c) => [c.id, `${c.codice} ${c.descrizione}`])), [conti]);
  // Fatture emesse e ricevute, incassi e pagamenti, movimenti di prima nota e F24 pagati
  // dell'esercizio diventano scritture.
  // Lo fa il database (contabilita_genera_da_documenti): un documento genera al più
  // una scrittura viva, quindi rilanciarlo aggiunge solo quello che manca; tutto in
  // ordine di data, così i numeri seguono il calendario.
  const genera = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("contabilita_genera_da_documenti", { p_company: companyId, p_anno: anno });
      if (error) throw error;
      return data as {
        fatture_emesse: number; fatture_ricevute: number; incassi: number; pagamenti: number; altre?: number; movimenti?: number; giroconti_saltati?: number; cedolini?: number;
        saltate_solo_testata: number; gia_generate: number; riallineate?: number; errori: string[]; avvisi?: string[];
      };
    },
    onSuccess: (r) => {
      const nuove = r.fatture_emesse + r.fatture_ricevute + r.incassi + r.pagamenti + (r.altre ?? 0) + (r.movimenti ?? 0) + (r.cedolini ?? 0);
      const dettagli = [
        `${tTesto("{emesse} fatture emesse, {ricevute} ricevute, {incassi} incassi, {pagamenti} pagamenti", { emesse: r.fatture_emesse, ricevute: r.fatture_ricevute, incassi: r.incassi, pagamenti: r.pagamenti })}${r.altre ? `, ${tTesto("{n} ritenute subite", { n: r.altre })}` : ""}${r.movimenti ? `, ${tTesto("{n} movimenti di prima nota e F24", { n: r.movimenti })}` : ""}${r.cedolini ? `, ${tTesto("{n} mesi di cedolini", { n: r.cedolini })}` : ""}`,
        r.giroconti_saltati ? tTesto("{n} giroconti fra conti propri non registrati", { n: r.giroconti_saltati }) : "",
        r.gia_generate ? tTesto("{n} già registrati", { n: r.gia_generate }) : "",
        r.riallineate ? tTesto("{n} scritture aggiornate: revisione delle provvisorie, storno nei periodi definitivi o per documenti annullati", { n: r.riallineate }) : "",
        r.saltate_solo_testata ? tTesto("{n} saltati: senza imponibile (solo testata) o senza la loro fattura in contabilità", { n: r.saltate_solo_testata }) : "",
        r.errori.length ? tTesto("{n} non registrati: {elenco}", { n: r.errori.length, elenco: r.errori.slice(0, 3).join("; ") }) : "",
        r.avvisi?.length ? tTesto("{n} cose da guardare (elenco sopra le scritture)", { n: r.avvisi.length }) : "",
      ].filter(Boolean).join(" · ");
      (r.errori.length || r.avvisi?.length ? toast.warning : toast.success)(tTesto("{n} scritture generate", { n: nuove }), { description: dettagli, duration: 12000 });
      // Ora ed esito di questo aggiornamento si vedono subito; poi si rilegge quello che ha scritto il database.
      // Prima l'ordine era al contrario: la rilettura annullava la risposta appena mostrata e tornava la vecchia.
      qc.setQueryData<StatoEsercizioRiga | null>(chiave(companyId, "esercizio", anno),
        (e) => e ? { ...e, generato_il: new Date().toISOString(), generato_esito: { ...(e.generato_esito ?? {}), errore: undefined, avvisi: r.avvisi ?? [], errori: r.errori, saltate_solo_testata: r.saltate_solo_testata } } : e);
      // Tutta la contabilità: scritture, liquidazioni, fine anno e chiusura leggono le stesse scritture.
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
    },
    onError: (e) => {
      const conflitto = (e as { code?: string } | null)?.code === "40001";
      toast.error(tTesto("Scritture non generate"), {
        description: conflitto ? tTesto("I dati sono in aggiornamento. Attendi qualche istante e riprova.") : messaggioErrore(e),
        action: conflitto ? { label: tTesto("Riprova"), onClick: () => genera.mutate() } : undefined,
      });
    },
  });
  const stornate = useMemo(() => new Set((scritture.data ?? []).flatMap((s) => [...(s.storno_di ? [s.storno_di] : []), ...(s.stornata ? [s.id] : [])])), [scritture.data]);
  const elenco = useMemo(() => scritture.data ?? [], [scritture.data]);
  const elencoVisibile = useMemo(() => giornale || mostraStorico ? elenco : elenco.filter(s => !s.storno_di && !stornate.has(s.id)), [giornale, mostraStorico, elenco, stornate]);
  const dettaglio = elenco.find(s => s.id === dettaglioId);
  const altrove = dettaglio ? doveSiAnnulla(dettaglio, tTesto) : null;
  // Con migliaia di scritture il filtro segue il campo senza fermare chi scrive.
  const q = useDeferredValue(cerca).trim().toLowerCase();
  const nGiornale = useMemo(() => numeriGiornale(scritture.data ?? []), [scritture.data]);
  const testi = useMemo(() => new Map(elenco.map((s) => [s.id, [`${s.numero}/${s.esercizio}`, `${nGiornale.get(s.id) ?? s.numero}/${s.esercizio}`, s.causale, s.descrizione, s.documento_numero,
    ...s.contabilita_righe.flatMap((r) => [nomi.get(r.conto_id), r.descrizione])].filter(Boolean).join("\n").toLowerCase()])), [elenco, nomi, nGiornale]);
  const filtrate = useMemo(() => {
    if (!q && !mese) return elencoVisibile;
    // Un importo scritto coi centesimi («2.520,00») si cerca fra le righe.
    const cifra = /,\d{2}$/.test(q) ? importo(q) : NaN;
    return elencoVisibile.filter((s) => (!mese || s.data_registrazione.slice(5, 7) === mese)
      && (!q || !!testi.get(s.id)?.includes(q) || (!Number.isNaN(cifra) && s.contabilita_righe.some((r) => Number(r.dare) === cifra || Number(r.avere) === cifra))));
  }, [q, mese, elencoVisibile, testi]);
  const conFiltri = !!q || !!mese;
  const filtroGiornale = useMemo(() => conFiltri ? new Set(filtrate.map(s => s.id)) : undefined, [conFiltri, filtrate]);
  const g = useMemo(() => costruisciGiornale(elenco, conti, 0, filtroGiornale), [elenco, conti, filtroGiornale]);
  const etichetta = (x: Pick<Scrittura, "id" | "numero" | "esercizio">) => `${nGiornale.get(x.id) ?? x.numero}/${x.esercizio}`;
  const notaStorico = notaStoricoScrittura(dettaglio, elenco, stornate, nGiornale, tTesto);
  // Il filtro dell'origine vale per l'elenco delle scritture; ricerca e mese valgono anche nel libro giornale.
  // In ordine di data (la più recente in alto), poi di numero: per numero le date saltavano avanti e indietro
  // perché le fatture importate si registrano dopo, non nell'ordine in cui sono arrivate.
  const visibili = useMemo(() => (filtro === "tutte" ? filtrate : filtrate.filter((s) => gruppoDi(s.origine) === filtro))
    .slice().sort((a, b) => b.data_registrazione.localeCompare(a.data_registrazione) || b.numero - a.numero), [filtro, filtrate]);
  const selezione = useSelezioneRighe(visibili.slice(0, mostra), JSON.stringify([companyId, anno, filtro, mese, cerca, mostra, giornale]));
  const stornabili = selezione.selezionate.filter((s) => !percheScritturaNonRettificabile(s, stornate));
  const escluse = selezione.selezionate.flatMap((s) => {
    const motivo = percheScritturaNonRettificabile(s, stornate, tTesto);
    return motivo ? [{ nome: etichetta(s), motivo }] : [];
  });
  const stornaSelezionate = useMutation({
    mutationFn: () => eseguiPerRiga([...stornabili], async (s) => {
      const { error } = await db.rpc("contabilita_storna_scrittura", { p_scrittura: s.id, p_data: dataStorni, p_motivo: motivoStorni.trim() });
      if (error) throw error;
    }),
    onSuccess: ({ completate, errori }) => {
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
      selezione.mantieni(errori.map((e) => e.riga.id));
      setErroriStorni(errori.map((e) => ({ nome: etichetta(e.riga), motivo: e.motivo })));
      setStorniAperti(false);
      if (completate.length) toast.success(tTesto("{n} scritture stornate", { n: completate.length }));
      else toast.error(tTesto("Nessuna scrittura stornata"));
    },
  });
  /** Una data sola per tutti gli storni: quella giusta per la più recente fra le scritture scelte. */
  const apriStorni = () => {
    const recente = stornabili.reduce((m, s) => (s.data_registrazione > m ? s.data_registrazione : m), stornabili[0]?.data_registrazione ?? oggi());
    setDataStorni(dataPropostaStorno({ esercizio: anno, data_registrazione: recente }, esercizio, oggi()));
    setStorniAperti(true);
  };
  const quante = (k: GruppoOrigine) => (k === "tutte" ? filtrate.length : filtrate.filter((s) => gruppoDi(s.origine) === k).length);
  const ultima = elenco.reduce<string | null>((u, s) => (!u || s.data_registrazione > u ? s.data_registrazione : u), null);
  const apriStampa = (filtrata = false) => {
    setStampa(htmlLibroGiornale({
      azienda: intestazione,
      selezione: filtrata ? filtroGiornale : undefined,
      scritture: elenco, conti, dal: `${anno}-01-01`, al: `${anno}-12-31`,
    }));
  };
  const esito = esercizio?.generato_esito;
  const daGuardare = (esito?.avvisi?.length ?? 0) + (esito?.errori?.length ?? 0) + (esito?.errore ? 1 : 0) + (esito?.saltate_solo_testata ?? 0);

  if (scritture.isLoading || scritture.isError) {
    return <FiscalQueryState loading={scritture.isLoading} error={scritture.isError} onRetry={() => void scritture.refetch()} />;
  }
  // Stampe ed esportazioni in «Stampa ed esporta»: valgono per tutto l'esercizio, o per la vista filtrata.
  const altre: VoceAltre[] = [
    { etichetta: tTesto("Stampa libro giornale · esercizio"), icona: Printer, onSelect: () => apriStampa() },
    { etichetta: tTesto("Stampa registri IVA"), icona: ReceiptText, onSelect: () => periodo.set({ vista: "iva", iva: "registri" }) },
    ...(giornale && conFiltri ? [
      { etichetta: tTesto("Stampa vista filtrata"), icona: Printer, onSelect: () => apriStampa(true) },
      { etichetta: tTesto("Esporta vista filtrata"), icona: Download, onSelect: () => scaricaCsv(`libro-giornale-${anno}-filtrato`, csvGiornale(elenco, conti, filtroGiornale)) },
    ] : []),
    ...(giornale && puoScrivere ? [{ etichetta: tTesto("Stampa definitiva"), icona: Lock, onSelect: () => setDefinitiva(true) }] : []),
    ...(giornale ? [{ etichetta: tTesto("Esporta esercizio"), icona: Download, onSelect: () => scaricaCsv(`libro-giornale-${anno}`, csvGiornale(elenco, conti)) }] : []),
  ];
  // Quante righe sommano dare e avere: si dice solo se non sono le «Scritture dell'esercizio» già lì accanto.
  const righeSommate = conFiltri ? tTesto("{anno}: {n} scritture su {totale}", { anno, n: g.scritture, totale: elenco.length })
    : !giornale && !mostraStorico && elencoVisibile.length !== elenco.length ? tTesto("{anno}: {n} scritture attive ({totale} con storni e annullate)", { anno, n: elencoVisibile.length, totale: elenco.length })
    : g.scritture !== elencoVisibile.length ? tTesto("{anno}: {n} scritture", { anno, n: g.scritture }) : null;
  return (
    <div className="space-y-3">
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={tTesto("Libro giornale — anteprima di stampa")} fileName={`libro-giornale-${anno}`} soloPdf />
      )}
      <ComandiPagina
        azioni={<>
          {puoScrivere && <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => genera.mutate()} disabled={genera.isPending}>
            <FileInput aria-hidden="true" />{genera.isPending ? tTesto("Aggiornamento…") : tTesto("Aggiorna adesso")}
          </Button>}
          <StampaEsporta voci={altre} />
        </>}
        nuovo={puoScrivere ? { etichetta: tTesto("Nuova scrittura"), breve: tTesto("Nuova"), onClick: () => setNuova(true) } : undefined}
      />
      <OperationalSummary label={tTesto("Riepilogo")} title={tTesto("Riepilogo")} icon={NotebookPen}
        destra={<span className="text-xs text-muted-foreground">
          {righeSommate && <>{righeSommate} · </>}{tTesto("dare {importo}", { importo: euro(g.totaleDare) })} · {tTesto("avere {importo}", { importo: euro(g.totaleAvere) })}
          {esercizio?.generato_il && !esercizio.generato_esito?.errore ? <> · {aggiornataAlle(esercizio.generato_il, tTesto)}</> : null}
        </span>}>
        <OperationalSummaryMetric tone="blue" label={tTesto("Scritture dell'esercizio")} value={elencoVisibile.length.toLocaleString(intlCampo())}
          hint={ultima ? tTesto("Ultima del {data}", { data: new Date(`${ultima}T12:00:00`).toLocaleDateString(intlCampo(), { day: "numeric", month: "short" }) }) : undefined} />
        {daGuardare > 0 ? <DaGuardare n={daGuardare} esito={esercizio?.generato_esito} />
          : <OperationalSummaryMetric tone="blue" label={tTesto("Da guardare")} value={0} hint={tTesto("Dall'ultimo aggiornamento")} />}
        <AperturaMancante companyId={companyId} anno={anno} scritture={elenco} conti={conti} puoScrivere={puoScrivere} />
        <QuadraturaBanca companyId={companyId} />
        {(escluseDocumenti.data?.length ?? 0) > 0 && (
        <AvvisoInRiga largo testo={tTesto("Documenti tenuti fuori dal giornale ({n})", { n: escluseDocumenti.data?.length ?? 0 })}>
          <p className="text-muted-foreground">{tTesto("La loro scrittura è stata eliminata o stornata: l’aggiornamento automatico non li registra più. «Riprendi» li rimette dentro al prossimo aggiornamento.")}</p>
          <ul className="space-y-1">
            {(escluseDocumenti.data ?? []).map((d) => (
              <li key={`${d.origine}-${d.origine_id}`} className="flex flex-wrap items-center justify-between gap-2 border-t pt-1">
                <span>
                  <span className="font-medium">{d.documento_numero || tTesto("senza numero")}</span>
                  {d.descrizione ? ` · ${d.descrizione}` : ""}
                  <span className="text-muted-foreground">{` · ${d.motivo}`}</span>
                </span>
                {puoScrivere && <Button size="sm" variant="outline" disabled={riprendi.isPending} onClick={() => riprendi.mutate(d)}>{tTesto("Riprendi")}</Button>}
              </li>
            ))}
          </ul>
        </AvvisoInRiga>
        )}
        {!puoScrivere && <SoloConsultazione />}
      </OperationalSummary>
      {elenco.length > 0 && (
        <BarraElenco label={tTesto("Filtri")} destra={!giornale ? <SceltaColonne colonne={colonneScritture} compatto /> : undefined}>
          <div className={RICERCA_ELENCO}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={cerca} onChange={(e) => { setCerca(e.target.value); setMostra(300); }} placeholder={tTesto("Cerca conto, cliente, importo…")} aria-label={tTesto("Cerca nelle scritture")} className="h-8 pl-8 text-xs" />
          </div>
          <Select value={mese || "tutti"} onValueChange={(v) => { setMese(v === "tutti" ? "" : v); setMostra(300); }}>
            <SelectTrigger className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs" aria-label={tTesto("Mese")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{tTesto("Tutto il {anno}", { anno })}</SelectItem>
              {MESI.map((m, i) => <SelectItem key={m} value={String(i + 1).padStart(2, "0")}>{nomeMese(anno, i, true)}</SelectItem>)}
            </SelectContent>
          </Select>
          {!giornale && (
            <Select value={filtro} onValueChange={(v) => { setFiltro(v as GruppoOrigine); setMostra(300); }}>
              <SelectTrigger className="h-8 w-auto max-w-[220px] shrink-0 gap-1 text-xs" aria-label={tTesto("Da dove vengono le scritture")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {([["tutte", "Tutte"], ...GRUPPI_ORIGINE.map(([k, l]) => [k, l] as const), ["altre", "Altre"]] as Array<readonly [GruppoOrigine, string]>).map(([k, l]) => (
                  <SelectItem key={k} value={k}>{tTesto(l)} {quante(k)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {!giornale && <label className="flex h-8 items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={mostraStorico} onCheckedChange={v => setMostraStorico(v === true)} />{tTesto("Mostra anche storni e scritture stornate")}</label>}
          {conFiltri && <Button size="sm" variant="ghost" className="h-8 px-2 text-xs text-muted-foreground" onClick={() => { setCerca(""); filtriUrl.impostaPiu({ cg_cerca: "", cg_mese: "" }); }}><X className="mr-1 h-3.5 w-3.5" />{tTesto("Azzera")}</Button>}
          <OperationalHelp>
            <p>{tTesto("«N. scrittura» è il numero nel libro giornale, in ordine di data: una scrittura registrata oggi con data 30/09 prende il suo posto a settembre e le successive scalano, finché il giornale non è stampato in definitivo. Sotto, in piccolo, il numero d'inserimento. Il numero della fattura è nella colonna «Documento».")}</p>
            {(giornale || mostraStorico) && elenco.some(s => s.storno_di) && <p className="mt-2">{tTesto("Uno storno inverte una registrazione precedente. Se segue una nuova scrittura della stessa fattura, resta il saldo della versione aggiornata. Il libro giornale conserva la sequenza; nell’elenco delle scritture puoi consultare solo quelle attive.")}</p>}
          </OperationalHelp>
        </BarraElenco>
      )}
      {puoScrivere && !giornale && visibili.length > 0 && selezione.selezionate.length > 0 && <BarraSelezioneRighe senzaCasella nome={tTesto("le scritture")} selezionate={selezione.selezionate.length} consentite={stornabili.length}
        tutte={selezione.tutte} parziale={selezione.parziale}
        entrate={stornabili.reduce((n, s) => n + s.contabilita_righe.reduce((t, r) => t + Number(r.dare || 0), 0), 0)}
        uscite={stornabili.reduce((n, s) => n + s.contabilita_righe.reduce((t, r) => t + Number(r.avere || 0), 0), 0)}
        entrateLabel={tTesto("Dare")} usciteLabel={tTesto("Avere")} azione={tTesto("Storna selezionate")} inCorso={stornaSelezionate.isPending}
        escluse={escluse} onPagina={selezione.pagina} onAzione={apriStorni} />}
      <ErroriOperazioneRighe errori={erroriStorni} />
      {giornale ? (
        <TabellaContabile alta posizione={`giornale:${companyId}:${anno}:${mese}:${q}`}>
          <table className="w-full min-w-[68rem] table-fixed text-sm">
            <colgroup><col className="w-24" /><col className="w-28" /><col className="w-[22%]" /><col className="w-[24%]" /><col /><col className="w-40" /><col className="w-40" /></colgroup>
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">N.</th><th className="p-2">{tTesto("Data")}</th><th className="p-2">{tTesto("Causale")}</th><th className="p-2">{tTesto("Conto")}</th><th className="p-2">{tTesto("Descrizione")}</th><th className="p-2 text-right">{tTesto("Dare")}</th><th className="p-2 text-right">{tTesto("Avere")}</th></tr>
            </thead>
            <RigheAFinestra righe={g.righe} colonne={7}
              vuoto={<tr><td colSpan={7} className="p-4 text-center text-muted-foreground">{conFiltri ? tTesto("Nessuna scrittura con questi filtri.") : tTesto("Nessuna scrittura nel {anno}.", { anno })}</td></tr>}
              riga={(r) => (
                <tr key={r.progressivo} data-riga className={`cursor-pointer ${r.primaDellaScrittura ? "border-t" : ""}`}
                  onClick={e => { e.currentTarget.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus(); setDettaglioId(r.scritturaId); }}>
                  <td className="p-2 font-mono text-xs">{r.primaDellaScrittura ? r.numero : ""}</td>
                  <td className="p-2">{r.primaDellaScrittura ? dataIt(r.data) : ""}</td>
                  <td className="p-2" title={r.causale}>{r.primaDellaScrittura ? r.causale : ""}</td>
                  <td className="p-2"><button type="button" aria-haspopup="dialog" aria-label={tTesto("Apri scrittura {registrazione}, {conto}", { registrazione: String(r.registrazione ?? ""), conto: String(r.conto ?? "") })} className="text-left text-primary hover:underline">{r.conto}</button></td>
                  <td className="max-w-xs truncate p-2 text-muted-foreground" title={r.descrizione || undefined}>{r.descrizione || "—"}</td>
                  <td className="p-2 text-right tabular-nums">{r.dare !== null ? euro(r.dare) : ""}</td>
                  <td className="p-2 text-right tabular-nums">{r.avere !== null ? euro(r.avere) : ""}</td>
                </tr>
              )} />
            {g.righe.length > 0 && <tfoot className="font-semibold"><tr>
              <td colSpan={5} className="p-2">{conFiltri ? tTesto("Totali delle scritture trovate") : tTesto("Totali dell'esercizio")}</td>
              <td className="p-2 text-right tabular-nums">{euro(g.totaleDare)}</td><td className="p-2 text-right tabular-nums">{euro(g.totaleAvere)}</td>
            </tr></tfoot>}
          </table>
        </TabellaContabile>
      ) : (
        <div className="space-y-2">
          {elenco.length === 0 ? (
            <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{tTesto("Nessuna scrittura nel {anno}. Fatture, incassi e pagamenti si registrano da soli ogni quarto d'ora («Aggiorna adesso» per non aspettare); le altre operazioni si registrano con «Nuova scrittura».", { anno })}</p>
          ) : visibili.length === 0 ? (
            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{conFiltri ? tTesto("Nessuna scrittura con questi filtri.") : tTesto("Nessuna scrittura di questo tipo nel {anno}.", { anno })}</p>
          ) : <>
          <TabellaContabile alta posizione={`scritture:${companyId}:${anno}:${filtro}:${mese}:${mostraStorico}:${q}`}>
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  {puoScrivere && <th className="w-10 p-2">
                    <Checkbox aria-label={tTesto("Seleziona {nome} di questa pagina", { nome: tTesto("le scritture") })} disabled={stornaSelezionate.isPending}
                      checked={selezione.tutte ? true : selezione.parziale ? "indeterminate" : false} onCheckedChange={(v) => selezione.pagina(v === true)} />
                  </th>}
                  {colonneScritture.colonne.map(c => <th key={c.chiave}
                    className={`p-2 ${SCRITTURE_A_DESTRA.has(c.chiave) ? "text-right" : ""}`}
                    title={SCRITTURE_TITOLI[c.chiave] ? tTesto(SCRITTURE_TITOLI[c.chiave]) : undefined}>
                    {tTesto(c.etichetta)}
                  </th>)}
                </tr>
              </thead>
              <tbody>{visibili.slice(0, mostra).map(s => (
                <tr key={s.id} className="cursor-pointer border-t" onClick={e => {
                  e.currentTarget.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
                  setDettaglioId(s.id);
                }}>
                  {puoScrivere && <td className="px-2" onClick={e => e.stopPropagation()}><Checkbox aria-label={tTesto("Seleziona scrittura {numero}/{esercizio}", { numero: String(s.numero ?? ""), esercizio: String(s.esercizio ?? "") })} checked={selezione.ids.has(s.id)} disabled={stornaSelezionate.isPending} onCheckedChange={() => selezione.alterna(s.id)} /></td>}
                  {(() => {
                    const celle: Record<string, { nodo: React.ReactNode; classe?: string }> = {
                      numero: { nodo: <><button type="button" aria-haspopup="dialog" aria-label={tTesto("Apri scrittura {numero}/{esercizio}", { numero: String(s.numero ?? ""), esercizio: String(s.esercizio ?? "") })} className="py-2 font-mono text-xs text-primary hover:underline">{nGiornale.get(s.id) ?? s.numero}/{s.esercizio}</button>{(nGiornale.get(s.id) ?? s.numero) !== s.numero ? <span className="block text-[10px] text-muted-foreground" title={tTesto("Numero d'inserimento: l'ordine in cui è stata registrata")}>{tTesto("ins. n. {numero}", { numero: String(s.numero) })}</span> : null}</> },
                      data: { nodo: dataIt(s.data_registrazione) },
                      causale: { nodo: <>{s.causale}{s.storno_di || stornate.has(s.id) ? <span className="ml-2 text-xs text-muted-foreground">{s.storno_di ? tTesto("storno") : tTesto("stornata")}</span> : null}</> },
                      documento: { nodo: riferimentoDocumento(s) || <span className="font-normal text-muted-foreground">—</span>, classe: "font-medium" },
                      descrizione: { nodo: s.descrizione || "—", classe: "max-w-xs truncate text-muted-foreground" },
                      importo: { nodo: euro(s.contabilita_righe.reduce((t, r) => t + Number(r.dare || 0), 0)), classe: "text-right tabular-nums" },
                    };
                    return colonneScritture.colonne.map(c => <td key={c.chiave}
                      className={`px-2 ${celle[c.chiave]?.classe ?? ""}`}
                      title={c.chiave === "descrizione" ? (s.descrizione || undefined) : undefined}>
                      {celle[c.chiave]?.nodo ?? null}
                    </td>);
                  })()}
                </tr>
              ))}</tbody>
            </table>
          </TabellaContabile>
          </>}
        </div>
      )}
      {!giornale && visibili.length > mostra ? (
        <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
          <span>{tTesto("Scritture {mostra} di {n}: la stampa le contiene tutte.", { mostra, n: visibili.length })}</span>
          <Button size="sm" variant="outline" onClick={() => setMostra((n) => n + 300)}>{tTesto("Mostra altre")}</Button>
        </div>
      ) : null}

      <DettaglioScrittura dettaglio={dettaglio} nota={notaStorico} companyId={companyId} nomi={nomi} numeroGiornale={dettaglio ? nGiornale.get(dettaglio.id) : undefined}
        onClose={() => setDettaglioId(null)}
        onConto={apriMastrino}
        onDuplica={puoScrivere && dettaglio?.origine === "manuale" && !dettaglio.storno_di ? setCopia : undefined}
        onStorno={puoScrivere && dettaglio && !altrove && !dettaglio.storno_di && !stornate.has(dettaglio.id) ? setStorno : undefined}
        altrove={puoScrivere && !dettaglio?.storno_di && !stornate.has(dettaglio?.id ?? "") ? altrove : null}
        modificabile={!!dettaglio && scritturaProvvisoria(dettaglio, esercizio)}
        onElimina={puoScrivere && dettaglio && !altrove && dettaglio.origine !== "storno" && scritturaProvvisoria(dettaglio, esercizio) ? setDaEliminare : undefined}
        onRiallinea={puoScrivere && dettaglio?.a_mano ? () => riallinea.mutate(dettaglio.id) : undefined}
        onRettifica={puoScrivere && dettaglio && !percheScritturaNonCorreggibile(dettaglio, stornate, esercizio) ? setRettifica : undefined} />
      <StampaDefinitiva open={definitiva} onOpenChange={setDefinitiva} companyId={companyId} anno={anno}
        onStampa={async (dal, al) => {
          // Il foglio definitivo si fa con le scritture di adesso, non con quelle lette aprendo la pagina: quelle
          // registrate nel frattempo erano già bloccate e contate, ma sulla carta mancavano.
          const lette = await scritture.refetch();
          if (lette.isError || !lette.data) {
            toast.error(tTesto("Il giornale è bloccato, ma la stampa non si è aperta"), { description: tTesto("Aprila con «Stampa libro giornale».") });
            return;
          }
          setStampa(htmlLibroGiornale({ azienda: intestazione, scritture: lette.data, conti, dal, al, definitiva: true }));
        }} />
      <NuovaScrittura key={rettifica?.id ?? (copia ? `copia-${copia.id}` : "nuova")} open={puoScrivere && (nuova || !!rettifica || !!copia)} scritture={elenco} copia={copia} onOpenChange={(v) => { setNuova(v); if (!v) { setRettifica(null); setCopia(null); if (periodo.params.get("nuova")) periodo.set({ nuova: "" }); } }} companyId={companyId} conti={conti} daRettificare={rettifica} modificaProvvisoria={!!rettifica && scritturaProvvisoria(rettifica, esercizio)}
        dataProposta={dataPropostaScrittura(anno, esercizio, oggi())}
        onFatto={() => void qc.invalidateQueries({ queryKey: chiave(companyId) })} />
      <StornaScrittura key={storno?.id ?? "nessuna"} scrittura={storno} esercizio={esercizio} etichetta={storno ? etichetta(storno) : undefined} onClose={() => setStorno(null)}
        onFatto={() => void qc.invalidateQueries({ queryKey: chiave(companyId) })} />
      <Dialog open={!!daEliminare} onOpenChange={(v) => { if (!v && !elimina.isPending) { setDaEliminare(null); setMotivoEliminazione(""); } }}><DialogContent>
        <DialogHeader><DialogTitle>{tTesto("Elimina scrittura provvisoria")}</DialogTitle><DialogDescription>{tTesto("La scrittura {numero}/{esercizio} verrà rimossa e i saldi seguiranno le registrazioni rimaste. Il motivo e la copia precedente restano nello storico delle revisioni.", { numero: String(daEliminare ? (nGiornale.get(daEliminare.id) ?? daEliminare.numero) : ""), esercizio: String(daEliminare?.esercizio ?? "") })}{daEliminare && daEliminare.origine !== "manuale" ? ` ${dopoLAnnullo(daEliminare, "eliminazione", tTesto)}` : ""}</DialogDescription></DialogHeader>
        <Label htmlFor="motivo-eliminazione-scrittura">{tTesto("Motivo dell’eliminazione")}</Label><Input id="motivo-eliminazione-scrittura" value={motivoEliminazione} disabled={elimina.isPending} onChange={e => setMotivoEliminazione(e.target.value)} />
        <DialogFooter><Button variant="outline" disabled={elimina.isPending} onClick={() => { setDaEliminare(null); setMotivoEliminazione(""); }}>{tTesto("Annulla")}</Button><Button variant="destructive" disabled={elimina.isPending || !motivoEliminazione.trim()} onClick={() => elimina.mutate()}>{elimina.isPending ? tTesto("Eliminazione…") : tTesto("Elimina scrittura")}</Button></DialogFooter>
      </DialogContent></Dialog>
      <Dialog open={storniAperti} onOpenChange={(v) => { if (!stornaSelezionate.isPending) setStorniAperti(v); }}><DialogContent>
        <DialogHeader><DialogTitle>{tTesto("Storna {n} scritture manuali", { n: stornabili.length })}</DialogTitle><DialogDescription>{tTesto("Per ogni scrittura viene registrato lo storno in Dare/Avere. Gli originali e il loro storico restano nel giornale.")}</DialogDescription></DialogHeader>
        <Label htmlFor="storni-data">{tTesto("Data degli storni")}</Label><Input id="storni-data" type="date" value={dataStorni} disabled={stornaSelezionate.isPending} onChange={(e) => setDataStorni(e.target.value)} />
        <Label htmlFor="storni-motivo">{tTesto("Motivo")}</Label><Input id="storni-motivo" value={motivoStorni} disabled={stornaSelezionate.isPending} onChange={(e) => setMotivoStorni(e.target.value)} />
        <DialogFooter><Button variant="outline" disabled={stornaSelezionate.isPending} onClick={() => setStorniAperti(false)}>{tTesto("Annulla")}</Button><Button variant="destructive" disabled={stornaSelezionate.isPending || !dataStorni || !motivoStorni.trim() || !stornabili.length} onClick={() => stornaSelezionate.mutate()}>{stornaSelezionate.isPending ? tTesto("Storno in corso…") : tTesto("Conferma storni")}</Button></DialogFooter>
      </DialogContent></Dialog>
    </div>
  );
}

function DettaglioScrittura({ dettaglio, nota, companyId, nomi, numeroGiornale, onClose, onConto, onStorno, onRettifica, onElimina, onDuplica, onRiallinea, modificabile, altrove }: {
  dettaglio: Scrittura | undefined;
  /** Il numero nel libro giornale (ordine di data): può differire da quello di registrazione. */
  numeroGiornale?: number;
  companyId: string;
  nomi: ReadonlyMap<string, string>;
  onClose: () => void;
  onConto: (id: string) => void;
  onStorno?: (scrittura: Scrittura) => void;
  onRettifica?: (scrittura: Scrittura) => void;
  onElimina?: (scrittura: Scrittura) => void;
  /** Solo per le scritture a mano: ne apre una nuova con le stesse righe. */
  onDuplica?: (scrittura: Scrittura) => void;
  /** Solo per una scrittura corretta a mano: la rimette sotto la generazione automatica. */
  onRiallinea?: () => void;
  modificabile?: boolean;
  nota?: string | null;
  /** Per le scritture che si annullano da un'altra parte: dove, al posto dei pulsanti che darebbero errore. */
  altrove?: string | null;
}) {
  const tTesto = useT();
  return (
    <Dialog open={!!dettaglio} onOpenChange={open => { if (!open) onClose(); }}>
        {dettaglio && <DialogContent className="max-h-[88dvh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{tTesto("Scrittura {numero}/{esercizio}", { numero: numeroGiornale ?? dettaglio.numero, esercizio: dettaglio.esercizio })}{riferimentoDocumento(dettaglio) ? ` · ${riferimentoDocumento(dettaglio)}` : ""}</DialogTitle>
            <p className="text-sm text-muted-foreground">
              {dataIt(dettaglio.data_registrazione)} · {dettaglio.causale}
              {numeroGiornale && numeroGiornale !== dettaglio.numero ? ` · ${tTesto("ins. n. {numero}", { numero: String(dettaglio.numero) })}` : ""}
            </p>
          </DialogHeader>
          {nota && <p className="text-xs font-medium text-orange-700 dark:text-orange-300">{nota}</p>}
          {dettaglio.descrizione && <p className="break-words text-sm">{dettaglio.descrizione}</p>}
          <div className="flex flex-wrap items-baseline gap-2 border-y py-3 text-sm">
            <span className="text-muted-foreground">{tTesto("Documento collegato")}</span>
            <DocumentoScrittura companyId={companyId} scrittura={dettaglio} />
            {dettaglio.documento_data && <span>{tTesto("del {data}", { data: String(dataIt(dettaglio.documento_data) ?? "") })}</span>}
          </div>
          {dettaglio.a_mano && dalGiroAutomatico(dettaglio) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-orange-700 dark:text-orange-300">{tTesto("Corretta a mano: l’aggiornamento automatico non la riscrive più, anche se il documento cambia.")}</span>
              {onRiallinea && <Button size="sm" variant="outline" onClick={() => { onClose(); onRiallinea(); }}>{tTesto("Riallinea al documento")}</Button>}
            </div>
          )}
          <TabellaContabile>
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs"><tr><th className="p-2">{tTesto("Conto")}</th><th className="p-2">{tTesto("Descrizione")}</th><th className="p-2 text-right">{tTesto("Dare")}</th><th className="p-2 text-right">{tTesto("Avere")}</th></tr></thead>
              <tbody>{[...dettaglio.contabilita_righe].sort((a,b) => a.riga-b.riga).map(r => (
                <tr key={r.riga} className="border-t"><td className="p-2">{nomi.has(r.conto_id) ? <button className="text-left text-primary hover:underline" title={tTesto("Apri mastrino")} onClick={() => onConto(r.conto_id)}>{nomi.get(r.conto_id)}</button> : tTesto("Conto non disponibile")}</td><td className="p-2 text-muted-foreground">{r.descrizione || "—"}</td>
                  {(["dare", "avere"] as const).map(lato => <td key={lato} className="p-2 text-right tabular-nums">{Number(r[lato]) ? euro(Number(r[lato])) : "—"}</td>)}</tr>
              ))}</tbody>
              <tfoot className="border-t bg-muted/30 font-semibold"><tr><td colSpan={2} className="p-2">{tTesto("Totali")}</td>
                {(["dare", "avere"] as const).map(lato => <td key={lato} className="p-2 text-right tabular-nums">{euro(dettaglio.contabilita_righe.reduce((t,r) => t + Number(r[lato] || 0), 0))}</td>)}
              </tr></tfoot>
            </table>
          </TabellaContabile>
          {altrove && <p className="text-sm text-muted-foreground">{altrove}</p>}
          {dettaglio.origine === "manuale" && !dettaglio.storno_di && (
            <RaccordoControlloGestione companyId={companyId} scritturaId={dettaglio.id} puoScrivere={!!onRettifica || !!onStorno} />
          )}
          <DialogFooter>
            {onElimina && <Button variant="destructive" onClick={() => { onClose(); onElimina(dettaglio); }}>{tTesto("Elimina scrittura")}</Button>}
            {onDuplica && <Button variant="outline" onClick={() => { onClose(); onDuplica(dettaglio); }}><Copy className="mr-1 h-4 w-4" aria-hidden="true" />{tTesto("Duplica")}</Button>}
            {onRettifica && <Button variant="outline" onClick={() => { onClose(); onRettifica(dettaglio); }}>{modificabile ? tTesto("Modifica scrittura") : tTesto("Rettifica con storno")}</Button>}
            {onStorno && <Button variant="outline" onClick={() => { onClose(); onStorno(dettaglio); }}><Undo2 className="mr-1 h-4 w-4" />{tTesto("Storna")}</Button>}
            <Button onClick={onClose}>{tTesto("Chiudi")}</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
  );
}

function RaccordoControlloGestione({ companyId, scritturaId, puoScrivere }: {
  companyId: string; scritturaId: string; puoScrivere: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const key = chiave(companyId, "raccordo-cdg", scritturaId);
  const call = async (includi?: boolean) => {
    const { data, error } = await db.rpc("contabilita_raccordo_cdg", {
      p_company: companyId, p_scrittura: scritturaId, p_includi: includi ?? null,
    });
    if (error) throw new Error(error.message);
    return data === true;
  };
  const q = useQuery({ queryKey: key, queryFn: () => call() });
  const aggiorna = useMutation({
    mutationFn: call,
    meta: { silent: true }, // il perché si legge sotto la spunta
    onSuccess: (value) => {
      qc.setQueryData(key, value);
      void qc.invalidateQueries({ queryKey: ["cg"] });
    },
  });
  if (q.isLoading) return null;
  return (
    <div className="space-y-1 rounded-md border p-3 text-sm">
      <label className="flex items-center gap-2">
        <Checkbox checked={q.data ?? false} disabled={!puoScrivere || aggiorna.isPending || q.isError}
          onCheckedChange={(v) => aggiorna.mutate(v === true)} />
        {t("Includi nel Controllo di gestione")}
      </label>
      <p className="text-xs text-muted-foreground">{t("Usa questa opzione per gli assestamenti economici non ancora rilevati da fatture, costi o cedolini.")}</p>
      {q.isError && <p role="alert" className="text-xs text-destructive">{t("Raccordo non disponibile.")} <button className="underline" onClick={() => void q.refetch()}>{t("Riprova")}</button></p>}
      {aggiorna.isError && <p role="alert" className="text-xs text-destructive">{aggiorna.error.message}</p>}
    </div>
  );
}

function DocumentoScrittura({ companyId, scrittura }: { companyId: string; scrittura: Scrittura }) {
  const t = useT();
  const { origine, origine_id: id, documento_numero: numero } = scrittura;
  const daMovimento = origine === "incasso_documento" || origine === "prima_nota";
  const indiretto = daMovimento || origine === "incasso";
  const documento = useQuery({
    queryKey: chiave(companyId, "documento-scrittura", origine, id),
    enabled: !!id && indiretto,
    queryFn: async () => {
      if (daMovimento) {
        const { data, error } = await supabase.from("prima_nota_entries").select("documento_fiscale_id, invoice_id").eq("company_id", companyId).eq("id", id!).maybeSingle();
        if (error) throw error;
        if (data?.documento_fiscale_id && data.invoice_id) throw new Error("Documento sorgente da verificare");
        if (data?.documento_fiscale_id) return { id: data.documento_fiscale_id, origine: "nativa" as const };
        return data?.invoice_id ? { id: data.invoice_id, origine: "importata" as const } : null;
      }
      const { data, error } = await supabase.from("invoice_payments").select("invoice_id").eq("company_id", companyId).eq("id", id!).maybeSingle();
      if (error) throw error;
      return data?.invoice_id ? { id: data.invoice_id, origine: "importata" as const } : null;
    },
  });
  if (id && indiretto && documento.isLoading) return <span role="status">{t("Caricamento…")}</span>;
  if (documento.isError) return <Button size="sm" variant="outline" onClick={() => void documento.refetch()}>{t("Riprova a caricare il documento")}</Button>;
  if (origine === "f24" && id) return <VersamentoCollegato companyId={companyId} id={id} />;
  if (origine === "cedolini") {
    const periodo = scrittura.descrizione?.match(/\b(0[1-9]|1[0-2])\/(\d{4})\b/);
    if (periodo) return <Link className="font-medium text-primary hover:underline" to={`/azienda/personale?tab=cedolini&anno=${periodo[2]}&mese=${Number(periodo[1])}`}>{t("Cedolini di {mese}/{anno}", { mese: periodo[1], anno: periodo[2] })}</Link>;
  }
  const acquisto = origine === "fattura_ricevuta" || origine === "pagamento";
  const vendita = origine === "fattura_emessa" || origine === "ritenuta_subita" || origine === "incasso_fattura";
  const riferimento: { id: string | null; origine?: "nativa" | "importata" } | null =
    indiretto ? documento.data : acquisto || vendita ? { id } : null;
  return riferimento?.id
    ? <FiscalSourceViewer id={riferimento.id} origin={riferimento.origine} type={acquisto ? "acquisti" : "vendite"} label={numero || t("Apri documento")} />
    : <span>{numero || t("Nessun documento collegato")}</span>;
}

function VersamentoCollegato({ companyId, id }: { companyId: string; id: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: chiave(companyId, "versamento", id),
    queryFn: async () => {
      const { data, error } = await supabase.from("f24_entries").select("tributo_code, tributo_descrizione, importo, data_pagamento, stato").eq("company_id", companyId).eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  if (q.isLoading) return <span role="status">{t("Caricamento F24…")}</span>;
  if (q.isError) return <Button variant="outline" size="sm" onClick={() => void q.refetch()}>{t("Riprova a caricare il versamento")}</Button>;
  if (!q.data) return <span>{t("Versamento F24 non disponibile")}</span>;
  const f = q.data;
  return <details><summary className="cursor-pointer text-primary">{t("Versamento F24 · {tributo_code}", { tributo_code: String(f.tributo_code ?? "") })}</summary>
    <p className="mt-2">{f.tributo_descrizione} · {euro(f.importo)} · {f.stato === "pagato" ? t("pagato") : f.stato === "annullato" ? t("annullato") : t("da pagare")}{f.data_pagamento && ` · ${dataIt(f.data_pagamento)}`}</p>
  </details>;
}



/** Conto con ricerca per codice o descrizione: i conti movimentabili sono centinaia. */
function SceltaConto({ conti, value, onChange, companyId, tutti, etichetta, inBarra, dopo }: {
  conti: ContoContabile[]; value: string; onChange: (id: string) => void;
  /** Con l'azienda e tutto il piano si può creare il conto che manca. */
  companyId?: string; tutti?: ContoContabile[];
  etichetta?: string;
  /** Nella barra dei filtri: basso come gli altri, e l'elenco sopra la pagina. */
  inBarra?: boolean;
  /** Dove va il cursore dopo la scelta: la tastiera prosegue da sola. */
  dopo?: () => void;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [q, setQ] = useState("");
  const [nuovo, setNuovo] = useState(false);
  const appenaScelto = useRef(false);
  const scegli = (id: string) => { appenaScelto.current = true; onChange(id); setNuovo(false); setAperto(false); setQ(""); };
  const scelto = conti.find((c) => c.id === value);
  const parole = q.toLowerCase().split(/\s+/).filter(Boolean);
  const trovati = conti.filter((c) => { const t = `${c.codice} ${c.descrizione}`.toLowerCase(); return parole.every((p) => t.includes(p)); }).slice(0, 80);
  // Senza Portal nelle finestre: dentro il Dialog il focus resta nella ricerca (vedi filtri dei Contatti).
  const elenco = (
    <PopoverPrimitive.Content align="start" sideOffset={4} onEscapeKeyDown={(e) => { e.preventDefault(); setAperto(false); }}
      onCloseAutoFocus={(e) => { if (appenaScelto.current && dopo) { e.preventDefault(); dopo(); } appenaScelto.current = false; }}
      className="z-50 w-[min(460px,calc(100vw-2rem))] rounded-md border bg-popover p-0 text-popover-foreground shadow-md">
      {nuovo && companyId && tutti ? (
        <NuovoContoVeloce companyId={companyId} tutti={tutti} nome={q.trim()} onCreato={scegli} onAnnulla={() => setNuovo(false)} />
      ) : (
        <Command shouldFilter={false}>
          <CommandInput placeholder={t("Cerca codice o nome del conto…")} value={q} onValueChange={setQ} />
          <CommandList className="max-h-72">
            <CommandEmpty>{t("Nessun conto trovato")}</CommandEmpty>
            {trovati.map((c) => (
              <CommandItem key={c.id} value={c.id} onSelect={() => scegli(c.id)}>
                <span className="mr-2 font-mono text-xs text-muted-foreground">{c.codice}</span>{c.descrizione}
              </CommandItem>
            ))}
          </CommandList>
          {companyId && tutti && <button type="button" className="flex w-full items-center gap-1 border-t px-3 py-2 text-left text-sm text-primary hover:bg-accent" onClick={() => setNuovo(true)}>
            <Plus className="h-4 w-4" />{q.trim() ? t("Nuovo conto «{nome}»", { nome: q.trim() }) : t("Nuovo conto")}
          </button>}
        </Command>
      )}
    </PopoverPrimitive.Content>
  );
  return (
    <Popover open={aperto} onOpenChange={(v) => { setAperto(v); if (!v) { setQ(""); setNuovo(false); } }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={aperto} aria-label={etichetta} data-campo={inBarra ? undefined : "conto"} className={cn("justify-between truncate font-normal", inBarra ? "h-8 w-full text-xs sm:w-72" : "w-full")}>
          <span className="truncate">{scelto ? `${scelto.codice} ${scelto.descrizione}` : <span className="text-muted-foreground">{t("Scegli il conto")}</span>}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      {inBarra ? <PopoverPrimitive.Portal>{elenco}</PopoverPrimitive.Portal> : elenco}
    </Popover>
  );
}

function NuovaScrittura({ open, onOpenChange, companyId, conti, onFatto, daRettificare, copia, scritture, modificaProvvisoria = false, apertura, dataProposta }: {
  open: boolean; onOpenChange: (v: boolean) => void; companyId: string; conti: ContoContabile[]; onFatto: () => void; daRettificare?: Scrittura | null; modificaProvvisoria?: boolean;
  /** L'anno di cui si scrivono i saldi iniziali: data e causale sono fisse e si usano solo i conti del patrimonio. */
  apertura?: number;
  /** Per una scrittura nuova: un giorno dell'esercizio che si sta guardando. */
  dataProposta?: string;
  /** Si parte dalle righe di questa, con una data nuova. */
  copia?: Scrittura | null;
  /** Le scritture dell'anno: la causale propone i conti dell'ultima volta. */
  scritture?: readonly Scrittura[];
}) {
  const t = useT();
  const base = daRettificare ?? copia;
  // La data proposta arriva con lo stato dell'esercizio, che può essere ancora in lettura: vale finché non se ne sceglie un'altra.
  const [dataScelta, setData] = useState<string | null>(daRettificare?.data_registrazione ?? null);
  const data = dataScelta ?? dataProposta ?? oggi();
  const [causale, setCausale] = useState(base?.causale ?? "Giroconto");
  const [descrizione, setDescrizione] = useState(base?.descrizione ?? "");
  const [docNumero, setDocNumero] = useState(daRettificare?.documento_numero ?? "");
  const [righe, setRighe] = useState<RigaBozza[]>(() => base ? [...base.contabilita_righe].sort((a,b) => a.riga-b.riga).map((r) => ({ conto_id: r.conto_id, dare: Number(r.dare) ? String(r.dare) : "", avere: Number(r.avere) ? String(r.avere) : "", descrizione: r.descrizione ?? "" })) : apertura ? [rigaVuota(), rigaVuota(), rigaVuota(), rigaVuota()] : [rigaVuota(), rigaVuota()]);
  const movimentabili = conti.filter((c) => c.movimentabile && c.attivo && (!apertura || c.natura === "attivo" || c.natura === "passivo"));
  const esito = controllaBozza(righe, conti, t);
  const modulo = useRef<HTMLFieldSetElement>(null);
  // I conti proposti dalla causale: si cambiano da soli solo finché nessuno li ha toccati.
  const [proposta, setProposta] = useState<{ conti: string; lati: Lato[]; da: string | null } | null>(null);
  const impronta = (rr: readonly RigaBozza[]) => rr.map((r) => r.conto_id).join("|");
  const proponi = (nome: string) => {
    if (apertura || base) return;
    const intatte = righe.every((r) => !r.dare.trim() && !r.avere.trim() && !r.descrizione.trim())
      && (righe.every((r) => !r.conto_id) || impronta(righe) === proposta?.conti);
    if (!intatte) return;
    const p = proponiConti(nome, movimentabili, scritture ?? []);
    setProposta(p && { conti: impronta(p.righe), lati: p.lati, da: p.da?.data_registrazione ?? null });
    setRighe(p?.righe ?? [rigaVuota(), rigaVuota()]);
  };
  const reset = (prossima = false) => {
    setDescrizione(""); setDocNumero("");
    if (!prossima) { setData(null); setCausale("Giroconto"); setProposta(null); setRighe([rigaVuota(), rigaVuota()]); return; }
    // La prossima di solito è dello stesso giorno e dello stesso tipo: restano data, causale e conti.
    setRighe((rr) => rr.map((r) => ({ ...rigaVuota(), conto_id: r.conto_id })));
  };
  const cambia = (i: number, k: keyof RigaBozza, v: string) => setRighe((rr) => rr.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const vaiAlCampo = (riga: number, campo: string) => modulo.current?.querySelector<HTMLElement>(`[data-riga="${riga}"] [data-campo="${campo}"]`)?.focus();
  const suTasto = (e: React.KeyboardEvent<HTMLElement>) => {
    const campo = e.target as HTMLElement;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (pronta) registra.mutate(false); return; }
    if (!(campo instanceof HTMLInputElement) || !campo.dataset.campo) return;
    const i = Number(campo.closest<HTMLElement>("[data-riga]")?.dataset.riga ?? -1);
    if (e.key === "=" && i >= 0 && (campo.dataset.campo === "dare" || campo.dataset.campo === "avere")) {
      e.preventDefault();
      const manca = mancaPerQuadrare(righe, i);
      if (manca !== 0) setRighe((rr) => rr.map((r, j) => j === i ? { ...r, dare: manca < 0 ? importoNelCampo(-manca) : "", avere: manca > 0 ? importoNelCampo(manca) : "" } : r));
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const campi = [...(modulo.current?.querySelectorAll<HTMLElement>("[data-campo]") ?? [])];
    const dopo = campi[campi.indexOf(campo) + 1];
    if (dopo) dopo.focus();
    else { setRighe((rr) => [...rr, rigaVuota()]); requestAnimationFrame(() => vaiAlCampo(righe.length, "conto")); }
  };

  const riparti = useRef(false);
  const registra = useMutation({
    // `true`: registrata questa, si resta qui a scrivere la prossima.
    mutationFn: async (_prossima: boolean) => {
      const usate = righe.filter((r) => r.conto_id || r.dare.trim() || r.avere.trim());
      if (apertura) {
        const { error } = await db.rpc("contabilita_registra_apertura", {
          p_company: companyId, p_anno: apertura, p_descrizione: descrizione || null,
          p_righe: usate.map((r) => ({ conto_id: r.conto_id, dare: importo(r.dare), avere: importo(r.avere), descrizione: r.descrizione || null })),
        });
        if (error) throw error;
        return;
      }
      const { error } = await db.rpc(daRettificare ? modificaProvvisoria ? "contabilita_modifica_scrittura" : "contabilita_rettifica_scrittura" : "contabilita_registra_scrittura", {
        ...(daRettificare && modificaProvvisoria ? { p_revisione: daRettificare.revisione ?? 1 } : {}),
        ...(daRettificare ? { p_scrittura: daRettificare.id } : { p_company: companyId }), p_data: data, p_causale: causale, p_descrizione: descrizione || null,
        p_documento_numero: docNumero || null, p_documento_data: daRettificare?.documento_data ?? null,
        p_righe: usate.map((r) => ({ conto_id: r.conto_id, dare: importo(r.dare), avere: importo(r.avere), descrizione: r.descrizione || null })),
      });
      if (error) throw error;
    },
    onSuccess: (_, prossima) => { toast.success(apertura ? t("Saldi iniziali registrati") : daRettificare ? modificaProvvisoria ? t("Scrittura provvisoria modificata") : t("Scrittura rettificata: originale stornato e nuova registrazione salvata") : t("Scrittura registrata")); reset(prossima); onFatto(); if (prossima) riparti.current = true; else onOpenChange(false); },
    onError: (e) => toast.error(t("Scrittura non registrata"), { description: messaggioErroreOperazione(e) }),
  });
  // Il cursore torna sul primo importo solo quando i campi si riaprono: durante il salvataggio sono spenti.
  const primoLato = proposta?.lati[0] ?? "dare";
  useEffect(() => {
    if (registra.isPending || !riparti.current) return;
    riparti.current = false;
    modulo.current?.querySelector<HTMLElement>(`[data-riga="0"] [data-campo="${primoLato}"]`)?.focus();
  }, [registra.isPending, primoLato]);
  const pronta = !registra.isPending && esito.problemi.length === 0 && !!causale.trim() && !!data;
  const iniziata = righe.some((r) => r.conto_id || r.dare || r.avere);

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!registra.isPending) onOpenChange(v); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto" onKeyDown={suTasto}>
        <DialogHeader><DialogTitle>{apertura ? t("Saldi iniziali al 01/01/{anno}", { anno: apertura }) : daRettificare ? modificaProvvisoria ? t("Modifica scrittura provvisoria") : t("Rettifica scrittura") : copia ? t("Copia di una scrittura") : t("Nuova scrittura Dare/Avere")}</DialogTitle><DialogDescription>{apertura ? t("Quanto c'era il 1° gennaio: in dare banca, cassa, crediti e beni; in avere debiti, fondi, capitale e utili. Costi e ricavi partono da zero. Di solito sono i saldi del bilancio dell'anno prima, dallo studio.") : daRettificare ? modificaProvvisoria ? t("La scrittura conserva il suo numero. La versione precedente resta nello storico delle revisioni.") : t("La scrittura {numero}/{esercizio} viene stornata e sostituita con questa registrazione.", { numero: String(daRettificare.numero ?? ""), esercizio: String(daRettificare.esercizio ?? "") }) : t("Registra anche stipendi, costi senza fattura, ratei, risconti e altre rilevazioni di competenza. Le righe Dare e Avere devono quadrare; il documento è facoltativo.")}</DialogDescription></DialogHeader>
        <fieldset ref={modulo} disabled={registra.isPending} className="space-y-3">
          <div className={apertura ? "grid gap-2" : "grid grid-cols-2 gap-2 sm:grid-cols-4"}>
            {!apertura && <>
            <div className="space-y-1"><Label>{t("Data")}</Label><Input type="date" data-campo="data" value={data} onChange={(e) => setData(e.target.value)} /></div>
            <div className="space-y-1">
              <Label>{t("Causale")}</Label>
              {/* Un Select, non un datalist: col valore già scritto il browser mostrava solo «Giroconto». */}
              <Select value={CAUSALI.includes(causale) ? causale : "__altra"} onValueChange={(v) => { const nome = v === "__altra" ? "" : v; setCausale(nome); proponi(nome); }}>
                <SelectTrigger aria-label={t("Causale")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {/* Tradotta a video; nel giornale, che è un registro di legge, resta la parola italiana. */}
                  {CAUSALI.map((c) => <SelectItem key={c} value={c}>{t(c)}</SelectItem>)}
                  <SelectItem value="__altra">{t("Altra causale…")}</SelectItem>
                </SelectContent>
              </Select>
              {!CAUSALI.includes(causale) ? <Input autoFocus data-campo="causale" value={causale} onChange={(e) => setCausale(e.target.value)} onBlur={() => proponi(causale)} placeholder={t("Scrivi la causale")} aria-label={t("Altra causale")} /> : null}
            </div>
            <div className="space-y-1"><Label>{t("Documento")}</Label><Input data-campo="documento" value={docNumero} onChange={(e) => setDocNumero(e.target.value)} placeholder="n." /></div>
            </>}
            <div className="space-y-1"><Label>{t("Descrizione")}</Label><Input data-campo="descrizione" value={descrizione} onChange={(e) => setDescrizione(e.target.value)} /></div>
          </div>
          {/* Il posto c'è sempre: scegliendo la causale le righe non si spostano. */}
          {!apertura && !base && <p className="min-h-4 text-xs text-muted-foreground">
            {proposta ? proposta.da ? t("Conti dell'ultima scrittura con questa causale ({data}): cambiali se serve.", { data: dataIt(proposta.da) }) : t("Conti usuali per questa causale: cambiali se serve.")
              : t("Scegli la causale: se è già stata usata, i conti si mettono da soli.")}
          </p>}
          <div className="space-y-2">
            {righe.map((r, i) => (
              <div key={i} data-riga={i} className="grid grid-cols-12 items-end gap-2">
                <div className="col-span-12 space-y-1 sm:col-span-5">
                  {i === 0 ? <Label>{t("Conto")}</Label> : null}
                  <SceltaConto conti={movimentabili} tutti={conti} companyId={companyId} value={r.conto_id} onChange={(v) => cambia(i, "conto_id", v)} dopo={() => vaiAlCampo(i, proposta?.lati[i] ?? (mancaPerQuadrare(righe, i) > 0 ? "avere" : "dare"))} />
                </div>
                <div className="col-span-4 space-y-1 sm:col-span-2">{i === 0 ? <Label>{t("Dare")}</Label> : null}<Input inputMode="decimal" data-campo="dare" aria-label={t("Dare, riga {n}", { n: i + 1 })} className="text-right tabular-nums" placeholder={proposta?.lati[i] === "dare" ? "0,00" : undefined} value={r.dare} onChange={(e) => cambia(i, "dare", e.target.value)} /></div>
                <div className="col-span-4 space-y-1 sm:col-span-2">{i === 0 ? <Label>{t("Avere")}</Label> : null}<Input inputMode="decimal" data-campo="avere" aria-label={t("Avere, riga {n}", { n: i + 1 })} className="text-right tabular-nums" placeholder={proposta?.lati[i] === "avere" ? "0,00" : undefined} value={r.avere} onChange={(e) => cambia(i, "avere", e.target.value)} /></div>
                <div className="col-span-3 space-y-1 sm:col-span-2">{i === 0 ? <Label>{t("Nota")}</Label> : null}<Input data-campo="nota" aria-label={t("Nota, riga {n}", { n: i + 1 })} value={r.descrizione} onChange={(e) => cambia(i, "descrizione", e.target.value)} /></div>
                <div className="col-span-1">
                  <Button variant="ghost" size="icon" aria-label={t("Togli riga")} disabled={righe.length <= 2} onClick={() => { setRighe((rr) => rr.filter((_, j) => j !== i)); setProposta((p) => p && { ...p, lati: p.lati.filter((_, j) => j !== i) }); }}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setRighe((rr) => [...rr, rigaVuota()])}><Plus className="mr-1 h-4 w-4" />{t("Riga")}</Button>
          </div>
        </fieldset>
        {/* I totali e i pulsanti restano in vista anche con molte righe. */}
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 space-y-2 border-t bg-background px-6 py-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span>{t("Dare {dare} · Avere {avere}", { dare: euro(esito.dare), avere: euro(esito.avere) })}</span>
            <span role="status" className={cn("font-semibold", !iniziata ? "text-muted-foreground" : esito.differenza === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-orange-700 dark:text-orange-300")}>
              {esito.differenza === 0 ? iniziata ? t("Quadra") : t("Differenza {valore}", { valore: euro(0) }) : t("Differenza {valore}", { valore: euro(Math.abs(esito.differenza)) })}
            </span>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={esito.differenza === 0 || registra.isPending} onClick={() => setRighe((rr) => pareggia(rr, proposta?.lati))}
              title={t("Scrive la differenza sulla riga che manca. Dalla tastiera: il tasto «=» in Dare o in Avere.")}>{t("Pareggia")}</Button>
            <span className="ml-auto text-xs text-muted-foreground max-lg:hidden">{t("Invio: campo dopo · =: pareggia · Ctrl+Invio: registra")}</span>
          </div>
          <p className="min-h-4 text-xs text-destructive">{iniziata && esito.problemi.length > 0 ? `${esito.problemi[0]}${esito.problemi.length > 1 ? ` · ${t("e altre {n} cose", { n: esito.problemi.length - 1 })}` : ""}` : ""}</p>
        <DialogFooter>
          <Button variant="outline" disabled={registra.isPending} onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
          {!daRettificare && !apertura && <Button variant="outline" onClick={() => registra.mutate(true)} disabled={!pronta}>{t("Registra e scrivi la prossima")}</Button>}
          <Button onClick={() => registra.mutate(false)} disabled={!pronta}>
            {registra.isPending ? t("Registrazione…") : daRettificare ? modificaProvvisoria ? t("Salva modifiche") : t("Salva rettifica") : t("Registra")}
          </Button>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StornaScrittura({ scrittura, esercizio, etichetta, onClose, onFatto }: { scrittura: Scrittura | null; esercizio: StatoEsercizioRiga | null | undefined; etichetta?: string; onClose: () => void; onFatto: () => void }) {
  const t = useT();
  const [data, setData] = useState(() => (scrittura ? dataPropostaStorno(scrittura, esercizio, oggi()) : oggi()));
  const [motivo, setMotivo] = useState("");
  const storna = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("contabilita_storna_scrittura", { p_scrittura: scrittura!.id, p_data: data, p_motivo: motivo });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Scrittura stornata")); setMotivo(""); onClose(); onFatto(); },
    onError: (e) => toast.error(t("Storno non registrato"), { description: messaggioErroreOperazione(e) }),
  });
  return (
    <Dialog open={!!scrittura} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t("Storna la scrittura {numero}", { numero: scrittura ? (etichetta ?? `${scrittura.numero}/${scrittura.esercizio}`) : "" })}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          {t("Una scrittura registrata non si cancella: si registra quella inversa, con la data dello storno. Poi, se serve, si registra quella giusta.")}
          {scrittura && scrittura.origine !== "manuale" ? ` ${dopoLAnnullo(scrittura, "storno", t)}` : ""}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <div className="space-y-1"><Label htmlFor="storno-data">{t("Data")}</Label><Input id="storno-data" type="date" min={scrittura?.data_registrazione} value={data} onChange={(e) => setData(e.target.value)} /></div>
          <div className="col-span-2 space-y-1"><Label>{t("Motivo")}</Label><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={t("es. conto sbagliato")} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
          <Button onClick={() => storna.mutate()} disabled={storna.isPending || !motivo.trim() || !data}>{t("Storna")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Bilancio di verifica e bilancio CEE dell'esercizio, dalle scritture. */
const VISTE_BILANCIO = [["sezioni", "Stato patrimoniale e conto economico"], ["verifica", "Bilancio di verifica"]] as const;

function Bilancio({ companyId, anno, conti, puoScrivere }: { companyId: string; anno: number; conti: ContoContabile[]; puoScrivere: boolean }) {
  const t = useT();
  const scritture = useScritture(companyId, anno);
  const mancano = useSaldiMancanti(companyId, anno, scritture.data ?? []);
  const isMobile = useIsMobile();
  const intestazione = useIntestazioneAzienda();
  const [stampa, setStampa] = useState<{ html: string; nome: string } | null>(null);
  // Per default la lettura dello studio: stato patrimoniale e conto economico divisi (11/11/2026).
  // Nell'indirizzo, così tornando da un conto si ritrova lo stesso bilancio.
  const filtri = useFiltriUrl("cg-bilancio", { bi_vista: "sezioni", bi_al: "", bi_partitari: "0" });
  const vista = filtri.valori.bi_vista === "verifica" ? "verifica" : "sezioni";
  const finoAl = filtri.valori.bi_al;
  const dettaglioPartitari = filtri.valori.bi_partitari === "1";
  const apriMastrino = useApriMastrino("bilancio");
  const contoDi = useMemo(() => new Map(conti.map((c) => [c.codice, c.id])), [conti]);
  const daiLati = { memoria: `${companyId}:${anno}`, onConto: (codice: string) => { const id = contoDi.get(codice); if (id) apriMastrino(id); },
    onPartitari: () => filtri.imposta("bi_partitari", "1") };
  const dataBilancio = finoAl.startsWith(`${anno}-`) ? finoAl : `${anno}-12-31`;
  if (scritture.isLoading || scritture.isError) {
    return <FiscalQueryState loading={scritture.isLoading} error={scritture.isError} onRetry={() => void scritture.refetch()} />;
  }
  const saldi = saldiPerConto(scritture.data ?? [], conti, dataBilancio);
  const verifica = bilancioDiVerifica(saldi);
  const cee = bilancioCee(saldi);
  const sezioni = bilancioASezioni(saldi, conti, { dettaglioPartitari });
  const periodo = `Dal 01/01/${anno} al ${dataIt(dataBilancio)}`;
  // Il foglio stampato esce dalla pagina senza gli avvisi: che mancano i saldi iniziali lo deve dire lui.
  const avviso = mancano ? testoSaldiMancanti(mancano, anno, italiano) : undefined;
  const periodoVista = t("Dal 01/01/{anno} al {data}", { anno, data: dataIt(dataBilancio) });
  const sbilancio = Math.round((cee.totaleAttivo - cee.totalePassivo) * 100) / 100;
  const mesi = ricaviECostiPerMese((scritture.data ?? []).filter(s => s.data_registrazione <= dataBilancio), conti, anno);
  return (
    <div className="space-y-3">
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa.html}
          title={t("{nome} — anteprima di stampa", { nome: String(stampa.nome ?? "") })} fileName={`${stampa.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${anno}`} soloPdf />
      )}
      <ComandiPagina azioni={<StampaEsporta voci={[
        { etichetta: t("Stampa stato patrimoniale e conto economico"), icona: Printer, onSelect: () => setStampa({ html: htmlBilancioSezioni({ azienda: intestazione, bilancio: sezioni, periodo, avviso }), nome: "Bilancio a sezioni" }) },
        { etichetta: t("Stampa bilancio di verifica"), icona: Printer, onSelect: () => setStampa({ html: htmlBilancioVerifica({ azienda: intestazione, verifica, periodo, avviso }), nome: "Bilancio di verifica" }) },
        { etichetta: t("Stampa bilancio CEE"), icona: Printer, onSelect: () => setStampa({ html: htmlBilancioCee({ azienda: intestazione, bilancio: cee, periodo, avviso }), nome: "Bilancio CEE" }) },
      ]} />} />
      <OperationalSummary label={t("Riepilogo")} title={t("Riepilogo")} icon={Scale}
        destra={<span className="text-xs text-muted-foreground">{periodoVista}</span>}>
        <OperationalSummaryMetric tone={sbilancio !== 0 ? "orange" : "blue"} label={t("Totale attivo")} value={euro(cee.totaleAttivo)} />
        <OperationalSummaryMetric tone={sbilancio !== 0 ? "orange" : "blue"} label={t("Totale passivo e netto")} value={euro(cee.totalePassivo)}
          hint={sbilancio !== 0 ? t("Non pareggia con l'attivo: {importo} di differenza", { importo: euro(sbilancio) }) : t("Pareggia con l'attivo")} />
        <OperationalSummaryMetric tone="blue" label={cee.utile >= 0 ? t("Utile dell'esercizio") : t("Perdita dell'esercizio")} value={euro(cee.utile)} />
        <AperturaMancante accanto companyId={companyId} anno={anno} scritture={scritture.data ?? []} conti={conti} puoScrivere={puoScrivere} />
        {(!verifica.quadra || sbilancio !== 0 || cee.vociNonIndicate.length > 0) && (
          <AccantoPagina><AvvisoInRiga testo={<>{t("Bilancio")} · {t("Da verificare")}</>}>
            {!verifica.quadra ? <p>{t("Il bilancio di verifica non quadra: dare {totaleDare}, avere {totaleAvere}.", { totaleDare: euro(verifica.totaleDare), totaleAvere: euro(verifica.totaleAvere) })}</p> : null}
            {sbilancio !== 0 ? <p>{t("Attivo e passivo differiscono di {sbilancio}: un conto ha la natura sbagliata nel piano dei conti.", { sbilancio: euro(sbilancio) })}</p> : null}
            {cee.vociNonIndicate.length > 0 ? <p>{t("Conti senza una voce CEE riconosciuta: {vociNonIndicate}.", { vociNonIndicate: cee.vociNonIndicate.join(", ") })}</p> : null}
          </AvvisoInRiga></AccantoPagina>
        )}
      </OperationalSummary>
      <BarraElenco
        label={t("Bilancio")}
        destra={<VisteElenco label={t("Viste")} valore={vista} onCambia={(v) => filtri.imposta("bi_vista", v)}
          viste={VISTE_BILANCIO.map(([id, l]) => ({ id, nome: t(l) }))} />}
      >
        <Label htmlFor="bilancio-al" className="text-xs">{t("Bilancio al")}</Label>
        <Input id="bilancio-al" type="date" className="h-8 w-36 text-xs" min={`${anno}-01-01`} max={`${anno}-12-31`} value={dataBilancio} onChange={e => { if (e.target.value) filtri.imposta("bi_al", e.target.value === `${anno}-12-31` ? "" : e.target.value); }} />
        <label className="flex h-8 min-w-0 items-center gap-2 text-xs sm:max-lg:max-w-24 sm:max-lg:leading-tight"><Checkbox checked={dettaglioPartitari} onCheckedChange={v => filtri.imposta("bi_partitari", v === true ? "1" : "0")} />{t("Dettaglio clienti e fornitori")}</label>
      </BarraElenco>
      {!isMobile && (sezioni.attivo.totale > 0 || sezioni.passivo.totale > 0 || mesi.some(m => m.ricavi !== 0 || m.costi !== 0)) && <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("Grafici di bilancio")}</summary><div className="mt-3 space-y-3">
      {!isMobile && (sezioni.attivo.totale > 0 || sezioni.passivo.totale > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          <ComposizioneLato titolo={t("Com'è fatto l'attivo")} lato={sezioni.attivo} />
          <ComposizioneLato titolo={t("Com'è fatto il passivo e netto")} lato={sezioni.passivo} extra={sezioni.utile > 0 ? { nome: t("Utile dell'esercizio"), valore: sezioni.utile } : undefined} />
        </div>
      )}
      {!isMobile && mesi.some((m) => m.ricavi !== 0 || m.costi !== 0) && (
        <section aria-label={t("Ricavi e costi mese per mese")} className="rounded-2xl border bg-card p-4 shadow-sm">
          <h3 className="mb-3 text-sm font-semibold">{t("Ricavi e costi mese per mese")}</h3>
          <GraficoRicaviCosti righe={mesi.map((m) => ({ mese: m.mese, ricavi: m.ricavi, costi_var: m.costi, costi_fissi: 0 }))} />
        </section>
      )}
      </div></details>}
      {vista === "sezioni" ? (
        <div className="space-y-3">
          <section aria-label={t("Stato patrimoniale")} className="space-y-2">
            <h3 className="text-sm font-semibold">{t("Stato patrimoniale")}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              <LatoDelBilancio {...daiLati} titolo={t("Attivo")} lato={sezioni.attivo} />
              <LatoDelBilancio {...daiLati} titolo={t("Passivo e netto")} lato={sezioni.passivo}
                chiusura={{ etichetta: sezioni.utile >= 0 ? t("Utile dell'esercizio") : t("Perdita dell'esercizio"), importo: sezioni.utile }} />
            </div>
          </section>
          <section aria-label={t("Conto economico")} className="space-y-2">
            <h3 className="text-sm font-semibold">{t("Conto economico")}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              <LatoDelBilancio {...daiLati} titolo={t("Costi")} lato={sezioni.costi}
                chiusura={sezioni.utile > 0 ? { etichetta: t("Utile dell'esercizio"), importo: sezioni.utile } : undefined} />
              <LatoDelBilancio {...daiLati} titolo={t("Ricavi")} lato={sezioni.ricavi}
                chiusura={sezioni.utile < 0 ? { etichetta: t("Perdita dell'esercizio"), importo: -sezioni.utile } : undefined} />
            </div>
          </section>
        </div>
      ) : (
      <TabellaContabile alta posizione={`verifica:${companyId}:${dataBilancio}`}>
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
            <tr><th className="p-2">{t("Conto")}</th><th className="p-2 text-right">{t("Dare")}</th><th className="p-2 text-right">{t("Avere")}</th><th className="p-2 text-right">{t("Saldo")}</th></tr>
          </thead>
          <tbody>
            {saldi.length === 0 ? (
              <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">{t("Nessun conto movimentato nel {anno}.", { anno })}</td></tr>
            ) : saldi.map((x) => (
              <tr key={x.conto.id} className="cursor-pointer border-t" onClick={() => apriMastrino(x.conto.id)}>
                <td className="p-2"><button type="button" className="text-left text-primary hover:underline" title={t("Apri i movimenti di questo conto")}><span className="font-mono text-xs mr-2">{x.conto.codice}</span>{x.conto.descrizione}</button></td>
                <td className="p-2 text-right tabular-nums">{euro(x.dare)}</td>
                <td className="p-2 text-right tabular-nums">{euro(x.avere)}</td>
                <td className="p-2 text-right tabular-nums">{x.saldo >= 0 ? `${euro(x.saldo)} D` : `${euro(-x.saldo)} A`}</td>
              </tr>
            ))}
          </tbody>
          {saldi.length > 0 && (
            // I totali sono la prova del bilancio di verifica: dare e avere devono essere uguali.
            <tfoot>
              <tr className="border-t-2 bg-muted/30 font-semibold">
                <td className="p-2">{t("Totali")}</td>
                <td className={cn("p-2 text-right tabular-nums", !verifica.quadra && "text-destructive")}>{euro(verifica.totaleDare)}</td>
                <td className={cn("p-2 text-right tabular-nums", !verifica.quadra && "text-destructive")}>{euro(verifica.totaleAvere)}</td>
                <td className="p-2 text-right tabular-nums"><span className="block">{euro(verifica.saldiDare)} D</span><span className="block">{euro(verifica.saldiAvere)} A</span></td>
              </tr>
            </tfoot>
          )}
        </table>
      </TabellaContabile>
      )}
    </div>
  );
}

/** Un lato del bilancio: i mastri col loro totale, e sotto i conti (si aprono). In fondo il totale del lato. */
const COLORI_MASTRI = [COLORI_GRAFICO.blu, COLORI_GRAFICO.arancio, COLORI_GRAFICO.verde, "hsl(199 89% 60%)", COLORI_GRAFICO.rosso, "hsl(var(--muted-foreground))"];

/**
 * Com'è fatto un lato del bilancio: ciambella dei mastri (i primi cinque,
 * gli altri insieme) con la legenda in euro e percentuale.
 */
function ComposizioneLato({ titolo, lato, extra }: { titolo: string; lato: LatoBilancio; extra?: { nome: string; valore: number } }) {
  const t = useT();
  const fermo = usePreferisceMenoMovimento();
  const positivi = lato.mastri.filter((m) => m.totale > 0).sort((a, b) => b.totale - a.totale);
  const fette = positivi.slice(0, 5).map((m) => ({ nome: `${m.descrizione || m.codice || t("Senza mastro")}${latoContrario(m, lato.parte, t)}`, valore: m.totale }));
  const resto = positivi.slice(5).reduce((s, m) => s + m.totale, 0);
  if (resto > 0) fette.push({ nome: t("Altri mastri"), valore: resto });
  // Il passivo si legge con l'utile, come nella tabella: così il totale torna con l'attivo.
  if (extra && extra.valore > 0) fette.push(extra);
  const tot = fette.reduce((s, f) => s + f.valore, 0);
  if (fette.length === 0 || tot <= 0) return null;
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-sm">
      <h4 className="mb-2 text-sm font-semibold">{titolo}</h4>
      <div className="grid items-center gap-4 sm:grid-cols-[150px_minmax(0,1fr)]">
        <div className="relative h-[150px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={fette} dataKey="valore" nameKey="nome" innerRadius={46} outerRadius={70} paddingAngle={fette.length > 1 ? 2 : 0} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={!fermo} animationDuration={800}>
                {fette.map((f, i) => <Cell key={f.nome} fill={COLORI_MASTRI[i % COLORI_MASTRI.length]} />)}
              </Pie>
              <RechartsTooltip content={(p) => <TooltipScheda active={p.active} payload={(p.payload ?? []).map((x) => ({ ...x, color: (x.payload as { fill?: string } | undefined)?.fill })) as never} label={titolo} />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Totale")}</span>
            <span className="text-xs font-bold tabular-nums">{euroAsse(tot)}</span>
          </div>
        </div>
        <ul className="space-y-1.5 text-xs">
          {fette.map((f, i) => (
            <li key={f.nome} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLORI_MASTRI[i % COLORI_MASTRI.length] }} />
              <span className="min-w-0 flex-1 truncate">{f.nome}</span>
              <span className="tabular-nums">{euro(f.valore)}</span>
              <span className="w-9 text-right tabular-nums text-muted-foreground">{Math.round((f.valore / tot) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** « · a debito»: il conto è dell'altro lato, ma il suo saldo è di segno contrario (una banca in rosso). */
function latoContrario(m: MastroInBilancio, parte: ParteBilancio, t: Traduttore): string {
  return m.contrario ? ` · ${parte === "attivo" ? t("a credito") : t("a debito")}` : "";
}

/** I mastri lasciati aperti, per azienda e anno: tornando dal conto al bilancio sono ancora aperti. */
const MASTRI_APERTI = new Set<string>();

function LatoDelBilancio({ titolo, lato, chiusura, memoria, onConto, onPartitari }: {
  titolo: string; lato: LatoBilancio; chiusura?: { etichetta: string; importo: number };
  memoria: string; onConto: (codice: string) => void; onPartitari: () => void;
}) {
  const t = useT();
  const totale = lato.totale + (chiusura?.importo ?? 0);
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between bg-muted/50 px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
        <span>{titolo}</span><span className="tabular-nums">{euro(totale)}</span>
      </div>
      {lato.mastri.length === 0 && !chiusura ? <p className="p-3 text-sm text-muted-foreground">{t("Nessun conto movimentato.")}</p> : null}
      <ul className="divide-y text-sm">
        {lato.mastri.map((m) => {
          const nome = `${memoria}:${lato.parte}:${m.codice}-${m.descrizione}`;
          return (
          <li key={`${m.codice}-${m.descrizione}`}>
            <details open={MASTRI_APERTI.has(nome)} onToggle={(e) => { if (e.currentTarget.open) MASTRI_APERTI.add(nome); else MASTRI_APERTI.delete(nome); }}>
              <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 font-medium hover:bg-muted/40">
                <span className="min-w-0 truncate">{m.codice ? <span className="mr-1.5 font-mono text-xs text-muted-foreground">{m.codice}</span> : null}{m.descrizione}{latoContrario(m, lato.parte, t)}</span>
                <span className="shrink-0 tabular-nums">{euro(m.totale)}</span>
              </summary>
              <ul className="pb-1">
                {m.conti.map((c) => (
                  <li key={c.codice}>
                    <button type="button" title={t("Apri i movimenti di questo conto")} onClick={() => onConto(c.codice)}
                      className="flex w-full items-center justify-between gap-2 py-1 pl-8 pr-3 text-left text-xs hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="min-w-0 truncate text-primary"><span className="mr-1.5 font-mono text-muted-foreground">{c.codice}</span>{c.descrizione}</span>
                      <span className="shrink-0 tabular-nums">{euro(c.importo)}</span>
                    </button>
                  </li>
                ))}
                {m.conti.length === 0 && <li><button type="button" className="py-1 pl-8 pr-3 text-left text-xs text-primary hover:underline" onClick={onPartitari}>{t("Mostra cliente per cliente e fornitore per fornitore")}</button></li>}
              </ul>
            </details>
          </li>
          );
        })}
        {chiusura ? (
          <li className="flex items-center justify-between bg-muted/30 px-3 py-1.5 font-semibold">
            <span>{chiusura.etichetta}</span><span className="tabular-nums">{euro(chiusura.importo)}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** Cambia la classificazione di un conto: descrizione, natura, voce CEE, ruolo e nota. I movimenti restano. */
function ModificaConto({ conto, onClose, onFatto }: { conto: ContoContabile | null; onClose: () => void; onFatto: () => void }) {
  const t = useT();
  const [descrizione, setDescrizione] = useState("");
  const [natura, setNatura] = useState<ContoContabile["natura"]>("costo");
  const [voce, setVoce] = useState("");
  const [ruolo, setRuolo] = useState("");
  const [nota, setNota] = useState("");
  const [per, setPer] = useState<string | null>(null);
  if (conto && per !== conto.id) {
    setPer(conto.id);
    setDescrizione(conto.descrizione);
    setNatura(conto.natura);
    setVoce(conto.voce_cee ?? "");
    setRuolo(conto.codice_standard ?? "");
    setNota(conto.nota ?? "");
  }
  const salva = useMutation({
    mutationFn: async () => {
      const sezione = NATURE.find((n) => n.value === natura)!.sezione;
      const { error } = await db.rpc("contabilita_aggiorna_conto", {
        p_conto: conto!.id, p_descrizione: descrizione, p_natura: natura, p_sezione_cee: sezione,
        p_voce_cee: voce, p_codice_standard: ruolo, p_nota: nota,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Conto aggiornato")); setPer(null); onClose(); onFatto(); },
    onError: (e) => toast.error(t("Conto non aggiornato"), { description: messaggioErrore(e) }),
  });
  return (
    <Dialog open={!!conto} onOpenChange={(v) => { if (!v) { setPer(null); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t("Conto {codice}", { codice: String(conto?.codice ?? "") })}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>{t("Descrizione")}</Label><Input value={descrizione} onChange={(e) => setDescrizione(e.target.value)} /></div>
          <div className="space-y-1">
            <Label>{t("Natura")}</Label>
            <Select value={natura} onValueChange={(v) => setNatura(v as ContoContabile["natura"])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{NATURE.map((n) => <SelectItem key={n.value} value={n.value}>{t(n.label)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><Label>{t("Voce CEE")}</Label><Input value={voce} onChange={(e) => setVoce(e.target.value)} placeholder="C.II.1" /></div>
            <div className="space-y-1"><Label>{t("Ruolo (piano standard)")}</Label><Input value={ruolo} onChange={(e) => setRuolo(e.target.value)} placeholder={t("es. 05.01")} /></div>
          </div>
          <div className="space-y-1">
            <Label>{t("Nota")}</Label>
            <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder={t("Vuota quando la classificazione è confermata")} />
          </div>
          <p className="text-xs text-muted-foreground">{t("Il ruolo dice alle scritture dai documenti quale conto usare: 05.01 clienti, 13.04 fornitori, 06.01 banca, 05.10 e 13.10 IVA, 20.01 ricavi, 30.01 acquisti.")}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setPer(null); onClose(); }}>{t("Annulla")}</Button>
          <Button onClick={() => salva.mutate()} disabled={salva.isPending || !descrizione.trim()}>{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Una scrittura rifatta (es. F24 ripartito per tributo) resta nel giornale con il suo storno e la nuova:
 * chi la apre deve vedere che non pesa più sul saldo e dov'è quella buona. I numeri sono quelli del libro giornale.
 */
function notaStoricoScrittura(d: Scrittura | undefined, elenco: readonly Scrittura[], stornate: ReadonlySet<string>, nGiornale: ReadonlyMap<string, number>, tTesto: ReturnType<typeof useT>): string | null {
  if (!d) return null;
  const num = (x: Scrittura) => nGiornale.get(x.id) ?? x.numero;
  if (d.storno_di) {
    const originale = elenco.find(x => x.id === d.storno_di);
    return originale ? tTesto("Questo storno annulla la scrittura {n}.", { n: num(originale) }) : null;
  }
  if (!stornate.has(d.id)) return null;
  const storno = elenco.find(x => x.storno_di === d.id);
  const nuova = d.origine_id ? elenco.find(x => x.id !== d.id && x.origine === d.origine && x.origine_id === d.origine_id && !x.storno_di && !stornate.has(x.id) && x.numero > d.numero) : undefined;
  if (storno && nuova) return tTesto("Questa scrittura è stata annullata dallo storno {storno} e sostituita dalla {nuova}: nel saldo conta solo la {nuova}.", { storno: num(storno), nuova: num(nuova) });
  return storno ? tTesto("Questa scrittura è stata annullata dallo storno {storno}: non pesa più sul saldo.", { storno: num(storno) }) : tTesto("Questa scrittura è stata annullata da uno storno: non pesa più sul saldo.");
}

/** Scritture annullate e il loro storno, presenti entrambe: tolte dalla vista il saldo non cambia (si compensano). */
function senzaRifatte(elenco: readonly Scrittura[]): Scrittura[] {
  const ids = new Set(elenco.map(x => x.id));
  const daNascondere = new Set<string>();
  for (const x of elenco) {
    if (x.storno_di && ids.has(x.storno_di)) { daNascondere.add(x.id); daNascondere.add(x.storno_di); }
  }
  return elenco.filter(x => !daNascondere.has(x.id));
}

/** Dal numero al dettaglio: apre i movimenti di un conto ricordando da dove si viene. */
function useApriMastrino(da: Vista) {
  const { set } = useFiscalPeriod();
  return (conto: string) => set({ vista: "mastrini", conto, da, ma_sogg: "", ma_cerca: "" });
}

/** Mastrino di un conto e, per clienti e fornitori, il partitario: quanto deve o avanza ognuno. */
function Mastrini({ companyId, anno, conti, puoScrivere }: { companyId: string; anno: number; conti: ContoContabile[]; puoScrivere: boolean }) {
  const tTesto = useT();
  const [dettaglioId, setDettaglioId] = useState<string | null>(null);
  const nomi = useMemo(() => new Map(conti.map(c => [c.id, `${c.codice} ${c.descrizione}`])), [conti]);
  const scritture = useScritture(companyId, anno);
  const intestazione = useIntestazioneAzienda();
  const periodo = useFiscalPeriod();
  const contoId = periodo.params.get("conto");
  // Di chi è ogni riga di clienti e fornitori, e che cosa l'anno porta con sé da quelli prima: una lettura
  // sola, uguale per chiunque possa vedere la contabilità.
  const identita = useQuery({
    queryKey: chiave(companyId, "partite-soggetti", anno),
    enabled: !!companyId && (scritture.data?.length ?? 0) > 0,
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_partite_soggetti", { p_company: companyId, p_anno: anno });
      if (error) throw error;
      return (data ?? null) as EsitoPartite | null;
    },
  });
  // Nell'indirizzo: da una scheda si torna indietro col browser. Soggetto e ricerca non si ricordano oltre, valgono
  // per quel conto; le scritture rifatte (annullata + storno) sono nascoste di partenza, il saldo non cambia.
  const filtri = useFiltriUrl("cg-mastrini", { ma_sogg: "", ma_cerca: "", ma_rifatte: "0" }, [], undefined, ["ma_sogg", "ma_cerca"]);
  const soggetto = filtri.valori.ma_sogg || null;
  const nascondiRifatte = filtri.valori.ma_rifatte !== "1";
  const [stampa, setStampa] = useState<string | null>(null);
  // Cerca un cliente/fornitore nel partitario o un movimento nel mastrino (16/11/2026).
  const { testo: cercaM, scriviTesto: setCercaM } = useRicercaUrl(filtri.valori.ma_cerca, (v) => filtri.imposta("ma_cerca", v));
  const qm = useDeferredValue(cercaM).trim().toLowerCase();
  const tutte = useMemo(() => scritture.data ?? [], [scritture.data]);
  // Con i soggetti sulle righe: per i partitari e le schede. Il mastrino intero resta com'è nel giornale.
  const perSoggetto = useMemo(() => conSoggetti(tutte, identita.data), [tutte, identita.data]);
  const nGiornaleM = useMemo(() => numeriGiornale(tutte), [tutte]);
  const stornateM = useMemo(() => new Set(tutte.flatMap((s) => [...(s.storno_di ? [s.storno_di] : []), ...(s.stornata ? [s.id] : [])])), [tutte]);
  const conRifatte = useMemo(() => senzaRifatte(tutte).length !== tutte.length, [tutte]);
  const movimentati = useMemo(() => {
    const usati = new Set((scritture.data ?? []).flatMap((s) => s.contabilita_righe.map((r) => r.conto_id)));
    return conti.filter((c) => c.movimentabile && usati.has(c.id));
  }, [scritture.data, conti]);
  // Il conto chiesto, anche se quest'anno non ha movimenti: aprirne un altro al suo posto confondeva.
  const conto = conti.find((c) => c.id === contoId && c.movimentabile) ?? movimentati.find((c) => contoAPartite(c)) ?? movimentati[0];
  const elencoCompleto = tutte;
  const elenco = useMemo(() => nascondiRifatte ? senzaRifatte(tutte) : tutte, [nascondiRifatte, tutte]);
  const elencoSoggetti = useMemo(() => nascondiRifatte ? senzaRifatte(perSoggetto) : perSoggetto, [nascondiRifatte, perSoggetto]);
  const partiteTutte = useMemo(() => conto && contoAPartite(conto) ? partitario(elencoSoggetti, conto.id) : [], [conto, elencoSoggetti]);
  const aPartite = !!conto && contoAPartite(conto) && soggetto === null;
  const mTutto = useMemo(() => !conto || aPartite ? null : mastrino(soggetto ? elencoSoggetti : elenco, conto.id, soggetto ?? undefined, nGiornaleM), [conto, aPartite, soggetto, elencoSoggetti, elenco, nGiornaleM]);
  if (scritture.isLoading || scritture.isError) {
    return <FiscalQueryState loading={scritture.isLoading} error={scritture.isError} onRetry={() => void scritture.refetch()} />;
  }
  const setSoggetto = (v: string | null) => periodo.set({ conto: conto?.id ?? "", ma_sogg: v ?? "", ma_cerca: "" });
  if (!conto) return <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{tTesto("Nessun conto movimentato nel {anno}.", { anno })} {tTesto("I movimenti arrivano dalle scritture: comincia da «Scritture».")}</p>;
  if (contoAPartite(conto) && identita.isLoading) return <p role="status">{tTesto("Verifica delle anagrafiche in corso…")}</p>;
  const nomeSoggetto = partiteTutte.find(x=>x.chiave===soggetto)?.soggetto ?? null;
  if (contoAPartite(conto) && soggetto && !nomeSoggetto) return <Button onClick={() => setSoggetto(null)}>{tTesto("Elenco aggiornato. Torna ai soggetti")}</Button>;
  const partite = qm ? partiteTutte.filter((x) => x.soggetto.toLowerCase().includes(qm)) : partiteTutte;
  const totPartite = partite.reduce((t, x) => ({ dare: t.dare + x.dare, avere: t.avere + x.avere, saldo: t.saldo + x.saldo, movimenti: t.movimenti + x.movimenti }), { dare: 0, avere: 0, saldo: 0, movimenti: 0 });
  const m = mTutto && qm
    ? { ...mTutto, movimenti: mTutto.movimenti.filter((x) => `${x.causale} ${x.descrizione ?? ""} ${x.numero}`.toLowerCase().includes(qm)) }
    : mTutto;
  const da = periodo.params.get("da") as Vista | null;
  // Da un bilancio a metà anno: il conto mostra tutto l'anno, quindi si dice anche il numero da cui si è partiti.
  const alBilancio = da === "bilancio" ? periodo.params.get("bi_al") : null;
  const saldoTesto = (n: number) => (n === 0 ? euro(0) : `${euro(Math.abs(n))} ${n > 0 ? "D" : "A"}`);
  const torna = da && da in VISTE && da !== "mastrini" ? VISTE[da].nome : null;
  function cambiaConto(id: string) {
    periodo.set({ conto: id, ma_sogg: "", ma_cerca: "" });
  }
  return (
    <div className="space-y-3">
      <AperturaMancante accanto companyId={companyId} anno={anno} scritture={tutte} conti={conti} puoScrivere={puoScrivere} />
      {(conto.codice_standard ?? conto.codice) === "13.31" && elenco.some(s => s.origine === "cedolini" && s.contabilita_righe?.some(r => r.conto_id === conto.id)) && (
        <p className="text-sm text-muted-foreground">{tTesto("Per le righe dei cedolini, le altre trattenute sono il lordo meno contributi del dipendente, IRPEF e netto. Verifica il dettaglio nel prospetto paghe prima di attribuire il residuo.")}</p>
      )}
      <DettaglioScrittura dettaglio={elencoCompleto.find(s => s.id === dettaglioId)} companyId={companyId} nomi={nomi}
        numeroGiornale={dettaglioId ? nGiornaleM.get(dettaglioId) : undefined}
        nota={notaStoricoScrittura(elencoCompleto.find(s => s.id === dettaglioId), elencoCompleto, stornateM, nGiornaleM, tTesto)}
        onClose={() => setDettaglioId(null)}
        onConto={id => { setDettaglioId(null); if (id !== conto.id) cambiaConto(id); }} />
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={tTesto("Mastrino — anteprima di stampa")} fileName={`mastrino-${conto.codice}-${anno}`} soloPdf />
      )}
      <ComandiPagina azioni={!aPartite ? (
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setStampa(htmlMastrino({
          azienda: intestazione, scritture: soggetto ? elencoSoggetti : elenco, numeri: nGiornaleM, conto, soggetto: nomeSoggetto ?? undefined, chiaveSoggetto: soggetto ?? undefined,
          dal: `${anno}-01-01`, al: `${anno}-12-31`,
        }))}><Printer aria-hidden="true" />{soggetto ? tTesto("Stampa scheda") : tTesto("Stampa mastrino")}</Button>
      ) : undefined} />
      <BarraElenco label={tTesto("Cerca nel mastrino")}>
        {torna && <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => periodo.set({ vista: da!, da: "", ma_sogg: "", ma_cerca: "" })}>
          <ArrowLeft aria-hidden="true" />{tTesto("Torna a {vista}", { vista: tTesto(torna) })}</Button>}
        <SceltaConto inBarra etichetta={tTesto("Conto")} conti={movimentati.includes(conto) ? movimentati : [conto, ...movimentati]} value={conto.id} onChange={cambiaConto} />
        {soggetto !== null ? (
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setSoggetto(null)}>{tTesto("← Tutti i soggetti")}</Button>
        ) : null}
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={cercaM} onChange={(e) => setCercaM(e.target.value)}
            placeholder={aPartite ? tTesto("Cerca cliente o fornitore…") : tTesto("Cerca nei movimenti…")} aria-label={tTesto("Cerca nel mastrino")} className="h-8 pl-8 text-xs" />
        </div>
        {conRifatte ? (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground" title={tTesto("Una scrittura rifatta resta nel giornale con il suo storno: qui, nascosti, il saldo non cambia.")}>
            <input type="checkbox" checked={nascondiRifatte} onChange={(e) => filtri.imposta("ma_rifatte", e.target.checked ? "0" : "1")} />
            {tTesto("Nascondi le scritture rifatte")}
          </label>
        ) : null}
      </BarraElenco>
      {aPartite && identita.isError && <p role="alert">{tTesto("Identità delle partite non disponibili. Verifica le anagrafiche prima di compensare.")}</p>}
      {aPartite && partite.some(x=>!x.identificata) && <p role="status" className="text-xs text-muted-foreground">{tTesto("Le righe senza anagrafica certa richiedono verifica. Il solo nome non prova che si tratti della stessa impresa.")}</p>}
      {aPartite ? (
        <TabellaContabile alta posizione={`partite:${companyId}:${anno}:${conto.id}:${qm}`}>
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">{conto.codice_standard === "13.04" || /fornitor/i.test(conto.descrizione) ? tTesto("Fornitore") : tTesto("Cliente")}</th><th className="p-2 text-right">{tTesto("Movimenti")}</th><th className="p-2 text-right">{tTesto("Dare")}</th><th className="p-2 text-right">{tTesto("Avere")}</th><th className="p-2 text-right">{tTesto("Saldo")}</th></tr>
            </thead>
            <tbody>
              {partite.length === 0 && (
                <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">{tTesto("Nessun soggetto con «{cercaM}».", { cercaM: String(cercaM ?? "") })}</td></tr>
              )}
              {partite.map((x) => (
                <tr key={x.chiave} className="cursor-pointer border-t hover:bg-muted/40" title={tTesto("Apri la scheda di questo soggetto")} onClick={() => setSoggetto(x.chiave)}>
                  <td className="p-2"><button type="button" className="text-left text-primary hover:underline">{x.soggetto}</button></td>
                  <td className="p-2 text-right tabular-nums text-muted-foreground">{x.movimenti}</td>
                  <td className="p-2 text-right tabular-nums">{euro(x.dare)}</td>
                  <td className="p-2 text-right tabular-nums">{euro(x.avere)}</td>
                  <td className="p-2 text-right font-medium tabular-nums">{saldoTesto(x.saldo)}</td>
                </tr>
              ))}
            </tbody>
            {partite.length > 1 && (
              <tfoot className="border-t-2 bg-muted/40 font-medium">
                <tr>
                  <td className="p-2">{qm ? tTesto("Totale dei trovati · {n} soggetti", { n: partite.length }) : tTesto("Totale del conto · {n} soggetti", { n: partite.length })}</td>
                  <td className="p-2 text-right tabular-nums text-muted-foreground">{totPartite.movimenti}</td>
                  <td className="p-2 text-right tabular-nums">{euro(totPartite.dare)}</td>
                  <td className="p-2 text-right tabular-nums">{euro(totPartite.avere)}</td>
                  <td className="p-2 text-right tabular-nums">{saldoTesto(totPartite.saldo)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </TabellaContabile>
      ) : m ? (
        <>
          <p className="text-sm text-muted-foreground">
            {soggetto ? `${nomeSoggetto} · ` : ""}{tTesto("{n} movimenti · dare {dare} · avere {avere} · saldo {saldo}", { n: m.movimenti.length, dare: euro(m.dare), avere: euro(m.avere), saldo: saldoTesto(m.saldo) })}
            {alBilancio && !soggetto ? ` · ${tTesto("nel bilancio al {data}: {saldo}", { data: dataIt(alBilancio), saldo: saldoTesto(mTutto!.movimenti.filter((x) => x.data <= alBilancio).at(-1)?.saldo ?? 0) })}` : ""}
          </p>
          <TabellaContabile alta posizione={`mastrino:${companyId}:${anno}:${conto.id}:${soggetto ?? ""}:${qm}`}>
            <table className="w-full min-w-[68rem] table-fixed text-sm">
              <colgroup><col className="w-28" /><col className="w-24" /><col className="w-[24%]" /><col /><col className="w-40" /><col className="w-40" /><col className="w-44" /></colgroup>
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">{tTesto("Data")}</th><th className="p-2">N.</th><th className="p-2">{tTesto("Causale")}</th><th className="p-2">{tTesto("Descrizione")}</th><th className="p-2 text-right">{tTesto("Dare")}</th><th className="p-2 text-right">{tTesto("Avere")}</th><th className="p-2 text-right">{tTesto("Saldo")}</th></tr>
              </thead>
              <RigheAFinestra righe={m.movimenti} colonne={7}
                vuoto={<tr><td colSpan={7} className="p-6 text-center text-muted-foreground">{qm ? tTesto("Nessun movimento con «{cerca}».", { cerca: qm }) : tTesto("Nessun movimento su questo conto nel {anno}.", { anno })}</td></tr>}
                riga={(x, i) => (
                  <tr key={`${x.scritturaId}-${i}`} data-riga className="cursor-pointer border-t hover:bg-muted/40" onClick={e => {
                    e.currentTarget.querySelector("button")?.focus();
                    setDettaglioId(x.scritturaId);
                  }}>
                    <td className="p-2">{dataIt(x.data)}</td>
                    <td className="p-2 font-mono text-xs"><button type="button" aria-haspopup="dialog" aria-label={tTesto("Apri scrittura {numero}", { numero: String(x.numero ?? "") })} className="text-primary hover:underline">{x.numero}</button></td>
                    <td className="p-2" title={x.causale}>{x.causale}</td>
                    <td className="p-2 text-muted-foreground" title={x.descrizione || undefined}>{x.descrizione}</td>
                    <td className="p-2 text-right tabular-nums">{x.dare ? euro(x.dare) : ""}</td>
                    <td className="p-2 text-right tabular-nums">{x.avere ? euro(x.avere) : ""}</td>
                    <td className="p-2 text-right tabular-nums">{saldoTesto(x.saldo)}</td>
                  </tr>
                )} />
              {m.movimenti.length > 0 && <tfoot className="font-semibold"><tr>
                <td colSpan={4} className="p-2">{tTesto("Totale del conto")}{qm ? ` · ${tTesto("tutti i movimenti, anche quelli fuori ricerca")}` : ""}</td>
                <td className="p-2 text-right tabular-nums">{euro(m.dare)}</td><td className="p-2 text-right tabular-nums">{euro(m.avere)}</td><td className="p-2 text-right tabular-nums">{saldoTesto(m.saldo)}</td>
              </tr></tfoot>}
            </table>
          </TabellaContabile>
        </>
      ) : null}
    </div>
  );
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** I periodi IVA dell'anno: dodici mesi o quattro trimestri. */
function nomeMese(anno: number, i: number, maiuscolo = false): string {
  const n = new Date(Date.UTC(anno, i, 15)).toLocaleDateString(intlCampo(), { month: "long", timeZone: "UTC" });
  return maiuscolo ? n.charAt(0).toUpperCase() + n.slice(1) : n;
}

function periodiIva(anno: number, trimestrale: boolean, t: (testo: string, valori?: Record<string, string | number>) => string) {
  const fine = (m: number) => new Date(Date.UTC(anno, m, 0)).toISOString().slice(0, 10);
  const mm = (m: number) => String(m).padStart(2, "0");
  // `breve` è per l'asse del grafico: tagliare il nome a tre lettere dava «1° » per ogni trimestre.
  return trimestrale
    ? [1, 2, 3, 4].map((q) => ({ dal: `${anno}-${mm(q * 3 - 2)}-01`, al: fine(q * 3), nome: t("{q}° trimestre {anno}", { q, anno }), breve: t("{q}° trim.", { q }) }))
    : MESI.map((_, i) => ({ dal: `${anno}-${mm(i + 1)}-01`, al: fine(i + 1), nome: `${nomeMese(anno, i)} ${anno}`,
        breve: new Date(Date.UTC(anno, i, 15)).toLocaleDateString(intlCampo(), { month: "short", timeZone: "UTC" }) }));
}

/**
 * IVA a debito (vendite) e a credito (acquisti) periodo per periodo, con la
 * riga «da versare nell'anno / a credito / periodi registrati». Dalle stesse
 * anteprime della tabella sotto: nessuna lettura in più.
 */
function GraficoIva({ periodi, esiti, credito }: { periodi: Array<{ nome: string; breve: string; dal: string }>; esiti: EsitoLiquidazione[]; credito: number }) {
  const t = useT();
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const dati = periodi.map((p, i) => ({ nome: p.nome, vendite: esiti[i]?.iva_vendite ?? 0, acquisti: esiti[i]?.iva_acquisti ?? 0 }));
  if (dati.every((d) => d.vendite === 0 && d.acquisti === 0)) return null;
  const daVersare = esiti.reduce((s, r) => s + (r.da_versare ?? 0) + (r.interessi ?? 0), 0);
  const brevi = new Map(periodi.map((p) => [p.nome, p.breve]));
  const conMovimenti = esiti.filter((r) => r.iva_vendite !== 0 || r.iva_acquisti !== 0);
  const registrati = conMovimenti.filter((r) => r.gia_liquidato).length;
  return (
    <section aria-label={t("IVA per periodo")} className="rounded-2xl border bg-card p-4 shadow-sm">
      <FasciaNumeri className="mb-3">
        <StatGrafico etichetta={t("Da versare nell'anno")} valore={euro(daVersare)} nota={t("somma dei periodi")} tono={daVersare > 0 ? "cattivo" : "neutro"} />
        <StatGrafico etichetta={t("A credito")} valore={euro(credito)} nota={t("all'ultimo periodo")} tono={credito > 0 ? "buono" : "neutro"} />
        <StatGrafico etichetta={t("Periodi registrati")} valore={t("{n} su {totale}", { n: registrati, totale: conMovimenti.length })} nota={t("con movimenti IVA")} tono={registrati === conMovimenti.length ? "buono" : "neutro"} />
      </FasciaNumeri>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={dati} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="24%">
            {defsGrafico(id, { vendite: COLORI_GRAFICO.rosso, acquisti: COLORI_GRAFICO.verde })}
            <CartesianGrid fill={`url(#${id}-punti)`} strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="nome" tick={TESTO_ASSE} axisLine={false} tickLine={false} tickFormatter={(v: string) => brevi.get(v) ?? v} />
            <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={60} tickFormatter={euroAsse} />
            <RechartsTooltip
              cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
              content={(p) => (
                <TooltipScheda
                  active={p.active}
                  payload={(p.payload ?? []).map((x) => ({ ...x, color: x.dataKey === "vendite" ? COLORI_GRAFICO.rosso : COLORI_GRAFICO.verde })) as never}
                  label={String(p.label ?? "")}
                />
              )}
            />
            <Bar dataKey="vendite" name={t("IVA sulle vendite (a debito)")} fill={`url(#${id}-barra-vendite)`} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={!fermo} animationDuration={700} />
            <Bar dataKey="acquisti" name={t("IVA sugli acquisti (a credito)")} fill={`url(#${id}-barra-acquisti)`} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={!fermo} animationDuration={700} animationBegin={120} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORI_GRAFICO.rosso }} />{t("IVA sulle vendite")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORI_GRAFICO.verde }} />{t("IVA sugli acquisti")}</span>
      </div>
    </section>
  );
}

const SOTTOVISTE_IVA = [
  ["registri", "Registri IVA"],
  ["liquidazione", "Liquidazione periodica, LIPE e F24"],
  ["contabile", "Giroconto in contabilità"],
] as const;
type SottovistaIva = (typeof SOTTOVISTE_IVA)[number][0];

/**
 * L'IVA in Contabilità generale (23/11/2026): gli stessi strumenti di Fatture → Fiscalità, senza
 * cambiare pagina. Un cliente: «come stampo i registri IVA? non li ho trovati» e «in contabilità
 * generale non fa scaricare l'IVA». Registri (stampa, Excel, CSV, protocolli), liquidazione
 * periodica con righi VP e file LIPE, F24, ritenute e impostazioni IVA sono gli stessi componenti
 * di Fiscalità; il giroconto su Erario c/IVA è quello della partita doppia.
 */
function IvaContabilita({ companyId, anno, puoScrivere }: { companyId: string; anno: number; puoScrivere: boolean }) {
  const t = useT();
  const p = useFiscalPeriod();
  const permessi = usePermissions();
  const documenti = useFeatureAccess("documenti");
  const stretto = useIsMobile(940);
  const richiesta = p.params.get("iva");
  // Chi vede la prima nota ma non le fatture ha il giroconto e le liquidazioni, non i registri né il percorso.
  const vedeFatture = permessi.isLoading ? null : permessi.canViewBilling;
  const sotto: SottovistaIva = richiesta === "liquidazione" || richiesta === "contabile" || richiesta === "registri" ? richiesta
    : vedeFatture === false ? "contabile" : "registri";
  const vistaLiquidazione = p.params.get("iva_vista");
  // Mese o trimestre servono ai registri, all'F24 e alle ritenute; la liquidazione elenca da sola i periodi dell'anno.
  const conPeriodo = sotto === "registri" || (sotto === "liquidazione" && (vistaLiquidazione === "f24" || vistaLiquidazione === "ritenute_bancarie"));
  const registriAperti = permessi.canViewBilling && (documenti.isEnabled || documenti.isPreview);
  const controllo = useControlloIva(companyId, anno, vedeFatture);
  const intestazione = useIntestazioneAzienda();
  // Il percorso segue quello che si fa nelle sottoschede (LIPE confermata, giroconto, F24): si rilegge cambiando scheda.
  const { refetch: rileggiPercorso } = controllo;
  const sottoPrima = useRef(sotto);
  useEffect(() => {
    if (sottoPrima.current === sotto) return;
    sottoPrima.current = sotto;
    void rileggiPercorso();
  }, [sotto, rileggiPercorso]);
  const vai = (dove: DestinazionePasso, periodo?: number) => p.set(
    dove === "impostazioni" ? { iva: "liquidazione", iva_vista: "impostazioni_iva" }
    : dove === "ricezione" ? { iva: "registri", registro: "acquisti" }
    : dove === "lipe" ? { iva: "liquidazione", iva_vista: "iva", iva_periodo: String(periodo ?? "") }
    // Il registro F24 è filtrato per mese: senza dirglielo si apriva sul mese di oggi, vuoto.
    : dove === "f24" ? { iva: "liquidazione", iva_vista: "f24", ...(periodo ? { mese: String(periodo) } : {}) }
    : { iva: "contabile" });
  if (controllo.isPending) return <p role="status">{t("Caricamento…")}</p>;
  // Un permesso che manca non è un guasto: «Riprova» non servirebbe mai.
  if ((controllo.error as { code?: string } | null)?.code === "42501") return <p role="alert" className="rounded-xl border p-4 text-sm text-muted-foreground">{t("Per vedere l'IVA serve il permesso di vedere tutte le fatture dell'azienda: lo dà chi la amministra.")}</p>;
  if (controllo.isError) return <div className="space-y-3"><div role="alert">{t("Dati fiscali non disponibili: riprova prima di proseguire.")} <Button variant="outline" onClick={() => void controllo.refetch()}>{t("Riprova")}</Button></div>{String((controllo.error as { message?: string } | null)?.message ?? "").includes("Documenti potenzialmente sovrapposti") && <VerificaCollisioniFatture />}</div>;
  const sezioniIva = <VisteElenco label={t("Strumenti IVA")} valore={sotto} onCambia={(k) => p.set({ iva: k })} viste={SOTTOVISTE_IVA.map(([id, l]) => ({ id, nome: t(l) }))} />;
  return (
    <div className="space-y-3">
      {/* Su tablet, accanto al periodo, le sotto-sezioni non ci stanno: sotto la barra, che così resta ferma. */}
      {stretto ? sezioniIva : <AccantoPagina>{sezioniIva}</AccantoPagina>}
      {conPeriodo && <ComandiPagina filtri={<FiscalPeriodFilters senzaAnno anno={p.anno} mese={p.mese} trimestre={p.trimestre} tipo={p.tipo} showPeriod onChange={p.set} />} />}
      {vedeFatture && controllo.data
        ? <PercorsoIva stato={controllo.data} anno={anno} oggi={oggi()} onVai={vai} avvisi={<FattureSenzaImporti anno={anno} documenti={controllo.data.senzaImporti} azienda={intestazione} />} />
        : null}
      <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">{t("Caricamento…")}</p>}>
        {sotto === "registri" ? (
          permessi.isLoading || documenti.isLoading ? (
            <p role="status" className="p-6 text-sm text-muted-foreground">{t("Verifica accesso ai registri…")}</p>
          ) : registriAperti ? (
            <RegistroIVA embedded onApriLiquidazione={() => p.set({ iva: "liquidazione", iva_vista: "iva" })} />
          ) : (
            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{t("I registri IVA leggono le fatture: servono il permesso di vedere la fatturazione e la sezione Documenti attiva nel piano.")}</p>
          )
        ) : sotto === "liquidazione" ? (
          <LiquidazioneIvaEF24 chiaveVista="iva_vista" onApriRegistro={() => p.set({ iva: "registri" })} />
        ) : (
          <LiquidazioneIva companyId={companyId} anno={anno} puoScrivere={puoScrivere} senzaImporti={controllo.data?.senzaImporti ?? []}
            periodicita={controllo.data?.periodicita} onApriLipe={() => p.set({ iva: "liquidazione", iva_vista: "iva" })} />
        )}
      </Suspense>
    </div>
  );
}

/**
 * Liquidazione IVA in contabilità: l'IVA del periodo si gira su Erario c/IVA (contabilita_liquida_iva).
 * Un solo calcolo (23/11/2026): si registra la LIPE confermata dello stesso periodo (VP4, VP5, VP12);
 * senza LIPE la riga è un'anteprima dai saldi delle scritture e il pulsante porta a confermarla.
 */
function LiquidazioneIva({ companyId, anno, puoScrivere, senzaImporti = [], periodicita, onApriLipe }: {
  companyId: string; anno: number; puoScrivere: boolean; senzaImporti?: readonly DocumentoSenzaImporti[];
  /** Dalle Impostazioni IVA dell'anno: è quella della LIPE, quindi anche quella dei giroconti. */
  periodicita?: "mensile" | "trimestrale" | null;
  onApriLipe?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const intestazione = useIntestazioneAzienda();
  const [stampa, setStampa] = useState<string | null>(null);
  const [sceltaTrimestrale, setTrimestrale] = useState(false);
  const trimestrale = periodicita ? periodicita === "trimestrale" : sceltaTrimestrale;
  const periodi = periodiIva(anno, trimestrale, t);
  const incompleti = incompletiPerPeriodo(senzaImporti, periodi);
  const esiti = useQuery({
    queryKey: chiave(companyId, "liquidazioni-iva", anno, trimestrale),
    queryFn: async () => {
      const risultati: EsitoLiquidazione[] = [];
      for (const per of periodi) {
        const { data, error } = await db.rpc("contabilita_liquida_iva", { p_company: companyId, p_dal: per.dal, p_al: per.al, p_anteprima: true });
        if (error) throw error;
        risultati.push(data as EsitoLiquidazione);
      }
      return risultati;
    },
  });
  // Un periodo registrato mostra gli importi della sua scrittura: i saldi, dopo il giroconto, sono a zero.
  const mostrati = useMemo(() => esiti.data ? importiPerPeriodo(esiti.data) as EsitoLiquidazione[] : undefined, [esiti.data]);
  // Quanta IVA dei periodi prima è ancora sui conti: senza toglierla, ogni mese pareva diverso dalla sua LIPE.
  const arretrati = useMemo(() => arretratiIva(esiti.data ?? []), [esiti.data]);
  const credito = useMemo(() => creditoResiduo(mostrati ?? []), [mostrati]);
  const registra = useMutation({
    mutationFn: async (per: { dal: string; al: string; aggiorna?: boolean }) => {
      const { data, error } = await db.rpc("contabilita_liquida_iva", { p_company: companyId, p_dal: per.dal, p_al: per.al, p_anteprima: false });
      if (error) throw error;
      return data as EsitoLiquidazione;
    },
    onSuccess: (r, per) => {
      toast.success(per.aggiorna ? t("Registrazione aggiornata alla LIPE") : t("Liquidazione registrata dalla LIPE"), {
        description: r.da_versare > 0 ? t("IVA da versare {da_versare}: il pagamento dell'F24 la chiude.", { da_versare: euro(r.da_versare) }) : t("IVA a credito {a_credito}.", { a_credito: euro(r.a_credito) }),
      });
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
    },
    onError: (e) => toast.error(t("Liquidazione non registrata"), { description: messaggioErrore(e) }),
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {periodicita ? (
          <span className="text-muted-foreground">{t("Periodicità")} <span className="font-medium text-foreground">{t(periodicita)}</span>, {t("dalle Impostazioni IVA")}</span>
        ) : (
          <Select value={trimestrale ? "t" : "m"} onValueChange={(v) => setTrimestrale(v === "t")}>
            <SelectTrigger className="h-8 w-auto gap-2 text-xs" aria-label={t("Periodicità")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="m">{t("Mensile")}</SelectItem>
              <SelectItem value="t">{t("Trimestrale")}</SelectItem>
            </SelectContent>
          </Select>
        )}
        <OperationalHelp><p>
          {t("L'IVA si calcola una volta sola, nella liquidazione periodica (LIPE): quando la confermi, qui la registri e la contabilità gira su Erario c/IVA l'IVA esigibile (VP4), quella detratta (VP5) e gli interessi (VP12). Finché non è confermata vedi un'anteprima dai saldi delle scritture. Se le scritture hanno più IVA della LIPE (fatture registrate in un mese e ricevute nel successivo), la differenza resta sui conti IVA per il periodo giusto. Sotto la soglia (100 € dal 2024) il debito si registra lo stesso e si versa col periodo dopo.")}
        </p></OperationalHelp>
        {mostrati && (
          <ComandiPagina
            azioni={<StampaEsporta voci={[
              { etichetta: t("Stampa liquidazioni"), icona: Printer, onSelect: () => setStampa(htmlLiquidazioneContabile({ azienda: intestazione, anno, trimestrale, credito, righe: righeLiquidazione(periodi, esiti.data!, incompleti) })) },
              { etichetta: t("Excel"), icona: FileSpreadsheet, onSelect: () => void exportXlsx({
                filename: `liquidazioni-iva-${anno}-${trimestrale ? "trimestrali" : "mensili"}.xlsx`,
                brand: { company_name: intestazione.ragione_sociale || undefined,
                  title: `Liquidazioni IVA ${trimestrale ? "trimestrali" : "mensili"}`, subtitle: `Esercizio ${anno}` },
                sheets: [{ name: "Liquidazioni IVA", columns: COLONNE_EXCEL_LIQUIDAZIONE_CONTABILE,
                  rows: righeExcelLiquidazioneContabile(righeLiquidazione(periodi, esiti.data!, incompleti)) as unknown[] }] as never,
              }) },
              { etichetta: t("Esporta CSV"), icona: Download, onSelect: () => scaricaCsv(`liquidazioni-iva-${anno}-${trimestrale ? "trimestrali" : "mensili"}`, csvLiquidazioneContabile(righeLiquidazione(periodi, esiti.data!, incompleti))) },
            ]} />}
          />
        )}
      </div>
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={t("Liquidazioni IVA — anteprima di stampa")} fileName={`liquidazioni-iva-${anno}`} soloPdf />
      )}
      {!isMobile && mostrati && <GraficoIva periodi={periodi} esiti={mostrati} credito={credito} />}
      {esiti.isLoading || esiti.isError ? (
        <FiscalQueryState loading={esiti.isLoading} error={esiti.isError} onRetry={() => void esiti.refetch()} />
      ) : (
        <TabellaContabile>
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">{t("Periodo")}</th><th className="p-2 text-right">{t("IVA vendite")}</th><th className="p-2 text-right">{t("IVA acquisti")}</th><th className="p-2 text-right">{t("Credito precedente usato")}</th><th className="p-2 text-right">{t("Da versare")}</th><th className="p-2 text-right">{t("A credito")}</th><th className="p-2" /></tr>
            </thead>
            <tbody>
              {periodi.map((per, i) => {
                const r = mostrati?.[i];
                if (!r) return null;
                const vuoto = r.iva_vendite === 0 && r.iva_acquisti === 0 && !r.interessi;
                const dallaLipe = r.fonte !== "scritture";
                // Sull'esito originale: in `r` gli importi del registrato sono già quelli della scrittura.
                const differenza = esiti.data?.[i] ? differenzaLipe(esiti.data[i], arretrati[i], t) : "";
                // In ordine: il credito di un periodo entra nel successivo solo se è registrato.
                const primaInSospeso = periodi.slice(0, i).some((_, j) => {
                  const q = mostrati?.[j];
                  return q && !q.gia_liquidato && (q.fonte === "lipe" || !q.sotto_minimo) && (q.iva_vendite !== 0 || q.iva_acquisti !== 0 || !!q.interessi);
                });
                return (
                  <tr key={per.dal} className="border-t align-top">
                    <td className="p-2">
                      <span className="capitalize">{per.nome}</span>
                      {!vuoto && !r.gia_liquidato ? (
                        <span className="block text-[11px] text-muted-foreground">{dallaLipe ? t("dalla LIPE confermata") : t("anteprima dalle scritture")}</span>
                      ) : null}
                      {avvisoPeriodo(incompleti[i]) ? (
                        <span className="block text-[11px] text-orange-700 dark:text-orange-300" title={t("Documenti col solo totale: la loro IVA non è nelle scritture")}>{t("{valore}: importi parziali nelle scritture", { valore: String(avvisoPeriodo(incompleti[i]) ?? "") })}</span>
                      ) : null}
                      {differenza ? <span className="block max-w-md text-[11px] text-orange-700 dark:text-orange-300">{differenza}</span> : null}
                      {r.lipe_da_riconfermare ? <span className="block max-w-md text-[11px] text-orange-700 dark:text-orange-300">{t("La LIPE di questo periodo è stata riaperta: riconfermala, poi la registrazione si potrà aggiornare.")}</span> : null}
                    </td>
                    <td className="p-2 text-right tabular-nums">{euro(r.iva_vendite)}</td>
                    <td className="p-2 text-right tabular-nums">{euro(r.iva_acquisti)}</td>
                    <td className="p-2 text-right tabular-nums text-muted-foreground">{r.compensato ? euro(r.compensato) : ""}</td>
                    <td className="p-2 text-right font-medium tabular-nums">
                      {r.da_versare ? euro(r.da_versare + (r.interessi ?? 0)) : ""}
                      {r.interessi ? <span className="block text-[11px] font-normal text-muted-foreground">{t("di cui interessi 1%: {interessi}", { interessi: euro(r.interessi) })}</span> : null}
                      {!r.gia_liquidato && dallaLipe && r.sotto_minimo ? <span className="block text-[11px] font-normal text-muted-foreground">{t("sotto la soglia: si versa col periodo dopo")}</span> : null}
                    </td>
                    <td className="p-2 text-right tabular-nums">{r.a_credito ? euro(r.a_credito) : ""}</td>
                    <td className="p-2 text-right">
                      {r.gia_liquidato && r.da_aggiornare && puoScrivere ? (
                        <Button size="sm" variant="outline" disabled={registra.isPending} onClick={() => registra.mutate({ dal: per.dal, al: per.al, aggiorna: true })}>{t("Aggiorna la registrazione")}</Button>
                      ) : r.gia_liquidato && r.lipe_da_riconfermare && onApriLipe && puoScrivere ? (
                        <Button size="sm" variant="outline" onClick={onApriLipe} title={t("La contabilità registra la liquidazione periodica confermata")}>{t("Conferma la LIPE")}</Button>
                      ) : r.gia_liquidato ? (
                        <span className="rounded bg-emerald-50 px-1.5 text-xs text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">{t("registrata")}</span>
                      ) : vuoto ? null : !dallaLipe ? (
                        onApriLipe && puoScrivere ? <Button size="sm" variant="outline" onClick={onApriLipe} title={t("La contabilità registra la liquidazione periodica confermata")}>{t("Conferma la LIPE")}</Button>
                          : <span className="text-xs text-muted-foreground">{t("da confermare nella LIPE")}</span>
                      ) : !puoScrivere ? <span className="text-xs text-muted-foreground">{t("da registrare")}</span> : (
                        <Button size="sm" variant="outline" disabled={registra.isPending || primaInSospeso}
                          title={primaInSospeso ? t("Prima registra i periodi precedenti") : undefined}
                          onClick={() => registra.mutate(per)}>{t("Registra")}</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TabellaContabile>
      )}
    </div>
  );
}


/** «Aggiornata alle 10:15» oggi, «Aggiornata il 09/11 alle 18:52» gli altri giorni (ora italiana). */
function aggiornataAlle(iso: string, t: (testo: string, valori?: Record<string, string | number>) => string, adesso: Date = new Date()): string {
  const d = new Date(iso);
  const giorno = (x: Date) => x.toLocaleDateString(intlCampo(), { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit" });
  const ora = d.toLocaleTimeString(intlCampo(), { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
  const stessoGiorno = d.toLocaleDateString(intlCampo(), { timeZone: "Europe/Rome" }) === adesso.toLocaleDateString(intlCampo(), { timeZone: "Europe/Rome" });
  return stessoGiorno ? t("aggiornata alle {ora}", { ora }) : t("aggiornata il {giorno} alle {ora}", { giorno: giorno(d), ora });
}

/**
 * Quello che la generazione non ha saputo classificare (documenti col solo totale, differenze fra totale
 * e imponibile più IVA, movimenti su «Partite da verificare»): va guardato, non resta nascosto.
 */
function DaGuardare({ n, esito }: { n: number; esito: StatoEsercizioRiga["generato_esito"] }) {
  const tr = useT();
  const avvisi = esito?.avvisi ?? [];
  // Un giro fallito per intero scrive `errore` (al singolare), non `errori[]`: senza questa riga la schermata
  // diceva «aggiornata» su una generazione ferma.
  const errori = [...(esito?.errori ?? []), ...(esito?.errore ? [String(esito.errore)] : [])];
  const incompleti = esito?.saltate_solo_testata ?? 0;
  return (
    <DaSistemare n={n} etichetta={tr("Da guardare")} intro={[
      avvisi.length ? tr(avvisi.length === 1 ? "{n} avviso" : "{n} avvisi", { n: avvisi.length }) : "",
      errori.length ? tr("{n} non registrati", { n: errori.length }) : "",
      incompleti ? tr("{n} documenti incompleti", { n: incompleti }) : "",
    ].filter(Boolean).join(" · ")}>
        {incompleti > 0 && <li className="px-3 py-1.5 text-xs">{tr("{incompleti} documenti non hanno dati sufficienti o dipendono da una fattura non ancora registrata. Completa imponibile, IVA e righe nelle fatture ricevute o emesse, poi aggiorna le scritture.", { incompleti })}</li>}
        {errori.map((t, i) => <li key={`e${i}`} className="px-3 py-1.5 text-xs text-destructive">{t}</li>)}
        {avvisi.map((t, i) => <li key={`a${i}`} className="px-3 py-1.5 text-xs">{t}</li>)}
    </DaSistemare>
  );
}

function AperturaMancante({ companyId, anno, scritture, conti, puoScrivere, accanto }: {
  /** La vista non ha numeri: le parole stanno accanto al titolo. */
  accanto?: boolean;
  companyId: string; anno: number; scritture: readonly Scrittura[]; conti: ContoContabile[]; puoScrivere: boolean;
}) {
  const tr = useT();
  const qc = useQueryClient();
  const [apri, setApri] = useState(false);
  const manca = useSaldiMancanti(companyId, anno, scritture);
  if (!manca) return null;
  const avviso = <AvvisoInRiga testo={<>{tr("Mancano")}: {tr("Saldi iniziali al 01/01/{anno}", { anno })}</>}>
      <p>{testoSaldiMancanti(manca, anno, tr)}</p>
      {manca === "nessun_anno_prima" && puoScrivere ? (
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setApri(true)}>{tr("Registra i saldi iniziali")}</Button>
      ) : null}
  </AvvisoInRiga>;
  return (
    <>
      {accanto ? <AccantoPagina>{avviso}</AccantoPagina> : avviso}
      {/* Fuori dal dettaglio, che si chiude quando si apre la finestra. */}
      {apri ? <NuovaScrittura open onOpenChange={setApri} companyId={companyId} conti={conti} apertura={anno}
        onFatto={() => void qc.invalidateQueries({ queryKey: chiave(companyId) })} /> : null}
    </>
  );
}

/** Accanto ai numeri, o al titolo dove i numeri non ci sono: l'esercizio è chiuso, o il giornale è stampato in definitivo fino a…. */
function StatoEsercizio({ companyId, anno, accanto }: { companyId: string | undefined; anno: number; accanto?: boolean }) {
  const t = useT();
  const lettura = useEsercizio(companyId, anno);
  const [verifica, setVerifica] = useState(false);
  if (lettura.isError) return <FiscalQueryState loading={false} error onRetry={() => void lettura.refetch()} />;
  const e = lettura.data;
  const avviso = e?.generato_esito?.errore ? <AvvisoInRiga largo testo={<span role="alert">{t("Aggiornamento contabile non riuscito")}</span>}>
    <p>{t("Le scritture già registrate restano consultabili; l'ultimo aggiornamento non è stato completato.")}</p>
    <p>{e.generato_esito.errore}</p>
    {e.generato_esito.errore.includes("Documenti potenzialmente sovrapposti") && <details onToggle={event => setVerifica(event.currentTarget.open)}><summary className="cursor-pointer font-medium">{t("Documenti da verificare")}</summary>{verifica && <div className="mt-3"><VerificaCollisioniFatture /></div>}</details>}
  </AvvisoInRiga> : null;
  const dove = (contenuto: ReactNode) => contenuto && accanto ? <AccantoPagina>{contenuto}</AccantoPagina> : <>{contenuto}</>;
  if (!e || (!e.chiuso_il && !e.stampato_fino_al)) return dove(avviso);
  return dove(
    <>{avviso}
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {e.chiuso_il
        ? t("Esercizio {anno} chiuso il {data}: non si registra più niente con data {anno}.", { anno, data: dataIt(giornoItaliano(e.chiuso_il)) })
        : t("Libro giornale stampato in definitivo fino al {data}: le nuove scritture vanno dopo quel giorno.", { data: dataIt(e.stampato_fino_al!) })}
    </p>
    </>
  );
}

/** Stampa definitiva: fissa il giorno, poi apre la stampa del tratto nuovo (numeri e riporto dall'inizio dell'anno). */
function StampaDefinitiva({ open, onOpenChange, companyId, anno, onStampa }: {
  open: boolean; onOpenChange: (v: boolean) => void; companyId: string; anno: number; onStampa: (dal: string, al: string) => void | Promise<void>;
}) {
  const t = useT();
  const qc = useQueryClient();
  const esercizio = useEsercizio(companyId, anno).data;
  const fineAnno = `${anno}-12-31`;
  const [al, setAl] = useState(() => (oggi() < fineAnno ? oggi() : fineAnno));
  const dal = esercizio?.stampato_fino_al
    ? new Date(Date.parse(`${esercizio.stampato_fino_al}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
    : `${anno}-01-01`;
  const fissa = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("contabilita_stampa_definitiva", { p_company: companyId, p_anno: anno, p_al: al });
      if (error) throw error;
      return data as { dal: string; al: string; scritture: number };
    },
    onSuccess: (r) => {
      toast.success(t("Libro giornale stampato in definitivo"), { description: t("{scritture} scritture dal {dal} al {al}: quei giorni ora sono bloccati.", { scritture: r.scritture, dal: dataIt(r.dal), al: dataIt(r.al) }) });
      void qc.invalidateQueries({ queryKey: chiave(companyId) });
      onOpenChange(false);
      void onStampa(r.dal, r.al);
    },
    onError: (e) => toast.error(t("Stampa definitiva non fatta"), { description: messaggioErrore(e) }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t("Stampa definitiva del libro giornale")}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <p>
            {t("Si stampano le scritture dal {data} al giorno che scegli, con la numerazione e il riporto dall'inizio dell'esercizio.", { data: dataIt(dal) })}{" "}
            <strong>{t("Dopo, nessuna scrittura potrà avere una data fino a quel giorno: le correzioni andranno registrate dopo.")}</strong>
          </p>
          <div className="space-y-1">
            <Label>{t("Fino al")}</Label>
            <Input type="date" value={al} min={dal} max={oggi() < fineAnno ? oggi() : fineAnno} onChange={(e) => setAl(e.target.value)} />
          </div>
          {esercizio?.stampe?.length ? (
            <p className="text-xs text-muted-foreground">
              {t("Stampe già fatte: {elenco}.", { elenco: esercizio.stampe.map((x) => `${dataIt(x.dal)}–${dataIt(x.al)}`).join(", ") })}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
          <Button onClick={() => fissa.mutate()} disabled={fissa.isPending || !al || al < dal}>{t("Blocca e stampa")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface EsitoFineAnno {
  totale_ammortamenti: number; retribuzioni: number; tfr: number;
  /** Quanto del TFR dell'anno è già accantonato dalle prime note mensili: `tfr` è solo il resto. */
  tfr_mensile?: number;
  ammortamenti_registrati: boolean; ammortamenti_da_aggiornare?: boolean; tfr_registrato: boolean; tfr_da_aggiornare?: boolean;
  conti_mancanti_tfr?: string[];
}
interface EsitoChiusura {
  utile: number; conti_economici: number; conti_patrimoniali: number; apertura_gia_presente: boolean;
  /** IVA che resta sui conti a liquidazioni tutte registrate: si detrae l'anno dopo e ci passa con gli altri saldi. */
  iva_a_nuovo?: number;
  iva_non_liquidata?: number; ammortamenti_da_registrare?: boolean; tfr_da_registrare?: boolean; conto_utili_a_nuovo?: boolean; conto_utile_da_scegliere?: boolean;
  imposte_da_stanziare?: boolean;
  /** Il primo esercizio precedente ancora aperto: gli esercizi si chiudono in ordine. */
  esercizio_precedente_aperto?: number | null;
}

/**
 * Fine anno: ammortamenti dal registro dei cespiti (RegistroCespiti) e TFR dai
 * cedolini, poi la chiusura dell'esercizio con la riapertura dei conti al 1° gennaio.
 */
function FineAnno({ companyId, anno, puoScrivere }: { companyId: string; anno: number; puoScrivere: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const periodo = useFiscalPeriod();
  const esercizio = useEsercizio(companyId, anno);
  const chiuso = !!esercizio.data?.chiuso_il;
  // Chi può solo leggere vede gli stessi riquadri di un esercizio chiuso: i numeri sì, i pulsanti no.
  const bloccato = chiuso || !puoScrivere;
  const [conferma, setConferma] = useState(false);
  const [riapri, setRiapri] = useState(false);
  const [motivo, setMotivo] = useState("");
  const fine = useQuery({
    queryKey: chiave(companyId, "fine-anno", anno),
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_fine_anno", { p_company: companyId, p_anno: anno, p_anteprima: true });
      if (error) throw error;
      return data as EsitoFineAnno;
    },
  });
  // Quanti mesi di cedolini ci sono: con un solo mese il costo del personale e il TFR sono parziali.
  const mesiCedolini = useQuery({
    queryKey: chiave(companyId, "cedolini-mesi", anno),
    queryFn: async () => {
      const { data, error } = await db.from("hr_cedolini").select("mese").eq("company_id", companyId).eq("anno", anno);
      if (error) throw error;
      return new Set((data ?? []).map((r: { mese: number }) => r.mese)).size;
    },
  });
  const chiusura = useQuery({
    queryKey: chiave(companyId, "chiusura", anno),
    enabled: !chiuso,
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_chiudi_esercizio", { p_company: companyId, p_anno: anno, p_anteprima: true });
      if (error) throw error;
      return data as EsitoChiusura;
    },
  });
  const scoperti = usePagheScoperte(companyId, anno, !chiuso).data?.scoperti.length ?? 0;
  const aggiorna = (): void => { void qc.invalidateQueries({ queryKey: chiave(companyId) }); };
  const registraFine = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("contabilita_fine_anno", { p_company: companyId, p_anno: anno, p_anteprima: false });
      if (error) throw error;
      return data as EsitoFineAnno & { registrate: string[] };
    },
    onSuccess: (r) => {
      toast.success(r.registrate.length ? t("Registrati: {registrate}", { registrate: r.registrate.join(", ") }) : t("Niente di nuovo da registrare"));
      aggiorna();
    },
    onError: (e) => toast.error(t("Scritture di fine anno non registrate"), { description: messaggioErrore(e) }),
  });
  const chiudi = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("contabilita_chiudi_esercizio", { p_company: companyId, p_anno: anno, p_anteprima: false });
      if (error) throw error;
      return data as EsitoChiusura & { apertura_registrata: boolean };
    },
    onSuccess: (r) => {
      toast.success(t("Esercizio {anno} chiuso", { anno }), {
        description: `${r.utile >= 0 ? t("Utile {importo}.", { importo: euro(Math.abs(r.utile)) }) : t("Perdita {importo}.", { importo: euro(Math.abs(r.utile)) })} ${r.apertura_registrata
          ? t("Conti riaperti al 01/01/{anno}.", { anno: anno + 1 }) : t("Il {anno} aveva già una scrittura di apertura: non ne è stata fatta un'altra.", { anno: anno + 1 })}`,
        duration: 12000,
      });
      setConferma(false);
      aggiorna();
    },
    onError: (e) => toast.error(t("Esercizio non chiuso"), { description: messaggioErrore(e) }),
  });
  const riapriM = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("contabilita_riapri_esercizio", { p_company: companyId, p_anno: anno, p_motivo: motivo });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Esercizio {anno} riaperto: chiusura e apertura stornate", { anno })); setRiapri(false); setMotivo(""); aggiorna(); },
    onError: (e) => toast.error(t("Esercizio non riaperto"), { description: messaggioErrore(e) }),
  });

  if (fine.isLoading || fine.isError) {
    return <FiscalQueryState loading={fine.isLoading} error={fine.isError} onRetry={() => void fine.refetch()} />;
  }
  const f = fine.data!;
  // Anche ammortamenti da rifare (registro cambiato dopo, o sceso a zero): «Registra» li riallinea.
  const daRegistrare = (f.totale_ammortamenti > 0 && !f.ammortamenti_registrati) || !!f.ammortamenti_da_aggiornare || (f.tfr > 0 && !f.tfr_registrato) || !!f.tfr_da_aggiornare;
  // Un passo per volta (25/12/2026): prima erano tutti e cinque in una pagina lunga, e si salta comunque a quello che serve.
  const nomi: Array<[string, boolean]> = [
    [t("Ammortamenti e TFR"), !daRegistrare], [t("Rimanenze"), false], [t("Ratei e risconti"), false], [t("Imposte"), false], [t("Chiusura"), chiuso],
  ];
  const chiesto = Number(periodo.params.get("fine_passo"));
  const passo = chiesto >= 1 && chiesto <= 5 ? chiesto : chiuso ? 5 : 1;
  const vaiAlPasso = (n: number) => periodo.set({ fine_passo: String(n) });
  const c = chiusura.data;
  const mancano: Array<[string, () => void]> = chiuso || !c ? [] : [
    ...(c.esercizio_precedente_aperto ? [[t("chiudere prima il {anno}", { anno: c.esercizio_precedente_aperto }), () => periodo.set({ anno: String(c.esercizio_precedente_aperto) })] as [string, () => void]] : []),
    ...((c.iva_non_liquidata ?? 0) !== 0 ? [[t("IVA da liquidare"), () => periodo.set({ vista: "iva", iva: "contabile" })] as [string, () => void]] : []),
    ...(c.ammortamenti_da_registrare ? [[t("ammortamenti"), () => vaiAlPasso(1)] as [string, () => void]] : []),
    ...(c.tfr_da_registrare ? [["TFR", () => vaiAlPasso(1)] as [string, () => void]] : []),
    ...(c.imposte_da_stanziare ? [[t("imposte dell'esercizio"), () => vaiAlPasso(4)] as [string, () => void]] : []),
    ...(scoperti > 0 ? [[t("paghe da registrare"), () => vaiAlPasso(5)] as [string, () => void]] : []),
  ];
  return (
    <div className="space-y-3">
      <nav aria-label={t("Passi di fine anno")} className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1">
        {nomi.map(([testo, fatto], i) => (
          <button key={testo} type="button" aria-current={passo === i + 1 ? "step" : undefined} onClick={() => vaiAlPasso(i + 1)}
            className={cn("flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs", passo === i + 1 ? "bg-orange-50 font-semibold text-[color:var(--blu)] dark:bg-orange-500/15 dark:text-white" : "text-muted-foreground hover:text-foreground")}>
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${fatto ? "bg-emerald-600 text-white" : "bg-background text-foreground ring-1 ring-border"}`}>{fatto ? "✓" : i + 1}</span>
            {testo}
          </button>
        ))}
      </nav>
      {!chiuso && c && <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        {mancano.length === 0 ? <span className="font-medium text-emerald-700 dark:text-emerald-400">{t("Non manca niente: il {anno} si può chiudere.", { anno })}</span> : <>
          <span className="font-medium">{t("Prima di chiudere mancano:")}</span>
          {mancano.map(([nome, vai]) => <button key={nome} type="button" className="font-semibold text-orange-800 underline-offset-2 hover:underline dark:text-orange-300" onClick={vai}>{nome}</button>)}
        </>}
      </p>}
      {!puoScrivere && <SoloConsultazione />}
      {passo === 1 && <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("1. Ammortamenti e TFR al 31/12/{anno}", { anno })}</h3>
          {puoScrivere && <Button size="sm" variant="outline" disabled={chiuso || !daRegistrare || registraFine.isPending} onClick={() => registraFine.mutate()}>
            {registraFine.isPending ? t("Registrazione…") : t("Registra")}
          </Button>}
        </div>
        <p className="text-xs text-muted-foreground">
          {t("I cespiti sono quelli del registro in Controllo di gestione: quote costanti, metà nel primo anno, fino a esaurire il costo; il fondo è la somma delle quote registrate. «Registra» scrive ammortamenti e TFR al 31/12, e li rifà se il registro cambia.")}
        </p>
        <RegistroCespiti companyId={companyId} anno={anno} chiuso={bloccato} />
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm font-medium">
          <span>{t("Accantonamento TFR")} {f.tfr_da_aggiornare ? <span className="text-orange-700 dark:text-orange-300">· {t("da aggiornare: i cedolini sono cambiati")}</span> : f.tfr_registrato ? `· ${t("registrato")}` : ""}</span>
          <span className="tabular-nums">{euro(f.tfr)}</span>
        </div>
        {(() => {
          const n = mesiCedolini.data ?? 0;
          const oggi = new Date();
          const attesi = anno < oggi.getFullYear() ? 12 : anno === oggi.getFullYear() ? oggi.getMonth() : 0;
          return n > 0 && n < attesi ? (
            <p className="text-xs font-medium text-orange-700 dark:text-orange-300">{t("I cedolini del {anno} sono solo {n} su {attesi} mesi: costo del personale, contributi e TFR sono parziali. Importa i cedolini dei mesi mancanti prima di chiudere.", { anno, n, attesi })}</p>
          ) : null;
        })()}
        <ContiPerRuolo companyId={companyId} ruoli={RUOLI_TFR.filter((r) => (f.conti_mancanti_tfr ?? []).includes(r.ruolo))} chiuso={bloccato} />
        {Number(f.tfr_mensile) > 0 && <p className="text-xs text-muted-foreground">{t("Le prime note mensili hanno già accantonato {importo}: qui c'è solo il resto dell'anno.", { importo: euro(Number(f.tfr_mensile)) })}</p>}
        <p className="text-xs text-muted-foreground">{Math.abs(Number(f.tfr) + Number(f.tfr_mensile ?? 0) - Number(f.retribuzioni) / 13.5) > 0.02
          ? t("Il TFR somma le quote del consulente nei cedolini e, dove mancano, la stima sul lordo. Con la formula di un tredicesimo e mezzo delle retribuzioni lorde ({retribuzioni}) sarebbe {formula}.", { retribuzioni: euro(f.retribuzioni), formula: euro(Math.round(Number(f.retribuzioni) / 13.5 * 100) / 100) })
          : t("Il TFR è un tredicesimo e mezzo delle retribuzioni lorde dei cedolini ({retribuzioni}), senza rivalutazione.", { retribuzioni: euro(f.retribuzioni) })}</p>
      </section>}

      {passo === 2 && <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("2. Rimanenze finali al 31/12/{anno}", { anno })}</h3>
        <RimanenzeFineAnno companyId={companyId} anno={anno} chiuso={bloccato} />
      </section>}

      {passo === 3 && <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("3. Ratei e risconti al 31/12/{anno}", { anno })}</h3>
        <RateiRiscontiFineAnno companyId={companyId} anno={anno} chiuso={bloccato} />
      </section>}

      {passo === 4 && <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t("4. Imposte dell'esercizio (IRES e IRAP)")}</h3>
        <ImposteFineAnno companyId={companyId} anno={anno} chiuso={bloccato} />
      </section>}

      {passo === 5 && <section className="space-y-2 rounded-xl border bg-card p-4">
        <h3 className="text-sm font-semibold">{t("5. Chiusura dell'esercizio {anno}", { anno })}</h3>
        {chiuso ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{t("Chiuso il {data}. Costi e ricavi sono girati sull'utile, i conti sono riaperti al 01/01/{anno}.", { data: dataIt(giornoItaliano(esercizio.data!.chiuso_il!)), anno: anno + 1 })}</span>
            {puoScrivere && <Button size="sm" variant="outline" onClick={() => setRiapri(true)}>{t("Riapri l'esercizio")}</Button>}
          </div>
        ) : chiusura.isLoading || chiusura.isError ? (
          <FiscalQueryState loading={chiusura.isLoading} error={chiusura.isError} onRetry={() => void chiusura.refetch()} />
        ) : (
          <div className="space-y-2 text-sm">
            <p>
              {chiusura.data!.utile >= 0 ? t("Utile dell'esercizio:") : t("Perdita dell'esercizio:")} <strong>{euro(Math.abs(chiusura.data!.utile))}</strong>
              {" "}· {t("{n} conti economici da chiudere", { n: chiusura.data!.conti_economici })} · {t("{n} conti patrimoniali da riaprire", { n: chiusura.data!.conti_patrimoniali })}
              {chiusura.data!.apertura_gia_presente ? ` · ${t("il {anno} ha già la sua apertura (non se ne farà un'altra)", { anno: anno + 1 })}` : ""}.
            </p>
            {/* Senza «utili portati a nuovo» il risultato riaperto si somma a quello dell'anno dopo, nella stessa voce A.IX. */}
            <ContiPerRuolo companyId={companyId} chiuso={bloccato}
              ruoli={[...(chiusura.data!.conto_utile_da_scegliere ? [RUOLI_UTILE] : []), ...(chiusura.data!.conto_utili_a_nuovo === false ? [RUOLI_UTILI_A_NUOVO] : [])]} />
            {(chiusura.data!.iva_non_liquidata ?? 0) !== 0 || chiusura.data!.ammortamenti_da_registrare || chiusura.data!.tfr_da_registrare || chiusura.data!.esercizio_precedente_aperto || chiusura.data!.imposte_da_stanziare ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs font-medium text-orange-700 dark:text-orange-300">
                {chiusura.data!.esercizio_precedente_aperto ? <li>{t("L'esercizio {esercizio_precedente_aperto} è ancora aperto: gli esercizi si chiudono in ordine, prima quello.", { esercizio_precedente_aperto: chiusura.data!.esercizio_precedente_aperto })}</li> : null}
                {(chiusura.data!.iva_non_liquidata ?? 0) !== 0 ? <li>{t("C'è IVA non ancora liquidata: registra la liquidazione dell'ultimo periodo (la chiusura la rifiuta).")}</li> : null}
                {chiusura.data!.ammortamenti_da_registrare ? <li>{t("Ammortamenti non registrati.")}</li> : null}
                {chiusura.data!.tfr_da_registrare ? <li>{t("Accantonamento TFR non registrato.")}</li> : null}
                {chiusura.data!.imposte_da_stanziare ? <li>{t("Le imposte dell'esercizio (IRES e IRAP) non sono stanziate: l'utile è prima delle imposte.")}</li> : null}
              </ul>
            ) : null}
            {(chiusura.data!.iva_a_nuovo ?? 0) !== 0 ? (
              <p className="text-muted-foreground">{t("Restano {importo} di IVA che si liquida l'anno dopo (fatture arrivate a gennaio): passano al {anno} con gli altri saldi.", { importo: euro(chiusura.data!.iva_a_nuovo!), anno: anno + 1 })}</p>
            ) : null}
            <PagheScoperte companyId={companyId} anno={anno} />
            <p className="text-xs text-muted-foreground">
              {t("Prima di chiudere: tutto generato dai documenti, liquidazioni IVA registrate, ammortamenti, TFR e rimanenze registrati, ratei e risconti scritti. Dopo, l'anno è bloccato: per correggere si riapre.")}
            </p>
            {puoScrivere && <Button size="sm" onClick={() => setConferma(true)} disabled={chiudi.isPending || scoperti > 0 || (chiusura.data!.iva_non_liquidata ?? 0) !== 0 || !!chiusura.data!.esercizio_precedente_aperto}>{t("Chiudi l'esercizio {anno}", { anno })}</Button>}
          </div>
        )}
      </section>}

      {passo < 5 && <div className="flex justify-end"><Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => vaiAlPasso(passo + 1)}>{t("Passo dopo: {nome}", { nome: nomi[passo][0] })}</Button></div>}

      <Dialog open={conferma} onOpenChange={setConferma}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("Chiudere l'esercizio {anno}?", { anno })}</DialogTitle></DialogHeader>
          <p className="text-sm">{t("Costi e ricavi del {anno} si girano sull'utile al 31/12, i conti patrimoniali si riaprono al 01/01/{anno2} (il risultato fra gli utili portati a nuovo) e nel {anno} non si potrà più registrare niente finché non lo riapri.", { anno, anno2: anno + 1 })}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConferma(false)}>{t("Annulla")}</Button>
            <Button onClick={() => chiudi.mutate()} disabled={chiudi.isPending}>{chiudi.isPending ? t("Chiusura…") : t("Chiudi")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={riapri} onOpenChange={setRiapri}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("Riaprire l'esercizio {anno}?", { anno })}</DialogTitle></DialogHeader>
          <div className="space-y-2 text-sm">
            <p>{t("Chiusura e apertura vengono stornate (restano nel giornale) e il {anno} torna modificabile.", { anno })}</p>
            <Label>{t("Motivo")}</Label>
            <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={t("Fattura arrivata dopo la chiusura")} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRiapri(false)}>{t("Annulla")}</Button>
            <Button onClick={() => riapriM.mutate()} disabled={riapriM.isPending || !motivo.trim()}>{t("Riapri")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
