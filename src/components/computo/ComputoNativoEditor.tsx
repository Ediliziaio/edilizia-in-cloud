import { StatoCommercialeModulo } from "@/components/moduli/StatoCommercialeModulo";
import { useTitoloScheda } from "@/lib/titoloScheda";
import { CommessaDelComputo } from "./CommessaDelComputo";
import {richiestaChiarimentoPrezzi} from '@/lib/computo/riscontroPrezzo';
import {QUOTE_LISTINO_SOURCES} from '../../../supabase/functions/_shared/quoteListinoSource';
import AbbinaPrezziComputo, {type SceltaAbbinamentoPrezzi} from './AbbinaPrezziComputo';
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import { ProgressioneVoceEditor, DaCompletarePreventivo } from "@/components/preventivi/ProgressioneVoceEditor";
import { progressioneIniziale, voceProgressivaInclusa, statoConValore } from "@/lib/preventivi/progressioneVoce";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Calculator, Copy, Download, History, Eye, FileDown, FileSpreadsheet, FileUp, LayoutPanelTop, ListChecks, Loader2, Map as MapIcon, Maximize2, MoreHorizontal, Ruler, Sparkles, Search, Table2, Trash2, Redo2, Undo2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QuotePageHeader, QuotePrimaryButton } from "@/components/marketing/preventivi/ui/builderUI";
import { CorpoPreventivatore } from "@/components/preventivatore/CorpoPreventivatore";
import { BarraFasi } from "@/components/preventivatore/BarraFasi";
import { STICKY_ALTO, STICKY_BASSO } from "@/components/preventivatore/posizione";
import ComputoProgetto from "./ComputoProgetto";
import type { RipristinoProgettoComputo } from "./ComputoDallaPianta";
import type { PropostaPdfComputo } from "./AnteprimaComputoSilvio";
import ComputoDati, { indirizzoDaCantiere } from "./ComputoDati";
import ComputoEconomia from "./ComputoEconomia";
import ComputoDocumento from "./ComputoDocumento";
import { valoriCampiComputo } from "@/lib/computo/testiDocumentoComputo";
import ComputoRevisioni from "./ComputoRevisioni";
import { InviaFirmaCard } from "@/components/moduli/InviaFirmaCard";
import { ChiediSeInviatoComputo } from "@/components/moduli/ChiediSeInviato";
import type { ModuleQuoteInput } from "@/lib/moduli/quoteBridge";
import { calcolaDetrazione } from "@/lib/computo/detrazioneComputo";
import { calcolaSconto } from "@/lib/computo/scontoComputo";
import { intestazioneDocumentoComputo, opzionaliDelDocumento, pianoDelDocumento, vociDelDocumento } from "@/lib/computo/documentoComputo";
import ComputoCapitoli from "./ComputoCapitoli";
import { calcolaVoceVeloce } from "@/lib/computo/calcoloVeloce";
import { CAPITOLO_BASE, MAX_VOCI_COMPUTO, aggiornaVoceManuale, applicaInBlocco, type AzioneInBlocco } from "@/lib/computo/modificheVoci";
import { campiDaListino } from "@/lib/computo/voceDaListino";
import { MargineDocumento } from "./MargineDocumento";
import { destinazioneVoceComputo } from "@/lib/computo/destinazioniPdf";
import ComputoMisure from "./ComputoMisure";
import ComputoUnitaCampo from "./ComputoUnitaCampo";
import { nomeCointestatario } from "@/lib/preventivatore/cointestatario";
import { bozzaDalModello, fotoPerCopertina, leggiLogoPerPdf, vesteDalModello, type ModelloComputo, type VesteComputo } from "@/lib/computo/modelloComputo";
import { applicaImportComputo, type EsitoImportComputo } from "@/lib/computo/importaComputo";
import type { VoceImportata } from "@/lib/computo/importaVoci";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { ComputoFormatoSelect, ComputoOpzione } from "./ComputoPdfControls";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { allegatiDaIncludere, leggiAllegatoLocale, type AllegatoPdfComputo } from "@/lib/computo/allegatiLocali";
import { creaBackupComputo, MAX_BACKUP_COMPUTO, ripristinaBackupComputo } from "@/lib/computo/backupComputo";
import { applicaVarianteComputo } from "@/lib/computo/variantiPdf";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { personalizzazioneDocumento } from "../../../supabase/functions/_shared/personalizzazioneDocumenti";
import {
  bozzaVuota, calcolaVoce, misuraSenzaCollegamento, numeroEditor, leggiBozzaComputo, salvaBozzaComputo, voceVuota, misuraVuota, vociDaBozza, vociPerAnteprima, ConflittoBozzaComputo,
  type BozzaComputo, type VoceEditor,
  ePercentuale, oggettoDopoMisure,
} from "@/lib/computo/editorNativo";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { downloadQuotePdf } from "@/lib/preventivi/quotePdfDownload";
import { controlliPreventivo } from "@/lib/computo/controlliPreventivo";
import type { AggiornamentoProgettoComputo } from "@/lib/computo/cloudComputo";
import type { OrigineComputoPianta } from "@/lib/computo/computoDallaPianta";
import type { WizardAiSnapshot } from "@/lib/preventivi/wizardAiMemory";
import { preparaComputoConPlanimetria, verificaComputoConPlanimetria } from "@/lib/planimetrie/computoConPlanimetria";
import { percorsoMisuraSullaPianta } from "@/lib/planimetrie/studioImmobiliare";
import { percorsoVariantePlanimetria } from "@/lib/planimetrie/render/percorsi";
import { ComputoVerificaPlanimetria } from "./ComputoVerificaPlanimetria";
import { misuraRigaStudio, NOTA_QUANTITA_RIPRESA, type RigaStudio } from "@/lib/planimetrie/studioImmobiliare";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const desktopSnapshot = () => window.matchMedia("(min-width: 1024px)").matches;
const AddVocePicker = lazy(() => import("@/components/ristrutturazione/ComputoEditor/AddVocePicker"));
// Gli stessi strumenti AI di Ristrutturazione e degli altri moduli; si caricano solo quando si aprono.
const ImportaVociDialog = lazy(() => import("./ImportaVociDialog"));
const ComputoSilvioAi = lazy(() => import("./ComputoSilvioAi"));
const VerificaPrezziFonti = lazy(() => import("./VerificaPrezziFonti"));
const AnalisiCostiComputoDialog = lazy(() => import("./AnalisiCostiComputoDialog"));
const ComputoDallaPianta = lazy(() => import("./ComputoDallaPianta"));
const ProgettoPlanimetria = lazy(() => import("./ProgettoPlanimetria"));
const MAX_VOCI_SILVIO = 100;
/** Chi si ferma più di così sta facendo un'altra modifica. */
const PAUSA_SCRITTURA_MS = 1500;
const orologio = () => Date.now();
const subscribeDesktop = (notify: () => void) => {
  const m = window.matchMedia("(min-width: 1024px)"); m.addEventListener("change", notify);
  return () => m.removeEventListener("change", notify);
};


