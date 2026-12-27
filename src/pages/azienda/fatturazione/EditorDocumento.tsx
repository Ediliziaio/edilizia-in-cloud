import {OriginaleEstero} from "@/components/fatturazione/OriginaleEstero";
import { formatCurrency } from "@/lib/formatters";
import { EditorFatturaRiferimento } from "./editor/EditorFatturaRiferimento";
import { useDeferredValue, useEffect, useRef, useMemo, useState, useCallback } from "react";
import { useParams, useSearchParams, useNavigate, useLocation, type To, type NavigateOptions } from "react-router-dom";
import { Loader2, AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  useDocumentoFiscale,
  mapRow,
  rileggiDocumentoFiscale,
  useCreateDocumento,
  useDuplicaDocumentoBozza,
  useEmittiDocumento,
  useDeleteDocumento,
} from "@/hooks/useDocumentiFiscali";
import { supabase } from "@/integrations/supabase/client";
import { downloadNativePDF } from "@/lib/fatturazione/generatePDF";
import { scaricaXmlFattura } from "@/lib/fatturazione/scaricaXml";
import { faseSdi } from "@/lib/fatturazione/sdiCassetto";
import { emessaMaiUscita } from "@/lib/fatturazione/correggibile";
import { PERCORSO_FATTURE_IN_BOZZA, TIPI_ELENCO_FATTURE } from "@/lib/fatturazione/filtriDocumenti";
import { useInvioSdi, useAggiornaStatoSdi } from "@/hooks/useInvioSdi";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { convertiProformaInFattura } from "@/lib/fatturazione/proforma";
import { datiCopiaDocumento, siPuoDuplicare, type RichiestaCopiaDocumento } from "@/lib/fatturazione/duplicaDocumento";
import { datiFatturaDaDdt } from "@/lib/fatturazione/fatturaDaDdt";
import { toast } from "sonner";
import { buildSavePayload, useEditorState } from "./editor/useEditorState";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { controllaDocumento, senzaIlleggibili } from "@/lib/fatturazione/numeriIlleggibili";
import { EditorTopBar } from "./editor/EditorTopBar";
import { ConflittoSalvataggioFattura } from "@/components/fatturazione/ConflittoSalvataggioFattura";
import { EditorClienteSection } from "./editor/EditorClienteSection";
import { EditorDatiDocumento } from "./editor/EditorDatiDocumento";
import { EditorRigheSection } from "./editor/EditorRigheSection";
import { EditorTotaliSection } from "./editor/EditorTotaliSection";
import { EditorPagamentoSection } from "./editor/EditorPagamentoSection";
import { EditorNoteSection } from "./editor/EditorNoteSection";
import { APRI_FATTURAZIONE_ELETTRONICA } from "./editor/EditorFatturazioneElettronicaSection";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { PreviewFattura } from "@/components/fatturazione/PreviewFattura";
import { FoglioFatturaAdattabile } from "@/components/fatturazione/FoglioFatturaAdattabile";
import { AnteprimaXmlFattura } from "@/components/fatturazione/AnteprimaXmlFattura";
import { useAuth } from "@/contexts/AuthContext";
import { PanelRight } from "lucide-react";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { TIPI_SDI } from "@/lib/fatturazione/sdiCassetto";
import { EditorPreviewDialog } from "./editor/EditorPreviewDialog";
import { EditorDDTOpzioniCard } from "./editor/EditorDDTOpzioniCard";
import { EditorDDTModelloCard } from "./editor/EditorDDTModelloCard";
import { EditorOrdineSection } from "./editor/EditorOrdineSection";
import { RipartizioneFatturaCommesse } from "./editor/RipartizioneFatturaCommesse";
import { isTipoVendita } from "@/lib/fatturazione/registroVendite";
import { APRI_RIFERIMENTI_PA, EditorCommessaRiferimentiSection } from "./editor/EditorCommessaRiferimentiSection";
import { useContestoControlliPa } from "@/hooks/useContestoControlliPa";
import { EditorFatturazioneElettronicaSection } from "./editor/EditorFatturazioneElettronicaSection";
import { EditorOpzioniAvanzateSection } from "./editor/EditorOpzioniAvanzateSection";
import { EditorContributiRitenuteSection } from "./editor/EditorContributiRitenuteSection";
import { EditorPersonalizzazioneSection } from "./editor/EditorPersonalizzazioneSection";
import { EditorSendEmailDialog } from "./editor/EditorSendEmailDialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import type { TipoDocumento, DocumentoFiscale } from "@/types/fatturazione";
import { sottoLarghezza } from "@/hooks/useSottoLarghezza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useBillingAuthorization } from "@/hooks/useBillingAuthorization";

// Un'istanza per documento: l'editor si inizializza una volta sola, e passando da
// un documento all'altro (Duplica, Converti) sarebbe rimasto sul primo, salvando lì.
export interface EditorDocumentoInPopup {
  id: string;
  chiudi: () => void;
  registraUscita: (gestore: (() => void) | null) => void;
}

export default function EditorDocumento({ popup }: { popup?: EditorDocumentoInPopup } = {}) {
  const { id: idPagina } = useParams();
  const id = popup?.id ?? idPagina;
  return <EditorDelDocumento key={id ?? "nuovo"} id={id} popup={popup} />;
}

