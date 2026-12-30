import { SessionePianta } from "./sessionePianta";
import { CommentiPianta } from "../CommentiPianta";
import { useVersioneRemota } from "./useVersioneRemota";
/**
 * L'editor dentro una pagina dell'app: testata con «Salva», avvisi, conflitto di
 * versione. La pianta si crea al primo salvataggio (se non esiste ancora), poi ogni
 * salvataggio è una versione nuova. Al primo salvataggio la pagina resta quella: cambia
 * solo l'indirizzo, così chi disegna non perde la vista, la guida e «Annulla».
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Box, Info, Loader2, Maximize2, Minimize2, RotateCcw, Save, Check, CircleDot, MessageSquare, StickyNote } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TestataPlanimetrie } from "@/components/planimetrie/render/TestataPlanimetrie";
import { caricaPlanimetria, chiaviPlanimetrie, creaPlanimetria, salvaNuovaVersione, type AssociazioniPlanimetria, type OrigineVersione } from "@/lib/planimetrie/archivio";
import { percorsoProgettoAssociato, percorsoVariantePlanimetria, percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import { apriComputoDaVariante } from "@/lib/planimetrie/computoDaVariante";
import { useAuth } from "@/contexts/AuthContext";
import EditorPlanimetria, { type ControlliEditorPlanimetria } from "./EditorPlanimetria";
import type { PassaggioCosti } from "./InterventiGuidati";
import { archivioRicalco } from "@/lib/planimetrie/ricalco";
import { chiaveVista } from "@/lib/planimetrie/vistaRicordata";
import type { Planimetria } from "./adattatore";
import { useAltreSchede } from "./useAltreSchede";
import { MESSAGGIO_CONFLITTO, salvaPianta } from "./salvataggio";
import { usePermissions } from "@/hooks/usePermissions";
import { EffettoPrezzo } from "../EffettoPrezzo";
import { TotaleLavori } from "./TotaleLavori";
import { effettoSulPrezzo, useRigheCollegate } from "@/lib/planimetrie/effettoPrezzo";
import { calcolaQuantita } from "../../../../shared/planimetrie/quantita.ts";
import type { SorgenteDocumentoPianta } from "../ConfrontoDocumentoPianta";
import { Vista3DPigra } from "../Vista3DPigra";
import { pianiDaPlanimetria, type PianoPer3D } from "@/lib/planimetrie/tred";
import type { Vista } from "./comandi";
import { eVistaClienteChat, type VistaClienteChat, type RenderCasaChat } from "./comandiChat";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const RenderCasaDialog = lazy(() => import("./RenderCasaDialog"));

const ICONE_STATO = { chat: MessageSquare, salvando: Loader2, modificata: CircleDot, salvata: Check } as const;
/** Lo stato del salvataggio accanto a «Salva». Larghezza fissa: cambiando frase i pulsanti restano fermi. */
function StatoSalvataggio({ stato, testo }: { stato: keyof typeof ICONE_STATO; testo: string }) {
  const Icona = ICONE_STATO[stato];
  return <p role="status" title={testo} className={cn("flex shrink-0 items-center justify-end gap-1.5 text-xs font-medium lg:min-w-[10rem]",
    stato === "salvata" ? "text-emerald-700 dark:text-emerald-400" : stato === "modificata" ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground")}>
    <Icona className={cn("size-4 shrink-0", stato === "salvando" && "motion-safe:animate-spin")} aria-hidden="true" /><span className="max-lg:sr-only">{testo}</span>
  </p>;
}

interface Props {
  companyId: string;
  titoloPagina: string;
  sottotitoloPagina?: string;
  /** Dove porta la freccia: un indirizzo, o come costruirlo dal piano e dal disegno in cui si è adesso. */
  indietro?: string | ((livelloId: string | undefined, ambito: string) => string);
  tornaDopoSalvataggio?: string;
  /** La pianta da aprire; senza, una pianta vuota. */
  iniziale?: Planimetria;
  impiantiIniziali?: boolean;
  livelloIniziale?: string;
  propostaIniziale?: string;
  vistaIniziale?: Vista;
  verificaIniziale?: string;
  muroIniziale?: string;
  /** Pianta già salvata: si aggiunge una versione. Senza: si crea al primo salvataggio. */
  planimetriaId?: string;
  versioneAttesa?: number;
  /** Per una pianta nuova: il nome proposto. */
  titoloProposto?: string;
  /** Per una pianta nuova: a cosa è collegata (es. la commessa di un'unità). */
  collegamenti?: AssociazioniPlanimetria;
  /** Da dove viene la pianta (per la prima versione salvata). */
  origine?: OrigineVersione;
  /** Perché adesso non si salva (es. la rilettura del documento, che sta per sostituire questo disegno). */
  bloccoSalvataggio?: string;
  /** Frasi da mostrare sopra il disegno (es. «controlla le misure del bagno»). */
  avvisi?: string[];
  /** Un riquadro sopra il disegno, per esempio la conferma della scala. */
  sopra?: ReactNode;
  sorgenteDocumento?: SorgenteDocumentoPianta;
  tavoleDaRicalcare?: Readonly<Record<string, File>>;
  onSalvata?: (salvataggio: { id: string; versione: number; documento: Planimetria }) => void;
  onModificaDisegno?: (documento: Planimetria) => void;
  nelComputo?: Pick<ComponentProps<typeof EditorPlanimetria>, "ambitoComputo" | "inSilvio" | "onSelezione" | "controlli" | "onPropostaComputo" | "onRivediNelComputo" | "puoRivedereNelComputo"> & {
    modifica: boolean;
    annulla?: () => void;
    onStatoChat?: (occupata: boolean) => void;
  };
}

export function EditorConSalvataggio({
  companyId,
  titoloPagina,
  sottotitoloPagina,
  indietro,
  tornaDopoSalvataggio,
  iniziale,
  impiantiIniziali,
  livelloIniziale,
  propostaIniziale,
  vistaIniziale,
  verificaIniziale, muroIniziale,
  planimetriaId: idDiApertura,
  versioneAttesa,
  titoloProposto = "",
  collegamenti,
  origine = "manuale",
  avvisi: avvisiPassati,
  sopra,
  bloccoSalvataggio,
  sorgenteDocumento,
  tavoleDaRicalcare,
  onSalvata,
  onModificaDisegno,
  nelComputo,
}: Props) {
  const tr = useT();
  const navigate = useNavigate();
  // La pianta creata da questa pagina al primo salvataggio, col piano e la variante che si guardavano.
  const [creataQui, setCreataQui] = useState<{ id: string; livelloId?: string; ambito: string } | null>(null);
  const planimetriaId = idDiApertura ?? creataQui?.id;
  /** Subito aggiornato, anche prima del ridisegno: un secondo «Salva» non deve creare una seconda pianta. */
  const idSalvata = useRef(idDiApertura);
  // Avvisi e riquadri della lettura valgono finché la pianta non esiste: da salvata la testata è la sua.
  const avvisi = creataQui ? [] : avvisiPassati ?? [];
  const queryClient = useQueryClient();
  const ricalcoArchivio = useMemo(() => archivioRicalco(companyId), [companyId]);
  const urlTavole = useRef(new Map<string, string>());
  useEffect(() => {
    const urls = urlTavole.current;
    return () => { urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear(); };
  }, [tavoleDaRicalcare]);
  const ricalcoEditor = useMemo(() => {
    if (!tavoleDaRicalcare) return ricalcoArchivio;
    return {
      ...ricalcoArchivio,
      url: (percorso: string) => {
        const tavola = Object.hasOwn(tavoleDaRicalcare, percorso) ? tavoleDaRicalcare[percorso] : null;
        if (!tavola) return ricalcoArchivio.url(percorso);
        const url = urlTavole.current.get(percorso) ?? URL.createObjectURL(tavola);
        urlTavole.current.set(percorso, url);
        return Promise.resolve(url);
      },
    };
  }, [ricalcoArchivio, tavoleDaRicalcare]);
  const [titolo, setTitolo] = useState(titoloProposto);
  const [salvando, setSalvando] = useState(false);
  const salvataggioInCorso = useRef(false);
  // Schermo intero: sul tablet il menu e la testata della pagina tolgono metà del disegno.
  const [intero, setIntero] = useState(() => !!planimetriaId && !nelComputo && window.innerWidth >= 768);
  useEffect(() => {
    if (!intero) return;
    let attesaEsc: ReturnType<typeof setTimeout> | undefined;
    const esci = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented
        || (e.target instanceof Element && e.target.closest("input, textarea, select, [role=dialog], [role=listbox], [role=menu], [aria-expanded=true]"))
        || document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], [data-state="open"][role="combobox"]')) return;
      // L'editor ascolta lo stesso tasto e si registra dopo di noi: prima finisce la parete, lascia lo
      // strumento e toglie la selezione. Dallo schermo intero si esce solo se Esc non gli serviva.
      clearTimeout(attesaEsc);
      attesaEsc = setTimeout(() => { if (!e.defaultPrevented) setIntero(false); }, 0);
    };
    window.addEventListener("keydown", esci);
    return () => { clearTimeout(attesaEsc); window.removeEventListener("keydown", esci); };
  }, [intero]);
  // utente in sola lettura: la pianta si guarda, non si salva (il database lo rifiuterebbe comunque)
  const permessi = usePermissions();
  const { solaLettura, canViewPreventivi, canEditPreventivi } = permessi;
  const puoModificareDisegno = !solaLettura && (nelComputo?.modifica ?? true);
  const { user, effectiveCompany } = useAuth();
  const [conflitto, setConflitto] = useState<string | null>(null);
  const [unione,impostaUnione]=useState<{doc:Planimetria;numero:number}>();
  const [live, cambiaLive] = useState(false);
  const [unendo,attendiUnione]=useState(false);
  const versioneBase = useRef(versioneAttesa);
  const [versioneSalvata, setVersioneSalvata] = useState(versioneAttesa);
  const avvisaVersione = useCallback(()=>setConflitto(MESSAGGIO_CONFLITTO),[]);
  useVersioneRemota(planimetriaId, companyId, versioneSalvata, salvando || !!conflitto, avvisaVersione, live);
  const { altraScheda, pubblica } = useAltreSchede(companyId, planimetriaId, versioneBase, () => setConflitto(MESSAGGIO_CONFLITTO));
  useEffect(() => {
    if (versioneAttesa !== undefined && versioneAttesa > (versioneBase.current ?? 0)) setConflitto(MESSAGGIO_CONFLITTO);
  }, [versioneAttesa]);
  const salvataNellEditor = useRef("");
  const documento = useRef<Planimetria | null>(null);
  const controlliEditor = useRef<ControlliEditorPlanimetria>(null);
  // Serve anche a schermo, per il costo della variante e per il ritorno alla scheda: uno stato, e il suo riferimento per chi salva.
  const [dove, setDove] = useState<{ livelloId?: string; ambito: string }>({ livelloId: livelloIniziale, ambito: propostaIniziale ? `progetto:${propostaIniziale}` : "fatto" });
  const contesto = useRef(dove);
  const cambiaContesto = useCallback((livelloId: string | undefined, ambito: string) => { contesto.current = { livelloId, ambito }; setDove(contesto.current); }, []);
  const ritorno = creataQui ? percorsiPlanimetrie.pianta(creataQui.id, dove.livelloId, dove.ambito)
    : typeof indietro === "function" ? indietro(dove.livelloId, dove.ambito) : indietro;

  const sorgenteCaricata = useRef<Promise<string> | null>(null);
  const tavoleCaricate = useRef(new Map<string, Promise<string>>());
  const [modificata, setModificata] = useState(!planimetriaId && !!iniziale);
  const [affiancata3D, setAffiancata3D] = useState(false);
  const bottoneAnteprima3D = useRef<HTMLButtonElement>(null);
  const [anteprima3D, setAnteprima3D] = useState<{ piani: PianoPer3D[]; vista: Vista; ambito: string; livelloId?: string; cliente?: VistaClienteChat } | null>(null);
  const [renderCasa, setRenderCasa] = useState<{ documento: Planimetria; vista: Vista; propostaId: string; modo: RenderCasaChat } | null>(null);
  const [anteprimaChat, setAnteprimaChat] = useState(false);

  const nuova = !planimetriaId;
  // Creata qui e rimasta aperta: «torna all'elenco» non vale più, il ritorno a una commessa sì.
  const tornaDopo = creataQui && tornaDopoSalvataggio === percorsiPlanimetrie.elenco ? undefined : tornaDopoSalvataggio;

  // Effetto sul prezzo: le quantità si ricalcolano poco dopo l'ultima modifica, non a ogni tratto.
  const collegate = useRigheCollegate(nelComputo ? undefined : planimetriaId);
  const [perPrezzo, setPerPrezzo] = useState<Planimetria | null>(null);
  // Com'era la pianta all'apertura: il costo della variante si confronta con quello.
  const [allApertura, setAllApertura] = useState<Planimetria | null>(null);
  const attesa = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (attesa.current) clearTimeout(attesa.current); }, []);
  const effetti = useMemo(
    () => (perPrezzo && collegate.data?.length ? effettoSulPrezzo(collegate.data, calcolaQuantita(perPrezzo)) : []),
    [perPrezzo, collegate.data],
  );
  const suCambio = useCallback((p: Planimetria) => {
    if (documento.current === p) return;
    const apertura = documento.current === null;
    documento.current = p;
    if (attesa.current) clearTimeout(attesa.current);
    attesa.current = setTimeout(() => setPerPrezzo(p), 400);
    setAllApertura((prima) => prima ?? p);
    // il primo arriva all'apertura: non è una modifica
    if (apertura) salvataNellEditor.current = JSON.stringify(p);
    else {
      setModificata(!planimetriaId && !!iniziale || JSON.stringify(p) !== salvataNellEditor.current);
      onModificaDisegno?.(p);
    }
  }, [onModificaDisegno, planimetriaId, iniziale]);

  // Protegge anche «Indietro» e le altre voci del menu dell'app.
  useSettingsDraftGuard(!nelComputo && modificata);
  const onStatoChat = nelComputo?.onStatoChat;
  const cambiaStatoChat = useCallback((occupata: boolean) => {
    setAnteprimaChat(occupata);
    onStatoChat?.(occupata);
  }, [onStatoChat]);

  function apri3DCompleto(corrente: Planimetria, vista: Vista, propostaId: string, livelloId?: string, cliente?: VistaClienteChat) {
    setAnteprima3D({ piani: pianiDaPlanimetria(corrente, vista === "progetto" ? propostaId : undefined), vista, livelloId,
      ambito: vista === "progetto" ? "progetto:" + propostaId : "fatto", cliente });
  }

  const chiudiAffiancata3D = () => {
    setAffiancata3D(false);
    bottoneAnteprima3D.current?.focus({ preventScroll: true });
  };

  const apriCosti = async (destinazione: "studio" | "computo", idPianta: string, versione: number, contestoSalvato: typeof contesto.current) => {
    const fonte = { planimetriaId: idPianta, versione, varianteId: contestoSalvato.ambito.slice(9) };
    if (destinazione === "computo" && canEditPreventivi && user) {
      try {
        const { id } = await apriComputoDaVariante(companyId, user.id, fonte, permessi);
        navigate(`/azienda/marketing/preventivi/computo?${new URLSearchParams({ bozza: id, esistente: "1", fase: "3" })}`);
        return;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : tr("Il computo della variante non è disponibile."));
      }
    }
    navigate(percorsoVariantePlanimetria(fonte, { studio: true, livello: contestoSalvato.livelloId }));
  };

  const salva = async (destinazione?: "studio" | "computo") => {
    if (!documento.current || salvataggioInCorso.current || !puoModificareDisegno || anteprimaChat || conflitto || bloccoSalvataggio) return;
    salvataggioInCorso.current = true;
    setSalvando(true);
    const idPianta = idSalvata.current;
    // Riaprire il computo della stessa versione non deve creare una nuova versione né una seconda bozza.
    if (destinazione && !onSalvata && idPianta && versioneBase.current && !modificata &&
        contesto.current.ambito.startsWith("progetto:") && JSON.stringify(documento.current) === salvataNellEditor.current) {
      try {
        await apriCosti(destinazione, idPianta, versioneBase.current, contesto.current);
      } finally {
        salvataggioInCorso.current = false;
        setSalvando(false);
      }
      return;
    }
    const fonte = documento.current;
    let daSalvare = fonte;
    const ambitoSalvato = contesto.current;
    try {
      if (tavoleDaRicalcare) {
        const livelli = [];
        for (const piano of daSalvare.livelli) {
          const ricalco = piano.ricalco;
          const tavola = ricalco && Object.hasOwn(tavoleDaRicalcare, ricalco.percorso) ? tavoleDaRicalcare[ricalco.percorso] : null;
          if (!ricalco || !tavola) { livelli.push(piano); continue; }
          const caricamento = tavoleCaricate.current.get(ricalco.percorso) ?? ricalcoArchivio.carica(tavola);
          tavoleCaricate.current.set(ricalco.percorso, caricamento);
          try {
            livelli.push({ ...piano, ricalco: { ...ricalco, percorso: await caricamento } });
          } catch (error) {
            tavoleCaricate.current.delete(ricalco.percorso);
            throw error;
          }
        }
        daSalvare = { ...daSalvare, livelli };
      }
      if (sorgenteDocumento && daSalvare.letturaDocumento && !daSalvare.letturaDocumento.sorgente) {
        sorgenteCaricata.current ??= ricalcoArchivio.carica(new File([sorgenteDocumento.file], sorgenteDocumento.nome, { type: sorgenteDocumento.file.type }));
        let percorso: string;
        try { percorso = await sorgenteCaricata.current; } catch (e) { sorgenteCaricata.current = null; throw e; }
        daSalvare = { ...daSalvare, letturaDocumento: { ...daSalvare.letturaDocumento, sorgente: { percorso, nome: sorgenteDocumento.nome.slice(0, 250), ...(sorgenteDocumento.foglio ? { foglio: sorgenteDocumento.foglio } : {}) } } };
      }
    } catch (e) { salvataggioInCorso.current = false; setSalvando(false); toast.error(e instanceof Error ? e.message : tr("Tavola non salvata. Riprova.")); return; }
    const esito = await salvaPianta(
      { crea: creaPlanimetria, salva: salvaNuovaVersione },
      {
        companyId,
        documento: daSalvare,
        planimetriaId: idPianta,
        titolo,
        versioneAttesa: versioneBase.current,
        // la prima versione dice da dove viene la pianta (a mano, dall'AI…); le successive sono modifiche a mano
        origine: idPianta ? "manuale" : origine,
        collegamenti,
      },
    );
    if (esito.ok === false) {
      salvataggioInCorso.current = false;
      setSalvando(false);
      if (esito.conflitto) setConflitto(esito.messaggio);
      else toast.error(esito.messaggio);
      return;
    }
    versioneBase.current = esito.versione;
    setVersioneSalvata(esito.versione);
    if (esito.creata) {
      idSalvata.current = esito.id;
      if (!onSalvata && !nelComputo) {
        // Si resta nello stesso editor: ricaricando, o tornando indietro, si apre la pianta appena creata.
        setCreataQui({ id: esito.id, ...ambitoSalvato });
        window.history.replaceState(window.history.state, "", percorsiPlanimetrie.modifica(esito.id, ambitoSalvato.livelloId, ambitoSalvato.ambito));
      }
    }
    salvataNellEditor.current = JSON.stringify(fonte);
    const cambiataDurante = documento.current !== fonte && JSON.stringify(documento.current) !== salvataNellEditor.current;
    setModificata(cambiataDurante);
    pubblica();
    // non si aspetta il ricaricamento: si torna subito alla scheda, che rilegge da sola i dati segnati come vecchi
    void queryClient.invalidateQueries({ queryKey: chiaviPlanimetrie.tutte });
    const differenza = effetti.reduce((t, e) => t + e.totale, 0);
    toast.success(esito.creata ? tr("Pianta salvata") : tr("Pianta salvata (versione {versione})", { versione: String(esito.versione ?? "") }), effetti.length ? {
      description: tr(effetti.length === 1 ? "Un computo collegato cambia di {importo}: aggiornalo dalla commessa («La pianta è cambiata»)." : "{n} computi collegati cambiano di {importo}: aggiornalo dalla commessa («La pianta è cambiata»).", { n: effetti.length, importo: new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", signDisplay: "exceptZero" }).format(differenza) }),
      duration: 10_000,
    } : undefined);
    try {
      if (cambiataDurante) return;
      if (onSalvata) {
        onSalvata({ id: esito.id, versione: esito.versione, documento: daSalvare });
        return;
      }
      if (destinazione && ambitoSalvato.ambito.startsWith("progetto:")) {
        await apriCosti(destinazione, esito.id, esito.versione, ambitoSalvato);
        return;
      }
      if (tornaDopoSalvataggio && tornaDopoSalvataggio !== percorsiPlanimetrie.elenco) navigate(percorsoProgettoAssociato(esito.id, tornaDopoSalvataggio));
    } finally {
      salvataggioInCorso.current = false;
      setSalvando(false);
    }
  };

  const sincronizza = useRef<()=>void>(()=>{});
  const salvaCorrente = useRef<(() => void) | undefined>(undefined);
  useEffect(() => { salvaCorrente.current = () => {
    if (modificata && !nuova && !nelComputo && !onSalvata && !tornaDopo && (!altraScheda||live) && !conflitto && !unendo) void salva();
  }; });
  useEffect(() => {
    if(!live){
      const t=window.setInterval(()=>salvaCorrente.current?.(),60000);
      return ()=>window.clearInterval(t);
    }
    let ultimo=Date.now();
    const attivita=()=>{ultimo=Date.now();};
    const eventi=["pointerdown","pointerup","keydown","input"] as const;
    eventi.forEach(e=>window.addEventListener(e,attivita,true));
    const t=window.setInterval(()=>{
      if(Date.now()-ultimo<1500||document.hidden||document.querySelector("input:focus,textarea:focus,[contenteditable=true]:focus,[role=dialog],:active:is(canvas,svg,svg *)"))return;
      sincronizza.current();
    },3000);
    return ()=>{window.clearInterval(t);eventi.forEach(e=>window.removeEventListener(e,attivita,true));};
  }, [live]);

  // Dal totale e dagli interventi si va ai costi con lo stesso salvataggio e gli stessi motivi di attesa.
  const passaggioCosti: PassaggioCosti | undefined = effectiveCompany?.id === companyId && !nelComputo && !onSalvata && puoModificareDisegno && canViewPreventivi && canEditPreventivi && user ? {
    blocco: conflitto ? "Ricarica la versione aggiornata prima di continuare."
      : bloccoSalvataggio ? bloccoSalvataggio
      : salvando ? "Salvataggio in corso…"
      : nuova && !titolo.trim() ? "Torna alla pianta e dai un nome al progetto prima di continuare."
      : undefined,
    continua: destinazione => void salva(destinazione),
  } : undefined;

  const possibileLive=!!planimetriaId && !nelComputo && !onSalvata && !tornaDopo && puoModificareDisegno;
  useEffect(()=>{
    sincronizza.current=()=>{
      if(!possibileLive || !live || anteprimaChat || unendo || salvando || salvataggioInCorso.current || bloccoSalvataggio)return;
      if(conflitto)void integra(true);
      else salvaCorrente.current?.();
    };
  });
  async function integra(automatica=false){
    const corrente=documento.current;
    const base=salvataNellEditor.current;
    if(!planimetriaId||!corrente||!base||salvando||unendo||!versioneBase.current)return;
    attendiUnione(true);
    try{
      const {unisciPiani}=await import("@/lib/planimetrie/unisciPiani");
      const {riga,versione}=await caricaPlanimetria(planimetriaId);
      if(riga.company_id!==companyId||versione.numero<=versioneBase.current||documento.current!==corrente||base!==salvataNellEditor.current){
        throw new Error("Versione o disegno cambiati. Riprova il confronto.");
      }
      if(automatica && (salvataggioInCorso.current || document.querySelector("input:focus,textarea:focus,[role=dialog]")))return;
      const doc=modificata ? unisciPiani(JSON.parse(base),corrente,versione.documento) : versione.documento;
      salvataNellEditor.current=JSON.stringify(versione.documento);
      versioneBase.current=versione.numero;
      setVersioneSalvata(versione.numero);
      impostaUnione({doc,numero:versione.numero});
      setConflitto(null);
      suCambio(doc);
      if(!automatica)toast.success("Unione aperta nell’editor. Verifica e salva le modifiche.");
    }catch(e){
      if(automatica)cambiaLive(false);
      toast.error(e instanceof Error?e.message:"Impossibile rileggere il progetto.");
    }
    finally{attendiUnione(false);}
  }
  const statoPianta = anteprimaChat ? tr("Anteprima della chat") : modificata ? tr("Modifiche da salvare") : nuova ? "" : tr("Versione salvata");
  const azioni = (
    <>
      {nuova && (
        <Input
          aria-label={tr("Nome della pianta")}
          disabled={salvando}
          value={titolo}
          maxLength={200}
          placeholder={tr("Nome della planimetria")}
          className="h-9 w-56 bg-muted/25 max-md:w-0 max-md:min-w-28 max-md:flex-1"
          onChange={(e) => setTitolo(e.target.value)}
        />
      )}
      {!nelComputo && <Button variant="outline" size="icon" className={intero ? "h-9 w-9" : "h-9 w-9 max-md:hidden"} aria-label={intero ? tr("Esci da schermo intero") : tr("Schermo intero")} title={intero ? tr("Esci da schermo intero (Esc)") : tr("Schermo intero")} onClick={() => setIntero((v) => !v)}>
        {intero ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </Button>}
      {!nelComputo && iniziale?.riferimenti?.note && <Popover>
        <PopoverTrigger asChild><Button type="button" variant="outline" size="icon" className="h-9 w-9 max-md:hidden" aria-label={tr("Appunti della pianta")} title={tr("Appunti della pianta")}><StickyNote className="h-4 w-4" aria-hidden="true" /></Button></PopoverTrigger>
        <PopoverContent align="end" className="w-96 max-w-[calc(100vw-1rem)] text-sm">
          <p className="font-medium">{tr("Appunti della pianta")}</p>
          <p className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-muted-foreground">{iniziale.riferimenti.note}</p>
        </PopoverContent>
      </Popover>}
      {!nelComputo && planimetriaId && versioneSalvata && user && <CommentiPianta id={planimetriaId} versione={versioneSalvata}
        utente={user.id} modifica={puoModificareDisegno && !conflitto} contesto={"Editor · "+(allApertura?.livelli.find(l=>l.id===dove.livelloId)?.nome ?? titolo)}/>}
      {!nelComputo && <EffettoPrezzo effetti={effetti} collegati={collegate.data?.length ?? 0} />}
      {!nelComputo && companyId && perPrezzo && allApertura && <TotaleLavori documento={allApertura} proposta={perPrezzo} ambito={dove.ambito} companyId={companyId}
        onLavori={puoModificareDisegno && !anteprimaChat ? () => controlliEditor.current?.apriLavori() : undefined} costi={anteprimaChat ? undefined : passaggioCosti} />}
      {/* Sul telefono resta la sola icona: il nome della pianta ha bisogno di quello spazio. I bottoni
          della testata sono alti 40 px come quelli della barra (min-h: batte la regola mobile dei 32 px). */}
      <Button ref={bottoneAnteprima3D} size="sm" variant={affiancata3D ? "secondary" : "outline"} aria-pressed={affiancata3D} aria-label={tr("Anteprima 3D")}
        onClick={() => setAffiancata3D(aperta => !aperta)} disabled={salvando} className="gap-2 max-md:min-h-10 max-md:min-w-10 max-md:px-2.5" title={tr("Mostra la pianta e il 3D insieme")}>
        <Box className="h-4 w-4" aria-hidden="true" /> <span className="max-md:hidden">{tr("Anteprima 3D")}</span>
      </Button>
      {nelComputo?.annulla && modificata && <Button type="button" variant="ghost" size="sm" className="max-md:min-h-10" disabled={salvando || anteprimaChat} onClick={nelComputo.annulla}>{tr("Annulla modifiche")}</Button>}
      {possibileLive && <Button size="sm" variant={live?"default":"outline"} aria-pressed={live} disabled={unendo}
        title="Salva e integra le revisioni dopo una pausa. Ogni unione riapre il disegno e azzera Annulla."
        onClick={()=>{if(!live)toast.info("Cursore condiviso con gli editor della stessa vista. Le revisioni vengono salvate e unite dopo una pausa. L’unione azzera la cronologia locale di Annulla.");cambiaLive(!live);}}>
        {live ? "In diretta · v"+versioneSalvata : "Modifica simultanea"}
      </Button>}
      {!nelComputo && statoPianta && <StatoSalvataggio stato={anteprimaChat ? "chat" : salvando ? "salvando" : modificata ? "modificata" : "salvata"} testo={salvando ? tr("Salvataggio in corso…") : statoPianta} />}
      {puoModificareDisegno && !nelComputo?.onRivediNelComputo && <Button size="sm" className="max-md:min-h-10" onClick={() => void salva()} disabled={unendo || salvando || !!conflitto || !!bloccoSalvataggio || anteprimaChat || (!modificata && !nuova) || (nuova && !titolo.trim())}
        title={anteprimaChat ? tr("Applica o scarta la proposta prima di salvare") : bloccoSalvataggio ? tr(bloccoSalvataggio) : undefined}>
        {salvando ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Save className="h-4 w-4" />}
        {nelComputo ? tr("Salva pianta") : tr("Salva")}
      </Button>}
    </>
  );
  return (
    // Sul telefono l'«after» non occupa posto: quando verifiche o chat allungano l'editor oltre la pagina, lascia scorrere la sua fine sopra il menu in fondo.
    <div data-silvio-editor={intero && !nelComputo ? "planimetria" : undefined} className={nelComputo ? "quote-wizard-ai-project-editor flex min-w-0 flex-col gap-2" : intero ? "fixed inset-0 z-50 flex flex-col gap-2 bg-background p-3 max-lg:overflow-y-auto" : "flex flex-col gap-3 pb-2 md:h-[calc(100dvh-7rem)] md:min-h-[600px] md:[--zoom-destra:4.5rem] max-md:h-[calc(100dvh-11.5rem)] max-md:min-h-[420px] max-md:gap-2 max-md:after:-mt-2 max-md:after:mb-[calc(-7rem-env(safe-area-inset-bottom))] max-md:after:h-[calc(7rem+env(safe-area-inset-bottom))] max-md:after:shrink-0"}>
      {nelComputo ? <div className="flex flex-wrap items-center justify-between gap-2">
        {statoPianta && (!nelComputo.inSilvio || anteprimaChat || modificata) && <p role="status" className="text-xs text-muted-foreground">{statoPianta}</p>}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">{azioni}</div>
      </div> : <div className="shrink-0 rounded-xl border bg-background px-2 py-1.5 shadow-sm">
        <TestataPlanimetrie compatta titoloSoloComputer={nuova} indietro={ritorno}
          titolo={creataQui ? titolo.trim() : titoloPagina}
          sottotitolo={creataQui ? undefined : sottotitoloPagina || undefined} azioni={azioni} />
      </div>}

      {altraScheda && !live && !conflitto && <p role="status" className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-950 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100">{tr("Questo progetto è aperto in un’altra scheda. Il salvataggio automatico è sospeso.")}</p>}
      {conflitto && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{conflitto}</span>
          {modificata && !nelComputo && !onSalvata && !creataQui && !anteprimaChat && puoModificareDisegno && <>
            <Button size="sm" disabled={unendo||salvando} onClick={()=>void integra()}>Unisci piani, varianti o annotazioni distinte</Button>
            <Button size="sm" variant="outline" onClick={async()=>{
              const {scaricaBlob}=await import("@/components/orders/generali/vendita/scarica");
              if(documento.current)scaricaBlob(new Blob([JSON.stringify(documento.current)],{type:"application/json"}),"pianta-locale-v"+versioneSalvata+".json");
            }}>Scarica copia locale</Button>
            <p className="text-xs">L’unione riapre il disegno e azzera la cronologia locale di Annulla. Oggetti distinti sulla stessa variante si possono unire. Modifiche allo stesso oggetto, alla stessa parete o alla stessa rete richiedono una verifica.</p>
          </>}
          <Button size="sm" variant="outline" disabled={unendo} onClick={() => window.location.reload()}>
            <RotateCcw className="mr-2 h-4 w-4" /> {tr("Ricarica")}
          </Button>
        </div>
      )}

      {avvisi.length > 0 && (
        <div className="flex gap-2 rounded-md border border-orange-200 bg-orange-50 p-3 text-sm text-orange-950 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <ul className="space-y-0.5">
            {avvisi.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Rileggere o confermare la scala riapre l'editor da capo: mentre si salva non si può, o la pianta nascerebbe due volte. */}
      {!creataQui && sopra && <fieldset disabled={salvando} className="contents">{sopra}</fieldset>}

      <SessionePianta.Provider value={live && possibileLive && planimetriaId ? JSON.stringify([planimetriaId,JSON.stringify([dove.livelloId,dove.ambito])]) : null}>
      <EditorPlanimetria key={unione?.numero??"inizio"} menuDiFianco={!nelComputo && !intero} impiantiIniziali={impiantiIniziali} companyId={companyId} planimetriaId={planimetriaId} className={nelComputo ? "quote-wizard-ai-project-canvas h-[min(56dvh,575px)] min-h-[440px]" : "min-h-0 flex-1 md:min-h-[480px]"} piantaIniziale={unione?.doc??iniziale} livelloIniziale={unione?dove.livelloId:livelloIniziale} propostaIniziale={unione?(dove.ambito.startsWith("progetto:")?dove.ambito.slice(9):undefined):propostaIniziale}
        verificaIniziale={verificaIniziale} muroIniziale={muroIniziale} vistaIniziale={vistaIniziale}
        memoriaVista={planimetriaId && !nelComputo ? chiaveVista(companyId, planimetriaId) : undefined}
        onChange={suCambio} onContesto={cambiaContesto} onAnteprimaChat={cambiaStatoChat} ricalco={ricalcoEditor} sorgenteDocumento={sorgenteDocumento}
        ambitoComputo={nelComputo?.ambitoComputo} inSilvio={nelComputo?.inSilvio} onSelezione={nelComputo?.onSelezione} controlli={nelComputo ? nelComputo.controlli : controlliEditor}
        onPropostaComputo={nelComputo?.onPropostaComputo} onRivediNelComputo={nelComputo?.onRivediNelComputo} puoRivedereNelComputo={nelComputo?.puoRivedereNelComputo}
        anteprima3DAperta={affiancata3D} onChiudiAnteprima3D={chiudiAffiancata3D}
        onApri3DCompleto={apri3DCompleto}
        consentiListinoChat={canViewPreventivi} consentiComputoChat={!nelComputo && canEditPreventivi && !!user}
        passaggioCosti={passaggioCosti}
        onSalvaDaChat={!nelComputo && (!nuova || titolo.trim()) && !salvando ? destinazione => void salva(destinazione) : undefined}
        onVisteChat={(tipo, documento, vista, propostaId, livelloId) => {
          if (tipo === "3d") setAffiancata3D(true);
          else if (eVistaClienteChat(tipo)) apri3DCompleto(documento, vista, propostaId, livelloId, tipo);
          else setRenderCasa({ documento, vista, propostaId, modo:tipo });
        }}
        soloVista={!puoModificareDisegno || (salvando && !!nelComputo) || undefined} />
      </SessionePianta.Provider>
      {anteprima3D?.piani.length ? (
        <Dialog open onOpenChange={(open) => { if (!open) setAnteprima3D(null); }}>
          <DialogContent className="max-h-[94dvh] max-w-6xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{tr("Anteprima 3D della pianta")}</DialogTitle>
              <DialogDescription>{tr("Esplora la geometria corrente e controlla l’allineamento dei piani.")}</DialogDescription>
            </DialogHeader>
            <Vista3DPigra piante={(anteprima3D.piani.find(p => p.id === anteprima3D.livelloId) ?? anteprima3D.piani[0]).piante}
              piani={anteprima3D.piani} livelloIniziale={anteprima3D.livelloId} versione={modificata || anteprimaChat ? undefined : versioneSalvata} edificioIniziale
              archivioRender={planimetriaId && versioneSalvata && !modificata && !anteprimaChat
                ? { planimetriaId, versione: versioneSalvata, ambito: anteprima3D.ambito } : undefined}
              archivioInquadrature={planimetriaId ? { planimetriaId, livelloId: anteprima3D.livelloId ?? anteprima3D.piani[0].id } : undefined}
              nomeFile={titolo.trim() || titoloPagina}
              vistaClienteRichiesta={anteprima3D.cliente}
              onChiudiVistaCliente={() => { if (anteprima3D.cliente) setAnteprima3D(null); }}
              vistaIniziale={anteprima3D.vista} />
          </DialogContent>
        </Dialog>
      ) : null}
      {renderCasa && <Suspense fallback={<p role="status" className="sr-only">{tr("Apro i render della casa…")}</p>}>
        <RenderCasaDialog {...renderCasa} onChiudi={() => setRenderCasa(null)} />
      </Suspense>}
    </div>
  );
}