function scaricaBozza(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "computo-metrico.bozza.json"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ModelliComputo = lazy(() => import("./ModelliComputo"));

export default function ComputoNativoEditor({ storageKey, companyId, azienda, dettagliAzienda, datiAzienda, datiIniziali, colore: coloreMarchio, coloreSecondario: coloreSecondarioMarchio, onBack, onComputoDaPlanimetria, fase, initialFase = 0, onFaseChange, consentiListini = false, consentiRiuso = false, ai, cloud, modello, logoUrl, vediMargini = false, firmaOnline, puoRiscrivereCondizioni = true, analisiCosti, puoAggiornarePianta = false, azioniCollegate }: {
  /** Collegamenti del preventivo (planimetrie, scheda): stanno fra i comandi, non sopra l'editor. */
  azioniCollegate?: React.ReactNode;
  storageKey: string; companyId?: string; azienda?: string; dettagliAzienda?: string; colore?: string;
  /** Il secondo colore dell'azienda: vale se il modello non ne sceglie uno. */
  coloreSecondario?: string; onBack?: () => void;
  datiAzienda?: import("@/lib/computo/esportaComputo").IntestazioneComputo["datiAzienda"];
  /** Il modello del computo dell'azienda: veste del PDF e condizioni con cui parte un computo nuovo. */
  modello?: ModelloComputo; logoUrl?: string | null;
  datiIniziali?: Partial<BozzaComputo>;
  onComputoDaPlanimetria?: () => void;
  /** Permessi «costi» e «margini»: costo stimato delle voci, margini e cassa nel passo Economia. */
  vediMargini?: boolean;
  analisiCosti?: { draftId: string; modifica: boolean };
  /** Permesso «Riscrivere le condizioni su un documento»: senza, le condizioni contrattuali si leggono e basta. */
  puoRiscrivereCondizioni?: boolean;
  /** Firma elettronica: il preventivo si salva nel gestionale e si manda in firma come gli altri. */
  firmaOnline?: { companyId: string; draftId: string; userId?: string; onApriCommessa?: (quoteId: string) => void };
  fase?: number; initialFase?: number; onFaseChange?: (fase: number) => void;
  consentiListini?: boolean;
  consentiRiuso?: boolean;
  puoAggiornarePianta?: boolean;
  /** Silvio AI e «Importa con l'AI» (consumano crediti AI dell'azienda): l'azienda e la bozza su cui lavorano. */
  ai?: { companyId: string; draftId: string };
  /** Salvataggio nel gestionale (Demo 2): avviene da solo, qui arrivano solo lo stato da mostrare e le modifiche. */
  cloud?: {
    status: string; onChange: (bozza: BozzaComputo) => void;
    salvaProgetto?: (aggiornamento: AggiornamentoProgettoComputo) => Promise<BozzaComputo>;
    progettoPronto?: boolean;
  };
}) {
  const tr = useT();
  const [dettagliEconomici, setDettagliEconomici] = useState(false);
  const mostraDatiInterni = vediMargini && dettagliEconomici;
  const puoUsareAnalisi = vediMargini && !!companyId && !!analisiCosti;
  const [analisiAperta, apriAnalisi] = useState<{ voce?: string; stima?: boolean } | null>(null);
  const [faseLocale, setFaseLocale] = useState(initialFase);
  const [sceltaPrezzi, setSceltaPrezzi] = useState<SceltaAbbinamentoPrezzi>({mode: 'regional', region: '', source: ''});
  const [vistaPianta, setVistaPianta] = useState(false);
  const [piantaInModifica, setPiantaInModifica] = useState(false);
  const [ripristinoProgetto, setRipristinoProgetto] = useState<RipristinoProgettoComputo | null>(null);
  const [anteprimePassi, setAnteprimePassi] = useState<Record<number, boolean>>({ 4: true });
  const step = fase ?? faseLocale;
  const desktop = useSyncExternalStore(subscribeDesktop, desktopSnapshot, () => false);
  const [caricando, setCaricando] = useState(false);
  // Il passo nuovo si apre in cima (11/11/2026): su un computo di 164 lavorazioni «Avanti» sta in fondo
  // alla pagina, e prima il passo cambiava lasciando l'utente davanti al fondo di una pagina che non c'era più.
  const testaFasi = useRef<HTMLDivElement | null>(null);
  const cambiaFase = (n: number, scorriInizio = true) => {
    if (caricando || esportando) return;
    if (piantaInModifica && n !== step) {
      toast.info(tr("Salva la pianta o annulla le modifiche per cambiare passo."));
      return;
    }
    setFaseLocale(n); onFaseChange?.(n);
    if (scorriInizio) requestAnimationFrame(() => {
      const dolce = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      testaFasi.current?.scrollIntoView({ behavior: dolce ? "smooth" : "auto", block: "start" });
    });
  };
  const [iniziale] = useState(() => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(storageKey);
      const nuova = modello ? bozzaDalModello(bozzaVuota(), modello) : bozzaVuota();
      return { raw, bozza: raw ? leggiBozzaComputo(raw) : { ...nuova, ...datiIniziali }, errore: "" };
    } catch { return { raw, bozza: bozzaVuota(), errore: "La bozza locale non è leggibile. Conserva l'originale o apri una copia valida." }; }
  });
  const [bozza, setBozza] = useState(iniziale.bozza);
  const affiancata = step === 2 && vistaPianta && !!bozza.piantaOrigine;
  const anteprimaVisibile = !affiancata && (anteprimePassi[step] ?? false);
  const affidabilita = useMemo(() => step === 4 ? controlliPreventivo(bozza.voci.filter(v => !bozza.capitoliEsclusiPdf.includes(v.capitolo.trim() || "Opere edili"))) : null,
    [bozza.voci, bozza.capitoliEsclusiPdf, step]);
  const colore = modello?.colorePrimario || coloreMarchio;
  const [logo, setLogo] = useState<VesteComputo["logo"]>(null);
  useEffect(() => {
    let attivo = true;
    if (modello?.mostraLogo === false || !logoUrl) return;
    void leggiLogoPerPdf(logoUrl).then(l => { if (attivo) setLogo(l); });
    return () => { attivo = false; };
  }, [logoUrl, modello?.mostraLogo]);
  // La foto di copertina scelta nel passo Progetto, ritagliata alle proporzioni della copertina.
  const [fotoCopertina, setFotoCopertina] = useState<Awaited<ReturnType<typeof fotoPerCopertina>>>(null);
  const idFoto = bozza.fotoCopertina && (bozza.allegati ?? []).some(a => a.id === bozza.fotoCopertina) ? bozza.fotoCopertina : "";
  useEffect(() => {
    let attivo = true;
    if (!idFoto) return;
    void leggiAllegatoLocale(storageKey, idFoto).catch((): null => null).then(b => fotoPerCopertina(b, 595.28 / (841.89 * 0.44))).then(f => { if (attivo) setFotoCopertina(f); });
    return () => { attivo = false; };
  }, [idFoto, storageKey]);
  const veste = useMemo(() => modello ? { ...vesteDalModello(modello), coloreSecondario: modello.coloreSecondario || coloreSecondarioMarchio || "", logo: modello.mostraLogo === false || !logoUrl ? null : logo } : undefined, [modello, logo, logoUrl, coloreSecondarioMarchio]);
  const cloudChange = cloud?.onChange;
  useEffect(() => { cloudChange?.(bozza); }, [bozza, cloudChange]);
  const [storico, setStorico] = useState<BozzaComputo[]>([]);
  const [futuro, setFuturo] = useState<BozzaComputo[]>([]);
  const ultimoTesto = useRef<{ campo: string; alle: number } | null>(null);
  const [scelta, setScelta] = useState<string | null>(null);
  const editorElement = useRef<HTMLElement>(null);
  const datoDaPuntare = useRef<{ id: string; campo: 'quantita' | 'materiale' | 'vendita' | 'costo' } | null>(null);
  const [richiestaFocusDato, setRichiestaFocusDato] = useState(0);
  useLayoutEffect(() => {
    const richiesta = datoDaPuntare.current;
    if (!richiesta || step !== 2) return;
    datoDaPuntare.current = null;
    const indice = bozza.voci.findIndex(riga => riga.id === richiesta.id);
    if (indice < 0) return;
    const root = editorElement.current;
    const label = richiesta.campo === 'vendita' ? tr('Prezzo voce {indice}', { indice: indice + 1 })
      : richiesta.campo === 'quantita' ? tr('Quantità voce {indice}', { indice: indice + 1 }) : null;
    const inline = label ? Array.from(root?.querySelectorAll<HTMLInputElement>('input[aria-label]') ?? [])
      .find(input => !input.disabled && input.getAttribute('aria-label') === label) : undefined;
    const dettaglio = Array.from(root?.querySelectorAll<HTMLElement>('[id]') ?? [])
      .find(element => element.id === `computo-dettaglio-${richiesta.id}`);
    if (!inline) dettaglio?.querySelectorAll<HTMLDetailsElement>("details[data-altre-opzioni],details[data-stato-dati]").forEach(d => { d.open = true; });
    const target = inline ?? dettaglio?.querySelector<HTMLElement>(`[data-progress-field="${richiesta.campo}"] select`);
    target?.focus();
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [richiestaFocusDato, step, bozza.voci, tr]);

  const [modelliAperti, setModelliAperti] = useState(false);
  const [picker, setPicker] = useState<{ capitolo?: string;voceId?:string } | null>(null);
  const [verificaAperta, setVerificaAperta] = useState(false);
  const [aiAperta, setAiAperta] = useState<{
    capitolo?: string; file?: File; progetto?: boolean; sessione?: number; initialInput?: string;
    bozzaDaProgetto?: BozzaComputo; continuazione?: WizardAiSnapshot; chiediChiusura?: boolean;
  } | null>(null);
  const [vociAggiornateDaSilvio, setVociAggiornateDaSilvio] = useState<ReadonlySet<string> | undefined>();
  useEffect(() => {
    if (!vociAggiornateDaSilvio?.size) return;
    const timer = window.setTimeout(() => setVociAggiornateDaSilvio(undefined), 2200);
    return () => window.clearTimeout(timer);
  }, [vociAggiornateDaSilvio]);
  const [importAperto, setImportAperto] = useState(false);
  const [revisioniAperte, setRevisioniAperte] = useState(false);
  const [errore, setErrore] = useState(iniziale.errore);
  const [avvisoXpwe, setAvvisoXpwe] = useState(false);
  const [erroreLettura, setErroreLettura] = useState(!!iniziale.errore);
  const [salvato, setSalvato] = useState(!!iniziale.raw);
  const [conflitto, setConflitto] = useState(false);
  const [esportando, setEsportando] = useState(false);
  const [scaricato, setScaricato] = useState(0);
  const senzaPrezzi = bozza.formatoPdf === "senza-prezzi" || ((bozza.formatoPdf === "riepilogo" || bozza.mostraPrezziUnitariPdf === false) && bozza.mostraImportiPdf === false);
  const [documentoPronto, setDocumentoPronto] = useState(false);
  const [anteprima, setAnteprima] = useState<Blob | null>(null);
  const [anteprimaParziale, setAnteprimaParziale] = useState(false);
  const renderAnteprima = useCallback(async () => {
    if (!anteprima) throw new Error("Anteprima non disponibile.");
    return createPdfPreviewUrl(anteprima);
  }, [anteprima]);
  const precedente = useRef(iniziale.raw);
  const importInput = useRef<HTMLInputElement>(null);
  const [vocePdf, setVocePdf] = useState<{ id: string; richiesta: number } | null>(null);
  const puntaVocePdf = useCallback((id: string) => setVocePdf(prima => ({ id, richiesta: (prima?.richiesta ?? 0) + 1 })), []);
  const apriVoce = (id: string) => { setScelta(id); puntaVocePdf(id); };

  const modificato = useRef(false);
  const corrente = useRef(bozza);
  useEffect(() => { corrente.current = bozza; }, [bozza]);
  // Il numero del preventivo nuovo (solo per chi ha la numerazione automatica): alla prima modifica, così aprire e
  // chiudere non consuma un numero. Le bozze già esistenti (iniziale.raw) restano come sono.
  const numeroChiesto = useRef(false);
  const aziendaNumero = firmaOnline?.companyId;
  useEffect(() => {
    if (numeroChiesto.current || !aziendaNumero || iniziale.raw || !modificato.current || bozza.numero.trim()) return;
    if (!personalizzazioneDocumento(aziendaNumero).numeroAutomaticoComputo) return;
    numeroChiesto.current = true;
    void (async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data } = await supabase.rpc("generate_quote_number", { p_company_id: aziendaNumero } as never);
      if (typeof data === "string" && data.trim()) setBozza(b => (b.numero.trim() ? b : { ...b, numero: data }));
    })();
  }, [bozza, aziendaNumero, iniziale.raw]);
  // Nessuna voce aperta finché l'utente non ne sceglie una: i dettagli si aprono sotto la riga solo a richiesta.
  const v = scelta ? bozza.voci.find(r => r.id === scelta) : undefined;
  const risultati = useMemo(() => bozza.voci.map(r => calcolaVoceVeloce(r, senzaPrezzi)), [bozza.voci, senzaPrezzi]);
  const invalide = risultati.filter(r => r.errori.length).length;
  const importiParziali=!!invalide||bozza.voci.some((v,i)=>!v.opzionale&&voceProgressivaInclusa(v.progressione_dati)&&(risultati[i].importo===null||v.progressione_dati?.vendita.stato==="indicativo"||v.progressione_dati?.basePrezzo!=="corpo"&&v.progressione_dati?.quantita.stato==="indicativo"));
  // Le voci opzionali si propongono ma non entrano nel totale.
  const totale = risultati.reduce((s, r, k) => s + (bozza.voci[k]?.opzionale || !voceProgressivaInclusa(bozza.voci[k]?.progressione_dati) ? 0 : r.importo ?? 0), 0);
  // Il piano dei pagamenti come va nel PDF: rata, momento, percentuale e importo sull'imponibile scontato.
  // Il documento: senza i capitoli spenti nel passo Documento. Totali, piano e detrazione del PDF stanno su questo.
  const bozzaPdf = useMemo(() => bozza.capitoliEsclusiPdf.length || bozza.voci.some(r => r.opzionale)
    ? { ...bozza, voci: vociDelDocumento(bozza).filter(v => !v.opzionale) } : bozza, [bozza]);
  const lordoDocumento = useMemo(() => bozzaPdf.voci.reduce((t, r) => t + (calcolaVoceVeloce(r, senzaPrezzi).importo ?? 0), 0), [bozzaPdf, senzaPrezzi]);
  const sicurezzaDocumento = useMemo(() => bozzaPdf.voci.reduce((s, r) => s + (r.sicurezza ? calcolaVoceVeloce(r, senzaPrezzi).importo ?? 0 : 0), 0), [bozzaPdf, senzaPrezzi]);
  const sconto = calcolaSconto(lordoDocumento, senzaPrezzi ? undefined : bozza.sconto, sicurezzaDocumento);
  const totaleDocumento = lordoDocumento - sconto.importo;
  const fiscaleDocumento = calcolaIvaComputo(totaleDocumento, bozza);
  const spesaCliente = fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? 0;
  const { pianoErrore, rateCommessa } = useMemo(() => pianoDelDocumento(bozzaPdf), [bozzaPdf]);
  const erroreIva = bozza.formatoPdf !== "senza-prezzi" && bozza.mostraImportiPdf !== false ? fiscaleDocumento.errore : "";
  const daQuantificare = bozza.voci.filter(r => r.daQuantificare).length;
  /** Quello che ferma davvero il documento. Il piano dei pagamenti no: ferma la firma e la commessa. */
  const bloccaDocumento = !bozza.titolo.trim() || !bozza.voci.length || !!invalide || !!erroreIva || !!sconto.errore;
  const idAzienda = companyId ?? firmaOnline?.companyId ?? ai?.companyId;
  const fonte = bozza.fontePlanimetria;
  const opzioniPlanimetria = useMemo(() => queryOptions({
    queryKey: ["computo-variante-planimetria", idAzienda, fonte?.planimetriaId, fonte?.versione, fonte?.varianteId],
    queryFn: () => preparaComputoConPlanimetria(idAzienda!, fonte!),
    staleTime: Infinity,
    retry: false,
  }), [idAzienda, fonte]);
  const queryClient = useQueryClient();
  const collegamento = useQuery({ ...opzioniPlanimetria, enabled: !!fonte && !!idAzienda });
  const datiPianta = collegamento.data;
  const rigaDellaVoce = v && datiPianta?.righe.find(r => r.id === v.id);
  const percorsoMisura = fonte && rigaDellaVoce ? percorsoMisuraSullaPianta(fonte, rigaDellaVoce) : undefined;
  const percorsoPiano = fonte && rigaDellaVoce && !percorsoMisura
    ? percorsoVariantePlanimetria(fonte, {livello:rigaDellaVoce.livelloId}) : undefined;
  const righeVerificate = useMemo(() => datiPianta ? verificaComputoConPlanimetria(bozza.voci, datiPianta.righe) : undefined, [datiPianta, bozza.voci]);
  // La testata del PDF (07/12/2026): la stessa funzione della stampa lato server (WhatsApp).
  const intestazione = useMemo(() => intestazioneDocumentoComputo(bozza, {
    companyId: idAzienda, azienda, dettagliAzienda, datiAzienda, colore, veste, fotoCopertina: idFoto ? fotoCopertina : null,
  }), [bozza, idAzienda, azienda, dettagliAzienda, datiAzienda, colore, veste, idFoto, fotoCopertina]);
  const intestazionePdf = useCallback(async () => {
    if (!fonte || bozza.piantaOrigine) return intestazione;
    const dati = idAzienda ? await queryClient.fetchQuery(opzioniPlanimetria).catch((): null => null) : null;
    return { ...intestazione, planimetria: dati?.pdf ?? { versione: fonte.versione, variante: `Variante ${fonte.varianteId}`, numeroPiani: 0, tavole: [] } };
  }, [fonte, bozza.piantaOrigine, idAzienda, intestazione, opzioniPlanimetria, queryClient]);
  // Con mille voci scriverla a ogni tasto costa: serve solo quando un PDF o Silvio la stanno guardando.
  const serveLiveKey = anteprimaVisibile || affiancata || step === 4 || !!aiAperta;
  const liveKey = useMemo(() => serveLiveKey ? JSON.stringify([bozza, intestazione]) : "", [bozza, intestazione, serveLiveKey]);
  const preparaProgettoPdf = useMemo(() => {
    const origine = bozza.piantaOrigine;
    const scelta = bozza.progettoNelPdf;
    if (!origine || scelta === "nessuno") return null;
    let inPreparazione: Promise<AllegatoPdfComputo> | undefined;
    return () => {
      if (!companyId) throw new Error("Seleziona l’azienda per allegare il progetto.");
      inPreparazione ??= Promise.all([
        import("@/lib/computo/progettoNelPdf"),
        import("@/lib/planimetrie/esporta/cartiglio"),
      ]).then(async ([{ allegatoProgettoComputo }, { caricaLogo }]) => allegatoProgettoComputo(companyId, origine, scelta, {
        azienda: { nome: azienda ?? "", ...datiAzienda, colore, logo: await caricaLogo(logoUrl) },
        cliente: bozza.mostraDatiCliente ? bozza.committente.trim() || undefined : undefined,
        indirizzoCantiere: bozza.mostraDatiCliente ? bozza.indirizzo || undefined : undefined,
        data: bozza.dataDocumento || undefined,
      })).catch(e => { inPreparazione = undefined; throw e; });
      return inPreparazione;
    };
  }, [azienda, bozza.committente, bozza.dataDocumento, bozza.indirizzo, bozza.mostraDatiCliente,
    bozza.piantaOrigine, bozza.progettoNelPdf, colore, companyId, datiAzienda, logoUrl]);
  const allegatiDocumento = useCallback(async () => {
    const allegati = await allegatiDaIncludere(storageKey, bozza.allegati);
    if (!preparaProgettoPdf) return allegati;
    if (bozza.voci.some(v => v.misure.some(m => m.dallaPianta && m.dallaPianta.versione !== bozza.piantaOrigine?.versione))) {
      throw new Error("Il computo usa più versioni della pianta. Rivedi le misure o scegli «Solo computo» prima di esportare.");
    }
    return [...allegati, await preparaProgettoPdf()];
  }, [bozza.allegati, bozza.piantaOrigine?.versione, bozza.voci, preparaProgettoPdf, storageKey]);
  const renderLive = useCallback(async (proposta?: PropostaPdfComputo) => {
    const { generaDocumentoComputo } = await import("@/lib/computo/esportaComputo");
    const bozzaLive = proposta ? { ...bozza, voci: proposta.voci } : bozza;
    const documento = proposta ? { ...bozzaLive, voci: vociDelDocumento(bozzaLive).filter(v => !v.opzionale) } : bozzaPdf;
    const anteprima = vociPerAnteprima(documento, senzaPrezzi);
    const allegati = proposta?.dallaPianta ? await allegatiDaIncludere(storageKey, bozza.allegati) : await allegatiDocumento();
    const parziale = anteprima.incomplete ? `Bozza parziale: ${anteprima.incomplete} lavorazioni da completare. Importi mancanti non inclusi nel parziale.` : !bozzaLive.voci.length ? "Bozza in compilazione - nessuna lavorazione inserita." : undefined;
    const datiPdf = { ...await intestazionePdf() };
    if (proposta) {
      const piano = pianoDelDocumento(documento);
      datiPdf.stato = "Anteprima modifiche · da confermare";
      datiPdf.vociOpzionali = opzionaliDelDocumento(bozzaLive, senzaPrezzi);
      const mostraRate = bozza.mostraCondizioni !== false && bozza.sezioniPdf.pagamenti !== false && !piano.pianoErrore;
      datiPdf.ratePagamento = mostraRate ? piano.pianoPdf : [];
      datiPdf.ritenutaPagamenti = mostraRate ? piano.ritenutaPdf : null;
      if (datiPdf.calcoloDetrazione) {
        datiPdf.calcoloDetrazione = calcolaDetrazione(bozza.detrazione, piano.totaleCliente ?? piano.netto, piano.totaleCliente != null);
      }
    }
    const blob = await generaDocumentoComputo(anteprima.voci, { ...datiPdf, titolo: bozza.titolo.trim() || "Preventivo in compilazione", parziale }, allegati);
    return createPdfPreviewUrl(blob);
  }, [bozza, bozzaPdf, senzaPrezzi, storageKey, allegatiDocumento, intestazionePdf]);
  /** Dal preventivo alla commessa: righe e rate sul preventivo, poi la commessa nuova precompilata (`commessaDaComputo`). */
  const preparaPreventivoComputo = async (invio?: ModuleQuoteInput) => {
    const companyId = invio?.companyId ?? firmaOnline?.companyId;
    const userId = invio?.userId ?? firmaOnline?.userId;
    const draftId = invio?.progettoId ?? firmaOnline?.draftId;
    if (!companyId || !userId || !draftId) throw new Error("Dati del preventivo non disponibili.");
    if (pianoErrore) throw new Error(`Sistema il piano dei pagamenti nel passo Economia. ${pianoErrore}`);
    const { NumeroOccupatoError, preparaCommessaDaComputo } = await import("@/lib/computo/commessaDaComputo");
    const aliquota = bozza.ivaModalita === "applicata" ? numeroEditor(bozza.ivaAliquota) : bozza.ivaModalita === "non-applicabile" ? 0 : null;
    let bozzaPerCommessa = bozzaPdf;
    if (puoUsareAnalisi) {
      const { leggiAnalisiCostiPreventivo } = await import("@/hooks/useAnalisiCostiPreventivo");
      const salvata = await leggiAnalisiCostiPreventivo({ companyId, tipo: "computo", id: draftId });
      if (salvata) {
        const { analizzaPreventivo, budgetAnalisi } = await import("@/lib/preventivi/analisiCosti");
        const { voci, imponibile } = economiaAnalisiComputo(bozza);
        const costi = budgetAnalisi(analizzaPreventivo(salvata.analisi, voci, imponibile));
        bozzaPerCommessa = { ...bozzaPdf, voci: bozzaPdf.voci.map(r => costi[r.id] == null ? r : { ...r, costo: String(costi[r.id] * (ePercentuale(r.unita) ? 100 : 1)) }) };
      }
    }
    const prepara = () => preparaCommessaDaComputo({
      companyId, userId, draftId, bozza: { ...bozzaPerCommessa, numero: corrente.current.numero },
      subtotal: fiscaleDocumento.imponibile ?? 0, vatAmount: fiscaleDocumento.iva ?? 0, total: fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? 0, aliquotaIva: aliquota, righeIva: fiscaleDocumento.righeIva,
      rate: rateCommessa, validityDays: modello?.giorniValidita ?? 30,
      conCosti: vediMargini,
      generaPdf: invio ? async () => invio.pdfBlob : generaPdfDefinitivo,
      recapitiFirma: invio ? {
        clientEmail: invio.clientEmail, clientPhone: invio.clientPhone, clientTipo: invio.clientTipo,
        clientCompany: invio.clientCompany, clientVat: invio.clientVat,
      } : undefined,
    });
    for (let tentativo = 1; ; tentativo++) {
      try { return await prepara(); }
      catch (e) {
        if (!(e instanceof NumeroOccupatoError)) throw e;
        // Il computo, e con lui il PDF, prende il numero nuovo: così il documento e l'elenco dicono lo stesso.
        cambiaParte({ numero: e.numero });
        // «Annulla» non deve rimettere il numero di un altro.
        setStorico(h => h.map(b => ({ ...b, numero: e.numero })));
        // Chi invia ha già in mano il PDF col numero vecchio: lo si rifà col prossimo clic.
        if (invio || tentativo === 3) throw new Error(tr("Il numero di questo preventivo era già usato: ora è {numero}. Riprova.", { numero: e.numero }), { cause: e });
      }
    }
  };
  /** I costi delle voci senza costo dal listino aziendale, col codice della voce (31/10/2026). */
  const costiDalListino = async (): Promise<number> => {
    const { codiciSenzaCosto, applicaCostiListino } = await import("@/lib/computo/costiDalListino");
    const codici = codiciSenzaCosto(corrente.current.voci);
    if (!codici.length || !firmaOnline?.companyId) return 0;
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await supabase.from("tariffe_aziendali").select("codice, prezzo_costo, costo_interno")
      .eq("company_id", firmaOnline.companyId).in("codice", codici.slice(0, 500));
    if (error) throw new Error("Non riesco a leggere il listino: riprova.");
    const listino = (data ?? []).map(t => ({ codice: String(t.codice ?? ""), costo: Number(t.prezzo_costo) || Number(t.costo_interno) || 0 }));
    const esito = applicaCostiListino(corrente.current.voci, listino);
    if (esito.trovate) cambiaParte({ voci: esito.voci });
    return esito.trovate;
  };
  /** Il PDF che va al cliente, anche per la firma online: senza «Bozza», con gli allegati. */
  const generaPdfDefinitivo = async () => {
    if (erroreIva || sconto.errore) throw new Error(erroreIva || sconto.errore);
    const { generaDocumentoComputo } = await import("@/lib/computo/esportaComputo");
    return generaDocumentoComputo(vociDaBozza(bozzaPdf, senzaPrezzi), { ...await intestazionePdf(), stato: "", numero: corrente.current.numero }, await allegatiDocumento());
  };
  const rivalutaErroreLavorazioni = (nuova: BozzaComputo) => {
    if (nuova.voci.some(r => !r.opzionale && !nuova.capitoliEsclusiPdf.includes(r.capitolo.trim() || "Opere edili"))) {
      setErrore(attuale => attuale === "Aggiungi almeno una lavorazione." ? "" : attuale);
    }
  };
  /** `campo`: chi scrive di seguito nello stesso campo fa un passo solo di «Annulla», non uno per lettera. */
  const cambia = (nuova: BozzaComputo, campo?: string) => {
    if (conflitto) return;
    rivalutaErroreLavorazioni(nuova);
    setDocumentoPronto(false);
    const ora = orologio(), prima = ultimoTesto.current;
    ultimoTesto.current = campo ? { campo, alle: ora } : null;
    if (!campo || prima?.campo !== campo || ora - prima.alle > PAUSA_SCRITTURA_MS) setStorico(h => [...h.slice(-29), bozza]);
    setFuturo([]);
    setBozza(nuova); modificato.current = true; setSalvato(false);
  };
  /** Più modifiche nello stesso giro (il contatto del CRM riempie nome, recapiti e indirizzo): si sommano invece di cancellarsi. */
  const cambiaParte = (patch: Partial<BozzaComputo>) => {
    const nuova = { ...corrente.current, ...patch };
    if (Object.keys(patch).some(k => k.startsWith("cantiere_"))) nuova.indirizzo = indirizzoDaCantiere(nuova);
    corrente.current = nuova; cambia(nuova);
  };
  /** Un passo indietro o avanti fra le modifiche di questa apertura. */
  const ripristina = (indietro: boolean) => {
    const da = indietro ? storico : futuro, a = da.at(-1);
    if (!a || conflitto || erroreLettura || esportando || caricando) return;
    rivalutaErroreLavorazioni(a);
    ultimoTesto.current = null;
    (indietro ? setStorico : setFuturo)(h => h.slice(0, -1));
    (indietro ? setFuturo : setStorico)(h => [...h.slice(-29), bozza]);
    setBozza(a); modificato.current = true; setSalvato(false); setDocumentoPronto(false);
  };
  const scorciatoie = (e: ReactKeyboardEvent<HTMLElement>) => {
    const tasto = e.key.toLowerCase();
    if (step !== 2 || !(e.metaKey || e.ctrlKey) || e.altKey || (tasto !== "z" && tasto !== "y") || !(e.target instanceof HTMLElement)) return;
    // Le finestre aperte sopra e i campi di ricerca hanno il loro «annulla».
    if (!e.currentTarget.contains(e.target) || e.target.isContentEditable || e.target.matches('input[type="search"]')) return;
    e.preventDefault(); ripristina(tasto === "z" && !e.shiftKey);
  };

  async function applicaDallaPianta(
    origine: OrigineComputoPianta, voci: VoceEditor[], prima: VoceEditor[],
    disegno?: Pick<AggiornamentoProgettoComputo, "documento" | "versioneAttesa">,
  ) {
    const attuale = corrente.current;
    if (attuale.voci !== prima || conflitto || erroreLettura || localStorage.getItem(storageKey) !== precedente.current) {
      throw new Error("Il computo è cambiato. Riapri il confronto.");
    }
    const aggiornato = { ...attuale, voci, piantaOrigine: origine, oggetto: oggettoDopoMisure(attuale, origine) };
    if (disegno) {
      if (!cloud?.salvaProgetto) throw new Error("Apri la bozza nel gestionale per salvare insieme disegno e misure.");
      const esito = await cloud.salvaProgetto({ ...disegno, prima: attuale, dopo: aggiornato });
      cambia(esito);
      corrente.current = esito;
      setStorico([]); setFuturo([]);
      toast.success(tr("Progetto v{versione} e stessa bozza aggiornati", { versione: String(origine.versione ?? "") }));
      setAiAperta(sessione => sessione && { ...sessione, bozzaDaProgetto: esito });
      return esito.voci;
    } else {
      corrente.current = aggiornato;
      cambia(aggiornato);
      setAiAperta(sessione => sessione && { ...sessione, bozzaDaProgetto: aggiornato });
      toast.success(tr("Misure aggiornate nel computo"));
    }
  }

  function vistaProgetto(affiancata: boolean, inSilvio = false) {
    const origine = bozza.piantaOrigine;
    return origine && <Suspense fallback={<p role="status" className="text-sm">{tr("Apro il collegamento alla planimetria…")}</p>}>
      <ComputoDallaPianta origine={origine} companyId={companyId} voci={bozza.voci}
        modifica={puoAggiornarePianta && !conflitto && !erroreLettura} affiancata={affiancata} onModificaPianta={setPiantaInModifica}
        ripristino={ripristinoProgetto} onRipristino={setRipristinoProgetto}
        inSilvio={inSilvio} conSalvataggioCongiunto={!!cloud?.salvaProgetto} computoSalvato={cloud?.progettoPronto} onApply={applicaDallaPianta}
        renderPdf={inSilvio ? renderLive : undefined} chiavePdf={liveKey}
        tavolaNelPdf={bozza.progettoNelPdf !== "nessuno"} />
    </Suspense>;
  }
  /** Il testo che si scrive in un campo: battute di seguito valgono un passo solo di «Annulla». */
  const campoScritto = (id: string, patch: Partial<VoceEditor>) => {
    const chiavi = Object.keys(patch) as (keyof VoceEditor)[];
    return chiavi.length === 1 && typeof patch[chiavi[0]] === "string" ? `${id}:${chiavi[0]}` : undefined;
  };
  const modificaVoceId = (id: string, patch: Partial<VoceEditor>) => cambia({ ...bozza, voci: bozza.voci.map(r => r.id === id ? aggiornaVoceManuale(r, patch) : r) }, campoScritto(id, patch));
  const modificaVoce = (patch: Partial<VoceEditor>) => v && modificaVoceId(v.id, patch);
  const inBlocco = (scelte: ReadonlySet<string>, azione: AzioneInBlocco) => {
    if (azione.tipo === "duplica" && bozza.voci.length + scelte.size > MAX_VOCI_COMPUTO) { toast.error(tr("Il computo supererebbe le 5000 lavorazioni: togli qualche voce.")); return; }
    const { voci, toccate } = applicaInBlocco(bozza.voci, scelte, azione);
    if (!toccate) { toast.info(tr("Le voci scelte sono già così: non è cambiato niente.")); return; }
    cambia({ ...bozza, voci });
    if (v && !voci.some(r => r.id === v.id)) setScelta("");
    toast.success(toccate === 1 ? tr("1 voce modificata") : tr("{n} voci modificate", { n: toccate }), { description: tr("Con «Annulla» si torna indietro.") });
  };
  const usaMisuraDallaVariante = (riga: RigaStudio) => cambia({
    ...bozza,
    voci: bozza.voci.map(voce => voce.id === riga.id ? {
      ...voce, ...misuraRigaStudio(riga),
      noteMisure: voce.noteMisure.replaceAll(NOTA_QUANTITA_RIPRESA, "").trim(),
    } : voce),
  });

  useEffect(() => {
    if (!modificato.current || conflitto || erroreLettura) return;
    const id = setTimeout(() => {
      try {
        precedente.current = salvaBozzaComputo(localStorage, storageKey, bozza, precedente.current);
        modificato.current = false; setSalvato(true);
      } catch (e) {
        setErrore(e instanceof ConflittoBozzaComputo ? e.message : "Salvataggio locale non riuscito. Le modifiche restano aperte: conserva una copia dei dati.");
        if (e instanceof ConflittoBozzaComputo) setConflitto(true);
      }
    }, 400);
    return () => clearTimeout(id);
  }, [bozza, storageKey, conflitto, erroreLettura]);

  useEffect(() => {
    const storage = (e: StorageEvent) => {
      if ((e.key === storageKey || e.key === null) && localStorage.getItem(storageKey) !== precedente.current) {
        setConflitto(true); setSalvato(false); setErrore("Bozza modificata in un'altra scheda. Scarica la tua copia o ricarica la versione salvata.");
      }
    };
    const uscita = (e: BeforeUnloadEvent) => { if (modificato.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("storage", storage); window.addEventListener("beforeunload", uscita);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener("beforeunload", uscita); };
  }, [storageKey]);

  useEffect(() => () => {
    if (!modificato.current || erroreLettura) return;
    try { precedente.current = salvaBozzaComputo(localStorage, storageKey, corrente.current, precedente.current); }
    catch { /* Una versione concorrente non viene mai sovrascritta all'uscita. */ }
  }, [storageKey, erroreLettura]);

  const esporta = async (preview = false) => {
    setEsportando(true);
    try {
      if (!preview && (erroreIva || sconto.errore)) throw new Error(erroreIva || sconto.errore);
      const datiAnteprima = preview ? vociPerAnteprima(bozzaPdf, senzaPrezzi) : null;
      const voci = datiAnteprima?.voci ?? vociDaBozza(bozzaPdf, senzaPrezzi);
      const allegati = await allegatiDocumento();
      const { esportaComputoPdf, generaDocumentoComputo } = await import("@/lib/computo/esportaComputo");
      const datiDocumento = await intestazionePdf();
      if (preview) {
        const parziale = datiAnteprima?.incomplete ? `BOZZA PARZIALE: ${datiAnteprima.incomplete} lavorazioni da completare. Importi mancanti non inclusi nel parziale. Non è un'offerta definitiva.`
          : sconto.errore || erroreIva || undefined;
        const blob = await generaDocumentoComputo(voci, { ...datiDocumento, parziale }, allegati);
        setAnteprimaParziale(!!parziale);
        setAnteprima(blob);
      // Il documento scaricato è quello che va al cliente: niente «Bozza» stampato sopra.
      } else {
        await esportaComputoPdf(voci, { ...datiDocumento, stato: "" }, allegati);
        // Senza prezzi, o con importi da completare, non è ancora l'offerta per il cliente.
        if (!senzaPrezzi && !importiParziali) setScaricato((n) => n + 1);
      }
      setDocumentoPronto(!importiParziali && !erroreIva && !sconto.errore);
      setErrore("");
    } catch (e) { setErrore(e instanceof Error ? e.message : "PDF non generato. Riprova."); }
    finally { setEsportando(false); }
  };
  /** Il computo in Excel (lo stesso foglio della commessa) e in XPWE, da riaprire in PriMus. */
  const scaricaExcel = async () => {
    try {
      const { esportaComputoXlsx } = await import("@/lib/computo/esportaComputo");
      await esportaComputoXlsx(vociPerAnteprima(bozzaPdf, senzaPrezzi).voci, { ...intestazione, stato: "" });
    } catch (e) { setErrore(e instanceof Error ? e.message : "Excel non generato. Riprova."); }
  };
  const scaricaXpwe = () => {
    setAvvisoXpwe(true);
    void import("@/lib/computo/scriviXpwe").then(({ scriviComputoXpwe }) => {
      const blob = new Blob([scriviComputoXpwe(bozza, azienda ?? "")], { type: "application/xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = `${(bozza.titolo.trim() || "computo").replace(/[^\w\-àèéìòù ]+/gi, "").trim().replace(/\s+/g, "-").slice(0, 80) || "computo"}.xpwe`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }).catch((e: unknown) => setErrore(e instanceof Error ? e.message : "XPWE non generato. Riprova."));
  };
  const copiaBozza = async () => {
    setCaricando(true);
    try {
      const blob = erroreLettura
        ? new Blob([iniziale.raw ?? ""], { type: "application/json" })
        : await creaBackupComputo(storageKey, bozza);
      scaricaBozza(blob);
      setErrore("");
    } catch (e) { setErrore(e instanceof Error ? e.message : "Copia non riuscita. I dati restano aperti."); }
    finally { setCaricando(false); }
  };
  const aggiungi = (capitolo: string, dopo?: string) => {
    if (conflitto || bozza.voci.length >= MAX_VOCI_COMPUTO) return;
    const i = dopo ? bozza.voci.findIndex(r => r.id === dopo) : -1, sopra = bozza.voci[i];
    const nuova = { ...voceVuota(), capitolo, ...(sopra ? { categoria: sopra.categoria, sottocategoria: sopra.sottocategoria } : {}),progressione_dati:progressioneIniziale({quantita:null,vendita:null,...(mostraDatiInterni?{costo:null}:{})}) };
    cambia({ ...bozza, voci: sopra ? [...bozza.voci.slice(0, i + 1), nuova, ...bozza.voci.slice(i + 1)] : [...bozza.voci, nuova] });
    setScelta("");
    return nuova.id;
  };
  const daListino = (scelte: PickedVoce[]): void | false => {
    if (bozza.voci.length + scelte.length > 5000) { toast.error(tr("Il computo supererebbe le 5000 lavorazioni: togli qualche voce.")); return false; }
    if(picker?.voceId){
      const attuale=bozza.voci.find(v=>v.id===picker.voceId),picked=scelte[0];
      if(!attuale||!picked)return false;
      if(scelte.length!==1){toast.error(tr("Scegli una sola voce per completare il prezzo."));return false;}
      if(!unitaCompatibili(attuale.unita,picked.unita_originale||picked.unita_misura)){toast.error(tr("Unità diverse: scegli una voce con la stessa unità."));return false;}
      const progressione=attuale.progressione_dati??progressioneIniziale({quantita:attuale.quantita,vendita:attuale.prezzo,costo:attuale.costo});
      cambia({...bozza,voci:bozza.voci.map(v=>v.id===attuale.id?{...v,prezzo:String(picked.prezzo_unitario),tariffa:picked.codice_tariffa||v.tariffa,fonte:picked.fonte??v.fonte,provenienza_prezzo:picked.provenienza_prezzo??v.provenienza_prezzo,progressione_dati:{...progressione,vendita:{stato:'confermato'}}}:v)});setPicker(null);return;
    }
    const nuove = scelte.map(picked => ({ ...voceVuota(), ...campiDaListino(picked), capitolo: picker?.capitolo || picked.capitolo_nome || CAPITOLO_BASE, quantita: String(picked.quantita ?? 1) }));
    if (!nuove.length) { setPicker(null); return; }
    cambia({ ...bozza, voci: [...bozza.voci, ...nuove] }); apriVoce(nuove[nuove.length - 1].id); setPicker(null);
  };
  /** Le voci rivedute nel popup «Importa voci»: in coda, e l'intestazione del documento solo dove la bozza è vuota. */
  const daImport = (importate: VoceImportata[], esito: EsitoImportComputo | null) => {
    setImportAperto(false);
    if (!importate.length || conflitto || erroreLettura || bozza.voci.length + importate.length > 5000) return;
    const voci = importate.map(({ avvisi: _a, origine: _o, valoriDocumento: _d, ...voce }) => voce);
    try {
      cambia(esito ? applicaImportComputo(bozza, { ...esito, voci }) : { ...bozza, voci: [...bozza.voci, ...voci] });
    } catch (e) { setErrore(e instanceof Error ? e.message : "Import non riuscito."); return; }
    setScelta("");
    toast.success(tr(voci.length === 1 ? "{n} voce aggiunta al computo" : "{n} voci aggiunte al computo", { n: voci.length }), { description: tr("Con «Annulla» si torna indietro.") });
  };
  const riordina = (delta: number) => {
    if (!v) return;
    const i = bozza.voci.indexOf(v); const j = i + delta;
    if (j < 0 || j >= bozza.voci.length) return;
    const righe = [...bozza.voci]; [righe[i], righe[j]] = [righe[j], righe[i]];
    cambia({ ...bozza, voci: righe });
  };

  const dettaglioVoce = <fieldset disabled={conflitto || erroreLettura || esportando || caricando} aria-label={tr("Modifica lavorazione nella riga")} className="min-w-0" onFocusCapture={() => { if (v) puntaVocePdf(v.id); }}>{v && <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{tr("Voce")} {v.numero || bozza.voci.indexOf(v) + 1}</h3><div className="flex flex-wrap items-center gap-1"><Button type="button" variant="ghost" size="sm" aria-label={tr("Chiudi dettagli")} className="h-8 gap-1 max-md:h-10 max-md:w-10 max-md:p-0" onClick={() => setScelta("")}><X className="h-3.5 w-3.5" /><span className="max-md:hidden">{tr("Chiudi dettagli")}</span></Button>
              <Button variant="ghost" size="icon" aria-label={tr("Sposta voce su")} title={tr("Sposta su")} disabled={bozza.voci.indexOf(v) === 0} onClick={() => riordina(-1)}><ArrowUp className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label={tr("Sposta voce giù")} title={tr("Sposta giù")} disabled={bozza.voci.indexOf(v) === bozza.voci.length - 1} onClick={() => riordina(1)}><ArrowDown className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label={tr("Duplica voce")} title={tr("Duplica voce")} disabled={bozza.voci.length >= 5000} onClick={() => {
                const copia = { ...v, id: crypto.randomUUID(), misure: v.misure.map(m => ({ ...misuraSenzaCollegamento(m), id: crypto.randomUUID() })) };
                const i = bozza.voci.indexOf(v);
                cambia({ ...bozza, voci: [...bozza.voci.slice(0, i + 1), copia, ...bozza.voci.slice(i + 1)] }); setScelta(copia.id);
              }}><Copy className="h-4 w-4" /></Button>
              <Button variant="ghost" size="icon" aria-label={tr("Elimina voce")} title={tr("Elimina voce")} onClick={() => { cambia({ ...bozza, voci: bozza.voci.filter(r => r.id !== v.id) }); setScelta(""); }}><Trash2 className="h-4 w-4" /></Button>
            </div></div>
            <div className="grid grid-cols-3 items-start gap-x-3 gap-y-2 lg:grid-cols-[minmax(0,1fr)_8rem_7rem_8rem]">
            <div className="col-span-3 min-w-0 space-y-1 lg:col-span-1"><Label htmlFor="voce-descrizione" className="text-xs text-muted-foreground">{tr("Descrizione della lavorazione")}</Label><TestoCheCresce id="voce-descrizione" minRighe={1} maxLength={30000} value={v.descrizione} onChange={e => modificaVoce({ descrizione: e.target.value })} /></div>
            {([['Unità di misura', 'unita'], ['Quantità', 'quantita'], ['Prezzo unitario', 'prezzo']] as const).map(([label, key]) =>
              <div key={key} className="min-w-0 space-y-1"><Label htmlFor={`voce-${key}`} className="text-xs text-muted-foreground">{label}</Label>{key === "unita"
                ? <ComputoUnitaCampo id="voce-unita" value={v.unita} onChange={unita => modificaVoce({ unita, corpo: ["corpo", "a corpo"].includes(unita.trim().toLowerCase()) })} />
                : <Input id={`voce-${key}`} maxLength={40} inputMode="decimal"
                  disabled={key === "quantita" && !!v.misure.length} value={key === "quantita" && v.misure.length ? String(calcolaVoce(v).quantita ?? "").replace(".", ",") : v[key]} onChange={e => modificaVoce({ [key]: e.target.value })} />}</div>)}</div>
            {mostraDatiInterni && (() => {
              const r = calcolaVoce(v); const cu = numeroEditor(v.costo ?? "");
              const margine = cu != null && r.prezzo != null && r.prezzo > 0 ? (r.prezzo - cu) / r.prezzo * 100 : null;
              return <div className="flex flex-wrap items-end gap-3 rounded-md border border-dashed bg-card p-2">
                <div className="w-44 max-w-full space-y-1"><Label htmlFor="voce-costo" className="text-xs">{tr("Costo unitario stimato")}</Label>
                  <Input id="voce-costo" className="h-9" inputMode="decimal" maxLength={40} placeholder={tr("€ per unità")} value={v.costo ?? ""} onChange={e => modificaVoce({ costo: e.target.value })} /></div>
                <p className="pb-2 text-xs text-muted-foreground">{margine == null ? tr("Serve per margini e cassa nel passo Economia. Non va nel PDF.") : <>{tr("Margine sulla voce")} <strong className={margine < 10 ? "text-red-700 dark:text-red-400" : margine < 20 ? "text-allerta-800" : "text-emerald-700 dark:text-emerald-400"}>{margine.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%</strong> {tr("· non va nel PDF")}</>}</p>
              </div>;
            })()}
            <div className="flex flex-wrap items-center gap-2">
              {consentiListini && <Button type="button" size="sm" variant="outline" onClick={() => setPicker({ capitolo: v.capitolo, voceId: v.id })}>{tr("Scegli voce di listino")}</Button>}
              {!v.misure.length && <Button type="button" size="sm" variant="outline" onClick={() => modificaVoce({ misure: [misuraVuota()] })}><Ruler className="mr-1.5 h-4 w-4" />{tr("Aggiungi misura")}</Button>}
              {puoUsareAnalisi && mostraDatiInterni && <Button type="button" size="sm" variant="outline" onClick={() => apriAnalisi({ voce: v.id })}><Calculator className="mr-1.5 h-4 w-4" />{tr("Analizza costi")}</Button>}
              {percorsoMisura && <Button asChild size="sm" variant="outline"><Link to={percorsoMisura}>{tr("Vedi la misura sulla pianta")}</Link></Button>}
              {percorsoPiano && <Button asChild size="sm" variant="outline"><Link to={percorsoPiano}>{tr("Vedi il piano di origine")}</Link></Button>}
              <strong className="ml-auto text-sm">{tr("Importo voce:")} {calcolaVoce(v).importo == null ? tr("Da completare") : `${formatEuro(calcolaVoce(v).importo!)} €`}</strong>
            </div>
            {!!v.misure.length && <ComputoMisure conVuoti misure={v.misure} unita={v.unita} onChange={misure => modificaVoce({ misure })} />}
            <details data-altre-opzioni className="border-t pt-2"><summary className="cursor-pointer text-sm font-medium">{tr("Altre opzioni")}</summary><div className="mt-2 space-y-3">
              <div className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3 [&>label]:min-h-9 [&>label]:border-0 [&>label]:py-1">{([['Opzionale (fuori dal totale)', 'opzionale'], ['Da quantificare più avanti', 'daQuantificare'], ['A corpo', 'corpo'], ['Oneri sicurezza', 'sicurezza'], ['Detrazione', 'detrazione']] as const).map(([label, key]) =>
                <ComputoOpzione key={key} label={label} checked={v[key]} onChange={value => modificaVoce({ [key]: value })} />)}</div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-64 max-w-full space-y-1"><Label htmlFor="voce-tariffa" className="text-xs text-muted-foreground">{tr("Codice tariffa")}</Label><div className="flex gap-1"><Input id="voce-tariffa" className="h-9" maxLength={160} value={v.tariffa} onChange={e => modificaVoce({ tariffa: e.target.value })} />
                  {consentiListini && <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("Cerca il codice nei listini")} title={tr("Cerca il codice nei listini")} onClick={() => setPicker({ capitolo: v.capitolo, voceId: v.id })}><Search className="h-4 w-4" /></Button>}</div></div>
                {bozza.ivaModalita === "applicata" && <div className="w-52 max-w-full space-y-1"><Label htmlFor="voce-iva" className="text-xs text-muted-foreground">{tr("IVA di questa voce")}</Label>
                  <select id="voce-iva" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={v.iva ?? ""} onChange={e => modificaVoce({ iva: e.target.value || undefined })}>
                    <option value="">{tr("Come il preventivo")} ({bozza.ivaAliquota}%)</option>
                    {[...new Set(["0", "4", "5", "10", "22", ...(v.iva ? [v.iva] : [])])].map(a => <option key={a} value={a}>{a}%</option>)}
                  </select></div>}
                <div className="min-w-[12rem] flex-1 space-y-1"><Label htmlFor="voce-fonte" className="text-xs text-muted-foreground">{tr("Fonte del prezzo")}</Label><Input id="voce-fonte" className="h-9" maxLength={500} value={v.fonte ?? ""} onChange={e => modificaVoce({ fonte: e.target.value })} /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">{([['Capitolo', 'capitolo'], ['Categoria', 'categoria'], ['Sottocategoria', 'sottocategoria']] as const).map(([label, key]) =>
                <div key={key} className="min-w-0 space-y-1"><Label htmlFor={`voce-${key}`} className="text-xs text-muted-foreground">{label}</Label><Input id={`voce-${key}`} className="h-9" maxLength={300} value={v[key]} onChange={e => modificaVoce({ [key]: e.target.value })} /></div>)}</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1"><Label htmlFor="voce-note-misure" className="text-xs text-muted-foreground">{tr("Misure di riferimento originali (non usate nel calcolo)")}</Label><TestoCheCresce id="voce-note-misure" minRighe={2} maxLength={30000} value={v.noteMisure ?? ""} onChange={e => modificaVoce({ noteMisure: e.target.value })} /></div>
                <div className="min-w-0 space-y-1"><Label htmlFor="voce-comune" className="text-xs text-muted-foreground">{tr("Descrizione comune del gruppo")}</Label><TestoCheCresce id="voce-comune" minRighe={2} maxLength={30000} value={v.descrizioneComune ?? ""} onChange={e => modificaVoce({ descrizioneComune: e.target.value })} /></div>
              </div>
              <details data-stato-dati className="rounded-md border px-3 py-2"><summary className="cursor-pointer text-sm">{tr("Dati in attesa, omaggi e alternative")}</summary><div className="mt-3">
                <ProgressioneVoceEditor voceId={v.id} unita={v.unita} onCostoDaOfferta={(costo,stato)=>modificaVoce({costo:String(costo),progressione_dati:{...(v.progressione_dati??progressioneIniziale({quantita:v.quantita,vendita:v.prezzo})),costo:stato}})} value={v.progressione_dati} quantita={v.quantita} vendita={v.prezzo} costo={v.costo} vediCosti={mostraDatiInterni} voci={bozza.voci.map(r=>({id:r.id,nome:r.descrizione,progressione:r.progressione_dati}))} onChange={p=>modificaVoce({progressione_dati:p,opzionale:!voceProgressivaInclusa(p),corpo:p.basePrezzo==='corpo',...(!statoConValore(p.quantita)?{quantita:''}:{}),...(!statoConValore(p.vendita)&&p.trattamento==='normale'?{prezzo:''}:{})})}/>
              </div></details>
            </div></details>
            {!!calcolaVoce(v, senzaPrezzi).errori.length && <ul className="text-sm text-allerta-800">{calcolaVoce(v, senzaPrezzi).errori.map(e => <li key={e}>{e}</li>)}</ul>}
          </div>}</fieldset>;

  const anteprimaDisponibile = !!bozza.voci.length && !!bozza.titolo.trim();
  const comandoPdf = <Button type="button" variant="outline" size="sm" className="aria-pressed:bg-slate-100 aria-pressed:text-slate-900 max-lg:min-h-11 max-lg:px-2.5"
    aria-pressed={desktop && !affiancata ? anteprimaVisibile : undefined}
    title={desktop && !affiancata ? anteprimaVisibile ? tr("Nascondi il PDF affiancato") : tr("Mostra il PDF affiancato") : tr("Apri l’anteprima PDF")}
    disabled={caricando || esportando || ((!desktop || affiancata) && !anteprimaDisponibile)}
    onClick={() => { if (desktop && !affiancata) setAnteprimePassi(v => ({ ...v, [step]: !anteprimaVisibile })); else void esporta(true); }}>
    <Eye className="mr-1.5 h-4 w-4" />{tr("Anteprima")}
  </Button>;
  const titoloPreventivo = bozza.titolo.trim() || "Preventivo / computo metrico";
  useTitoloScheda([bozza.committente.trim(), bozza.numero.trim() || titoloPreventivo].filter(Boolean).join(" · "));
  const statoSalvataggio = conflitto || erroreLettura ? "Salvataggio sospeso" : cloud ? cloud.status
    : salvato ? "Salvato su questo dispositivo" : "Modifiche da salvare…";
  const importiVisibili = !!bozza.voci.length && !senzaPrezzi;
  const ivaPerAliquota = importiParziali || sconto.errore || fiscaleDocumento.iva == null ? [] : fiscaleDocumento.righeIva ?? [];


  return <section ref={editorElement} onKeyDown={scorciatoie} className="min-w-0 space-y-2 md:flex md:flex-1 md:flex-col" aria-label={tr("Editor computo metrico")}>
    <header className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm max-md:overflow-visible max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:shadow-none">
    <QuotePageHeader className="rounded-none border-0 px-3 py-2 shadow-none sm:px-3 sm:py-2 [&_h1]:text-base sm:[&_h1]:text-lg [&_h1+p]:mt-0.5 [&_h1+p]:block [&_h1+p]:whitespace-normal"
      leading={onBack && <Button variant="ghost" size="icon" className="h-9 w-9 rounded-lg" aria-label={tr("Torna ai preventivi")} title={tr("Preventivi")} disabled={caricando || esportando} onClick={() => {
        if (piantaInModifica) { toast.info(tr("Salva la pianta o annulla le modifiche prima di uscire.")); return; }
        onBack();
      }}><ArrowLeft className="h-4 w-4" /></Button>}
      title={<span title={titoloPreventivo}>{titoloPreventivo}</span>}
      subtitle={<span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {bozza.committente.trim() && <span className="max-w-full truncate font-medium text-slate-700">{bozza.committente.trim()}</span>}
        {/* Senza numero lo stato lo dice il menu accanto: «Bozza» qui restava scritto anche su un vinto. */}
        {(bozza.numero.trim() || !firmaOnline) && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{bozza.numero.trim() || tr("Bozza")}</span>}
        <span role="status" aria-label={tr("Salvataggio bozza")} className="text-muted-foreground">{statoSalvataggio}</span>
      </span>}
      actions={<>
        {firmaOnline && <StatoCommercialeModulo companyId={firmaOnline.companyId} modulo="computo" progettoId={firmaOnline.draftId} cliente={bozza.committente}
          totale={importiParziali || sconto.errore ? null : fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? null} prepara={() => preparaPreventivoComputo()} />}
        {firmaOnline?.userId && firmaOnline.onApriCommessa && <CommessaDelComputo companyId={firmaOnline.companyId} draftId={firmaOnline.draftId} vuoto={!bozza.voci.length}
          disabilitato={conflitto || erroreLettura || esportando || caricando} totale={importiParziali || sconto.errore ? null : fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? null}
          prepara={() => preparaPreventivoComputo()} onApriCommessa={firmaOnline.onApriCommessa} />}
        {azioniCollegate}
        {/* Le copie di sicurezza servono di rado: stanno qui. Quando c'è un problema compaiono nell'avviso. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label={tr("Altro")} className="max-sm:w-9 max-sm:px-0" disabled={caricando || esportando}>
            <MoreHorizontal className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">{tr("Altro")}</span>
          </Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onComputoDaPlanimetria && <>
              <DropdownMenuItem onSelect={onComputoDaPlanimetria}><LayoutPanelTop className="mr-2 h-4 w-4" />{tr("Da planimetria")}</DropdownMenuItem>
              <DropdownMenuSeparator />
            </>}
            {vediMargini && <>
              {puoUsareAnalisi && <DropdownMenuItem onSelect={() => apriAnalisi({})}><Calculator className="mr-2 h-4 w-4" />{tr("Analisi costi")}</DropdownMenuItem>}
              <DropdownMenuCheckboxItem checked={mostraDatiInterni} onCheckedChange={setDettagliEconomici} className="max-md:min-h-11">
                {tr("Mostra costi e margini nell’editor")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
            </>}
            <DropdownMenuItem onSelect={() => setRevisioniAperte(true)}><History className="mr-2 h-4 w-4" />{tr("Revisioni e confronto")}{bozza.revisioni.length ? ` (${bozza.revisioni.length})` : ""}</DropdownMenuItem>
            <DropdownMenuItem disabled={!bozza.voci.length} onSelect={() => { void scaricaExcel(); }}><FileSpreadsheet className="mr-2 h-4 w-4" />{tr("Scarica in Excel")}</DropdownMenuItem>
            <DropdownMenuItem disabled={!bozza.voci.length} onSelect={() => scaricaXpwe()}><FileDown className="mr-2 h-4 w-4" />{tr("Scarica per PriMus (XPWE)")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { void copiaBozza(); }}><Download className="mr-2 h-4 w-4" />{tr("Scarica una copia della bozza")}</DropdownMenuItem>
            <DropdownMenuItem disabled={conflitto} onSelect={() => importInput.current?.click()}><Upload className="mr-2 h-4 w-4" />{tr("Riapri una copia salvata…")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {comandoPdf}
        <Button variant="outline" aria-label={tr("Scarica preventivo")} className="gap-1.5 max-lg:hidden" size="sm" disabled={esportando || caricando || !bozza.voci.length || !!invalide || !!erroreIva || !!sconto.errore || !bozza.titolo.trim()} onClick={() => esporta()}>
          {esportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}{tr("Scarica PDF")}
        </Button>
      </>} />
    </header>
    {avvisoXpwe && <div role="status" className="rounded-md border p-3 text-sm">
      {tr("Il file XPWE conserva quantità e prezzi, ma non tutte le formule originali o i costi interni. Per riaprire il computo completo in Edilizia in Cloud usa «Scarica una copia della bozza» e poi «Riapri una copia salvata».")}
      <Button variant="outline" size="sm" className="ml-2" onClick={() => { void copiaBozza(); }}>{tr("Scarica copia completa")}</Button>
    </div>}
    <div ref={testaFasi} className={`overflow-hidden rounded-lg border border-slate-200 bg-white 2xl:flex 2xl:items-center sticky z-30 dark:border-border dark:bg-card ${STICKY_ALTO}`}>
    <BarraFasi compatta passi={[{ key: "0", label: "Dati" }, { key: "1", label: "Progetto" }, { key: "2", label: "Computo" }, { key: "3", label: "Economia" }, { key: "4", label: "Documento" }]}
      corrente={String(step)} completati={new Set([!!bozza.titolo.trim() && !!bozza.committente.trim(), true, !!bozza.voci.length && !invalide, !!bozza.voci.length && !invalide && !erroreIva && !sconto.errore, documentoPronto].flatMap((ok, n) => ok ? [String(n)] : []))}
      onSelect={n => cambiaFase(Number(n))} className="min-w-0 flex-1 border-0 shadow-none" ariaLabel={tr("Fasi del preventivo / computo metrico")} />
      {/* Nel passo Economia i totali stanno nel conto; restano qui solo se il PDF ne porta altri (capitoli esclusi). */}
      {importiVisibili && (step !== 3 || !!bozza.capitoliEsclusiPdf.length) && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-200 bg-slate-50/70 px-3 py-1.5 dark:border-border dark:bg-muted/40 2xl:shrink-0 2xl:border-l 2xl:border-t-0 2xl:bg-transparent">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {sconto.errore ? <span className="text-allerta-800">{tr("Da correggere")}</span> : importiParziali && <span className="text-allerta-800">{tr("Parziale")}</span>}
          {!!bozza.capitoliEsclusiPdf.length && <span className="text-muted-foreground">{tr("Capitoli inclusi nel PDF")}</span>}
        </div>
        <dl aria-label={tr("Importi del documento")} className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums sm:ml-auto">
          {!!bozza.sconto.valore.trim() && !sconto.errore && !importiParziali && sconto.importo > 0 && <div className="flex min-w-0 items-baseline gap-1.5 max-sm:flex-col max-sm:gap-0">
            <dt className="text-[11px] text-muted-foreground">{tr("Sconto")}</dt>
            <dd className="whitespace-nowrap text-sm font-medium">−{formatEuro(sconto.importo)} €</dd>
          </div>}
          <div className="flex min-w-0 items-baseline gap-1.5 max-sm:flex-col max-sm:gap-0">
            <dt className="text-[11px] text-muted-foreground">{tr("Imponibile")}</dt>
            <dd className="break-words text-sm font-medium">{importiParziali || sconto.errore ? "—" : `${formatEuro(fiscaleDocumento.imponibile ?? 0)} €`}</dd>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5 max-sm:flex-col max-sm:gap-0">
            <dt className="text-[11px] text-muted-foreground">IVA</dt>
            <dd title={ivaPerAliquota.length > 1 ? ivaPerAliquota.map(r => `${r.aliquota.toLocaleString(intlCampo())}%: ${formatEuro(r.iva)} € ${tr("su")} ${formatEuro(r.imponibile)} €`).join("\n") : undefined} className={fiscaleDocumento.iva == null ? "text-xs text-allerta-800" : "break-words text-sm font-medium"}>
              {importiParziali || sconto.errore ? "—" : fiscaleDocumento.iva == null ? fiscaleDocumento.errore ? tr("Da correggere") : tr("Da definire") : `${formatEuro(fiscaleDocumento.iva)} €`}
              {ivaPerAliquota.length > 1 && <span className="ml-1.5 text-[11px] font-normal text-muted-foreground max-sm:ml-0 max-sm:block">{ivaPerAliquota.map(r => `${r.aliquota.toLocaleString(intlCampo())}% ${formatEuro(r.iva)}`).join(" · ")}</span>}
            </dd>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5 max-sm:flex-col max-sm:gap-0">
            <dt className="text-[11px] text-muted-foreground">{fiscaleDocumento.modalita === "applicata" ? tr("Totale IVA inclusa") : tr("Totale cliente")}</dt>
            <dd className="break-words text-sm font-semibold text-blue-900 dark:text-blue-300">{importiParziali || sconto.errore || fiscaleDocumento.totale == null ? "—" : `${formatEuro(fiscaleDocumento.totale)} €`}</dd>
          </div>
          {vediMargini && <MargineDocumento bozza={bozza} ambito={companyId && analisiCosti ? { companyId, draftId: analisiCosti.draftId } : undefined} />}
        </dl>
      </div>}
    </div>
    <input type="file" aria-label={tr("File bozza computo")} ref={importInput} accept=".json" hidden onChange={async e => {
      const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
      setCaricando(true);
      try {
        if (file.size > MAX_BACKUP_COMPUTO) throw new Error("Bozza troppo grande: massimo 75 MB.");
        const nuova = await ripristinaBackupComputo(storageKey, await file.text()); cambia(nuova); setErroreLettura(false); setScelta(null); setErrore("");
      } catch (e) { setErrore(`${e instanceof Error ? e.message : "File bozza non valido."} Il computo attuale non è stato modificato.`); }
      finally { setCaricando(false); }
    }} />
    {errore && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-orange-300 bg-orange-50 p-3 text-sm text-orange-950 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
      <span>{errore}</span>
      <span className="flex flex-wrap gap-2">
        {(erroreLettura || conflitto || errore.startsWith("Salvataggio locale")) && <Button variant="outline" size="sm" disabled={caricando} onClick={() => { void copiaBozza(); }}><Download className="mr-1 h-4 w-4" />{erroreLettura ? tr("Conserva il file originale") : tr("Scarica una copia della bozza")}</Button>}
        {conflitto && <Button variant="outline" size="sm" onClick={() => window.location.reload()}>{tr("Ricarica versione salvata")}</Button>}
      </span>
    </div>}
    <CorpoPreventivatore anteprimaCompatta className="gap-3 px-0 py-0 sm:px-0" anteprimaNascosta={!anteprimaVisibile} anteprima={<div className="flex h-[65dvh] min-h-[420px] flex-col gap-2">
      {/* Nel passo Documento il formato si sceglie a sinistra: qui sarebbe un doppione. */}
      {step !== 4 && <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1"><ComputoFormatoSelect label={tr("Variante anteprima PDF")} value={bozza.formatoPdf} disabled={esportando || caricando || conflitto || erroreLettura} onChange={value => cambia(applicaVarianteComputo(bozza, value))} /></div>
        <Button type="button" variant="outline" size="icon" aria-label={tr("Ingrandisci anteprima")} title={tr("Ingrandisci anteprima")}
          disabled={!anteprimaDisponibile || caricando || esportando} onClick={() => void esporta(true)}><Maximize2 className="h-4 w-4" /></Button>
      </div>}
      <div className="min-h-0 flex-1"><PdfBlobLivePreviewPanel renderBlobUrl={renderLive} depsKey={liveKey} debounceMs={900} enabled={desktop && anteprimaVisibile} downloadFileName="preventivo-computo.pdf"
        activeDestination={step === 2 && vocePdf ? destinazioneVoceComputo(vocePdf.id) : null} destinationRequest={vocePdf?.richiesta}
        destinationLabel={`Voce ${bozza.voci.find(r => r.id === vocePdf?.id)?.numero || bozza.voci.findIndex(r => r.id === vocePdf?.id) + 1}`} /></div>
    </div>}>
    <fieldset disabled={conflitto || erroreLettura || esportando || caricando} className="min-w-0 space-y-4">
      {step === 0 && <ComputoDati bozza={bozza} onChange={cambiaParte} />}
      {step === 1 && <>
        {companyId && puoAggiornarePianta && <Suspense fallback={<p role="status" className="text-sm">{tr("Apro il collegamento alla planimetria…")}</p>}>
          <ProgettoPlanimetria companyId={companyId} scope={storageKey} titolo={bozza.titolo} allegati={bozza.allegati ?? []}
            origine={bozza.piantaOrigine} puoCambiare={!bozza.voci.some(v => v.misure.some(m => m.dallaPianta))}
            onApriSilvio={ai && bozza.voci.length <= MAX_VOCI_SILVIO ? () => setAiAperta({ progetto: true }) : undefined}
            onCollega={piantaOrigine => {
              if (corrente.current.voci.some(v => v.misure.some(m => m.dallaPianta))) throw new Error("Il computo contiene già misure collegate a una pianta.");
              cambiaParte({ piantaOrigine, progettoNelPdf: "nessuno" }); setVistaPianta(true); cambiaFase(2);
            }}
            onApriComputo={() => { setVistaPianta(true); cambiaFase(2); }} />
        </Suspense>}
        <ComputoProgetto scope={storageKey} allegati={bozza.allegati ?? []} onBusy={setCaricando} onChange={allegati => cambiaParte({ allegati })}
          fotoCopertina={idFoto} onFotoCopertina={id => cambiaParte({ fotoCopertina: id })} />
      </>}
      {step === 2 && bozza.piantaOrigine && <div role="group" aria-label={tr("Vista del computo")} className="flex w-fit flex-wrap items-center gap-1 rounded-lg border bg-slate-50 p-1">
        <Button type="button" size="sm" variant={affiancata ? "ghost" : "secondary"} aria-pressed={!affiancata} onClick={() => {
          if (piantaInModifica) { toast.info(tr("Salva la pianta o annulla le modifiche per tornare alla tabella.")); return; }
          setVistaPianta(false);
        }}><Table2 aria-hidden="true" className="size-4" /> {tr("Tabella voci")}</Button>
        <Button type="button" size="sm" variant={affiancata ? "secondary" : "ghost"} aria-pressed={affiancata} onClick={() => setVistaPianta(true)}>
          <MapIcon aria-hidden="true" className="size-4" /> {tr("Pianta e computo")}
        </Button>
      </div>}
      {(step === 2 || step === 4) && !aiAperta && vistaProgetto(affiancata)}
      {step === 2 && !affiancata && <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 py-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold">{tr("Lavorazioni")}</h2>
<DaCompletarePreventivo documento={[bozza.numero,bozza.titolo].filter(Boolean).join(" · ")} voci={bozza.voci.map(r=>({id:r.id,nome:r.descrizione,progressione:r.progressione_dati}))} vediCosti={mostraDatiInterni} onApri={(id,campo)=>{datoDaPuntare.current={id,campo};setScelta(id);cambiaFase(2,false);setRichiestaFocusDato(prima=>prima+1);}}/></div>
        <div aria-label={tr("Riepilogo del computo")} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <span>{bozza.voci.length} {bozza.voci.length === 1 ? tr("voce") : tr("voci")}</span>
          {!!invalide && <span className="text-allerta-800">{tr("· {invalide} da completare", { invalide: String(invalide ?? "") })}</span>}
          {(!importiVisibili || totale !== totaleDocumento) && <span>{tr("· Totale lavori")} <strong className="text-foreground">{formatEuro(totale)} €</strong></span>}
        </div>
      </div>
      {fonte && <ComputoVerificaPlanimetria fonte={fonte} righe={righeVerificate} variante={datiPianta?.pdf.variante} scalaIncerta={datiPianta?.scalaIncerta}
        onUsaMisura={usaMisuraDallaVariante}
        avviso={!idAzienda || collegamento.isError || (datiPianta && !datiPianta.pdf.tavole.length) ? "Tavola non disponibile per questa versione." : collegamento.isPending ? "Caricamento della variante…" : undefined} />}
      {/* Una riga sola (29/10/2026): prima erano un riquadro arancione con tre righe di spiegazione e, sotto, un'altra riga di pulsanti. */}
      <AbbinaPrezziComputo onEditVoce={voce=>apriVoce(voce.id)} onSearchCatalogue={consentiListini ? voce=>setPicker({capitolo:voce.capitolo,voceId:voce.id}):undefined} onAskAI={ai && bozza.voci.length<=MAX_VOCI_SILVIO ? (voce,refs)=>setAiAperta({capitolo:voce.capitolo,initialInput:richiestaChiarimentoPrezzi(voce,refs)}):undefined} companyId={idAzienda ?? ""} voci={bozza.voci} scelta={sceltaPrezzi} onScelta={setSceltaPrezzi} onChange={voci=>cambia({...corrente.current,voci})} actions={
<div role="group" aria-label={tr("Azioni del computo")} className="ml-auto flex flex-wrap items-center gap-1.5 max-xl:ml-0 max-xl:basis-full max-sm:min-w-0 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-1 max-sm:[&>*]:shrink-0 [&>button]:h-9 [&>button]:px-2 sm:max-xl:gap-1 sm:max-xl:[&>span>button]:px-2 [&>button]:text-xs [&>span>button]:h-9 [&>span>button]:text-xs">
          {ai && <>
            <Button size="sm" variant="outline" className="bg-white dark:bg-card" disabled={bozza.voci.length > MAX_VOCI_SILVIO}
              title={bozza.voci.length > MAX_VOCI_SILVIO ? tr("Silvio lavora su preventivi fino a {MAX_VOCI_SILVIO} voci: questo ne ha {n}.", { MAX_VOCI_SILVIO: String(MAX_VOCI_SILVIO ?? ""), n: bozza.voci.length }) : tr("Descrivi il lavoro, anche a voce: Silvio propone le voci e tu le rivedi")}
              onClick={() => setAiAperta({})}><Sparkles className="mr-1 h-4 w-4 text-orange-500" />{tr("Apri Silvio AI")}</Button>
          </>}
          <Button size="sm" variant="outline" className="bg-white dark:bg-card" disabled={bozza.voci.length >= 5000} onClick={() => setImportAperto(true)}><FileUp className="mr-1 h-4 w-4" />{tr("Importa voci")}</Button>
          {idAzienda && <Button size="sm" variant="outline" className="bg-white dark:bg-card" disabled={!bozza.voci.length}
            title={tr("Confronta ogni voce con listino, storico e regole dell'azienda: propone prezzi con la fonte, senza costo AI")}
            onClick={() => setVerificaAperta(true)}><ListChecks className="mr-1 h-4 w-4" />{tr("Verifica prezzi e fonti")}</Button>}
          {puoUsareAnalisi && analisiCosti?.modifica && <Button type="button" size="sm" variant="outline" className="bg-white dark:bg-card" disabled={bozza.voci.length>=5000 || conflitto || erroreLettura || caricando || esportando} onClick={()=>setModelliAperti(true)}>{tr("Modelli di lavoro")}</Button>}
          {consentiListini && <Button size="sm" variant="outline" className="bg-white dark:bg-card" onClick={()=>setPicker({})}><Search className="mr-1 h-3.5 w-3.5" />{tr("Cerca nei listini")}</Button>}
          <span className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" title={tr("Annulla ultima modifica")} aria-label={tr("Annulla ultima modifica")} disabled={!storico.length} onClick={() => ripristina(true)}><Undo2 className="h-4 w-4" /></Button>
            <Button variant="outline" size="sm" title={tr("Ripeti la modifica annullata")} aria-label={tr("Ripeti la modifica annullata")} disabled={!futuro.length} onClick={() => ripristina(false)}><Redo2 className="h-4 w-4" /></Button>
          </span>
        </div>
      } />
      {/* I file del passo Progetto lavorano anche qui: Silvio legge la pianta e propone le voci con le misure. */}
      {ai && (bozza.allegati ?? []).some(a => a.tipo === "planimetria" || a.mime.startsWith("image/")) && <div role="group" aria-label={tr("File del progetto")} className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-card px-3 py-2 text-xs">
        <span className="text-muted-foreground">{tr("Dal progetto:")}</span>
        {(bozza.allegati ?? []).filter(a => a.tipo === "planimetria" || a.mime.startsWith("image/")).slice(0, 6).map(a => <Button key={a.id} type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={bozza.voci.length > MAX_VOCI_SILVIO}
          title={tr("Fai leggere «{nome}» a Silvio", { nome: String(a.nome ?? "") })} onClick={async () => {
            const blob = await leggiAllegatoLocale(storageKey, a.id).catch((): null => null);
            if (!blob) { toast.error(tr("«{nome}» non è disponibile in questo browser: ricaricalo nel passo Progetto.", { nome: String(a.nome ?? "") })); return; }
            setAiAperta({ file: new File([blob], a.nome, { type: a.mime }) });
          }}><Sparkles className="h-3 w-3 text-orange-500" />{a.nome.length > 28 ? `${a.nome.slice(0, 26)}…` : a.nome}</Button>)}
        <span className="text-muted-foreground">{tr("· Silvio la legge e propone le voci")}</span>
      </div>}
      <ComputoCapitoli listinoNellaBarra indiceLaterale={!anteprimaVisibile} voci={bozza.voci} capitoliVuoti={bozza.capitoli ?? []} aperta={v?.id}
        vociAggiornateDaSilvio={vociAggiornateDaSilvio}
        onAttiva={puntaVocePdf}
        onStima={puoUsareAnalisi && mostraDatiInterni && !conflitto ? voce => apriAnalisi({ voce, stima: true }) : undefined}
        onSilvio={ai && bozza.voci.length < MAX_VOCI_SILVIO ? capitolo => setAiAperta({ capitolo }) : undefined}
        onApri={id => (id ? apriVoce(id) : setScelta(""))} onAdd={aggiungi}
        onModifica={modificaVoceId} onBlocco={inBlocco} vediCosti={vediMargini} ivaPreventivo={bozza.ivaModalita === "applicata" ? bozza.ivaAliquota : undefined}
        onScarta={id => { cambia({ ...bozza, voci: bozza.voci.filter(r => r.id !== id) }); }}
        onCapitoli={capitoli => cambia({ ...bozza, capitoli })}
        onRename={(prima, dopo) => cambia({ ...bozza, capitoli: (bozza.capitoli ?? []).map(n => n === prima ? dopo : n), voci: bozza.voci.map(r => (r.capitolo.trim() || "Opere edili") === prima ? { ...r, capitolo: dopo } : r) })}
        onEliminaCapitolo={nome => { cambia({ ...bozza, capitoli: (bozza.capitoli ?? []).filter(n => n !== nome), voci: bozza.voci.filter(r => (r.capitolo.trim() || "Opere edili") !== nome) }); setScelta(""); }}
        onListino={consentiListini ? capitolo => setPicker({ capitolo }) : undefined}
        renderDettaglio={() => dettaglioVoce} />
      </div>}
      {step === 3 && <>
      <ComputoEconomia onCompletaPrezzi={() => cambiaFase(2)} onApriAnalisi={puoUsareAnalisi ? () => apriAnalisi({}) : undefined} ambitoAnalisi={puoUsareAnalisi && companyId && analisiCosti ? { companyId, draftId: analisiCosti.draftId } : undefined} bozza={bozza} totale={totale} onChange={cambiaParte} vediMargini={mostraDatiInterni} onMostraMargini={vediMargini ? setDettagliEconomici : undefined} onCronoprogramma={() => cambiaFase(4)}
        onCostiDalListino={firmaOnline?.companyId ? costiDalListino : undefined} conModelliAzienda={!!firmaOnline?.companyId} /></>}
      {step === 4 && <ComputoDocumento bozza={bozza} onChange={cambiaParte} onSostituisci={cambia} spesaCliente={spesaCliente} ivaInclusa={fiscaleDocumento.totale != null}
        controlli={(!bozza.titolo.trim() || !bozza.voci.length || !!invalide || !!erroreIva || !!sconto.errore || !!pianoErrore || !!daQuantificare ||
          !!affidabilita?.daControllare.length || !!affidabilita?.sovrapposizioni.length) && <div role="region" aria-label={tr("Controlli prima del PDF")} className="space-y-2 rounded-lg border border-orange-200 bg-orange-50/60 dark:border-orange-500/40 dark:bg-orange-500/10 p-3 text-sm">
          <h3 className="font-medium">{bloccaDocumento ? "Da completare prima del download" : pianoErrore ? "Da sistemare prima di mandarlo" : "Da sapere su questo preventivo"}</h3>
          {!bozza.titolo.trim() && <Button variant="link" className="h-auto p-0" onClick={() => cambiaFase(0)}>{tr("Inserisci il titolo del preventivo")}</Button>}
          {!bozza.voci.length && <Button variant="link" className="h-auto p-0" onClick={() => cambiaFase(2)}>{tr("Inserisci almeno una lavorazione")}</Button>}
          {(!!erroreIva || !!sconto.errore) && <Button variant="link" className="h-auto p-0" onClick={() => cambiaFase(3)}>{tr("Sistema IVA e sconto nel passo Economia")}</Button>}
          {!!sconto.errore && <p className="text-xs text-allerta-800">{tr("{errore} Il calcolo usa i capitoli inclusi nel documento.", { errore: String(sconto.errore ?? "") })}</p>}
          {/* Un piano incompleto non ferma più il PDF (11/11/2026): il documento esce senza il piano, e lo dice. */}
          {!!pianoErrore && <div className="space-y-0.5">
            <Button variant="link" className="h-auto max-w-full whitespace-normal p-0 text-left" onClick={() => cambiaFase(3)}>{tr("Sistema le rate nel passo Economia")}</Button>
            <p className="text-xs text-muted-foreground">{tr("{pianoErrore} Il PDF si scarica lo stesso, ma senza il piano dei pagamenti; per la firma e per la commessa il piano deve quadrare.", { pianoErrore: String(pianoErrore ?? "") })}</p>
          </div>}
          {bozza.voci.flatMap((r, i) => risultati[i].errori.length ? [<div key={r.id} className="space-y-0.5">
            <Button variant="link" className="h-auto max-w-full whitespace-normal p-0 text-left" onClick={() => { setScelta(r.id); cambiaFase(2); }}>{tr("Completa lavorazione {i}", { i: i + 1 })}</Button>
            <p className="text-xs text-muted-foreground">{risultati[i].errori.join(" ")}</p>
          </div>] : []).slice(0, 10)}
          {invalide > 10 && <p className="text-muted-foreground">{tr("Altre {invalide} lavorazioni da completare nel computo.", { invalide: invalide - 10 })}</p>}
          {/* Le voci che si misurano dopo non fermano niente: il documento le porta e lo dice (11/11/2026). */}
          {!!daQuantificare && <p className="text-xs text-muted-foreground">{daQuantificare === 1 ? "1 lavorazione è segnata «da quantificare»" : `${daQuantificare} lavorazioni sono segnate «da quantificare»`}{tr(": escono nel documento senza importo, si contabilizzano a misura e non bloccano il download.")}</p>}
          {affidabilita?.daControllare.slice(0, 5).map(({ voce, motivo }) => <div key={`${voce.id}:${motivo}`} className="text-xs">
            <span>{motivo} · </span><Button type="button" variant="link" className="h-auto max-w-full whitespace-normal p-0 text-left"
              onClick={() => { apriVoce(voce.id); cambiaFase(2); }}>{voce.descrizione.split("\n")[0]}</Button>
          </div>)}
          {affidabilita?.sovrapposizioni.slice(0, 5).map(({ voce, altra, motivo }, i) => <div key={`${voce.id}:${altra.id}:${i}`} className="text-xs">
            <span>{motivo} · </span><Button type="button" variant="link" className="h-auto max-w-full whitespace-normal p-0 text-left"
              onClick={() => { apriVoce(voce.id); cambiaFase(2); }}>{voce.descrizione.split("\n")[0]}</Button>
          </div>)}
        </div>} onVaiA={cambiaFase} companyId={ai?.companyId ?? firmaOnline?.companyId} disabilitato={conflitto || erroreLettura || esportando || caricando}
        condizioniDelModello={modello?.condizioniContrattuali} premessaDelModello={modello?.premessa} campiPersonali={modello?.campiPersonalizzati}
        leggiCampiContratto={chiavi => valoriCampiComputo(intestazione, vociDaBozza(bozzaPdf, senzaPrezzi), chiavi)}
        sezioniDelModello={modello && { ...modello.sezioni, firme: modello.sezioni.firme && modello.mostraFirma }}
        puoRiscrivereCondizioni={puoRiscrivereCondizioni}
        invioFirma={firmaOnline && <InviaFirmaCard nomeModello={modello?.sopratitolo || "Computo metrico"} companyId={firmaOnline.companyId} moduleKey="computo" progettoId={firmaOnline.draftId}
          titolo={bozza.titolo.trim() || tr("Preventivo con computo")} clientName={bozza.committente.trim() || "Cliente"} clientEmail={bozza.clienteEmail || null} clientPhone={bozza.clienteTelefono || null}
          cointestatario={nomeCointestatario(bozza) ? { nome: nomeCointestatario(bozza)!, email: bozza.cointestatario_email || null, telefono: bozza.cointestatario_telefono || null } : null}
          subtotal={fiscaleDocumento.imponibile ?? 0} vatAmount={fiscaleDocumento.iva ?? 0} total={fiscaleDocumento.totale ?? fiscaleDocumento.imponibile ?? 0}
          numeroDocumento={bozza.numero}
          validityDays={modello?.giorniValidita} pdfDisponibile={!!bozza.voci.length}
          disabled={!bozza.voci.length || importiParziali || !!erroreIva || !!sconto.errore || !!pianoErrore || !bozza.titolo.trim()}
          disabledReason={tr("Completa il preventivo (voci, IVA, sconto e rate) prima di mandarlo in firma.")}
          generaPdfBlob={generaPdfDefinitivo}
          preparaPreventivo={async (input) => ({ id: await preparaPreventivoComputo(input) })} />} />}
    </fieldset>
    </CorpoPreventivatore>
    <nav aria-label={tr("Navigazione fasi")} data-piede-telefono="scorre" className={`flex items-center justify-between gap-2 border-t pt-2 max-lg:sticky max-lg:z-30 max-lg:rounded-lg max-lg:border max-lg:bg-white dark:max-lg:bg-card max-lg:p-2 max-lg:shadow-md ${STICKY_BASSO}`}>
      <Button variant="outline" disabled={step === 0 || caricando || esportando} onClick={() => cambiaFase(step - 1)} className="min-h-11"><ArrowLeft className="mr-1 h-4 w-4" />{tr("Indietro")}</Button>
      {/* Senza voci la cosa da fare è aggiungerne una: «Avanti» c'è, ma non è il bottone pieno. */}
      {step === 2 && !bozza.voci.length ? <Button variant="outline" disabled={caricando || esportando} onClick={() => cambiaFase(3)} className="min-h-11">{tr("Avanti")}</Button> : step < 4 && <QuotePrimaryButton disabled={caricando || esportando} onClick={() => cambiaFase(step === 0 ? 2 : step + 1)} className="min-h-11">{step === 0 ? tr("Vai al computo") : tr("Avanti")}</QuotePrimaryButton>}
      {step === 4 && <QuotePrimaryButton className="min-h-11" disabled={caricando || esportando || !bozza.voci.length || !!invalide || !!erroreIva || !!sconto.errore || !bozza.titolo.trim()} onClick={() => esporta()}>
        {esportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}{tr("Scarica PDF")}
      </QuotePrimaryButton>}
    </nav>
    {firmaOnline && scaricato > 0 && <ChiediSeInviatoComputo companyId={firmaOnline.companyId} id={firmaOnline.draftId} cliente={bozza.committente}
      titolo={bozza.titolo} scaricato={scaricato} />}
    {analisiAperta && puoUsareAnalisi && <Suspense fallback={<p role="status">{tr("Apro l’analisi…")}</p>}>
      <AnalisiCostiComputoDialog open onOpenChange={open => { if (!open) apriAnalisi(null); }} voceIniziale={analisiAperta.voce} stimaIniziale={analisiAperta.stima}
        companyId={companyId} draftId={analisiCosti.draftId} modifica={analisiCosti.modifica && !conflitto}
        title={bozza.titolo} numero={bozza.numero} revisione={bozza.revisione ? `Rev. ${bozza.revisione}` : "Bozza"} azienda={azienda}
        contestoStima={{
          companyId,
          indirizzo: bozza.indirizzo || [bozza.cantiere_indirizzo, bozza.cantiere_cap, bozza.cantiere_citta, bozza.cantiere_provincia].filter(Boolean).join(", "),
        }}
        {...economiaAnalisiComputo(bozza)}
        onNuovaVoce={analisiCosti.modifica && !conflitto ? (descrizione, quantita, unita) => {
          const r = { ...voceVuota(), descrizione, quantita: String(quantita), unita, corpo: unita === "a corpo", prezzo: "0",
            capitolo: v?.capitolo || "Opere edili" };
          cambiaParte({ voci: [...bozza.voci, r] });
          return r.id;
        } : undefined}
        onProiettaPrezzo={(id, prezzo) => {
          const riga = bozza.voci.find(r => r.id === id);
          if (!riga || riga.unita.trim() === "%" || !(Number(calcolaVoce(riga).quantita) > 0)) return null;
          const esito = economiaAnalisiComputo(bozza, bozza.voci.map(r => r.id === id ? { ...r, prezzo: String(prezzo) } : r));
          return esito.errore ? null : esito;
        }}
        onPrezzo={analisiCosti.modifica && !conflitto ? (id, prezzo) => cambiaParte({
          voci: bozza.voci.map(r => r.id === id ? { ...r, prezzo: String(prezzo) } : r),
        }) : undefined}
        onScegliAlternativa={analisiCosti.modifica && !conflitto ? (id, opzioni) => cambiaParte({
          voci: bozza.voci.map(r => opzioni.includes(r.id) ? { ...r, opzionale: r.id !== id } : r),
        }) : undefined}
        onScaricaCliente={async () => {
          if (bloccaDocumento) throw new Error("Completa lavorazioni, IVA e sconti prima di scaricare l’offerta.");
          const uscito = await downloadQuotePdf(await generaPdfDefinitivo(), "offerta-" + (bozza.numero || "bozza").replace(/[^a-zA-Z0-9-]/g, "-") + ".pdf");
          if (uscito) setScaricato((n) => n + 1);
        }} />
    </Suspense>}
    {revisioniAperte && <ComputoRevisioni bozza={bozza} open onOpenChange={setRevisioniAperte} onChange={cambiaParte} />}
    {aiAperta && ai && <Suspense fallback={<p role="status">{tr("Apro Silvio AI…")}</p>}>
      <ComputoSilvioAi key={aiAperta.sessione ?? 0} open bozza={bozza} fileIniziale={aiAperta.file} capitoloIniziale={aiAperta.capitolo} companyId={ai.companyId} draftId={ai.draftId}
          priceSourceId={sceltaPrezzi.mode==='regional' ? sceltaPrezzi.source || undefined : QUOTE_LISTINO_SOURCES.ristrutturazione.id}
          onPriceSourceChange={(id,region)=>setSceltaPrezzi(id===QUOTE_LISTINO_SOURCES.ristrutturazione.id?{mode:'company',region:'',source:''}:{mode:'regional',region:region??'',source:id})}
          initialInput={aiAperta.initialInput}
          renderPdf={renderLive} chiavePdf={liveKey}
          apriProgetto={aiAperta.progetto}
          continuazione={aiAperta.continuazione} chiediChiusura={aiAperta.chiediChiusura}
          onAggiornaChatPreventivo={aiAperta.bozzaDaProgetto === bozza && !conflitto && !erroreLettura && bozza.voci.length <= MAX_VOCI_SILVIO
            ? (continuazione, chiusura) => setAiAperta(sessione => sessione && {
              sessione: (sessione.sessione ?? 0) + 1, capitolo: sessione.capitolo, continuazione, chiediChiusura: chiusura,
            }) : undefined}
          progettoOperativo={vistaProgetto(true, true)}
          progettoInModifica={piantaInModifica}
          mostraAnalisiCosti={puoUsareAnalisi && !conflitto && !erroreLettura && ai.companyId === companyId && ai.draftId === analisiCosti.draftId}
          modificaAnalisiCosti={analisiCosti?.modifica === true}
          onOpenChange={open => { if (!open) setAiAperta(null); }}
          onApply={(voci, titolo) => {
            const attuale = corrente.current;
            if (conflitto || erroreLettura || attuale.voci !== bozza.voci || localStorage.getItem(storageKey) !== precedente.current) {
              throw new Error("Riapri il computo aggiornato prima di applicare le modifiche di Silvio.");
            }
            // Il titolo di Silvio vale solo se quello del preventivo è ancora quello di partenza: uno scritto a mano non si tocca.
            const titoloNuovo = titolo && (!attuale.titolo.trim() || attuale.titolo === bozzaVuota().titolo) ? { titolo } : {};
            const prima = new Map(attuale.voci.map(voce => [voce.id, voce]));
            const aggiornate = new Set(voci.filter(voce => prima.get(voce.id) !== voce).map(voce => voce.id));
            setAiAperta(null);
            cambia({ ...attuale, ...titoloNuovo, voci });
            setScelta("");
            setVociAggiornateDaSilvio(aggiornate.size ? aggiornate : undefined);
            if (aggiornate.size && step !== 2) cambiaFase(2, false);
            toast.success(tr("Modifiche di Silvio applicate al computo"), { description: tr("Con «Annulla» si torna indietro.") });
          }} />
    </Suspense>}
    {verificaAperta && idAzienda && <Suspense fallback={<p role="status">{tr("Apro la verifica…")}</p>}>
      <VerificaPrezziFonti open onOpenChange={setVerificaAperta} companyId={idAzienda} voci={bozza.voci} vediCosti={vediMargini}
        bozza={bozza} ambitoAnalisi={puoUsareAnalisi && companyId && analisiCosti ? { draftId: analisiCosti.draftId } : undefined}
        onApplica={({ voci, applicate, risposteScritte, cambiateNelFrattempo }) => {
          if (applicate || risposteScritte) cambiaParte({ voci });
          const fatte = applicate + risposteScritte;
          if (cambiateNelFrattempo) toast.warning(tr(cambiateNelFrattempo === 1 ? "{n} voce è cambiata durante la verifica: non le ho toccate. Ricontrolla." : "{n} voci sono cambiate durante la verifica: non le ho toccate. Ricontrolla.", { n: cambiateNelFrattempo }));
          if (fatte) toast.success(tr(fatte === 1 ? "{n} modifica applicata. Con «Annulla» torni indietro." : "{n} modifiche applicate. Con «Annulla» torni indietro.", { n: fatte }));
        }} />
    </Suspense>}
    {modelliAperti && companyId && puoUsareAnalisi && analisiCosti?.modifica && !conflitto && !erroreLettura && <Suspense fallback={<p role="status">{tr("Apertura listini…")}</p>}>
      <ModelliComputo key={companyId} company={companyId} bozza={bozza} lordo={lordoDocumento} sicurezza={sicurezzaDocumento} chiudi={()=>setModelliAperti(false)}
        inserisci={nuove=>{cambia({...bozza,voci:[...bozza.voci,...nuove]});setScelta("");}}/>
    </Suspense>}
    {importAperto && <Suspense fallback={<p role="status">{tr("Apro l'import…")}</p>}>
      <ImportaVociDialog open onOpenChange={open => { if (!open) setImportAperto(false); }} onAggiungi={daImport} vociPresenti={bozza.voci.length} consentiAi={!!ai}
        daComputi={consentiRiuso && firmaOnline?.userId ? { companyId: firmaOnline.companyId, draftId: firmaOnline.draftId, userId: firmaOnline.userId } : undefined} />
    </Suspense>}
    {picker && consentiListini && <Suspense fallback={<p role="status">{tr("Apertura listini…")}</p>}><AddVocePicker open onOpenChange={open => { if (!open) setPicker(null); }} onPick={daListino} targetCapitolo={picker.capitolo} vociPresenti={bozza.voci.map(v => v.descrizione)} capitoliComputo={bozza.voci.map(v => v.capitolo)} /></Suspense>}
    <Dialog open={!!anteprima} onOpenChange={open => { if (!open) setAnteprima(null); }}>
      <DialogContent className="flex h-[90dvh] max-w-5xl flex-col max-sm:p-3">
        <DialogHeader><DialogTitle>{anteprimaParziale ? tr("Anteprima bozza parziale") : tr("Anteprima preventivo")}</DialogTitle><DialogDescription>{anteprimaParziale ? tr("Contiene lavorazioni da completare. Il documento definitivo resta bloccato fino alla correzione.") : tr("PDF della bozza, non ancora inviata.")}</DialogDescription></DialogHeader>
        {anteprima && <div className="min-h-0 flex-1"><PdfBlobLivePreviewPanel renderBlobUrl={renderAnteprima} depsKey="computo" debounceMs={0} downloadFileName={anteprimaParziale ? "bozza-parziale-computo.pdf" : "preventivo-computo.pdf"} showDownloadOnMobile /></div>}
      </DialogContent>
    </Dialog>
  </section>;
}