/** Contorna per un momento la sezione del campo e porta alla sua riga, o al numero che non si legge. */
function vaiAlCampo(campo: string) {
  const sezione = campo.startsWith("righe") || campo === "sconto_globale_percentuale" ? "ed-righe"
    : campo === "fattura_riferimento" ? "ed-fattura-riferimento"
    : campo === "cliente" || campo === "codice_sdi" ? "ed-cliente"
    : campo === "scadenze" || campo === "scadenze_pagamento" ? "ed-pagamento"
    : campo === "sconto_globale" ? "ed-totali"
    : ["cig", "cup", "riferimenti_pa"].includes(campo) ? "ed-riferimenti-pa"
    : ["esigibilita_iva", "bollo_virtuale"].includes(campo) ? "ed-fe"
    : ["arrotondamento", "bollo_importo"].includes(campo) ? "ed-opzioni"
    : /^(cassa|ritenuta|rivalsa|altra_ritenuta)/.test(campo) ? "ed-contributi"
    : "ed-dati";
  if (sezione === "ed-fe") window.dispatchEvent(new Event(APRI_FATTURAZIONE_ELETTRONICA));
  if (sezione === "ed-riferimenti-pa") window.dispatchEvent(new Event(APRI_RIFERIMENTI_PA));
  const el = document.getElementById(sezione);
  if (!el) return;
  const riga = /^righe\[(\d+)\]/.exec(campo)?.[1];
  const punto = el.querySelector(riga ? `[data-riga="${riga}"]` : '[aria-invalid="true"]') ?? el;
  punto.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("ring-2", "ring-destructive/50", "rounded-lg");
  window.setTimeout(() => el.classList.remove("ring-2", "ring-destructive/50", "rounded-lg"), 1800);
}

