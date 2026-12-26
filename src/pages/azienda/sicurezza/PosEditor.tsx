import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import type { ContestoLetturaPsc } from "@/components/sicurezza/pos/LetturaOcrPsc";
import { PerimetroAiPos, RevisioneProposteAiPos, type PerimetroPropostePos, type RisultatoPropostePos } from "@/components/sicurezza/pos/ProposteAiPos";
import { UniformSelect } from "@/components/ui/uniform-select";
import { ContestoSchedaCommessa, useModificheSchedaCommessa } from "@/components/sicurezza/ContestoSchedaCommessa";
import { invalidaRiesameTecnico } from "../../../../supabase/functions/_shared/posTecnica";
import { ConfrontoFontiPos } from "@/components/sicurezza/pos/ConfrontoFontiPos";
import { useAutosavePos } from "@/components/sicurezza/pos/useAutosavePos";
import { useUscitaPos } from "@/components/sicurezza/pos/useUscitaPos";
import { PreparaBozzaPos } from "@/components/sicurezza/pos/PreparaBozzaPos";
import { LetturaDocumentiPos } from "@/components/sicurezza/pos/LetturaDocumentiPos";
import { aggiungiRigheOrganizzazione, applicaEmergenzeDalPsc } from "@/lib/sicurezza/inserimentiBozzaPos";
import { inserisciTestiLavorazione, stessaLavorazionePos } from "@/lib/sicurezza/testiLavorazionePos";
import { useAnteprimaPos } from "@/hooks/useAnteprimaPos";
import { AnnullaPdf, AnnunciaFasePdf } from "@/components/sicurezza/pos/PosPdfStato";
import { etichettaFasePdf } from "@/lib/sicurezza/posPdfErrori";
import { errorePscAvvio, statoPosCommessa } from "@/lib/sicurezza/posIter";
import { useAvvioSicurezza } from "@/hooks/useAvvioSicurezza";
import { AvvioSicurezzaPos } from "@/components/sicurezza/AvvioSicurezzaPos";
import { stessaFontePsc, stessoRiferimentoPsc } from "../../../../supabase/functions/_shared/posPsc";
import { EmissioniPos } from "@/components/sicurezza/pos/EmissioniPos";
import { RiusoPosDialog } from "@/components/sicurezza/pos/RiusoPosDialog";
import { StoricoContenutiPos } from "@/components/sicurezza/pos/StoricoContenutiPos";
/**
 * Editor del POS sul modello ufficiale (DI 9/9/2014, Allegato I).
 *
 * Il contenuto della bozza si salva dopo una pausa di compilazione; Salva e
 * Ctrl/Cmd+S registrano anche le modifiche a firme e consegna, mai automatiche.
 * L'approvazione la fa il server dopo il controllo dei contenuti minimi
 * dell'Allegato XV; un POS approvato si legge soltanto: per cambiarlo si apre
 * una nuova revisione. Firme, consultazione dell'RLS e verifiche di impresa
 * affidataria e CSE (art. 101 c. 3) si segnano anche dopo l'approvazione.
 */
import { lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Copy, Eye, FileDown, Loader2, MoreHorizontal, RefreshCw, RotateCcw, Save, ShieldCheck, ChevronDown, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useSicurezzaCantiereAuthorization } from "@/hooks/useSicurezzaCantiereAuthorization";
import { useFeaturePreviewContextOptional } from "@/components/feature-preview/useFeaturePreview";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePscCommessa } from "@/hooks/usePscCommessa";
import {
  ErrorePos, chiaveDatiAppPos, datiAppPos, lavorazioniAiPos, useApprovaPos, useNuovaRevisione, usePos, useSalvaPos,
  type IterPos, type PosRiga,
} from "@/hooks/usePos";
import type { ContestoPos } from "../../../../supabase/functions/_shared/posModello";
import {
  vociMancanti,
  type Lavorazione, type PosContenuto, type SezionePos, type VoceMancante,
} from "../../../../supabase/functions/_shared/posModello";
import { AperturaSezioniContext, Campo } from "@/components/sicurezza/pos/campi";
import { CosaManca } from "@/components/sicurezza/pos/CosaManca";
import { ordinaPassiPos } from "@/lib/sicurezza/posVociDaCompletare";
import { InvioPos, useIncaricoCse, type DestinatarioPos } from "@/components/sicurezza/pos/InvioPos";
import { CopiaFirmataSezione } from "@/components/sicurezza/pos/CopiaFirmataPos";
import { useEmissioniPos } from "@/hooks/useEmissioniPos";
import { BarraSezioniPos, NavSezioniPos, type VoceMenuSezione } from "@/components/sicurezza/pos/MenuSezioniPos";
import { useSezioniApertePos, useStickyNelDocumento } from "@/components/sicurezza/pos/useSezioniPos";
import {
  SezioneAllegati, SezioneEmergenze, SezioneFigure, SezioneFormazione, SezioneImpresa, SezioneLavorazioni,
  SezioneLavoratori, SezioneOpera, SezionePsc, SezioneRumore, type Modifica,
} from "@/components/sicurezza/pos/PosSezioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { VariazioniFontiPos } from "@/components/sicurezza/pos/VariazioniFontiPos";

const AnteprimaBozzaPos = lazy(() => import("@/components/sicurezza/pos/AnteprimaBozzaPos")
  .then(m => ({ default: m.AnteprimaBozzaPos })));

const SEZIONI: Array<{ id: SezionePos | "iter"; titolo: string }> = [
  { id: "opera", titolo: "Opera e cantiere" },
  { id: "impresa", titolo: "Impresa" },
  { id: "figure", titolo: "Figure" },
  { id: "emergenze", titolo: "Emergenze" },
  { id: "lavoratori", titolo: "Lavoratori" },
  { id: "formazione", titolo: "Formazione" },
  { id: "rumore", titolo: "Rumore" },
  { id: "lavorazioni", titolo: "Lavorazioni" },
  { id: "psc", titolo: "Procedure PSC" },
  { id: "allegati", titolo: "Allegati" },
  { id: "iter", titolo: "Firme e consegna" },
];

/** Le sezioni dell'editor che si aprono e si chiudono (la «Firme e consegna» è sempre aperta). */
const IDS_SEZIONI_APRIBILI = SEZIONI.map((x) => x.id);