function EditorDelDocumento({ id, popup }: { id?: string; popup?: EditorDocumentoInPopup }) {
  const t = useT();
  const billing = useBillingAuthorization(true);
  const [searchParams] = useSearchParams();
  const navigaPagina = useNavigate();
  const navigate = useCallback((destinazione: To | number, opzioni?: NavigateOptions) => {
    if (popup && destinazione === "/azienda/documenti") { popup.chiudi(); return; }
    if (typeof destinazione === "number") navigaPagina(destinazione);
    else navigaPagina(destinazione, opzioni);
  }, [navigaPagina, popup]);
  const isCreate = !id;
  const createdRef = useRef(false);
  const richiestaCopiaDiretta = useRef<RichiestaCopiaDocumento | null>(null);
  const copiaDirettaInCorso = useRef(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);

  const location = useLocation();
  const statoRotta = location.state as { prefilled?: Partial<DocumentoFiscale>; richiestaCopia?: RichiestaCopiaDocumento } | null;
  const prefilled = statoRotta?.prefilled;
  const richiestaCopia = statoRotta?.richiestaCopia;
  const tipoParam = (searchParams.get("tipo") ?? "fattura") as TipoDocumento;
  const ordineParam = searchParams.get("ordine");
  // Fatturare un rendiconto d'appalto: il documento nasce qui, e qui si chiude
  // l'aggancio — prima non esiste un id da agganciare. Vedi SalAppalto.tsx.
  const appaltoSalParam = searchParams.get("appalto_sal");
  const fromDdtParam = searchParams.get("from_ddt");
  // Creating a draft does not grant editing an already saved document. Keep
  // manual input local until the single create2/7 command when edit3 is absent.
  const localCreation = isCreate && !billing.pending && billing.scoped && !billing.edit && tipoParam!=="ddt"
    && (tipoParam==="nota_credito"?billing.credit:billing.create) && !richiestaCopia && !fromDdtParam && !appaltoSalParam;
  const localDocument=useMemo(()=>localCreation?mapRow({
    id:"",company_id:"",tipo:tipoParam,stato:"bozza",numero:"",numero_progressivo:0,anno:new Date().getFullYear(),
    data_emissione:`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,"0")}-${String(new Date().getDate()).padStart(2,"0")}`,
    righe:[],...prefilled,ordine_id:ordineParam??prefilled?.ordine_id,
  }):undefined,[localCreation,tipoParam,prefilled,ordineParam]);
  const localCreateInFlight=useRef(false);

  // Leave dialog state
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);

  // Fetch order data for pre-fill when creating from an order
  // We don't block document creation on this — it's optional pre-fill only
  const { data: ordineData, isFetched: ordineDataFetched } = useQuery({
    queryKey: ["order-prefill", ordineParam],
    enabled: isCreate && !!ordineParam,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, description, total_amount")
        .eq("id", ordineParam!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // La creazione e il riuso della fattura per il DDT sono decisi dal database.
  const { data: ddtData, isFetched: ddtFetched, isError: ddtErrore } = useQuery({
    queryKey: ["ddt-prefill", fromDdtParam],
    enabled: isCreate && !!fromDdtParam,
    retry: 1,
    queryFn: () => rileggiDocumentoFiscale(fromDdtParam!),
  });

  const createMutation = useCreateDocumento();
  const creaDocumento = createMutation.mutate;
  const { mutate: duplicaDocumento, mutateAsync: duplicaDocumentoAsync, isError: erroreCopia, isPending: copiaInCorso } = useDuplicaDocumentoBozza();
  const { data: loadedDoc, isLoading, isError: erroreLettura, refetch: rileggiEditor, isFetching: letturaInCorso } = useDocumentoFiscale(id);
  const emittiMutation = useEmittiDocumento();
  const deleteMutation = useDeleteDocumento();

  const apriCopiaPrecompilata = useCallback(() => {
    if (!richiestaCopia) return;
    duplicaDocumento({ dati: { ...prefilled, tipo: tipoParam }, richiesta: richiestaCopia }, {
      onSuccess: (doc) => navigate(`/azienda/documenti/${doc.id}`, { replace: true }),
    });
  }, [duplicaDocumento, navigate, prefilled, richiestaCopia, tipoParam]);

  // La rotta /nuovo crea il documento una volta, dopo aver letto i dati iniziali.
  useEffect(() => {
    if (!isCreate || createdRef.current || billing.pending || localCreation) return;
    // If ordine param specified, wait until the query has completed (success OR error)
    // but don't block forever — proceed after fetch attempt
    if (ordineParam && !ordineDataFetched) return;
    if (fromDdtParam && !ddtFetched) return;

    createdRef.current = true;

    if (richiestaCopia) {
      apriCopiaPrecompilata();
      return;
    }

    if (fromDdtParam && (ddtErrore || !ddtData)) {
      toast.error(t("DDT non letto: la fattura non è stata creata"));
      navigate(-1);
      return;
    }
    // Build prefilled data from order if available
    const mergedPrefill: Partial<DocumentoFiscale> = { ...prefilled, ...(ddtData ? datiFatturaDaDdt(ddtData) : {}) };
    if (ordineData && !mergedPrefill.note_documento) {
      mergedPrefill.note_documento = ordineData.description || undefined;
    }

    // I due valori soliti di una bolla nascono scritti, non solo accesi sullo schermo.
    if (tipoParam === "ddt") {
      mergedPrefill.ddt_porto ??= "Franco";
      mergedPrefill.ddt_vettore ??= { tipo: "mittente" };
    }

    creaDocumento(
      { tipo: tipoParam, ...mergedPrefill, daDdtId: fromDdtParam ?? undefined },
      {
        onSuccess: async (doc) => {
          if (appaltoSalParam) {
            const { error } = await (supabase as any).rpc("appalto_sal_collega_fattura", {
              p_sal_id: appaltoSalParam,
              p_documento_id: doc.id,
            });
            // La bozza è nata: se l'aggancio non riesce non si butta via il
            // documento, si dice che il rendiconto è rimasto scollegato.
            if (error) {
              toast.error(t("Fattura creata, ma non agganciata al rendiconto"), { description: error.message });
            }
          }
          const newUrl = fromDdtParam && doc.stato !== "bozza"
            ? `/azienda/documenti/${doc.id}/dettaglio`
            : ordineParam
            ? `/azienda/documenti/${doc.id}?ordine_link=${ordineParam}`
            : `/azienda/documenti/${doc.id}`;
          navigate(newUrl, { replace: true });
        },
        onError: (err) => {
          console.error("[EditorDocumento] Create mutation failed:", err);
          toast.error(t("Impossibile creare il documento"), {
            description: (err as Error).message,
          });
          createdRef.current = false;
          navigate(-1);
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creaDocumento, isCreate, tipoParam, ordineParam, ordineDataFetched, appaltoSalParam, fromDdtParam, ddtFetched, richiestaCopia, apriCopiaPrecompilata,billing.pending,localCreation]);

  const { state, dispatch, isSaving, lastSaved, isDirty, conflitto, puoSalvare, numeriDaCorreggere, saveNow } = useEditorState(localDocument??loadedDoc,
    !billing.scoped || loadedDoc?.tipo === "ddt" || billing.edit);
  const modificabile=localCreation||puoSalvare;
  const isBozza = state.stato === "bozza";
  // La fattura verso lo SDI (24/09/2026). Una scartata per l'Agenzia non è
  // emessa: si corregge qui (tranne numero e data) e si rimanda.
  const fase = faseSdi(state)?.fase;
  const scartata = fase === "scartata";
  // Emessa ma mai uscita (16/11/2026): niente SDI, niente incassi. Per l'Agenzia non esiste
  // ancora, quindi si corregge come una scartata — numero e data restano quelli. L'ultima
  // parola è del database (trigger documenti_fiscali_proteggi_emessi).
  const maiUscita = emessaMaiUscita(state);
  const eFattura = !!state.tipo && TIPI_ELENCO_FATTURE.includes(state.tipo);
  const percorsoRitorno = !popup && isBozza && eFattura ? PERCORSO_FATTURE_IN_BOZZA : "/azienda/documenti";
  const aziendaAllegati = useEffectiveCompanyId();
  const { data: aziendaAnagrafica } = useAnagraficaAzienda();

  // 2026-05-27 (Form UX audit): warn su chiusura tab / Cmd+W / F5 quando ci
  // sono modifiche non salvate. Prima esisteva solo un dialog sulla freccia
  // back; tutti gli altri path (refresh, link sidebar, close tab) facevano
  // perdere le modifiche fatte negli ultimi 2s (autosave window).
  useBeforeUnload(modificabile && (isDirty || isSaving));
  const [isConvertLoading, setIsConvertLoading] = useState(false);

  // Con un numero che non si legge non si salva, e quello che parte dalla versione salvata (PDF, XML,
  // email, conversione) userebbe quella vecchia senza dirlo: si dice qual è, e ci si va.
  const fermoSuUnNumero = useCallback(() => {
    const primo = numeriDaCorreggere[0];
    if (!primo) return false;
    toast.error(t("Modifiche non salvate"), { description: primo.message });
    vaiAlCampo(primo.field);
    return true;
  }, [numeriDaCorreggere, t]);

  const salvaManualmente = useCallback(async () => {
    if (!modificabile || fermoSuUnNumero() || isSaving || localCreateInFlight.current) return false;
    if(localCreation){
      localCreateInFlight.current=true;
      try{
        const doc=await createMutation.mutateAsync({...buildSavePayload(state),id:undefined,tipo:state.tipo});
        navigate(`/azienda/documenti/${doc.id}`,{replace:true});
        return true;
      }catch{return false;}finally{localCreateInFlight.current=false;}
    }
    try {
      await saveNow();
      toast.success(isBozza ? t("Bozza salvata") : t("Modifiche salvate"), {
        description: isBozza && eFattura ? t("La trovi in Fatturazione, sotto Fatture in bozza.") : undefined,
      });
      return true;
    } catch {
      // Il messaggio del server è già mostrato dalla mutation.
      return false;
    }
  }, [eFattura, fermoSuUnNumero, isBozza, isSaving, modificabile, saveNow,localCreation,createMutation,state,navigate]);

  // Convert proforma/preventivo to fattura
  const handleConvertToFattura = useCallback(async () => {
    if (fermoSuUnNumero() || !state.id || (billing.scoped&&(!billing.create||!billing.edit))) return;
    setIsConvertLoading(true);
    try {
      const fattura = await convertiProformaInFattura(state.id,billing.scoped);
      toast.success(t("Convertito in fattura"), { description: t("È una bozza: prende il numero quando la emetti.") });
      navigate(`/azienda/documenti/${fattura.id}`);
    } catch (err: any) {
      toast.error(t("Errore nella conversione"), { description: err.message });
    } finally {
      setIsConvertLoading(false);
    }
  }, [state.id, navigate,billing.scoped,billing.create,billing.edit, fermoSuUnNumero]);

  // Invio e esito: dopo l'invio si rilegge il documento, così la pagina passa
  // subito a «In elaborazione» (prima restava «non inviata al SDI»).
  const rimetti = useCallback((doc: DocumentoFiscale) => dispatch({ type: "INIT", payload: doc }), [dispatch]);
  const invioSdi = useInvioSdi(rimetti);
  const aggiornaStatoSdi = useAggiornaStatoSdi(rimetti);

  const handleInviaSDI = useCallback(async () => {
    if (!state.id || invioSdi.isPending) return;
    // Una scartata appena corretta: prima si salvano le correzioni, poi parte.
    try {
      await saveNow();
    } catch (err) {
      toast.error(t("Correzioni non salvate: la fattura non è partita"), { description: (err as Error).message });
      return;
    }
    invioSdi.mutate(state.id);
  }, [state.id, invioSdi, saveNow]);

  // Mentre lo SDI la elabora, si rilegge ogni minuto: l'esito lo scrive il giro
  // automatico (ogni quarto d'ora) o «Aggiorna stato», e la pagina lo mostra
  // senza ricaricarla.
  useEffect(() => {
    if (!state.id || (fase !== "in_elaborazione" && fase !== "invio_in_corso")) return;
    const id = state.id;
    const prima = `${state.stato}|${state.sdi_stato ?? ""}`;
    const giro = window.setInterval(async () => {
      try {
        const doc = await rileggiDocumentoFiscale(id);
        if (`${doc.stato}|${doc.sdi_stato ?? ""}` !== prima) rimetti(doc);
      } catch { /* si riprova al giro dopo */ }
    }, 60_000);
    return () => window.clearInterval(giro);
  }, [state.id, fase, state.stato, state.sdi_stato, rimetti]);

  const handleDownloadXML = useCallback(async () => {
    if (fermoSuUnNumero() || !state.id || (billing.scoped&&state.tipo!=="ddt"&&!billing.export)) return;
    try {
      await scaricaXmlFattura(await rileggiDocumentoFiscale(state.id), aziendaAnagrafica);
    } catch (err) {
      toast.error(t("XML non scaricato"), { description: (err as Error).message });
    }
  }, [state, aziendaAnagrafica,billing.scoped,billing.export, fermoSuUnNumero]);

  const handleDownloadPDF = useCallback(async () => {
    if (fermoSuUnNumero() || !state.id || (billing.scoped&&state.tipo!=="ddt"&&!billing.export)) return;
    try { await downloadNativePDF(state.id, state.numero); toast.info(t("Stampa richiesta"), { description: t("Per salvare il file scegli «Salva come PDF» nel dialogo del browser. Il file non viene scaricato automaticamente."), duration: 12000 }); }
    catch (err: any) { toast.error(t("Errore download PDF"), { description: err.message }); }
  }, [state.id, state.numero,billing.scoped,billing.export, fermoSuUnNumero]);

  // Duplicate document as new draft
  const handleDuplicate = useCallback(async () => {
    if (!state.id || copiaDirettaInCorso.current) return;
    copiaDirettaInCorso.current = true;
    try {
      // Uscendo dall'originale il salvataggio automatico in attesa si perderebbe.
      if (isDirty) {
        try {
          await saveNow();
        } catch (err) {
          toast.error(t("Modifiche non salvate: il documento non è stato duplicato"), { description: (err as Error).message });
          return;
        }
      }
      const richiesta = richiestaCopiaDiretta.current ??= { origineId: state.id, id: crypto.randomUUID() };
      const copia = await duplicaDocumentoAsync({ dati: { ...datiCopiaDocumento(state), tipo: state.tipo ?? "fattura" }, richiesta });
      richiestaCopiaDiretta.current = null;
      navigate(`/azienda/documenti/${copia.id}`);
    } catch {
      // La mutazione mostra il messaggio. Si conserva la richiesta per il prossimo tentativo.
    } finally {
      copiaDirettaInCorso.current = false;
    }
  }, [state, duplicaDocumentoAsync, navigate, isDirty, saveNow]);

  // ── Auto-cleanup draft "vuote" ─────────────────────────────────
  //
  // L'editor crea sempre un draft su mount per assegnare l'ID. Se l'utente
  // La bozza creata aprendo l'editor si rimuove se resta vuota e non viene
  // mai salvata. Un salvataggio aggiorna updated_at anche dopo la riapertura.
  const isEmpty = useMemo(() => {
    if (!state || !state._initialized) return false;
    const cs = (state.cliente_snapshot ?? {}) as Record<string, unknown>;
    const hasCliente =
      !!state.anagrafica_id ||
      !!(cs.ragione_sociale || cs.business_name || cs.name || cs.nome || cs.cognome);
    const hasRighe = (state.righe ?? []).some((r) =>
      !!(r?.descrizione?.trim?.()) || (r?.quantita ?? 0) > 0 || (r?.prezzo_unitario ?? 0) > 0,
    );
    const hasDdtFields =
      !!state.ddt_causale_trasporto ||
      !!state.ddt_aspetto_beni ||
      !!state.ddt_mezzo_trasporto ||
      !!state.ddt_peso ||
      !!(state.ddt_numero_colli && state.ddt_numero_colli > 0);
    return !hasCliente && !hasRighe && !hasDdtFields && !(
      state.note_documento?.trim() || state.note_interne?.trim() ||
      state.causale?.some((voce) => typeof voce === "string" && voce.trim()) || state.ordine_id
    );
  }, [state]);

  const giaSalvata = !!lastSaved || !!(state.created_at && state.updated_at && state.updated_at !== state.created_at);
  const bozzaVuotaDaRimuovere = isBozza && isEmpty && !giaSalvata && !isDirty && !isSaving;

  // Ref per cleanup di unmount — useEffect cleanup non vede lo state corrente.
  const cleanupRef = useRef<string | null>(null);
  useEffect(() => {
    cleanupRef.current = bozzaVuotaDaRimuovere ? state.id ?? null : null;
  }, [state.id, bozzaVuotaDaRimuovere]);

  // Cleanup di un draft vuoto: tenta RPC `rilascia_numero_documento` per
  // restituire il numero al counter (se era l'ultimo emesso), altrimenti
  // fallback a delete diretto. In entrambi i casi il doc viene cancellato.
  // Guard via ref: previene doppia delete su back-click rapidi o
  // back-click + unmount cleanup simultanei.
  const releaseInFlightRef = useRef<Set<string>>(new Set());
  const cleanupAuthorization=useRef({scoped:billing.scoped,allowed:billing.remove,company:aziendaAllegati,tipo:state.tipo});
  useEffect(()=>{cleanupAuthorization.current={scoped:billing.scoped,allowed:billing.remove,company:aziendaAllegati,tipo:state.tipo};},[billing.scoped,billing.remove,aziendaAllegati,state.tipo]);
  const releaseEmptyDraft = useCallback(async (docId: string) => {
    if (releaseInFlightRef.current.has(docId)) return;
    const authorization=cleanupAuthorization.current;
    if(authorization.scoped&&authorization.tipo!=="ddt"&&!authorization.allowed)return;
    releaseInFlightRef.current.add(docId);
    try {
      if(authorization.scoped&&authorization.tipo!=="ddt"){
        const {error}=await supabase.rpc("authorization_billing_delete_draft" as never,{c:authorization.company,d:docId} as never);
        if(error)console.warn("[EditorDocumento] cleanup draft vuoto fallito",error);
        return;
      }
      const { error } = await (supabase.rpc.bind(supabase) as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ error: { code?: string; message: string } | null }>)(
        "rilascia_numero_documento",
        { p_documento_id: docId },
      );
      if (!error) return;
      // RPC non disponibile (migration non applicata) → fallback delete diretto
      if (error.code === "PGRST202" || /function .* does not exist/i.test(error.message)) {
        await supabase.from("documenti_fiscali").delete().eq("id", docId).eq("stato", "bozza").is("deleted_at", null);
        return;
      }
      console.warn("[EditorDocumento] rilascia_numero_documento errore", error);
    } catch (e) {
      console.warn("[EditorDocumento] cleanup draft vuoto fallito", e);
    } finally {
      releaseInFlightRef.current.delete(docId);
    }
  }, []);

  // Cleanup su unmount: se la bozza è ancora vuota, eliminala (best-effort).
  useEffect(() => {
    return () => {
      const id = cleanupRef.current;
      if (id) void releaseEmptyDraft(id);
    };
     
  }, []);

  // Handle navigation when leaving with unsaved changes
  const handleBack = useCallback(() => {
    if (isSaving) {
      toast.info(t("Salvataggio in corso. Attendi prima di uscire."));
      return;
    }
    // Draft vuoto → elimina silenziosamente senza dialog (no spreco numerazione)
    // Naviga IMMEDIATA (no await) — il cleanup avviene in background, evita
    // freeze UI se il network è lento. L'unmount cleanup useEffect riprova.
    if (state.id && bozzaVuotaDaRimuovere) {
      void releaseEmptyDraft(state.id);
      navigate(percorsoRitorno);
      return;
    }
    if (isDirty && modificabile) {
      setPendingNavigation(percorsoRitorno);
      setShowLeaveDialog(true);
    } else {
      navigate(percorsoRitorno);
    }
  }, [state.id, bozzaVuotaDaRimuovere, isDirty, isSaving, modificabile, navigate, percorsoRitorno, releaseEmptyDraft]);

  useEffect(() => {
    if (!popup) return;
    popup.registraUscita(handleBack);
    return () => popup.registraUscita(null);
  }, [popup, handleBack]);

  // Controlli PA con il contesto (commesse collegate, cliente della commessa, ufficio): gli
  // stessi che fa invia-sdi prima di trasmettere.
  const contestoPa = useContestoControlliPa(state.id ? { id: state.id, ordine_id: state.ordine_id ?? null, anagrafica_id: state.anagrafica_id ?? null, ufficio_pa_id: state.ufficio_pa_id ?? null } : undefined);
  const validationErrors = useMemo(
    () => controllaDocumento(state, contestoPa),
    [state, contestoPa]
  );
  const criticalErrorCount = validationErrors.filter((e) => e.severity === "error").length;
  // Mentre si compila le mancanze sono «da completare», in grigio; diventano rosse solo
  // dopo aver premuto «Emetti». Il blocco resta lo stesso: con errori non si emette.
  const [tentatoEmissione, setTentatoEmissione] = useState(false);
  const vaiAlRiepilogo = useCallback(() => {
    const el = document.getElementById("ed-totali");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);

  // Il foglio accanto al modulo, sugli schermi che ne hanno lo spazio (da 1500px). La scelta
  // si ricorda per chi la fa.
  const [anteprimaAccanto, setAnteprimaAccanto] = useState(() => {
    try {
      const salvata = localStorage.getItem("editor-fattura-anteprima");
      if (salvata !== null) return salvata === "1";
    } catch { /* senza memoria si usa la larghezza */ }
    return !sottoLarghezza(1500);
  });
  // Due anteprime: il PDF che legge il cliente e il contenuto del file XML che parte allo
  // SDI. La scelta si ricorda, come l'apertura del pannello.
  const [vistaAnteprima, setVistaAnteprima] = useState<"pdf" | "xml">(() => {
    try { return localStorage.getItem("editor-fattura-vista-anteprima") === "xml" ? "xml" : "pdf"; } catch { return "pdf"; }
  });
  const scegliVista = useCallback((v: "pdf" | "xml") => {
    setVistaAnteprima(v);
    try { localStorage.setItem("editor-fattura-vista-anteprima", v); } catch { /* facoltativo */ }
  }, []);
  const cambiaAnteprima = useCallback(() => {
    setAnteprimaAccanto((prima) => {
      try { localStorage.setItem("editor-fattura-anteprima", prima ? "0" : "1"); } catch { /* facoltativo */ }
      return !prima;
    });
  }, []);
  // Il foglio segue con calma: scrivere nel modulo resta fluido.
  const statoDopo = useDeferredValue(state);
  const statoAnteprima = useMemo(() => senzaIlleggibili(statoDopo), [statoDopo]);
  // L'XML esiste solo per i documenti che vanno allo SDI (non per DDT, preventivi, proforma).
  const xmlDisponibile = TIPI_SDI.includes(state.tipo) && !["preventivo", "proforma", "ddt"].includes(state.tipo);
  const { effectiveCompany: aziendaAnteprima } = useAuth();

  if (isCreate && richiestaCopia && erroreCopia) {
    return (
      <div role="alert" className="m-4 space-y-3 rounded-lg border p-4">
        <p>{t("Non siamo riusciti a confermare la copia. Riprova per riaprire la stessa bozza.")}</p>
        <Button onClick={apriCopiaPrecompilata} disabled={copiaInCorso}>{t("Riprova")}</Button>
      </div>
    );
  }
  if (!isCreate && erroreLettura && !loadedDoc) {
    return (
      <div role="alert" className="m-4 space-y-3 rounded-lg border p-4">
        <p>{t("Il documento non si è caricato.")}</p>
        <Button onClick={() => void rileggiEditor()} disabled={letturaInCorso}>{t("Riprova lettura")}</Button>
      </div>
    );
  }
  if ((isCreate&&!localCreation) || isLoading || !state._initialized) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Le due parti che i due impianti (DDT e fatture) hanno in comune.
  const interruttoreAnteprima = (
    <button type="button" onClick={cambiaAnteprima} className="hidden shrink-0 items-center gap-1.5 self-end text-xs text-muted-foreground hover:text-foreground xl:inline-flex">
      <PanelRight className="h-3.5 w-3.5" />
      {anteprimaAccanto ? t("Nascondi anteprima") : t("Mostra anteprima")}
    </button>
  );
  const foglioAccanto = anteprimaAccanto && (
    <aside aria-label={t("Anteprima del documento")} className="hidden min-h-0 w-full flex-col overflow-y-auto overflow-x-hidden rounded-xl border bg-muted/30 xl:flex">
      {xmlDisponibile && (
        <div className="sticky top-0 z-10 flex gap-1 border-b bg-background/95 p-1.5 backdrop-blur">
          {([["pdf", "PDF"], ["xml", "XML allo SDI"]] as const).map(([v, etichetta]) => (
            <button
              key={v}
              type="button"
              onClick={() => scegliVista(v)}
              aria-pressed={vistaAnteprima === v}
              className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${vistaAnteprima === v ? "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/40" : "text-muted-foreground hover:bg-muted"}`}
            >
              {t(etichetta)}
            </button>
          ))}
        </div>
      )}
      {vistaAnteprima === "xml" && xmlDisponibile ? (
        <AnteprimaXmlFattura documento={statoAnteprima} azienda={aziendaAnagrafica ?? null} />
      ) : (
        <FoglioFatturaAdattabile>
          <PreviewFattura documento={statoAnteprima} azienda={aziendaAnagrafica ?? null} logoAziendale={aziendaAnteprima?.logo_url} marchio={aziendaAnteprima} scale={1} />
        </FoglioFatturaAdattabile>
      )}
    </aside>
  );
  const noteEAllegati = (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <EditorNoteSection state={state} dispatch={dispatch} disabled={!modificabile} />
      {/* Allegati: stessi del dettaglio, ora anche mentre si prepara il documento.
          Servono l'id, quindi la bozza già salvata (il salvataggio è automatico). */}
      {state.id ? (
        <AllegatiFattura
          allowDownload={!billing.scoped||state.tipo==="ddt"||billing.export}
          companyId={aziendaAllegati}
          madre={{ documentoFiscaleId: state.id }}
          invioSdi={modificabile && TIPI_SDI.includes(state.tipo) && !["preventivo", "proforma"].includes(state.tipo)}
          sola_lettura={!modificabile}
          compattaSeVuota
        />
      ) : (
        <p className="text-xs text-muted-foreground">{t("Allegati: si possono aggiungere appena la bozza è salvata.")}</p>
      )}
    </div>
  );

  return (
    <div className={popup ? "flex h-full min-h-0 flex-col" : "flex flex-col h-[calc(100dvh-9.75rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-4.5rem)]"}>
      <EditorTopBar
        authorization={billing.scoped&&state.tipo!=="ddt"?{...billing,emit:billing.emit&&!localCreation,remove:localCreation||billing.remove}:undefined}
        state={state}
        isSaving={isSaving||createMutation.isPending}
        isDirty={isDirty}
        lastSaved={lastSaved}
        bozzaProvvisoria={bozzaVuotaDaRimuovere}
        onSalva={modificabile ? () => { void salvaManualmente(); } : undefined}
        onEmetti={async (dataScelta) => {
          if (!state.id || emittiMutation.isPending) return;
          // Il salvataggio automatico aspetta 2 secondi. Chi correggeva un
          // prezzo e premeva subito «Emetti» emetteva la versione PRECEDENTE:
          // la mutation rilegge il documento dal database, e il salvataggio in
          // volo arrivava dopo, quando ormai il documento è immutabile.
          try {
            await saveNow();
          } catch (err) {
            toast.error(t("Modifiche non salvate: il documento non è stato emesso"), { description: (err as Error).message });
            return;
          }
          emittiMutation.mutate({ id: state.id, data: dataScelta ?? null }, {
            // Risincronizza lo state locale col documento emesso: l'editor
            // si inizializza una sola volta, senza questo restava "Bozza"
            // (e modificabile) fino a un reload manuale.
            onSuccess: (doc) => dispatch({ type: "INIT", payload: doc }),
          });
        }}
        isEmitting={emittiMutation.isPending}
        onDelete={() => {
          if(localCreation){navigate(percorsoRitorno);return;}
          if (state.id) {
            deleteMutation.mutate(state.id, {
              onSuccess: () => navigate("/azienda/documenti"),
            });
          }
        }}
        onFieldChange={(field, value) => dispatch({ type: "SET_FIELD", field, value })}
        validationErrorCount={criticalErrorCount}
        erroriInEvidenza={tentatoEmissione || numeriDaCorreggere.length > 0}
        onVaiAlRiepilogo={vaiAlRiepilogo}
        onEmissioneBloccata={() => {
          setTentatoEmissione(true);
          vaiAlRiepilogo();
          toast.error(criticalErrorCount === 1 ? t("Manca ancora un dato per emettere") : t("Mancano ancora {criticalErrorCount} dati per emettere", { criticalErrorCount: String(criticalErrorCount ?? "") }), { description: t("Li trovi nel riepilogo: un clic porta al campo.") });
        }}
        onPreview={() => { if (!fermoSuUnNumero()) setPreviewOpen(true); }}
        onBack={handleBack}
        onInviaSDI={handleInviaSDI}
        onAggiornaStatoSdi={state.id ? () => aggiornaStatoSdi.mutate(state.id!) : undefined}
        onDownloadPDF={handleDownloadPDF}
        onDownloadXML={handleDownloadXML}
        onSendEmail={() => { if (!fermoSuUnNumero()) setEmailDialogOpen(true); }}
        onDuplicate={siPuoDuplicare(state.tipo) ? handleDuplicate : undefined}
        onConvertToFattura={handleConvertToFattura}
        isInviaSDILoading={invioSdi.isPending}
        isAggiornaStatoLoading={aggiornaStatoSdi.isPending}
        isConvertLoading={isConvertLoading}
      />

      {/* Single-page scrollable form — full width, like Fatture in Cloud */}
      <div className="min-h-0 flex-1 overflow-auto">
        {conflitto && <ConflittoSalvataggioFattura bozza={state} ricarica={async () => {
          const risultato = await rileggiEditor();
          if (risultato.error || !risultato.data) throw new Error("Lettura non riuscita");
          dispatch({ type: "INIT", payload: risultato.data });
        }} />}
        {state.tipo === "ddt" ? (
          // DDT layout compatto: 3 card. Opzioni Avanzate contiene tutti i
          // campi trasporto (Causale, Aspetto, Mezzo, Porto, Colli, Peso,
          // Luogo, Vettore + conducente/targa, Data consegna, Annotazioni).
          <div className={anteprimaAccanto ? "mx-auto flex max-w-[1800px] items-start gap-4 px-4 sm:px-6" : undefined}>
            <div className={anteprimaAccanto ? "min-w-0 flex-1 py-6 space-y-5 pb-24" : "max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5 pb-24"}>
              <div className="-mb-3 flex justify-end">{interruttoreAnteprima}</div>
              <EditorDDTModelloCard />

              {/* Con l'anteprima a fianco resta metà schermo: tre colonne stringevano la ricerca del cliente. */}
              <div className={anteprimaAccanto ? "grid grid-cols-1 gap-4 2xl:grid-cols-3" : "grid grid-cols-1 gap-4 lg:grid-cols-3"}>
                <EditorClienteSection state={state} dispatch={dispatch} disabled={!modificabile} />
                <EditorDatiDocumento state={state} dispatch={dispatch} disabled={!modificabile} dataBloccata={scartata || maiUscita} />
                <EditorDDTOpzioniCard state={state} dispatch={dispatch} disabled={!modificabile} />
              </div>

              {(state.ordine_id || searchParams.get("ordine_link")) && (
                <EditorOrdineSection state={state} dispatch={dispatch} disabled={!modificabile} />
              )}

              <div className="grid grid-cols-1 lg:grid-cols-[1fr_200px] gap-4">
                <div id="ed-righe" className="min-w-0"><EditorRigheSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
                <div id="ed-totali"><EditorTotaliSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
              </div>
              {noteEAllegati}
            </div>
            {foglioAccanto && <div className="sticky top-4 mt-6 hidden max-h-[calc(100vh-8rem)] w-[380px] shrink-0 xl:flex">{foglioAccanto}</div>}
          </div>
        ) : (
          // Come una fattura si legge (25/12/2026): chi e quando, cosa, come si paga; le impostazioni
          // rare in un elenco solo, ognuna col valore in uso. Il conto sta sempre accanto: da
          // computer fermo a destra, sotto i 1280px in una barra in basso.
          <div className={`mx-auto grid grid-cols-1 items-start gap-4 px-4 py-4 pb-24 sm:px-6 ${anteprimaAccanto ? "max-w-[1800px] xl:grid-cols-[minmax(0,1fr)_380px]" : "max-w-7xl xl:grid-cols-[minmax(0,1fr)_19rem]"}`}>
            <div className="min-w-0 space-y-4">
              {/* NC banner */}
              {state.tipo === "nota_credito" && state.documento_correlato_id && (
                <div className="flex items-start gap-3 p-3 rounded-md border border-orange-200 bg-orange-50 dark:border-orange-500/40 dark:bg-orange-500/10 text-sm">
                  <AlertTriangle className="h-4 w-4 text-orange-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-orange-800 dark:text-orange-300">{t("Nota di Credito")}</p>
                    <p className="text-orange-700 dark:text-orange-300 text-xs mt-0.5">{state.note_documento}</p>
                    <div className="mt-2">
                      <Select
                        value={(state as any)._motivo_nc ?? ""}
                        onValueChange={(v) => dispatch({ type: "SET_FIELD", field: "_motivo_nc" as any, value: v })}
                        disabled={!isBozza}
                      >
                        <SelectTrigger className="h-8 w-48">
                          <SelectValue placeholder={t("Motivo storno")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="reso">{t("Reso")}</SelectItem>
                          <SelectItem value="annullamento">{t("Annullamento")}</SelectItem>
                          <SelectItem value="errore">{t("Errore")}</SelectItem>
                          <SelectItem value="sconto_postvendita">{t("Sconto post-vendita")}</SelectItem>
                          <SelectItem value="altro">{t("Altro")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}

              {state.tipo === "reverse_charge_interno" && (
                <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 border border-blue-200 text-sm">
                  <AlertTriangle className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-blue-800">{t("Integrazione TD16 — Reverse charge interno")}</p>
                    <p className="text-blue-700 text-xs mt-0.5">
                      {t("Il Fornitore è il cedente della fattura ricevuta senza IVA. Il destinatario sei tu: qui si aggiunge l'IVA che quella fattura non ha.")}
                    </p>
                  </div>
                </div>
              )}

              {/* Autofattura estera (TD17/18/19) banner */}
              {["integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue"].includes(state.tipo) && (
                <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 border border-blue-200 text-sm">
                  <AlertTriangle className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-blue-800">
                      {state.tipo === "integrazione_servizi_estero" ? t("Autofattura TD17 — Acquisto servizi dall'estero") :
                       state.tipo === "integrazione_beni_ue" ? t("Integrazione TD18 — Acquisto beni intracomunitari (UE)") :
                       t("Integrazione TD19 — Beni già in Italia (art. 17 c. 2)")}
                    </p>
                    <OriginaleEstero azienda={aziendaAllegati} ricevuta={state.fattura_ricevuta_id}/>
                    <p className="text-blue-700 text-xs mt-0.5">
                      {t("Il campo Fornitore Estero rappresenta il cedente nella fattura originale ricevuta. Inserisci i dati del fornitore straniero. Il destinatario (Cessionario) sarà automaticamente la tua azienda.")}
                    </p>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
                <div id="ed-cliente" className="min-w-0">
                  <EditorClienteSection state={state} dispatch={dispatch} disabled={!modificabile} />
                </div>
                <div id="ed-dati" className="min-w-0"><EditorDatiDocumento state={state} dispatch={dispatch} disabled={!modificabile} dataBloccata={scartata || maiUscita} /></div>
              </div>

              {/* La nota di credito dice subito quale fattura storna; preventivi e proforma l'ordine. */}
              {state.tipo === "nota_credito" ? (
                <EditorFatturaRiferimento state={state} dispatch={dispatch} disabled={!modificabile} />
              ) : (state.tipo === "preventivo" || state.tipo === "proforma") && (state.ordine_id || searchParams.get("ordine_link")) && (
                <EditorOrdineSection state={state} dispatch={dispatch} disabled={!modificabile} />
              )}

              <div id="ed-righe" className="min-w-0"><EditorRigheSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
              <div id="ed-pagamento" className="min-w-0"><EditorPagamentoSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
            </div>

            <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100dvh-10rem)]">
              <div id="ed-totali" className="min-w-0 shrink-0 xl:max-h-full xl:overflow-y-auto">
                <EditorTotaliSection
                  state={state}
                  dispatch={dispatch}
                  disabled={!modificabile}
                  errori={validationErrors}
                  errorePieno={tentatoEmissione || !isBozza}
                  onVaiAlCampo={vaiAlCampo}
                />
              </div>
              {interruttoreAnteprima}
              {foglioAccanto}
            </div>

            <div className="min-w-0 space-y-4">
              {/* Restano sempre montate: alcune scrivono da sole nel documento (split, bollo, ufficio PA). */}
              <section aria-label={t("Altre impostazioni")} className="divide-y overflow-hidden rounded-xl border bg-card">
                <h2 className="px-4 py-3 text-sm font-semibold">{t("Altre impostazioni")}</h2>
                {!["nota_credito", "preventivo", "proforma"].includes(state.tipo) && (
                  <EditorCommessaRiferimentiSection state={state} dispatch={dispatch} disabled={!modificabile} />
                )}
                {isTipoVendita(state.tipo) && <RipartizioneFatturaCommesse fatturaId={state.id} ordineId={state.ordine_id} sospesa={isDirty || isSaving} />}
                {state.tipo !== "preventivo" && state.tipo !== "proforma" && (
                  <div id="ed-fe"><EditorFatturazioneElettronicaSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
                )}
                <div id="ed-contributi"><EditorContributiRitenuteSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
                <div id="ed-opzioni"><EditorOpzioniAvanzateSection state={state} dispatch={dispatch} disabled={!modificabile} /></div>
                <EditorPersonalizzazioneSection state={state} dispatch={dispatch} disabled={!modificabile} />
              </section>
              {noteEAllegati}
            </div>
          </div>
        )}
      </div>

      {state.tipo !== "ddt" && (
        <div className="flex shrink-0 items-center gap-3 border-t bg-card px-4 py-2 sm:px-6 md:pr-24 xl:hidden" data-testid="barra-totale">
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            {t("Da pagare")} <strong className="ml-1 text-base font-bold tabular-nums text-foreground">{formatCurrency(state.totale_da_pagare ?? 0)}</strong>
          </p>
          <Button type="button" variant="outline" size="sm" className="ml-auto h-8 text-xs" onClick={vaiAlRiepilogo}>{t("Riepilogo")}</Button>
        </div>
      )}

      {/* Preview Dialog */}
      <EditorPreviewDialog
        exportAllowed={!billing.scoped||state.tipo==="ddt"||billing.export}
        state={state}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
      />

      {/* Send Email Dialog */}
      <EditorSendEmailDialog
        companyId={aziendaAnteprima?.id}
        state={state}
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        saveNow={saveNow}
      />

      {/* Leave dialog */}
      <AlertDialog open={showLeaveDialog} onOpenChange={setShowLeaveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{isBozza ? t("Salvare come bozza?") : t("Salvare le modifiche?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Hai modifiche non salvate. Desideri salvarle prima di uscire?")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => {
              setShowLeaveDialog(false);
              setPendingNavigation(null);
            }}>
              {t("Annulla")}
            </AlertDialogCancel>
            <button
              onClick={() => {
                setShowLeaveDialog(false);
                navigate(pendingNavigation ?? percorsoRitorno);
                setPendingNavigation(null);
              }}
              disabled={isSaving}
              className="text-destructive hover:text-destructive/80 text-sm font-medium"
            >
              {t("Esci senza salvare")}
            </button>
            <Button type="button" disabled={isSaving} onClick={async () => {
              if (!(await salvaManualmente())) {
                // Un errore del server si riprova da qui; un numero si corregge nel modulo, che sta sotto.
                if (numeriDaCorreggere.length) { setShowLeaveDialog(false); setPendingNavigation(null); }
                return;
              }
              setShowLeaveDialog(false);
              navigate(pendingNavigation ?? percorsoRitorno);
              setPendingNavigation(null);
            }}>
              {isBozza ? t("Salva bozza") : t("Salva modifiche")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