const vaiA = (id: string) => document.getElementById(`pos-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
const chiaveVoce = (v: VoceMancante) => JSON.stringify([v.sezione, v.lavorazione_id, v.riferimento, v.testo]);

function dataIt(iso: string | null | undefined) {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function piu15(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + 15);
  return d.toISOString().slice(0, 10);
}

/** Una bozza modificabile parte sempre dai controlli aggiornati; con la CSE nominata anche dal riferimento PSC. */
const conControlliAggiornati = (base: PosContenuto): PosContenuto =>
  ({ ...base, versione_controlli: 2, versione_prodotti: 1, ...(base.procedure_psc.psc_presente ? { versione_psc: 1 as const } : {}), versione_risposta_psc: 1 });

export default function PosEditor() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const companyId = useEffectiveCompanyId();
  const perms = usePermissions();
  const featurePreview = useFeaturePreviewContextOptional();
  const { data: pos, isLoading, error, refetch } = usePos(id);
  // The plan preview blocks automated and keyboard writes too, not only clicks.
  const azioniSicurezza = useSicurezzaCantiereAuthorization();
  // POS: azione «gestire POS/PSC» (20300131022900).
  const puoScrivere = (perms.canViewSicurezzaCantiere || perms.isAdmin) && !perms.solaLettura && azioniSicurezza.psc && !featurePreview?.isPreview;
  const [compilazioneManuale, setCompilazioneManuale] = useState<string | null>(null);
  const identita = `${companyId}:${id}`;

  // I dati dell'app: il contesto (mezzi e subappaltatori della commessa) per le
  // lavorazioni, e il POS già compilato per chi lo apre la prima volta.
  const fonti = useQuery<NonNullable<EditorProps["datiApp"]>>({
    queryKey: chiaveDatiAppPos(companyId, id),
    enabled: !!id && !!companyId && !!pos && puoScrivere && pos.status !== "approvato",
    queryFn: () => datiAppPos(companyId!, id!),
    staleTime: pos?.daCompilare ? 0 : 5 * 60 * 1000,
    retry: false,
  });
  const datiApp = fonti.data;

  if (isLoading) {
    return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  // Con un POS già letto un errore di ricarica in background (rete che cade e torna) non butta via la bozza: si resta nell'editor.
  if (!pos) {
    return (
      <div className="mx-auto max-w-lg space-y-3 py-16 text-center">
        <p className="text-sm">{error ? t("Non riesco a caricare il POS.") : t("POS non trovato.")}</p>
        <div className="flex justify-center gap-2">
          {error && <Button variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button>}
          <Button asChild variant="outline"><Link to="/azienda/sicurezza-cantiere">{t("Torna a Sicurezza cantiere")}</Link></Button>
        </div>
      </div>
    );
  }
  // Un POS del vecchio generatore o creato vuoto dall'assistente si compila
  // subito dai dati dell'app: si aspetta che arrivino.
  if (pos.daCompilare && puoScrivere && pos.status !== "approvato" && !datiApp?.contenuto && compilazioneManuale !== identita) {
    if (fonti.isLoading || fonti.isFetching) {
      return <div role="status" className="flex flex-col items-center gap-2 py-20 text-sm text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />{t("Recupero i dati della commessa…")}
      </div>;
    }
    if (fonti.isError) {
      return <div className="mx-auto max-w-lg space-y-3 py-16 text-center">
        <p role="alert" className="text-sm">{t("I dati della commessa non sono disponibili per la precompilazione.")}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => void fonti.refetch()}>{t("Riprova a recuperare i dati")}</Button>
          <Button variant="outline" onClick={() => setCompilazioneManuale(identita)}>{t("Compila a mano")}</Button>
        </div>
      </div>;
    }
  }

  // Si rimonta quando cambiano stato o revisione (approvato, nuova revisione),
  // NON a ogni salvataggio: un rimontaggio a metà di un'operazione (salva e poi
  // chiedi le proposte all'AI, salva e poi approva) ne butterebbe via l'esito.
  const versione = `${companyId}:${pos.id}:${pos.revisione}:${pos.status}`;
  return <EditorPos key={versione} pos={pos} datiApp={datiApp ?? null} puoScrivere={puoScrivere} puoLeggereComputo={perms.canViewOrders}
    senzaPrecompilazione={compilazioneManuale === identita} fontiNonDisponibili={fonti.isError && !datiApp}
    fontiInCaricamento={fonti.isLoading && !datiApp} rileggiFonti={() => void fonti.refetch()} />;
}

interface EditorProps {
  pos: PosRiga;
  datiApp: { contenuto?: PosContenuto; contesto: ContestoPos } | null;
  puoScrivere: boolean;
  puoLeggereComputo: boolean;
  senzaPrecompilazione: boolean;
  fontiNonDisponibili: boolean;
  fontiInCaricamento: boolean;
  rileggiFonti: () => void;
}

function EditorPos({ pos, datiApp, puoScrivere, puoLeggereComputo, senzaPrecompilazione, fontiNonDisponibili, fontiInCaricamento, rileggiFonti }: EditorProps) {
  const tr = useT();
  const telefono = useIsMobile();
  const schedaCommessa = useContext(ContestoSchedaCommessa);
  const location = useLocation();
  const companyId = useEffectiveCompanyId();
  const salva = useSalvaPos(pos.id);
  const approva = useApprovaPos();
  const nuovaRevisione = useNuovaRevisione(pos);

  const approvato = pos.status === "approvato";
  const ro = !puoScrivere || approvato || approva.isPending;
  const precompilato = pos.daCompilare && !ro && !senzaPrecompilazione ? datiApp?.contenuto : undefined;
  const aggiornaControlli = !ro && (pos.contenuto.versione_controlli !== 2 || pos.contenuto.versione_prodotti !== 1 || (pos.contenuto.procedure_psc.psc_presente && (pos.contenuto.versione_psc !== 1 || pos.contenuto.versione_risposta_psc !== 1)));

  // This identifies the content the editor actually loaded, not a later cache
  // refresh. Only a successful local save or an explicit discard advances it.
  const versioneLetta=useRef(pos.updated_at);
  // Gli input avanzano questi contatori prima del render: una risposta arrivata
  // nello stesso turno non può considerare salvate modifiche ancora da committare.
  const versioneContenuto = useRef(0);
  const versioneIter = useRef(0);
  const editorAttivo = useRef(true);
  useEffect(() => { editorAttivo.current = true; return () => { editorAttivo.current = false; }; }, []);
  const [riusoAperto,setRiusoAperto]=useState(false);
  // Il contenuto da cui parte questa sessione: «Annulla» ci torna (non al POS vuoto da cui si è appena compilato).
  const contenutoDiPartenza = () => ro ? pos.contenuto : conControlliAggiornati(precompilato ?? pos.contenuto);
  const [bozza, setBozza] = useState<PosContenuto>(contenutoDiPartenza);
  const avvioQuery = useAvvioSicurezza(pos.company_id, pos.order_id);
  const pscCorrente = avvioQuery.data?.psc;
  const documentiPsc = usePscCommessa(pos.company_id, pscCorrente ? pos.order_id : "");
  const pscDisponibile = !pscCorrente || !!documentiPsc.data?.some((f) => stessaFontePsc(pscCorrente, f));
  const avvio = avvioQuery.data && !pscDisponibile ? { ...avvioQuery.data, psc: null } : avvioQuery.data;
  const erroreAvvio = avvioQuery.isError ? tr("Riprova a caricare la decisione del PSC in Avvio sicurezza.")
    : errorePscAvvio(bozza.procedure_psc, avvio);
  const [iter, setIter] = useState<IterPos>(() => pos.iter);
  const [sporco, setSporco] = useState(!!precompilato || aggiornaControlli);
  const [iterSporco, setIterSporco] = useState(false);
  const contenutoAttuale = useRef(bozza);
  const iterAttuale = useRef(iter);
  useLayoutEffect(() => { contenutoAttuale.current = bozza; iterAttuale.current = iter; }, [bozza, iter]);
  const uscita = useUscitaPos(puoScrivere && (sporco || iterSporco), !schedaCommessa);
  useModificheSchedaCommessa(sporco || iterSporco, salva.isPending || approva.isPending || nuovaRevisione.isPending);
  const [avvisi, setAvvisi] = useState<string[]>(() =>
    [...(precompilato && datiApp ? datiApp.contesto.avvisi : ((location.state as { avvisi?: string[] } | null)?.avvisi ?? [])),
      ...(aggiornaControlli ? [tr("Controlli aggiornati proposti per questa bozza: verifica formazione, prodotti e il riferimento PSC della commessa; salva prima dell’approvazione. Lo storico approvato resta invariato.")] : [])]);
  const anteprima=useAnteprimaPos();
  const [erroreApprovazione,setErroreApprovazione]=useState<string|null>(null);
  const [mancantiServer, setMancantiServer] = useState<VoceMancante[] | null>(null);
  const [preparazioneAperta, setPreparazioneAperta] = useState(false);
  const [guidaAttiva, setGuidaAttiva] = useState(false);
  const [ultimaVoce, setUltimaVoce] = useState<string | null>(null);
  const [navigazioneGuida, setNavigazioneGuida] = useState<{ voce: VoceMancante } | null>(null);
  const destinazioneElenco = useRef<VoceMancante | string | null>(null);
  const [revisioneAperta, setRevisioneAperta] = useState(false);
  const [descrRevisione, setDescrRevisione] = useState("");
  const [aggiornaAperto, setAggiornaAperto] = useState(false);
  const [proposte, setProposte] = useState<(RisultatoPropostePos & { destinazioneId?: string }) | null>(null);
  const [perimetroAi, setPerimetroAi] = useState<(Pick<PerimetroPropostePos, "ambito" | "fasi"> & { destinazioneId?: string }) | null>(null);
  const [erroreProposte, setErroreProposte] = useState<string | null>(null);
  const [proponendo, setProponendo] = useState(false);

  const modifica: Modifica = useCallback((fn) => {
    if (ro) return;
    versioneContenuto.current++;
    setBozza((prev) => {
      const copia = structuredClone(prev);
      fn(copia);
      invalidaRiesameTecnico(prev,copia);
      return copia;
    });
    setSporco(true);
  }, [ro, setSporco]);

  const mancanti = useMemo(() => vociMancanti(bozza), [bozza]);
  const perSezione = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of mancanti) m.set(v.sezione, (m.get(v.sezione) ?? 0) + 1);
    return m;
  }, [mancanti]);
  // Start with a manageable first section. Opening a field never changes the document.
  const primaSezione = ordinaPassiPos(mancanti)[0]?.sezione ?? "opera";
  const sezioniApertura = useSezioniApertePos(IDS_SEZIONI_APRIBILI, (id) => ro || id === primaSezione);
  const radiceEditor = useRef<HTMLDivElement>(null);
  const pulsanteAnteprima = useRef<HTMLButtonElement>(null);
  const pulsanteAltreAzioni = useRef<HTMLButtonElement>(null);
  const [anteprimaAperta, setAnteprimaAperta] = useState(false);
  const [puoAffiancare, setPuoAffiancare] = useState(false);
  const anteprimaAffiancata = anteprimaAperta && puoAffiancare;
  useStickyNelDocumento(radiceEditor);
  useEffect(() => {
    const radice = radiceEditor.current;
    if (!radice || typeof ResizeObserver === "undefined") return;
    const misura = () => {
      setPuoAffiancare(radice.clientWidth >= 880);
      const toolbar = radice.querySelector<HTMLElement>("[data-pos-toolbar]");
      radice.style.setProperty("--pos-toolbar-offset", `${guidaAttiva && toolbar ? toolbar.getBoundingClientRect().height + 12 : 80}px`);
      radice.style.setProperty("--pos-toolbar-guide-offset", `${guidaAttiva && toolbar ? toolbar.getBoundingClientRect().height : 0}px`);
    };
    misura();
    const observer = new ResizeObserver(misura);
    observer.observe(radice);
    return () => observer.disconnect();
  }, [guidaAttiva]);
  const vaiASezione = useCallback((id: string) => {
    sezioniApertura.apri(id);
    requestAnimationFrame(() => requestAnimationFrame(() => vaiA(id)));
  }, [sezioniApertura]);
  const vocePsc: VoceMancante | null = erroreAvvio && !avvioQuery.isLoading
    ? { sezione: "psc", campo: "pos-impostazioni-psc", testo: erroreAvvio, riferimento: "Avvio sicurezza" }
    : null;
  const vociGuida = ordinaPassiPos(vocePsc ? [vocePsc, ...mancanti] : mancanti);
  const indiceGuida = vociGuida.findIndex(v => chiaveVoce(v) === ultimaVoce);
  const prossimaVoce = vociGuida[(indiceGuida + 1) % Math.max(1, vociGuida.length)];

  function vaiAVoce(voce: VoceMancante) {
    setUltimaVoce(chiaveVoce(voce));
    if (voce.campo !== "pos-impostazioni-psc") sezioniApertura.apriSolo(voce.sezione);
    setNavigazioneGuida({ voce });
  }

  useLayoutEffect(() => {
    const radice = radiceEditor.current;
    if (!radice || !navigazioneGuida) return;
    const { voce } = navigazioneGuida;
    const sezione = document.getElementById(`pos-${voce.sezione}`);
    const scheda = voce.lavorazione_id ? [...radice.querySelectorAll<HTMLElement>("[data-pos-lavorazione]")]
      .find(el => el.dataset.posLavorazione === voce.lavorazione_id) : undefined;
    const apriScheda = scheda?.querySelector<HTMLButtonElement>("[data-pos-apri-scheda]");
    const apri = voce.campo === "pos-impostazioni-psc" ? document.getElementById(voce.campo) : apriScheda;
    const raggiungiCampo = () => {
      const campo = voce.campo ? document.getElementById(voce.campo) : null;
      // Gli indici delle schede possono cambiare. Il salto preciso vale solo all’interno della scheda giusta.
      const obiettivo = campo && (scheda ?? radice).contains(campo) && !campo.closest("[hidden]") ? campo : null;
      const titolo = sezione?.querySelector<HTMLButtonElement>("header button") ?? null;
      (obiettivo ?? scheda ?? sezione)?.scrollIntoView({ behavior: "smooth", block: obiettivo || scheda ? "center" : "start" });
      const focus = obiettivo?.matches(":disabled") ? apriScheda ?? titolo : obiettivo ?? apriScheda ?? titolo;
      focus?.focus({ preventScroll: true });
    };
    if (apri?.getAttribute("aria-expanded") === "false") {
      apri.click();
      const frame = requestAnimationFrame(raggiungiCampo);
      return () => cancelAnimationFrame(frame);
    }
    raggiungiCampo();
  }, [navigazioneGuida]);

  function avviaGuida(contenuto: PosContenuto) {
    const daVerificare = ordinaPassiPos(contenuto === bozza ? mancanti : vociMancanti(contenuto));
    setGuidaAttiva(true);
    const prima = vocePsc ?? daVerificare[0];
    if (prima) vaiAVoce(prima);
  }

  const sezioniMenu: VoceMenuSezione[] = SEZIONI.map((x) => ({ id: x.id, titolo: tr(x.titolo), mancanti: x.id === "iter" ? undefined : (perSezione.get(x.id) ?? 0) }));

  const salvaDocumento = useCallback(async (automatico: boolean) => {
    if (!editorAttivo.current || !puoScrivere || approva.isPending || nuovaRevisione.isPending ||
      (automatico && (approvato || pos.status !== "bozza"))) return false;
    const numeroContenuto = versioneContenuto.current;
    const numeroIter = versioneIter.current;
    const contenutoInviato = !approvato && sporco ? bozza : undefined;
    const iterInviato = !automatico && iterSporco ? iter : undefined;
    if (!contenutoInviato && !iterInviato) return true;
    const aggiornato = await salva.mutateAsync({ contenuto: contenutoInviato, iter: iterInviato, attesa_updated_at: versioneLetta.current });
    if (!editorAttivo.current) return false;
    versioneLetta.current = aggiornato.updated_at;
    const contenutoCorrente = !contenutoInviato || (contenutoAttuale.current === contenutoInviato && versioneContenuto.current === numeroContenuto);
    const iterCorrente = !iterInviato || (iterAttuale.current === iterInviato && versioneIter.current === numeroIter);
    if (contenutoInviato && contenutoCorrente) setSporco(false);
    if (iterInviato && iterCorrente) setIterSporco(false);
    if (!automatico) toast.success(tr(contenutoCorrente && iterCorrente ? "POS salvato" : "Versione salvata; le nuove modifiche restano da salvare"));
    return contenutoCorrente && iterCorrente;
  }, [approvato, approva.isPending, nuovaRevisione.isPending, pos.status, puoScrivere, bozza, iter, sporco, iterSporco, salva, tr, setSporco, setIterSporco]);
  const snapshotBozza = useMemo(() => JSON.stringify(bozza), [bozza]);
  const autosave = useAutosavePos({
    scope: `${companyId}:${pos.id}:${pos.revisione}:${pos.status}`, snapshot: snapshotBozza,
    modificato: sporco, automaticoAbilitato: puoScrivere && pos.status === "bozza" && !approva.isPending && !nuovaRevisione.isPending,
    manualeAbilitato: puoScrivere && !approva.isPending && !nuovaRevisione.isPending,
    occupato: salva.isPending || approva.isPending || nuovaRevisione.isPending, salva: salvaDocumento,
  });
  const salvaOra = autosave.salvaOra;

  // Ctrl/Cmd+S e avviso se si esce con modifiche non salvate.
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (sporco || iterSporco) void salvaOra();
      }
    };
    const esci = (e: BeforeUnloadEvent) => {
      if (sporco || iterSporco) e.preventDefault();
    };
    window.addEventListener("keydown", tasto);
    window.addEventListener("beforeunload", esci);
    return () => {
      window.removeEventListener("keydown", tasto);
      window.removeEventListener("beforeunload", esci);
    };
  }, [sporco, iterSporco, salvaOra]);

  const approvaOra = async () => {
    if (!puoScrivere || approvato || approva.isPending || nuovaRevisione.isPending) return;
    setErroreApprovazione(null);
    if (mancanti.length) {
      setMancantiServer(mancanti);
      return;
    }
    if (erroreAvvio) {
      setErroreApprovazione(erroreAvvio);
      return;
    }
    if (sporco || iterSporco) {
      const ok = await salvaOra();
      if (!ok) return;
    }
    try {
      await approva.mutateAsync({posId:pos.id,attesaUpdatedAt:versioneLetta.current});
      setMancantiServer(null);
    } catch (e) {
      if (e instanceof ErrorePos && e.mancanti.length) setMancantiServer(e.mancanti);
      else {const messaggio=e instanceof Error?e.message:tr("POS non approvato");setErroreApprovazione(messaggio);toast.error(messaggio);}
    }
  };

  const pscAllineato = avvio?.stato === "previsto" && !!avvio.psc && bozza.procedure_psc.psc_presente &&
    stessoRiferimentoPsc(bozza.procedure_psc.documento, avvio.psc);
  const contestoLetturaPsc: ContestoLetturaPsc | undefined = pscAllineato && bozza.procedure_psc.documento
    ? { companyId: pos.company_id, posId: pos.id, fonte: bozza.procedure_psc.documento, salva: sporco ? salvaOra : undefined }
    : undefined;
  const apriProposteAi = (lavorazione?: Lavorazione) => {
    setErroreProposte(null);
    setPerimetroAi({ ambito: lavorazione?.titolo.trim().slice(0, 1000) ?? "", fasi: lavorazione?.fase_id ? [lavorazione.fase_id] : [], destinazioneId: lavorazione?.id });
  };
  const proponiAi = async (perimetro: PerimetroPropostePos) => {
    if (!companyId || proponendo || ro) return;
    setErroreProposte(null);
    setProponendo(true);
    try {
      if (sporco && !await salvaOra()) {
        setErroreProposte(tr("Salva la bozza prima di generare le proposte."));
        return;
      }
      const risultato = await lavorazioniAiPos(companyId, pos.id, perimetro);
      const conservaDestinazione = perimetroAi?.ambito === perimetro.ambito && !perimetro.computo &&
        perimetroAi.fasi.length === perimetro.fasi.length && perimetroAi.fasi.every(id => perimetro.fasi.includes(id));
      setProposte({ ...risultato, destinazioneId: conservaDestinazione ? perimetroAi.destinazioneId : undefined });
      setPerimetroAi(null);
    } catch (e) {
      setErroreProposte(e instanceof Error ? e.message : tr("Proposte non arrivate. Riprova tra poco."));
    } finally {
      setProponendo(false);
    }
  };

  const modificaIter = (fn: (x: IterPos) => IterPos) => {
    if (!puoScrivere || approva.isPending) return;
    versioneIter.current++;
    setIter((prev) => fn(prev));
    setIterSporco(true);
  };

  const titoloCommessa = [pos.commessa?.order_code, pos.commessa?.description].filter(Boolean).join(" — ") || tr("Commessa");
  const subappalto = bozza.impresa.ruolo === "esecutrice_subappalto";
  // Lo stato unico del POS rispetto alla commessa: lo stesso che leggono l'elenco dei POS e la scheda commessa.
  const statoCommessa = statoPosCommessa({ status: pos.status, contenuto: bozza, iter }, avvio);
  const conCse = statoCommessa.verificaCse;
  // L'invio del POS parte dal PDF approvato della revisione corrente; il CSE della commessa precompila il destinatario.
  const emissioni = useEmissioniPos(companyId || pos.company_id, pos.id, approvato && puoScrivere);
  const emissioneCorrente = emissioni.data?.find((e) => e.stato === "completa" && e.revisione === pos.revisione) ?? null;
  const cse = useIncaricoCse(companyId || pos.company_id, pos.order_id, approvato && puoScrivere && conCse);
  const indirizzoCantiere = [bozza.opera.cantiere.via, [bozza.opera.cantiere.localita, bozza.opera.cantiere.provincia ? `(${bozza.opera.cantiere.provincia})` : ""].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  /** A invio riuscito: la data entra nelle date della consegna e si salva subito (è un fatto già avvenuto, non una bozza). */
  const registraInvio = async (tipo: DestinatarioPos, quando: string) => {
    const nuovo: IterPos = { ...iter, [tipo === "cse" ? "cse_inviato_il" : "affidataria_inviato_il"]: quando };
    try {
      const aggiornato = await salva.mutateAsync({ iter: nuovo, attesa_updated_at: versioneLetta.current });
      versioneLetta.current = aggiornato.updated_at;
      setIter(nuovo);
      toast.success(tr("Invio registrato: da oggi corrono i 15 giorni per la verifica"));
    } catch {
      // Il salvataggio ha già mostrato il suo errore: la data resta nella bozza della consegna, da salvare.
      setIter(nuovo); setIterSporco(true);
    }
  };
  const invio = (tipo: DestinatarioPos) => (
    <InvioPos tipo={tipo} companyId={companyId || pos.company_id} orderId={pos.order_id} emissioneId={emissioneCorrente?.id ?? null}
      codice={pos.commessa?.order_code || "POS"} revisione={pos.revisione} impresa={bozza.impresa.ragione_sociale} cantiere={indirizzoCantiere}
      nomeIniziale={tipo === "cse" ? (cse.data?.nome ?? "") : bozza.impresa.subappalto_a} emailIniziale={tipo === "cse" ? (cse.data?.email ?? "") : ""}
      disabilitato={sporco || iterSporco || salva.isPending} onInviato={(t, q) => void registraInvio(t, q)} />
  );
  // Art. 101 c. 3: con una verifica negativa i lavori non possono iniziare, anche se il POS è approvato nell'app.
  // Un esito negativo registrato è sempre negativo, qualunque cosa dica oggi il POS sul PSC.
  const verificaNegativa = statoCommessa.esitoNegativo;
  const prossimo = statoCommessa.prossimoPasso;
  // Da approvato conta il passo dell'iter, in bozza la prossima voce da compilare.
  const passoTestata = approvato ? (avvioQuery.isError && !verificaNegativa ? erroreAvvio : prossimo)
    : vociGuida[indiceGuida >= 0 ? indiceGuida : 0]?.testo ?? null;
  const statoTesto = approvato ? (verificaNegativa ? tr("Approvato, verifica negativa") : prossimo ? tr("PDF approvato · iter da completare") : tr("Iter registrato"))
    : verificaNegativa ? tr("Bozza, verifica negativa") : tr("Bozza");
  // Rosso con un esito negativo, giallo se resta un passo da fare, verde solo quando firma e verifiche sono registrate.
  const coloreStato = verificaNegativa ? "border-red-200 bg-red-50 text-red-700 max-sm:text-red-700"
    : !approvato ? "border-slate-200 bg-slate-50 max-sm:text-orange-800 dark:max-sm:text-orange-300"
    : prossimo ? "border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 text-orange-800 dark:text-orange-300 max-sm:text-orange-800 dark:max-sm:text-orange-300"
    : "border-emerald-200 bg-emerald-50 text-emerald-700 max-sm:text-emerald-700";
  const baseProps = { d: bozza, modifica, ro };
  const azioneApprovazione = approva.isPending ? etichettaFasePdf(approva.fase) ?? tr("Approvazione…") : tr("Approva e prepara PDF");
  const anteprimaBozza = anteprimaAperta && !approvato && (
    <Suspense fallback={<p role="status" className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
      <Loader2 aria-hidden="true" className="size-4 animate-spin" /> {tr("Apro il visore PDF…")}
    </p>}>
      <AnteprimaBozzaPos contenuto={bozza} revisione={pos.revisione} revisioni={pos.revisioni} codiceCommessa={pos.commessa?.order_code}
        companyId={pos.company_id} posId={pos.id} puoScrivere={puoScrivere} />
    </Suspense>
  );

  return (
    <div ref={radiceEditor} className={`mx-auto space-y-4 pb-28 [&_section[id^=pos-]]:scroll-mt-[calc(var(--pos-toolbar-offset,5rem)+3rem)] ${anteprimaAffiancata ? "max-w-[1500px]" : "max-w-6xl"}`}>
      <div data-pos-toolbar role={guidaAttiva && !ro ? "region" : undefined} aria-label={guidaAttiva && !ro ? tr("Compilazione guidata del POS") : undefined} className={`rounded-2xl border bg-card p-4 shadow-sm ${guidaAttiva && !ro ? "sticky top-0 z-40" : ""}`}>
        {!schedaCommessa && !telefono && <Link to="/azienda/sicurezza-cantiere" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />{tr("Sicurezza cantiere")}
        </Link>}
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3 max-sm:mt-0 max-sm:flex-col max-sm:flex-nowrap max-sm:items-stretch max-sm:gap-2">
          <div className="min-w-0">
            {/* Stato e revisione stanno accanto al titolo: su telefono diventano testo semplice (niente riquadri), prima
                da telefono non si vedeva né bozza/approvato né la revisione. Un solo elemento per breakpoint: niente testi doppi. */}
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {!schedaCommessa && telefono && <Link to="/azienda/sicurezza-cantiere" aria-label={tr("Sicurezza cantiere")} className="-my-2 -ml-2 grid size-10 shrink-0 place-items-center self-center">
                <ArrowLeft className="size-5" aria-hidden="true" />
              </Link>}
              <h1 aria-label={tr("Piano Operativo di Sicurezza")} className="text-lg font-bold sm:text-xl max-sm:leading-tight"><span aria-hidden="true" className="max-sm:hidden">{tr("Piano Operativo di Sicurezza")}</span><span aria-hidden="true" className="sm:hidden">POS</span></h1>
              <Badge variant="outline" className={`${coloreStato} max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:text-xs`}>
                {statoTesto}
              </Badge>
              <Badge variant="outline" className="max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:text-xs max-sm:font-semibold max-sm:text-muted-foreground max-sm:before:mr-2 max-sm:before:content-['·']">{tr("Rev. {revisione}", { revisione: pos.revisione })}</Badge>
            </div>
            <p className="truncate text-sm text-muted-foreground max-sm:text-xs">{titoloCommessa}</p>
            {!approvato && !sporco && autosave.salvato && <p role="status" className="mt-1 text-xs text-muted-foreground">{tr("Bozza salvata")}</p>}
            {approvato && pos.approvato_da_nome && (
              <p className="mt-1 truncate text-xs text-muted-foreground">{pos.approvato_il ? tr("da {nome} il {data}", { nome: pos.approvato_da_nome, data: dataIt(pos.approvato_il) }) : tr("da {nome}", { nome: pos.approvato_da_nome })}</p>
            )}
          </div>
          {riusoAperto && puoScrivere && <RiusoPosDialog pos={pos} onClose={()=>setRiusoAperto(false)}/>}
          <div className="flex flex-wrap items-center gap-2" aria-label={tr("Azioni del POS")}>
            {puoScrivere && !approvato && (vociGuida.length ?
              <Button type="button" disabled={approva.isPending || salva.isPending || proponendo}
                onClick={() => guidaAttiva && prossimaVoce ? vaiAVoce(prossimaVoce) : avviaGuida(bozza)}>
                {tr(guidaAttiva ? "Prossima voce" : "Continua compilazione")} <ArrowRight className="ml-1 size-4" aria-hidden />
              </Button> :
              <Button type="button" onClick={approvaOra} disabled={approva.isPending || salva.isPending || proponendo} aria-label={azioneApprovazione}>
                {approva.isPending ? <Loader2 className="mr-1 size-4 animate-spin" /> : <ShieldCheck className="mr-1 size-4" />}{azioneApprovazione}
              </Button>)}
            {puoScrivere && approvato && <Button disabled={iterSporco || salva.isPending}
              title={iterSporco ? tr("Salva prima le date di firma e consegna: con la nuova revisione ripartono da capo") : undefined}
              onClick={() => { setDescrRevisione(""); setRevisioneAperta(true); }}><RotateCcw className="mr-1 size-4" />{tr("Nuova revisione")}</Button>}
            {!approvato ? <Button ref={pulsanteAnteprima} type="button" variant={anteprimaAperta ? "secondary" : "outline"}
              aria-label={anteprimaAperta ? tr("Chiudi anteprima PDF dal vivo") : tr("Anteprima e download")}
              aria-expanded={anteprimaAperta} onClick={() => setAnteprimaAperta(v => !v)}>
              <Eye className="mr-1 size-4" aria-hidden />{tr(anteprimaAperta ? "Chiudi PDF" : "PDF e Word")}
            </Button> : <Button variant="outline" disabled={anteprima.inCorso || sporco || iterSporco || salva.isPending}
              aria-label={tr("PDF dalla versione salvata")} onClick={() => void anteprima.apri(pos.company_id, pos.id)}>
              <FileDown className="mr-1 size-4" aria-hidden />{anteprima.inCorso ? etichettaFasePdf(anteprima.fase) : tr("PDF approvato")}
            </Button>}
            <NuovaAttivitaCollegata kind="pos_documents" id={pos.id} className="h-10 max-sm:w-10" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button ref={pulsanteAltreAzioni} type="button" variant="ghost" size="icon" aria-label={tr("Altre azioni")}><MoreHorizontal className="size-5" aria-hidden /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!ro && !!vociGuida.length && <DropdownMenuItem onSelect={() => setPreparazioneAperta(true)}>{tr("Prepara la bozza POS")}</DropdownMenuItem>}
                {!approvato && <DropdownMenuItem disabled={anteprima.inCorso || sporco || iterSporco || salva.isPending}
                  onSelect={() => void anteprima.apri(pos.company_id, pos.id)}>{tr("PDF dalla versione salvata")}</DropdownMenuItem>}
                {puoScrivere && !pos.daCompilare && <DropdownMenuItem disabled={sporco || iterSporco || salva.isPending}
                  onSelect={() => setRiusoAperto(true)}><Copy className="mr-2 size-4" aria-hidden />{tr("Riutilizza POS")}</DropdownMenuItem>}
                {!ro && <DropdownMenuItem onSelect={() => setAggiornaAperto(true)}><RefreshCw className="mr-2 size-4" aria-hidden />{tr("Confronta dati dell’app")}</DropdownMenuItem>}
                {puoScrivere && !approvato && !!vociGuida.length && <><DropdownMenuSeparator /><DropdownMenuItem
                  disabled={approva.isPending || salva.isPending || proponendo} onSelect={() => void approvaOra()}>{azioneApprovazione}</DropdownMenuItem></>}
                {guidaAttiva && !ro && <DropdownMenuItem onSelect={() => setGuidaAttiva(false)}>{tr("Esci dalla compilazione guidata")}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            {anteprima.inCorso && <span role="status" aria-live="polite" className="text-sm text-muted-foreground">{etichettaFasePdf(anteprima.fase)}</span>}
            <AnnullaPdf fase={anteprima.fase} onAnnulla={anteprima.annulla} />
            {puoScrivere && !approvato && <><AnnullaPdf fase={approva.fase} onAnnulla={approva.annulla} /><AnnunciaFasePdf fase={approva.fase} /></>}
          </div>
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-sm">
            {/* Un avviso solo: prima lo stesso passo usciva qui, sotto Avvio sicurezza e in una riga gialla a parte. */}
            <span className="min-w-0 text-muted-foreground">{passoTestata ? <>{tr("Prossimo passo")}: <span className={approvato && verificaNegativa ? "font-medium text-red-700" : "text-foreground"}>{tr(passoTestata)}</span>
              {approvato && <> <button type="button" className="ml-1 font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => vocePsc ? vaiAVoce(vocePsc) : vaiASezione("iter")}>{tr("Vai")}</button></>}</> : tr("Controlli completati")}</span>
            <button type="button" aria-label={guidaAttiva ? tr("Elenco") : tr("Vedi cosa manca")} className="shrink-0 font-medium underline-offset-2 hover:underline"
              onClick={() => setMancantiServer(vociGuida)}>
              {vociGuida.length ? tr(vociGuida.length === 1 ? "{n} voce da completare" : "{n} voci da completare", { n: vociGuida.length }) : tr("Tutti presenti")}
            </button>
          </div>
        </div>

        {approvato && (
          <p className="mt-2 text-xs text-muted-foreground max-sm:hidden">
            {tr("Sola lettura: per cambiarlo apri una nuova revisione. L'approvazione nell'app non sostituisce le firme sul documento.")}
          </p>
        )}
        {!puoScrivere && <p className="mt-3 text-xs text-muted-foreground">{tr("Sei in sola lettura.")}</p>}
      </div>

      <Dialog open={preparazioneAperta} onOpenChange={setPreparazioneAperta}>
        {preparazioneAperta && !ro && <PreparaBozzaPos bozza={bozza} fonte={datiApp?.contenuto} companyId={pos.company_id} orderId={pos.order_id}
          fontiInCaricamento={fontiInCaricamento} fontiNonDisponibili={fontiNonDisponibili} rileggiFonti={rileggiFonti}
          onClose={() => setPreparazioneAperta(false)} onAnnullata={() => pulsanteAltreAzioni.current?.focus({ preventScroll: true })} onContinua={preparata => {
            if (preparata) {
              versioneContenuto.current++;
              setBozza(prev => { invalidaRiesameTecnico(prev, preparata); return preparata; });
              setSporco(true);
            }
            setPreparazioneAperta(false);
          }} onVaiAllaVerifica={avviaGuida} />}
      </Dialog>
      <BarraSezioniPos sempreVisibile={anteprimaAffiancata} sezioni={sezioniMenu} onVai={vaiASezione} mancantiTotali={vociGuida.length}
        onMostraMancanti={() => setMancantiServer(vociGuida)}
        onComprimiComplete={() => sezioniApertura.comprimiComplete((id) => perSezione.get(id) ?? 0)} onEspandiTutto={sezioniApertura.espandiTutto} />

      {autosave.errore && puoScrivere && <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
        <p className="font-medium">{tr(!approvato && sporco ? "Salvataggio automatico sospeso. Le modifiche restano aperte qui." : "POS non salvato")}</p>
        <p className="break-words">{autosave.errore}</p>
        {sporco && !approvato && <button type="button" className="font-medium underline" disabled={autosave.occupato}
          onClick={() => void autosave.riprova()}>{tr("Riprova il salvataggio")}</button>}
      </div>}

      {erroreApprovazione&&<div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"><p className="font-medium">{tr("POS non approvato")}</p><p>{erroreApprovazione}</p></div>}

      {!ro && fontiNonDisponibili && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 p-3 text-sm text-orange-800 dark:text-orange-300">
          <p>{tr("Le fonti aggiornate della commessa non sono disponibili.")}</p>
          <Button size="sm" variant="outline" onClick={() => setAggiornaAperto(true)}>{tr("Rileggi le fonti")}</Button>
        </div>
      )}
      <div className={`grid gap-4 ${anteprimaAffiancata ? "grid-cols-[minmax(0,1fr)_minmax(340px,40%)]" : "lg:grid-cols-[232px_minmax(0,1fr)]"}`}>
        <div className={anteprimaAffiancata ? "hidden" : "contents"}>
          <NavSezioniPos sezioni={sezioniMenu} onVai={vaiASezione} voci={vociGuida} onVoce={vaiAVoce}
            onComprimiComplete={() => sezioniApertura.comprimiComplete((id) => perSezione.get(id) ?? 0)} onEspandiTutto={sezioniApertura.espandiTutto} />
        </div>

        <AperturaSezioniContext.Provider value={sezioniApertura}>
        <div className="min-w-0 space-y-4">
          {/* Nella colonna di destra, così il menu delle sezioni parte subito sotto la testata. Un pannello solo: cosa è cambiato, la decisione sul PSC e i PDF emessi. */}
          <div className="divide-y overflow-hidden rounded-2xl border bg-card shadow-sm">
            <VariazioniFontiPos companyId={pos.company_id} posId={pos.id} revisione={pos.revisione} approvato={approvato}
              puoScrivere={puoScrivere} occupato={autosave.occupato || approva.isPending || nuovaRevisione.isPending || iterSporco}
              onRiesamina={descrizione => {
                if (approvato) { setDescrRevisione(descrizione); setRevisioneAperta(true); }
                else setAggiornaAperto(true);
              }} />
            <AvvioSicurezzaPos companyId={pos.company_id} orderId={pos.order_id} solaLettura={!puoScrivere || approva.isPending}
              idImpostazioni="pos-impostazioni-psc" nelPannello
              vaiAllaLettura={pscAllineato ? () => vaiASezione("psc") : undefined}
              usaNelPos={!ro ? (riferimento) => {
                if (bozza.procedure_psc.psc_presente !== !!riferimento || !stessoRiferimentoPsc(bozza.procedure_psc.documento, riferimento)) {
                  modifica((x) => {
                    x.versione_psc = 1;
                    x.procedure_psc.psc_presente = !!riferimento;
                    if (riferimento) x.procedure_psc.documento = riferimento;
                    else {
                      delete x.procedure_psc.documento;
                      x.procedure_psc.richieste = false;
                    }
                  });
                }
                if (riferimento) vaiASezione("psc");
              } : undefined} />
            <EmissioniPos key={`${companyId}:${pos.id}`} companyId={companyId||pos.company_id} posId={pos.id} approvato={approvato}/>
          </div>

          {avvisi.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border bg-card p-3 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-800 dark:text-orange-300" aria-hidden="true" />
              <ul className="flex-1 space-y-0.5">{avvisi.map((a) => <li key={a}>{a}</li>)}</ul>
              <button type="button" onClick={() => setAvvisi([])} aria-label={tr("Chiudi gli avvisi")} className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
            </div>
          )}

          <SezioneOpera {...baseProps} mancanti={perSezione.get("opera") ?? 0} lettore={ro ? undefined : <LetturaDocumentiPos companyId={pos.company_id}
            posId={pos.id} orderId={pos.order_id} psc={bozza.procedure_psc.psc_presente ? bozza.procedure_psc.documento : undefined}
            salva={sporco ? salvaOra : undefined} onInserisci={(righe, emergenze) => modifica(x => {
              aggiungiRigheOrganizzazione(x, righe);
              applicaEmergenzeDalPsc(x, emergenze);
            })} />} />
          <SezioneImpresa {...baseProps} mancanti={perSezione.get("impresa") ?? 0} />
          <SezioneFigure {...baseProps} mancanti={perSezione.get("figure") ?? 0} />
          <SezioneEmergenze {...baseProps} lettura={contestoLetturaPsc} mancanti={perSezione.get("emergenze") ?? 0} />
          <SezioneLavoratori {...baseProps} mancanti={perSezione.get("lavoratori") ?? 0} organico={datiApp?.contesto.organico}
            confronta={() => setAggiornaAperto(true)} />
          <SezioneFormazione {...baseProps} mancanti={perSezione.get("formazione") ?? 0} />
          <SezioneRumore {...baseProps} companyId={pos.company_id} orderId={pos.order_id} posId={pos.id} salvaPrimaDellaLettura={sporco ? salvaOra : undefined} allegatiSalvati={pos.contenuto.allegati} mancanti={perSezione.get("rumore") ?? 0} />
          <SezioneLavorazioni {...baseProps} companyId={pos.company_id} orderId={pos.order_id} posId={pos.id} puoLeggereComputo={puoLeggereComputo} mancanti={perSezione.get("lavorazioni") ?? 0}
            vociDaCompletare={mancanti} contesto={datiApp?.contesto ?? null} pscVigente={avvio?.stato === "non_previsto" ? null : avvio?.psc} onProponiAi={apriProposteAi} proponendo={proponendo} />
          <SezionePsc {...baseProps} companyId={pos.company_id} orderId={pos.order_id} lettura={contestoLetturaPsc} onLetturaPronta={ro ? undefined : apriProposteAi} mancanti={perSezione.get("psc") ?? 0} />
          {companyId && <SezioneAllegati {...baseProps} mancanti={perSezione.get("allegati") ?? 0} companyId={companyId} posId={pos.id} />}

          {/* 11. Firme e consegna: si segna anche dopo l'approvazione */}
          <section id="pos-iter" className="scroll-mt-24 rounded-xl border bg-card" aria-labelledby="pos-iter-titolo">
            <header className="border-b px-4 py-3">
              <h2 id="pos-iter-titolo" className="text-sm font-semibold sm:text-base">
                <button type="button" className="flex items-center gap-2 text-left" aria-expanded={sezioniApertura.aperta("iter")} aria-controls="pos-iter-corpo" onClick={() => sezioniApertura.alterna("iter")}>
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-muted text-xs font-bold text-foreground">11</span>
                {tr("Firme e consegna")}<ChevronDown className={`size-4 ${sezioniApertura.aperta("iter") ? "" : "-rotate-90"}`} aria-hidden />
                </button>
              </h2>
              <p className="mt-0.5 pl-8 text-[11px] text-muted-foreground">{tr("Art. 101 comma 3 del D.Lgs 81/2008")}</p>
            </header>
            <div id="pos-iter-corpo" hidden={!sezioniApertura.aperta("iter")} className="space-y-4 p-4">
              {(subappalto || conCse) && (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  {tr("Prima di iniziare, l'impresa esecutrice consegna il POS all'impresa affidataria, che ne verifica la congruenza e lo trasmette al coordinatore per l'esecuzione. I lavori iniziano solo dopo l'esito positivo delle verifiche, che vanno fatte entro 15 giorni dalla ricezione.")}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="iter-firma" label={tr("Firmato dal datore di lavoro il")} type="date" value={iter.firma_datore_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                  onChange={(v) => modificaIter((x) => ({ ...x, firma_datore_il: v || null }))} />
                <Campo id="iter-rls" label={tr("RLS / RLST consultato il")} type="date" value={iter.consultazione_rls_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                  onChange={(v) => modificaIter((x) => ({ ...x, consultazione_rls_il: v || null }))} />
              </div>
              {approvato && (
                <CopiaFirmataSezione companyId={companyId || pos.company_id} posId={pos.id} revisione={pos.revisione} emissioneId={emissioneCorrente?.id ?? null} puoCaricare={puoScrivere}
                  onCaricata={(data) => { if (data && !iter.firma_datore_il) modificaIter((x) => ({ ...x, firma_datore_il: data })); }} />
              )}
              {statoCommessa.verificaAffidataria && (
                <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                    <h3 className="text-sm font-semibold">{tr("Impresa affidataria:")} {bozza.impresa.subappalto_a || tr("da indicare")}</h3>
                    {approvato && subappalto && puoScrivere && !erroreAvvio && invio("affidataria")}
                  </div>
                  <Campo id="iter-aff-inv" label={tr("Consegnato il")} type="date" value={iter.affidataria_inviato_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, affidataria_inviato_il: v || null }))} />
                  <Campo id="iter-aff-ricezione" label={tr("Ricevuto il")} type="date" value={iter.affidataria_ricevuto_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    hint={iter.affidataria_ricevuto_il ? tr("Verifica entro il {data}", { data: dataIt(piu15(iter.affidataria_ricevuto_il)) }) : undefined}
                    onChange={(v) => modificaIter((x) => ({ ...x, affidataria_ricevuto_il: v || null }))} />
                  <EsitoSelect id="iter-aff-esito" value={iter.affidataria_esito ?? null} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, affidataria_esito: v }))} />
                  <Campo id="iter-aff-data" label={tr("Data dell'esito")} type="date" value={iter.affidataria_esito_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, affidataria_esito_il: v || null }))} />
                </div>
              )}
              {conCse && (
                <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                    <h3 className="text-sm font-semibold">{tr("Coordinatore per l'esecuzione (CSE)")}</h3>
                    {approvato && puoScrivere && !erroreAvvio && !subappalto && invio("cse")}
                  </div>
                  {subappalto && <p className="text-xs text-muted-foreground sm:col-span-3">{tr("Registra qui il passaggio effettuato dall’impresa affidataria e il riscontro del CSE.")}</p>}
                  <Campo id="iter-cse-inv" label={tr("Trasmesso il")} type="date" value={iter.cse_inviato_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, cse_inviato_il: v || null }))} />
                  <Campo id="iter-cse-ricezione" label={tr("Ricevuto dal CSE il")} type="date" value={iter.cse_ricevuto_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    hint={iter.cse_ricevuto_il ? tr("Verifica entro il {data}", { data: dataIt(piu15(iter.cse_ricevuto_il)) }) : undefined}
                    onChange={(v) => modificaIter((x) => ({ ...x, cse_ricevuto_il: v || null }))} />
                  <EsitoSelect id="iter-cse-esito" value={iter.cse_esito ?? null} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, cse_esito: v }))} />
                  <Campo id="iter-cse-data" label={tr("Data dell'esito")} type="date" value={iter.cse_esito_il ?? ""} readOnly={!puoScrivere || approva.isPending}
                    onChange={(v) => modificaIter((x) => ({ ...x, cse_esito_il: v || null }))} />
                </div>
              )}
              {verificaNegativa && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {tr("Verifica con esito negativo: i lavori non possono iniziare. Apri una nuova revisione e correggi il POS.")}
                </p>
              )}
              <div className="space-y-1">
                <Label htmlFor="iter-note" className="text-xs font-medium text-slate-700">{tr("Note")}</Label>
                <Textarea id="iter-note" rows={2} value={iter.note ?? ""} disabled={!puoScrivere || approva.isPending}
                  onChange={(e) => modificaIter((x) => ({ ...x, note: e.target.value || null }))} />
              </div>
            </div>
          </section>
        </div>
        </AperturaSezioniContext.Provider>
        {anteprimaAffiancata && <aside aria-label={tr("Anteprima PDF dal vivo")} style={{ top: "var(--pos-toolbar-offset, 5rem)", maxHeight: "calc(100dvh - var(--pos-toolbar-offset, 5rem) - 5rem)" }} className={`sticky top-20 flex min-h-0 min-w-0 flex-col gap-2 self-start ${sporco || iterSporco ? "h-[calc(100dvh-10rem)]" : "h-[calc(100dvh-7rem)]"}`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{tr("Anteprima della bozza in modifica")}</p>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={tr("Chiudi pannello PDF")} onClick={() => {
              setAnteprimaAperta(false);
              pulsanteAnteprima.current?.focus({ preventScroll: true });
            }}><X className="size-4" aria-hidden="true" /></Button>
          </div>
          <div className="min-h-0 flex-1">{anteprimaBozza}</div>
        </aside>}
      </div>

      {anteprimaAperta && !anteprimaAffiancata && !approvato && <Dialog open onOpenChange={setAnteprimaAperta}>
        <DialogContent className="flex h-[100dvh] max-h-none max-w-none flex-col gap-2 overflow-hidden rounded-none p-3 sm:h-[92dvh] sm:max-w-4xl sm:rounded-xl"
          onCloseAutoFocus={event => {
            event.preventDefault();
            pulsanteAnteprima.current?.focus({ preventScroll: true });
          }}>
          <DialogHeader className="shrink-0 pr-10">
            <DialogTitle>{tr("Anteprima PDF dal vivo")}</DialogTitle>
            <DialogDescription className="sr-only">{tr("PDF della bozza in modifica.")}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1">{anteprimaBozza}</div>
        </DialogContent>
      </Dialog>}

      {companyId && <StoricoContenutiPos companyId={companyId} posId={pos.id} codiceCommessa={pos.commessa?.order_code} />}

      <Dialog open={uscita.richiesta} onOpenChange={aperto => { if (!aperto) uscita.annulla(); }}>
        <DialogContent className="max-w-md" onEscapeKeyDown={evento => { if (!uscita.pronta) evento.preventDefault(); }}
          onPointerDownOutside={evento => { if (!uscita.pronta) evento.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle>{tr("Modifiche non salvate")}</DialogTitle>
            <DialogDescription>{tr("Hai inserito dei dati che non sono ancora stati salvati. Se esci ora, tutte le informazioni verranno perse.")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={!uscita.pronta} onClick={uscita.annulla}>{tr("Continua a compilare")}</Button>
            <Button type="button" variant="destructive" disabled={!uscita.pronta || salva.isPending || approva.isPending || nuovaRevisione.isPending}
              onClick={uscita.esci}>{tr("Esci senza salvare")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Barra di salvataggio */}
      {(sporco || iterSporco) && puoScrivere && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 py-3 shadow-lg backdrop-blur" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}>
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p role="status" className="text-sm text-muted-foreground">{tr(autosave.automaticoInCorso ? "Salvataggio automatico…" : "Modifiche non salvate")}</p>
              {sporco && !iterSporco && !autosave.errore && !approvato && !autosave.automaticoInCorso && <p className="text-xs text-muted-foreground">{tr("Le modifiche alla bozza si salvano automaticamente")}</p>}
              {iterSporco && <p className="text-xs text-muted-foreground">{tr("Firme e consegna si salvano solo con Salva")}</p>}
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" disabled={autosave.occupato || salva.isPending||approva.isPending} onClick={() => {
                versioneContenuto.current++; versioneIter.current++;
                versioneLetta.current=pos.updated_at;
                setBozza(contenutoDiPartenza()); setIter(pos.iter); setSporco(!!precompilato || aggiornaControlli); setIterSporco(false);
              }}>{tr("Annulla")}</Button>
              <Button onClick={() => void salvaOra()} disabled={autosave.occupato || salva.isPending||approva.isPending}>
                {salva.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}{tr("Salva")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Voci mancanti */}
      <Dialog open={!!mancantiServer} onOpenChange={(o) => !o && setMancantiServer(null)}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto" onCloseAutoFocus={event => {
          const destinazione = destinazioneElenco.current;
          if (!destinazione) return;
          event.preventDefault();
          destinazioneElenco.current = null;
          if (typeof destinazione === "string") vaiASezione(destinazione);
          else vaiAVoce(destinazione);
        }}>
          <DialogHeader>
            <DialogTitle>{guidaAttiva ? tr("Voci da completare") : tr("Il POS non ha ancora tutti i contenuti minimi")}</DialogTitle>
            <DialogDescription>
              {tr("Scegli una voce per aprirla nella bozza.")}
            </DialogDescription>
          </DialogHeader>
          <CosaManca voci={mancantiServer ?? []} lavorazioni={bozza.lavorazioni} ro={ro}
            onVai={(sezione, voce) => {
              destinazioneElenco.current = voce ?? sezione;
              setMancantiServer(null);
            }}
            onConfermaProdotti={(ids) => {
              const applica = (x: PosContenuto) => { for (const l of x.lavorazioni) if (ids.includes(l.id)) l.prodotti_riesaminati = true; };
              modifica(applica);
              const dopo = structuredClone(bozza); applica(dopo);
              const restano = vociMancanti(dopo);
              setMancantiServer(restano.length ? restano : null);
              toast.success(ids.length === 1 ? tr("Elenco dei prodotti confermato") : tr("Elenco dei prodotti confermato per {n} lavorazioni", { n: ids.length }));
            }} />
        </DialogContent>
      </Dialog>

      {aggiornaAperto && companyId && !ro && <ConfrontoFontiPos companyId={companyId} posId={pos.id} bozza={bozza}
        onClose={()=>setAggiornaAperto(false)} onApplica={(contenuto,avvisiFonti)=>{
          versioneContenuto.current++;
          setBozza(prev=>{invalidaRiesameTecnico(prev,contenuto);return contenuto;});setSporco(true);setAvvisi(avvisiFonti);setAggiornaAperto(false);
          toast.success(tr("Modifiche applicate alla bozza: controlla e salva"));
        }}/>}

      {perimetroAi && !ro && <PerimetroAiPos companyId={pos.company_id} orderId={pos.order_id} posId={pos.id} inSubappalto={subappalto} psc={contestoLetturaPsc}
        iniziale={perimetroAi} occupato={proponendo} errore={erroreProposte} onClose={() => setPerimetroAi(null)} onGenera={proponiAi} />}
      {proposte && !ro && <RevisioneProposteAiPos risultato={proposte} modalitaVuota={!bozza.opera.modalita_organizzative.trim()} destinazioneId={proposte.destinazioneId}
        preesistenti={bozza.lavorazioni} onClose={() => setProposte(null)} onApplica={(lavorazioni, modalita, aggiornamenti) => {
          modifica(d => {
            if (modalita && !d.opera.modalita_organizzative.trim()) {
              d.opera.modalita_organizzative = modalita;
              d.opera.modalita_organizzative_da_verificare = true;
            }
            for (const proposta of lavorazioni) {
              const scelta = aggiornamenti[proposta.id];
              if (!scelta) {
                if (!d.lavorazioni.some(l => stessaLavorazionePos(proposta, l))) d.lavorazioni.push(proposta);
                continue;
              }
              const esistente = d.lavorazioni.find(l => l.id === scelta.id);
              if (!esistente) continue;
              if (scelta.modo === "testi") {
                inserisciTestiLavorazione(esistente, proposta, "ai");
                continue;
              }
              if (!proposta.fonti_scheda) continue;
              const quesiti = esistente.fonti_scheda?.quesiti ?? [];
              const nuovi = (proposta.fonti_scheda.quesiti ?? []).filter(q => !quesiti.some(x => x.domanda === q.domanda));
              esistente.fonti_scheda = {
                ...esistente.fonti_scheda, ...proposta.fonti_scheda, quesiti: [...quesiti, ...nuovi].slice(0, 8),
              };
              esistente.origine = "ai";
              esistente.verificata = false;
              if (esistente.tecnica) esistente.tecnica.riesaminata = false;
            }
          });
          setProposte(null);
          vaiASezione(lavorazioni.length ? "lavorazioni" : "opera");
        }} />}

      {/* Nuova revisione */}
      <Dialog open={revisioneAperta && puoScrivere} onOpenChange={setRevisioneAperta}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Nuova revisione (rev. {revisione})", { revisione: pos.revisione + 1 })}</DialogTitle>
            <DialogDescription>
              {tr("Il POS torna in bozza per le modifiche e va riapprovato. Le date di firma e verifica ripartono da capo. Se ne hai già consegnato copia, avvisa chi l'ha ricevuta.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="descr-rev" className="text-xs font-medium">{tr("Cosa cambia in questa revisione")}</Label>
            <Textarea id="descr-rev" rows={2} value={descrRevisione} onChange={(e) => setDescrRevisione(e.target.value)}
              placeholder={tr("Es.: nuova fase di lavori in quota sul tetto")} />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRevisioneAperta(false)}>{tr("Annulla")}</Button>
            <Button disabled={!descrRevisione.trim() || nuovaRevisione.isPending} onClick={async () => {
              if (!puoScrivere || !approvato || nuovaRevisione.isPending) return;
              try {
                await nuovaRevisione.mutateAsync(descrRevisione.trim());
                setRevisioneAperta(false);
              } catch {
                // l'errore lo mostra la mutation
              }
            }}>
              {nuovaRevisione.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{tr("Apri la revisione")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


    </div>
  );
}

function EsitoSelect({ id, value, onChange, readOnly }: { id: string; value: "positivo" | "negativo" | null; onChange: (v: "positivo" | "negativo" | null) => void; readOnly: boolean }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-medium text-slate-700">{t("Esito della verifica")}</Label>
      <UniformSelect
        id={id}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value={value ?? ""}
        disabled={readOnly}
        onChange={(e) => onChange((e.target.value || null) as "positivo" | "negativo" | null)}
      >
        <option value="">{t("In attesa")}</option>
        <option value="positivo">{t("Positivo")}</option>
        <option value="negativo">{t("Negativo")}</option>
      </UniformSelect>
    </div>
  );
}
