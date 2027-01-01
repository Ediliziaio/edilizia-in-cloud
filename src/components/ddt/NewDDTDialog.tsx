import { formattaQuantitaPerUnita, quantitaRicevutaLegacy } from "@/lib/ddt/quantitaPerUnita";
// ============================================================================
// NewDDTDialog — la bolla del fornitore, in un solo passaggio (12/11/2026)
// ----------------------------------------------------------------------------
// Prima era un percorso a 3 step (documento, trasporto, verifica) e la foto
// caricata al primo passo non si vedeva più al terzo, dove si correggevano le
// righe. Florin: «Scatto la foto, carico la bolla e poi da lì modifico e inserisco
// a mano le cose». Ora:
//   1) si carica la bolla (foto, anche più pagine, o PDF);
//   2) si sceglie: «Salva e compila dopo» (la bolla nasce col solo documento, più
//      fornitore e numero se si sanno) oppure «Compila ora», che apre la finestra
//      grande: a sinistra l'originale con lo zoom, a destra testata, righe,
//      trasporto, destinazione, ricevimento. Con l'AI i campi si riempiono da
//      soli (prezzi compresi quando sono sulla bolla), senza si scrivono a mano.
//
// Regole che restano (vedi lo storico in git):
//   · l'ordine d'acquisto NON è obbligatorio (29/10, e Florin l'11/11);
//   · le righe lette dall'AI si salvano in `ddt_righe` col loro prezzo;
//   · «in cantiere» solo con la commessa; senza magazzini, con la commessa nota,
//     si parte dal cantiere (11/11).
// Nuovo: senza magazzini la bolla «in magazzino» si registra lo stesso, col carico
// in sospeso; l'amministratore può creare il magazzino da qui. Al salvataggio la
// spunta «Carica in magazzino» fa entrare la merce in giacenza.
// ============================================================================

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { format } from "date-fns";
import {
  Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { Button } from "@/components/ui/button";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FileCheck, FileText, Loader2, Paperclip, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import {
  useDDTRicezioneMutations,
  useDDTAttachments,
  type DDTStato,
  type DDTAttachmentKind,
  type DDTRigaNuova,
} from "@/hooks/useDDTRicezione";
import { WarehouseSelect } from "@/components/warehouse/WarehouseSelect";
import { useWarehouses } from "@/hooks/useWarehouses";
import { destinazioneBollaNuova, senzaMagazzini } from "@/lib/ddt/senzaMagazzini";
import { destinazioneOda } from "@/lib/orders/dettagliDocumentoOda";
import { SupplierSelect } from "@/components/orders/SupplierSelect";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { DDTAttachmentUploader } from "./DDTAttachmentUploader";
import { FinestraBollaFotoRighe, SezioneBolla } from "./FinestraBollaFotoRighe";
import { CampoConProposte } from "./CampoConProposte";
import { useProposteTrasporto } from "@/hooks/useProposteTrasporto";
import { leggiDDTdaAI } from "@/lib/ddt/letturaAI";
import { useLetturaBolleTelefono } from "@/hooks/useImpostazioniAcquisti";
import { commessaDallaDestinazione, type CommessaProposta } from "../../../shared/acquisti/destinazioneBolla";
import { confrontaNumeri, giorniFra, numeroDocumento } from "../../../shared/acquisti/normalizza";
import { abbinaFornitore, type FornitoreInRubrica } from "@/lib/ddt/abbinaFornitore";
import { erroreVerificaDDT } from "@/lib/ddt/verificaNuovoDDT";
import { problemiBolla } from "@/lib/ddt/righeBolla";
import { abbinaRigheAgliOrdiniCitati, ordiniCitatiNellaBolla, riferimentoOrdineLetto } from "@/lib/ddt/ordiniCitati";
import type { RigaOrdine } from "@/lib/ddt/abbinaRigheOrdine";
import { confrontoConOrdine, mantieniLegameOrdine, righeDaOrdine, righeOrdineDellaBolla } from "@/lib/ddt/righeDaOrdine";
import { quantitaConUnita } from "@/lib/distinta/statoMateriale";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import {
  avvisaEsitoCarico, caricaAlSalvataggio, mostraSpuntaCarico, type EsitoCarico,
} from "@/lib/ddt/caricoAlSalvataggio";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { RegolaFoto } from "./RegolaFoto";
import { preparaPagineBolla } from "@/lib/ddt/preparaPagineBolla";

/**
 * Chi ha portato la merce. Con «noi» non c'è corriere: siamo andati a ritirarla
 * col nostro furgone, e si chiedono targa e chi è andato.
 */
type TrasportoACuraDi = "fornitore" | "noi" | "terzi";

const TRASPORTI: { key: TrasportoACuraDi; label: string }[] = [
  { key: "fornitore", label: "L'ha portata il fornitore" },
  { key: "noi", label: "Siamo andati a ritirarla" },
  { key: "terzi", label: "Un corriere" },
];

const STATI: { key: DDTStato; label: string }[] = [
  { key: "ricevuto", label: "Ricevuto completo" },
  { key: "parziale", label: "Parziale" },
  { key: "verificato", label: "Verificata (controllata)" },
  { key: "non_conforme", label: "Non conforme" },
  { key: "atteso", label: "In arrivo (preavviso)" },
];

const NOME_MAGAZZINO = "Magazzino principale";

interface NewDDTDialogProps {
  open: boolean;
  incorporata?: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-seleziona un ODA (usato dal dettaglio PO per "Registra DDT") */
  prefillPurchaseOrderId?: string | null;
  /** La merce è già stata registrata («Ricevi merce»): le righe che mancano sull'ordine non sono su questa bolla. */
  merceGiaRegistrata?: boolean;
  /** Parte già sulla commessa (la bolla caricata dalla commessa): merce in cantiere. */
  prefillOrderId?: string | null;
  /** Dopo il salvataggio resta dov'è (la commessa) invece di aprire la bolla. */
  restaQui?: boolean;
  /** Si parte da «Arrivata merce»: finché la bolla non è entrata tutta, il passo dopo è confermare la consegna. */
  merceArrivata?: boolean;
  /** Callback dopo la creazione (es. refetch) */
  onCreated?: (ddtId: string) => void;
}

type LocalFile = { file: File; copia?: File | null; kind: DDTAttachmentKind; id: string };

async function inBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const bottoneScelta = (attivo: boolean) =>
  cn("h-8 rounded-md border px-2.5 text-xs font-medium transition-colors", attivo ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted/50");

export function NewDDTDialog({
  open,
  incorporata = false,
  onOpenChange,
  prefillPurchaseOrderId,
  merceGiaRegistrata = false,
  prefillOrderId,
  restaQui,
  merceArrivata = false,
  onCreated,
}: NewDDTDialogProps) {
  const tr = useT();
  const navigate = useNavigaDocumento();
  const { orders } = usePurchaseOrders({ elenco: open });
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const companyId = effectiveCompany?.id ?? null;
  const [fase, setFase] = useState<"scelta" | "compila">("scelta");

  // ── Documento e testata ───────────────────────────
  const [pagine, setPagine] = useState<LocalFile[]>([]);
  const [extraFiles, setExtraFiles] = useState<LocalFile[]>([]);
  // L'interruttore parte come ha scelto l'azienda per le bolle (23/11/2026): con «Legge l'AI
  // subito» acceso, con «Solo la foto» spento. Chi lo tocca decide per questa bolla.
  const letturaAzienda = useLetturaBolleTelefono(companyId);
  const [conAIScelto, setConAI] = useState<boolean | null>(null);
  const conAI = conAIScelto ?? letturaAzienda.data === "ai_subito";
  const [poId, setPoId] = useState(prefillPurchaseOrderId ?? "");
  const [orderId, setOrderId] = useState<string | null>(prefillOrderId ?? null);
  const [supplierId, setSupplierId] = useState<string | undefined>(undefined);
  const [numero, setNumero] = useState("");
  const [data, setData] = useState(format(new Date(), "yyyy-MM-dd"));
  const dataToccata = useRef(false);
  const statoToccato = useRef(false);
  const caricoToccato = useRef(false);
  const [riferimentiOrdini, setRiferimentiOrdini] = useState("");
  const [collegaCitati, setCollegaCitati] = useState(true);
  const [altriOrdini, setAltriOrdini] = useState(false);

  // ── Quello che l'AI ha letto ──────────────────────
  const [lettura, setLettura] = useState<"no" | "in_corso" | "fatta" | "errore">("no");
  const [righe, setRighe] = useState<DDTRigaNuova[]>([]);
  // Le righe preparate dall'ordine, una volta sola. Finché sono intatte (lo stesso elenco) la lettura
  // della bolla vince: il documento conta più della proposta.
  const [righePronte, setRighePronte] = useState<DDTRigaNuova[] | null>(null);
  const [aiLettura, setAiLettura] = useState<Record<string, unknown> | null>(null);
  const [aiConfidenza, setAiConfidenza] = useState<number | null>(null);
  const [aiAvvisi, setAiAvvisi] = useState<string[]>([]);
  const [fornitoreLetto, setFornitoreLetto] = useState<string | null>(null);
  const [destinazioneLetta, setDestinazioneLetta] = useState<string | null>(null);
  const [propostaCommessa, setPropostaCommessa] = useState<CommessaProposta | null>(null);
  const propostaFattaPer = useRef<string | null>(null);

  // ── Trasporto ─────────────────────────────────────
  const [trasportoACuraDi, setTrasportoACuraDi] = useState<TrasportoACuraDi | null>(null);
  const [porto, setPorto] = useState<"franco" | "assegnato" | null>(null);
  const [corriere, setCorriere] = useState("");
  const [targaMezzo, setTargaMezzo] = useState("");
  const [autistaNome, setAutistaNome] = useState("");
  const [autistaTelefono, setAutistaTelefono] = useState("");
  const [oraArrivo, setOraArrivo] = useState("");
  const [oraPartenza, setOraPartenza] = useState("");

  // ── Destinazione e ricevimento ────────────────────
  const [destinazione, setDestinazioneScelta] = useState<"magazzino" | "cantiere">(prefillOrderId ? "cantiere" : "magazzino");
  const [destinazioneToccata, setDestinazioneToccata] = useState(false);
  const setDestinazione = (v: "magazzino" | "cantiere") => {
    setDestinazioneScelta(v);
    setDestinazioneToccata(true);
  };
  const elencoMagazzini = useWarehouses();
  const nessunMagazzino = senzaMagazzini({
    magazzini: elencoMagazzini.warehouses,
    caricamento: elencoMagazzini.isLoading || !elencoMagazzini.isFetched,
    errore: elencoMagazzini.error,
  });
  const [qty, setQty] = useState("");
  const [stato, setStato] = useState<DDTStato>("atteso");
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const magazzinoAzienda = elencoMagazzini.warehouses.find((w) => w.is_default)?.id
    ?? (elencoMagazzini.warehouses.length === 1 ? elencoMagazzini.warehouses[0].id : null);
  const [nomeMagazzino, setNomeMagazzino] = useState(NOME_MAGAZZINO);
  const [creandoMagazzino, setCreandoMagazzino] = useState(false);
  const [ricevutoDaNome, setRicevutoDaNome] = useState("");
  const [hasDamages, setHasDamages] = useState(false);
  const [nonConformita, setNonConformita] = useState("");
  const [note, setNote] = useState("");
  const [caricaMagazzino, setCaricaMagazzino] = useState(false);

  const { createDDT } = useDDTRicezioneMutations(poId || null);
  const { uploadMainDDT, uploadAttachments } = useDDTAttachments();
  const proposte = useProposteTrasporto(companyId, open && fase === "compila" && trasportoACuraDi === "noi");

  // La rubrica fornitori, leggera: serve a riconoscere il mittente letto sulla bolla.
  const { data: fornitori = [] } = useQuery<FornitoreInRubrica[]>({
    queryKey: ["ddt-fornitori-abbinamento", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name, vat_number, fiscal_code")
        .eq("company_id", companyId!)
        .limit(2000);
      if (error) throw error;
      return (data || []) as unknown as FornitoreInRubrica[];
    },
    enabled: open && !!companyId,
    staleTime: 10 * 60 * 1000,
  });

  /**
   * Quello che l'AI ha letto, messo nei campi. I campi già scritti a mano non si
   * sovrascrivono: chi ha corretto ha ragione. Il prezzo resta vuoto se sulla
   * bolla non c'è (succede quasi sempre): si mette dopo, o arriva dalla fattura.
   */
  const applicaLetturaAI = (grezzo: unknown) => {
    const letta = leggiDDTdaAI(grezzo);
    setNumero((n) => n || letta.numero || "");
    if (letta.data && !dataToccata.current) setData(letta.data);
    setCorriere((c) => c || letta.corriere || "");
    setTrasportoACuraDi((t) => t ?? letta.trasportoACuraDi ?? null);
    setPorto((p) => p ?? letta.porto ?? null);
    setTargaMezzo((t) => t || (letta.targaMezzo ?? "").toUpperCase());
    setAutistaNome((a) => a || letta.autistaNome || "");
    setOraArrivo((o) => o || letta.oraInizioTrasporto || "");
    setNote((n) => n || letta.note || "");
    setRighe((attuali) => (attuali.length && (attuali !== righePronte || !letta.righe.length) ? attuali : letta.righe));
    const documento = grezzo && typeof grezzo === "object" ? (grezzo as Record<string, unknown>) : null;
    const revisione = documento?.revisione && typeof documento.revisione === "object" ? documento.revisione as Record<string, unknown> : null;
    if (revisione?.completa === false || Array.isArray(revisione?.proposte) && revisione.proposte.length > 0) {
      if (!statoToccato.current) setStato("atteso");
      if (!caricoToccato.current) setCaricaMagazzino(false);
    }
    setAiLettura(documento);
    setRiferimentiOrdini(v => v || riferimentoOrdineLetto(documento));
    setAiConfidenza(letta.confidenza);
    setAiAvvisi(letta.avvisi);
    setFornitoreLetto(letta.fornitoreNome);
    setDestinazioneLetta(letta.luogoDestinazione);
    setSupplierId((s) => s ?? abbinaFornitore(letta, fornitori)?.id);
  };

  const applicaCorrente = useRef(applicaLetturaAI);
  const letturaCompletata = useRef<{pagine: LocalFile[]; companyId: string} | null>(null);
  const sessioneLettura = useRef<symbol | undefined>(undefined);
  useLayoutEffect(() => { applicaCorrente.current = applicaLetturaAI; });
  useLayoutEffect(() => {
    sessioneLettura.current = Symbol("lettura-bolla");
    if (!open) { dataToccata.current = false; statoToccato.current = false; caricoToccato.current = false; letturaCompletata.current = null; }
    return () => { sessioneLettura.current = undefined; };
  }, [open, fase, pagine, companyId]);
  useEffect(() => {
    if (!open || fase !== "compila" || !conAI || !companyId || !pagine.length) return;
    if (letturaCompletata.current?.pagine === pagine && letturaCompletata.current.companyId === companyId) return;
    const controller = new AbortController(), sessione = sessioneLettura.current;
    const attuale = () => !controller.signal.aborted && sessione === sessioneLettura.current;
    void (async () => {
      try {
        // È una sola bolla: tutti i PDF e tutte le fotografie, nell'ordine scelto.
        const file = await preparaPagineBolla(pagine.map(p => p.file), controller.signal, pagine.map(p => p.copia));
        if (!attuale()) return;
        const image_base64 = await inBase64(file);
        if (!attuale()) return;
        const { data: aiData, error } = await supabase.functions.invoke("ddt-ai-extract", {
          body: { image_base64, mime_type: file.type, file_name: file.name, company_id: companyId },
        });
        if (!attuale()) return;
        if (error) throw new Error(await edgeErrorMessage(error, "Lettura non riuscita"));
        if (!aiData?.success) throw new Error(aiData?.error ?? "Lettura non riuscita");
        applicaCorrente.current(aiData.ddt ?? {});
        letturaCompletata.current = {pagine, companyId};
        setLettura("fatta");
      } catch (err) {
        if (!attuale()) return;
        setLettura("errore");
        toast.error(`Lettura AI non riuscita: ${messaggioErrore(err)}. Compila a mano.`);
      }
    })();
    return () => controller.abort();
  }, [open, fase, conAI, companyId, pagine]);

  // Reset alla chiusura (con cleanup del timer).
  useEffect(() => {
    if (open) return;
    const timerId = window.setTimeout(() => {
      setFase("scelta");
      setPagine([]); setExtraFiles([]);
      setPoId(prefillPurchaseOrderId ?? ""); setOrderId(prefillOrderId ?? null);
      setRiferimentiOrdini(""); setCollegaCitati(true); setAltriOrdini(false);
      setSupplierId(undefined); setNumero(""); setData(format(new Date(), "yyyy-MM-dd"));
      dataToccata.current = false;
      setLettura("no"); setRighe([]); setRighePronte(null); setAiLettura(null); setAiConfidenza(null); setAiAvvisi([]); setFornitoreLetto(null);
      letturaCompletata.current = null;
      setDestinazioneLetta(null); setPropostaCommessa(null); setConAI(null); propostaFattaPer.current = null;
      setTrasportoACuraDi(null); setPorto(null); setCorriere(""); setTargaMezzo(""); setAutistaNome("");
      setAutistaTelefono(""); setOraArrivo(""); setOraPartenza("");
      setDestinazioneScelta(prefillOrderId ? "cantiere" : "magazzino"); setDestinazioneToccata(false);
      setQty(""); setStato("atteso"); setWarehouseId(null); setNomeMagazzino(NOME_MAGAZZINO);
      setRicevutoDaNome(""); setHasDamages(false); setNonConformita(""); setNote(""); setCaricaMagazzino(false);
    }, 200);
    return () => window.clearTimeout(timerId);
  }, [open, prefillPurchaseOrderId, prefillOrderId]);

  // La destinazione letta sulla bolla propone la commessa con lo stesso indirizzo di cantiere.
  const cantieri = useQuery({
    queryKey: ["ddt-cantieri-indirizzi", companyId],
    enabled: open && !!companyId && !!destinazioneLetta,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await documentiDb.from("orders").select("id, order_code, work_address, indirizzo_lavori")
        .eq("company_id", companyId).is("deleted_at", null).order("created_at", { ascending: false }).limit(5000);
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; order_code: string | null; work_address: string | null; indirizzo_lavori: string | null }>)
        .map((o) => ({ id: o.id, codice: o.order_code, indirizzo: o.indirizzo_lavori || o.work_address }));
    },
  });
  // Una proposta sola per destinazione letta: chi la toglie, o sceglie altro, ha deciso.
  useEffect(() => {
    if (!open || !destinazioneLetta || !cantieri.data || poId || orderId || propostaFattaPer.current === destinazioneLetta) return;
    const proposta = commessaDallaDestinazione(destinazioneLetta, cantieri.data);
    const aggiorna = window.setTimeout(() => {
      propostaFattaPer.current = destinazioneLetta;
      if (!proposta) return;
      setOrderId(proposta.id);
      setPropostaCommessa(proposta);
      if (!destinazioneToccata) setDestinazioneScelta("cantiere");
    }, 0);
    return () => window.clearTimeout(aggiorna);
  }, [open, destinazioneLetta, cantieri.data, poId, orderId, destinazioneToccata]);

  // La stessa bolla c'è già (registrata dalla fattura, o due volte per sbaglio): lo si dice prima di
  // registrarne una seconda (23/11/2026). Stesso fornitore, stesso numero letto, data entro 10 giorni.
  const availablePOs = useMemo(() => orders.filter((o) => o.status !== "annullato"), [orders]);
  const selectedPO = useMemo(() => availablePOs.find((o) => o.id === poId) ?? null, [availablePOs, poId]);
  // Il dettaglio deve funzionare anche se l'elenco completo degli ordini non è disponibile.
  const fornitoreOrdine = useQuery({
    queryKey: ["ddt-fornitore-ordine", companyId, poId],
    enabled: open && !!companyId && !!poId && !selectedPO?.supplier_id,
    queryFn: async () => {
      const { data: ordine, error } = await documentiDb.from("purchase_orders").select("supplier_id").eq("company_id", companyId).eq("id", poId).maybeSingle();
      if (error) throw error;
      return (ordine as { supplier_id: string | null } | null)?.supplier_id ?? null;
    },
  });
  const chiaveNumero = numeroDocumento(numero)?.chiave ?? "";
  const fornitoreDoppio = selectedPO?.supplier_id ?? fornitoreOrdine.data ?? supplierId ?? null;
  const doppione = useQuery({
    queryKey: ["ddt-stesso-numero", companyId, fornitoreDoppio, chiaveNumero],
    enabled: open && fase === "compila" && !!companyId && !!fornitoreDoppio && chiaveNumero.length >= 2,
    // Sempre riletto: la bolla appena registrata deve far comparire l'avviso se si riscrive lo stesso numero.
    staleTime: 0,
    // Il confronto normalizza separatori e spazi: filtrare il numero normalizzato
    // con ILIKE sul valore originale perde, ad esempio, «379/MAG».
    queryFn: () => loadCatalogPages<{ id: string; numero_ddt: string; data_ricezione: string; note: string | null }>(
      (a, b) => documentiDb.from("ddt_ricezione").select("id, numero_ddt, data_ricezione, note")
        .eq("company_id", companyId).eq("supplier_id", fornitoreDoppio).order("id").range(a, b),
    ),
  });
  const bollaGiaRegistrata = (doppione.data ?? []).find((d) => {
    const esito = confrontaNumeri(numeroDocumento(d.numero_ddt), numeroDocumento(numero));
    const giorni = giorniFra(d.data_ricezione, data);
    const stessoAnno = d.data_ricezione?.slice(0, 4) === data.slice(0, 4);
    return stessoAnno && (esito === "uguale" || (esito === "compatibile" && giorni != null && Math.abs(giorni) <= 10));
  }) ?? null;

  // Bolla senza numero (S12): «S/N gg/mm/aaaa», e «S/N gg/mm/aaaa (2)» per la seconda consegna dello
  // stesso fornitore nello stesso giorno, che altrimenti sembrerebbe la stessa bolla.
  const baseSenzaNumero = numero.trim().match(/^S\/N \d{2}\/\d{2}\/\d{4}/)?.[0] ?? null;
  const senzaNumero = !!baseSenzaNumero;
  const prossimoSenzaNumero = (() => {
    if (!baseSenzaNumero) return "";
    const presi = new Set((doppione.data ?? []).map((d) => d.numero_ddt.trim().toUpperCase()));
    let n = 2;
    while (presi.has(`${baseSenzaNumero} (${n})`.toUpperCase())) n++;
    return `${baseSenzaNumero} (${n})`;
  })();

  const supplierEffettivo = selectedPO?.supplier_id ?? fornitoreOrdine.data ?? supplierId ?? null;
  const citati = useMemo(() => ordiniCitatiNellaBolla(
    companyId ?? "", supplierEffettivo, data, riferimentiOrdini, note, righe, availablePOs,
  ), [companyId, supplierEffettivo, data, riferimentiOrdini, note, righe, availablePOs]);
  const idsCitati = citati.ordini.map(o => o.id);
  const idsDaConfrontare = Array.from(new Set([...idsCitati, ...(prefillPurchaseOrderId && poId ? [poId] : [])]));
  const righeOrdiniCitati = useQuery({
    queryKey: ["ddt-righe-ordini-citati", companyId, idsDaConfrontare],
    // Dall'ordine si parte subito: quando si preme «Compila ora» le righe ci sono già.
    enabled: open && (fase === "compila" || !!prefillPurchaseOrderId) && !!companyId && idsDaConfrontare.length > 0,
    // Il residuo cambia a ogni consegna confermata: riaprendo si rilegge.
    staleTime: 0,
    queryFn: () => loadCatalogPages<RigaOrdine & { order_items?: { gruppo_id?: string; measure_status?: string } | null }>(
      (a,b) => documentiDb.from("purchase_order_items")
        .select("id,purchase_order_id,description,sku,unit_of_measure,quantity,quantity_received,order_items(gruppo_id,measure_status)")
        .eq("company_id", companyId).in("purchase_order_id", idsDaConfrontare).order("sort_order").order("id").range(a,b),
    ),
  });
  const righeOrdini: RigaOrdine[] = (righeOrdiniCitati.data ?? []).map(o => ({
    ...o, su_misura: !!o.order_items?.gruppo_id || !!o.order_items?.measure_status,
  }));
  const abbinamentiCitati = abbinaRigheAgliOrdiniCitati(righe, righeOrdini,
    righe.map((_, i) => citati.perRiga[i]?.length ? citati.perRiga[i] : (prefillPurchaseOrderId && poId ? [poId] : [])));

  // ── Aperta da un ordine: le righe partono da quello che manca ─────────
  const daOrdine = !!prefillPurchaseOrderId && poId === prefillPurchaseOrderId && !merceGiaRegistrata;
  if (daOrdine && open && fase === "compila" && !righePronte && lettura !== "in_corso"
    && righeOrdiniCitati.isSuccess && !righeOrdiniCitati.isFetching) {
    // Stato derivato durante il render, come nella conferma della consegna: le righe compaiono insieme alla finestra.
    const pronte = righe.length ? [] : righeDaOrdine(righeOrdini, poId);
    setRighePronte(pronte);
    if (pronte.length) setRighe(pronte);
  }
  const legate = daOrdine
    ? righeOrdineDellaBolla(righe, righeOrdini, poId, collegaCitati ? abbinamentiCitati : [])
    : righe.map((_, i) => (collegaCitati ? abbinamentiCitati[i] : null));
  const confronto = daOrdine ? confrontoConOrdine(righe, legate, righeOrdini, poId) : [];
  const righeFuoriOrdine = daOrdine && righeOrdiniCitati.isSuccess ? righe.filter((r, i) => !legate[i] && r.descrizione.trim()) : [];
  const righeOrdine = daOrdine ? righeOrdini.filter((o) => o.purchase_order_id === poId) : [];
  const suMisura = righeOrdine.filter((o) => o.su_misura && Number(o.quantity) > Number(o.quantity_received ?? 0)).length;

  // «In cantiere» si può dire solo se si sa quale: con l'ODA la commessa arriva
  // dall'ordine, altrimenti è quella scelta a mano.
  const commessaNota = poId ? !!selectedPO?.orders?.order_code : !!orderId;
  const commessaEffettiva = poId ? selectedPO?.order_id ?? null : orderId;
  const destinazioneDellOrdine = selectedPO && destinazioneOda(selectedPO);
  const destinazioneEffettiva = destinazioneBollaNuova({
    scelta: destinazione,
    sceltaToccata: destinazioneToccata,
    commessaNota,
    nessunMagazzino,
    dallOrdine: destinazioneDellOrdine,
  });
  // Dove entra davvero: quello scelto, quello scritto sull'ordine, altrimenti il predefinito dell'azienda.
  const magazzinoProposto = warehouseId ?? selectedPO?.delivery_warehouse_id ?? magazzinoAzienda;
  // L'OdA collegato non prova che l'intero residuo sia arrivato.
  const spuntaCarico = !citati.citati && mostraSpuntaCarico({
    destinazione: destinazioneEffettiva,
    puoMagazzino: permessi.canEditWarehouse && !permessi.solaLettura,
  });

  const documento = pagine[0] ?? null;
  const erroreVerifica = erroreVerificaDDT({ data, stato, quantita: righe.length ? "" : qty, righe, haDocumento: !!documento });
  const problemi = problemiBolla({ numero, data, destinazione: destinazioneEffettiva, orderId: commessaEffettiva, righe });
  const bloccata = bollaGiaRegistrata ? tr("Bolla già registrata: apri quello esistente.") : problemi.length ? problemi.join(" · ") : erroreVerifica;

  // ── Salvataggio ───────────────────────────────────
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInCorso = useRef(false);

  const caricaFile = async (ddtId: string) => {
    if (documento) await uploadMainDDT.mutateAsync({ ddtId, file: documento.file });
    const altri = [...pagine.slice(1), ...extraFiles];
    if (altri.length) await uploadAttachments.mutateAsync({ ddtId, files: altri.map((f) => ({ file: f.file, kind: f.kind })) });
  };

  const dopoIlSalvataggio = (id: string, etichetta: string, { registrata = false, carico = null }: { registrata?: boolean; carico?: EsitoCarico | null } = {}) => {
    const apri = () => navigate(`/azienda/ddt/${id}?conferma=1`);
    const entrataTutta = carico?.stato === "caricato" && carico.escluse.length === 0;
    // L1, 07/12/2026: si arriva sulla conferma della consegna, già proposta riga per riga.
    // 23/12/2026: anche da «Arrivata merce», che si chiudeva lasciando la bolla «Attesa» e l'ordine da ricevere.
    const allaConferma = !restaQui || (registrata && merceArrivata && !entrataTutta);
    const azione = { label: tr("Apri"), onClick: apri };
    onCreated?.(id);
    onOpenChange(false);
    // Un avviso solo: «Bolla caricata» copriva quello con le righe rimaste fuori dal magazzino.
    const avvisato = !!carico && avvisaEsitoCarico(carico, etichetta, allaConferma ? undefined : azione);
    if (allaConferma) apri();
    else if (!avvisato) toast.success(tr("Bolla {etichetta} caricata", { etichetta: String(etichetta ?? "") }), { action: azione });
  };

  /** Doppio clic: due bolle. Il guardiano nel ref chiude la finestra fra i due clic. */
  const conGuardia = async (lavoro: () => Promise<void>) => {
    if (submitInCorso.current) return;
    submitInCorso.current = true;
    setIsSubmitting(true);
    try {
      await lavoro();
    } catch {
      // Toast gestito dalle mutation
    } finally {
      submitInCorso.current = false;
      setIsSubmitting(false);
    }
  };

  /** «Salva e compila dopo»: il documento, più fornitore e numero se ci sono. */
  const salvaDopo = () =>
    conGuardia(async () => {
      const created = await createDDT.mutateAsync({
        soloDocumento: true,
        numeroFacoltativo: true,
        magazzinoFacoltativo: true,
        purchase_order_id: poId || null,
        order_id: poId ? null : orderId,
        supplier_id: poId ? null : supplierId ?? null,
        destinazione: destinazioneEffettiva,
        numero_ddt: numero.trim(),
        data_ricezione: data,
        quantita_ricevuta: 0,
        stato: "atteso",
        righe: [],
      });
      try {
        await caricaFile(created.id);
      } catch {
        onCreated?.(created.id);
        onOpenChange(false);
        toast.error(tr("Bolla creata, ma allegato non caricato"), { description: tr("Apri la bolla creata e aggiungi l'allegato senza crearne un altro."), action: { label: tr("Apri bolla"), onClick: () => navigate(`/azienda/ddt/${created.id}`) } });
        return;
      }
      dopoIlSalvataggio(created.id, numero.trim() || "da compilare");
    });

  const registra = () => {
    if (bloccata) {
      toast.error(bloccata);
      return;
    }
    return conGuardia(async () => {
      const created = await createDDT.mutateAsync({
        soloDocumento: true,
        ordini_citati: collegaCitati ? idsCitati : [],
        purchase_order_id: poId || null,
        order_id: poId ? null : orderId,
        supplier_id: collegaCitati && idsCitati.length > 0 ? supplierEffettivo : (poId ? null : supplierId ?? null),
        destinazione: destinazioneEffettiva,
        magazzinoFacoltativo: nessunMagazzino,
        trasporto_a_cura_di: trasportoACuraDi,
        porto,
        righe: righe.map((r, i) => legate[i] && !r.purchase_order_item_id
          ? { ...r, purchase_order_item_id: legate[i]?.id, abbinamento: "auto" }
          : r),
        // «Bolla caricata» con «Apri» lo dice già questa finestra: due avvisi uno sull'altro no.
        senzaAvviso: !!restaQui,
        ai_lettura: aiLettura,
        ai_confidenza: aiConfidenza,
        ai_avvisi: aiAvvisi,
        numero_ddt: numero.trim(),
        data_ricezione: data,
        quantita_ricevuta: citati.citati ? 0 : quantitaRicevutaLegacy(righe, numeroScritto(qty) ?? 0),
        // Dall'ordine lo stato non si sceglie: lo dà la conferma della consegna, tranne il danno segnalato qui.
        stato: daOrdine ? (hasDamages ? "non_conforme" : "atteso") : citati.citati && stato !== "non_conforme" ? "atteso" : stato,
        note: note.trim() || null,
        warehouse_id: destinazioneEffettiva === "magazzino" ? magazzinoProposto : null,
        corriere: corriere.trim() || null,
        targa_mezzo: targaMezzo.trim() || null,
        autista_nome: autistaNome.trim() || null,
        autista_telefono: autistaTelefono.trim() || null,
        ora_arrivo: oraArrivo ? new Date(`${data}T${oraArrivo}`).toISOString() : null,
        ora_partenza: oraPartenza ? new Date(`${data}T${oraPartenza}`).toISOString() : null,
        ricevuto_da_nome: ricevutoDaNome.trim() || null,
        non_conformita: nonConformita.trim() || null,
        has_damages: hasDamages,
      });
      try {
        await caricaFile(created.id);
      } catch {
        onCreated?.(created.id);
        onOpenChange(false);
        toast.error(tr("Bolla creata, ma allegato non caricato"), { description: created.righeIncomplete ? tr("Apri la bolla creata: allegato e righe sono da completare.") : tr("Apri la bolla creata e aggiungi l'allegato senza crearne un altro."), action: { label: tr("Apri bolla"), onClick: () => navigate(`/azienda/ddt/${created.id}`) } });
        return;
      }
      if (created.righeIncomplete) {
        onCreated?.(created.id);
        onOpenChange(false);
        navigate(`/azienda/ddt/${created.id}`);
        return;
      }
      const carico = spuntaCarico && caricaMagazzino ? await caricaAlSalvataggio(created.id) : null;
      dopoIlSalvataggio(created.id, numero.trim(), { registrata: true, carico });
    });
  };

  const compilaOra = () => {
    setFase("compila");
    if (conAI && documento && !(letturaCompletata.current?.pagine === pagine && letturaCompletata.current.companyId === companyId)) setLettura("in_corso");
  };

  const creaMagazzino = async () => {
    setCreandoMagazzino(true);
    try {
      const creato = await elencoMagazzini.createWarehouse({
        name: nomeMagazzino.trim() || NOME_MAGAZZINO,
        type: "main",
        is_active: true,
        is_default: true,
        position: 0,
      });
      setWarehouseId(creato.id);
    } catch {
      // toast dal hook
    } finally {
      setCreandoMagazzino(false);
    }
  };

  const files = useMemo(() => pagine.map((p) => p.file), [pagine]);

  const campoOrdine = (
            <div className="space-y-1 text-xs font-medium text-muted-foreground">
              {tr("Ordine d'acquisto (facoltativo)")}
              <Select value={poId || "nessuno"} onValueChange={(v) => setPoId(v === "nessuno" ? "" : v)}>
                <SelectTrigger className="h-9 text-sm text-foreground" aria-label={tr("Ordine d'acquisto")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  <SelectItem value="nessuno">{tr("Nessun ordine")}</SelectItem>
                  {availablePOs.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.oda_number} · {o.suppliers?.name || tr("Fornitore ignoto")}{o.orders?.order_code ? ` · ${o.orders.order_code}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
  );

  // La stessa compilazione può vivere nella finestra di ricezione dell'ordine.
  const scelta = (
    <>
          {/* Dentro «Registra arrivo merce» titolo e spiegazione ci sono già. */}
          {!incorporata && <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileCheck className="h-5 w-5 text-primary" />
              {tr("Nuova bolla fornitore")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {tr("Per la merce arrivata da un fornitore. Allega la bolla e di' di chi è: ordine e commessa si possono aggiungere anche dopo.")}
            </DialogDescription>
          </DialogHeader>}

          <div className={cn("grid items-start gap-4", !incorporata && "lg:grid-cols-2")}>
            <div className="min-w-0 space-y-3">
            {poId && !incorporata && <p className="rounded-md border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs text-slate-700">{tr("La merce è arrivata senza bolla? Chiudi questa finestra e usa «Arrivata merce» nell'ordine. Potrai collegare il documento in seguito.")}</p>}
            {pagine.length === 0 ? (
              <DDTAttachmentUploader
                title={tr("Carica la bolla")}
                description={tr("Foto (anche più pagine) o PDF.")}
                defaultKind="ddt"
                multiple
                onFilesSelected={(nuovi) =>
                  setPagine(nuovi.map((n, i) => ({ file: n.file, kind: i === 0 ? "ddt" : "bolla", id: crypto.randomUUID() })))
                }
              />
            ) : (
              <ul className="space-y-1" aria-label={tr("Pagine della bolla")}>
                {pagine.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-md border bg-primary/5 px-2 py-1.5 text-sm">
                    <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{p.file.name}</span>
                    {conAI && <RegolaFoto
                      file={p.file}
                      copia={p.copia}
                      scegli={copia => setPagine(prev => prev.map(item => item.id === p.id ? { ...item, copia } : item))}
                    />}
                    <span className="text-[11px] text-muted-foreground">{(p.file.size / 1024 / 1024).toFixed(1)} MB</span>
                    <Button
                      type="button" size="icon" variant="ghost" className="h-7 w-7"
                      aria-label={tr("Togli {name}", { name: String(p.file.name ?? "") })}
                      onClick={() => {
                        setPagine((x) => x.filter((_, j) => j !== i).map((f, j) => ({ ...f, kind: j === 0 ? "ddt" : "bolla" })));
                        setLettura("no");
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            {documento && (
              <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                  {tr("Leggi con l'AI")}
                  <span className="text-xs text-muted-foreground">{tr("compila i campi da sola")}</span>
                </span>
                <Switch checked={conAI} onCheckedChange={setConAI} aria-label={tr("Leggi con l'AI")} />
              </label>
            )}

            <AltriAllegati files={extraFiles} onChange={setExtraFiles} />
            </div>

            {/* Di chi è la bolla: prima si vedeva solo il caricatore, e ordine e commessa comparivano al passo dopo. */}
            <section className="min-w-0 space-y-3" aria-label={tr("Di chi è questa bolla")}>
              <p className="text-sm font-semibold">{tr("Di chi è questa bolla")}</p>
              {selectedPO && (
                <p className="rounded-md bg-muted/50 px-3 py-2 text-xs">
                  {tr("Dall'ordine")} <span className="font-medium">{selectedPO.oda_number}</span>
                  {selectedPO.suppliers?.name ? ` · ${selectedPO.suppliers.name}` : ""}
                </p>
              )}
              {!poId && (
                <div className="space-y-1">
                  <Label className="text-xs">{tr("Fornitore")}</Label>
                  <SupplierSelect
                    searchable
                    value={supplierId}
                    onValueChange={(v) => setSupplierId(v)}
                    placeholder={tr("Se lo sai")}
                    fallbackCompanyId={companyId ?? undefined}
                  />
                </div>
              )}
              {!prefillPurchaseOrderId && availablePOs.length > 0 && campoOrdine}
              {!poId && (
                <div className="space-y-1">
                  <Label className="text-xs">{tr("Commessa (facoltativa)")}</Label>
                  <OrderSelectCombobox companyId={companyId ?? undefined} filtroIniziale="all" value={orderId ?? undefined}
                    placeholder={tr("Nessuna: merce per il magazzino")} onChange={(id) => setOrderId(id)} />
                </div>
              )}
              <div className="space-y-1">
                <Label className="text-xs">{tr("Numero bolla")}</Label>
                <Input aria-label={tr("Numero bolla")} value={numero} onChange={(e) => setNumero(e.target.value)} placeholder={tr("Se lo sai")} className="h-9" />
              </div>
            </section>
          </div>

          <DialogFooter className="items-center max-sm:flex-col max-sm:items-stretch max-sm:gap-2 sm:justify-between">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              {documento ? tr("«Compila ora» apre le righe della merce accanto all'originale. «Salva e compila dopo» tiene la bolla nell'elenco, da completare.")
                : tr("Non hai la bolla con te? «Compila ora» funziona anche senza file: scrivi le righe a mano e la alleghi dopo.")}
            </p>
            <div className="flex flex-wrap gap-2 max-sm:[&>button]:flex-1 [&>button]:whitespace-nowrap">
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting} className="text-muted-foreground">
                {tr("Annulla")}
              </Button>
              <Button variant="outline" onClick={() => void salvaDopo()} disabled={!documento || isSubmitting}>
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {tr("Salva e compila dopo")}
              </Button>
              <Button onClick={compilaOra} disabled={isSubmitting}>
                {tr("Compila ora")}
              </Button>
            </div>
          </DialogFooter>
    </>
  );

  return (
    <>
      {incorporata ? (open && fase === "scelta" && scelta) : (
        <Dialog open={open && fase === "scelta"} onOpenChange={(v) => { if (!isSubmitting) onOpenChange(v); }}>
          <DialogContent struttura="scorrevole" ampiezza="modulo" className="sm:max-w-4xl">{scelta}</DialogContent>
        </Dialog>
      )}
      {(!incorporata || (open && fase === "compila")) && <FinestraBollaFotoRighe
        incorporata={incorporata}
        senzaCornice={incorporata}
        open={open && fase === "compila"}
        onOpenChange={(v) => { if (!v) setFase("scelta"); }}
        titolo={tr("Nuova bolla fornitore")}
        files={files}
        letturaOriginale={aiLettura}
        companyId={companyId}
        testata={{ numero, data, supplierId: supplierId ?? null, orderId: commessaEffettiva, destinazione: destinazioneEffettiva }}
        onTestataChange={(p) => {
          if (p.numero !== undefined) setNumero(p.numero);
          if (p.data !== undefined) { dataToccata.current = true; setData(p.data); }
          if (p.supplierId !== undefined) setSupplierId(p.supplierId ?? undefined);
          if (p.orderId !== undefined) setOrderId(p.orderId);
        }}
        righe={righe}
        onRigheChange={(dopo) => setRighe((prima) => mantieniLegameOrdine(prima, dopo))}
        fornitoreLetto={supplierId ? null : fornitoreLetto}
        ordineAcquisto={selectedPO ? `${selectedPO.oda_number}${selectedPO.suppliers?.name ? ` · ${selectedPO.suppliers.name}` : ""}` : null}
        testataExtra={<>
          {!prefillPurchaseOrderId && availablePOs.length > 0 && (
            <div className="col-span-full">{campoOrdine}</div>
          )}
          {bollaGiaRegistrata && senzaNumero ? (
            <p role="alert" className="col-span-full rounded-md border border-orange-200 px-3 py-2 text-xs">
              {tr("Questo fornitore ha già una bolla senza numero del {data}.", { data: bollaGiaRegistrata.data_ricezione.split("-").reverse().join("/") })}{" "}
              <button type="button" className="font-medium underline" onClick={() => { onOpenChange(false); navigate(`/azienda/ddt/${bollaGiaRegistrata.id}`); }}>{tr("Se è la stessa, aprila")}</button>
              {"; "}
              <button type="button" className="font-medium underline" onClick={() => setNumero(prossimoSenzaNumero)}>{tr("se è un'altra consegna, registrala come {numero}", { numero: prossimoSenzaNumero })}</button>.
            </p>
          ) : bollaGiaRegistrata && (
            <p role="alert" className="col-span-full rounded-md border border-orange-200 px-3 py-2 text-xs">
              {bollaGiaRegistrata.note?.startsWith("Registrata dalla fattura")
                ? tr("Questo fornitore ha già la bolla {numero} del {data}, registrata dalla fattura.", { numero: bollaGiaRegistrata.numero_ddt, data: bollaGiaRegistrata.data_ricezione.split("-").reverse().join("/") })
                : tr("Questo fornitore ha già la bolla {numero} del {data}.", { numero: bollaGiaRegistrata.numero_ddt, data: bollaGiaRegistrata.data_ricezione.split("-").reverse().join("/") })}{" "}
              <button type="button" className="font-medium underline" onClick={() => { onOpenChange(false); navigate(`/azienda/ddt/${bollaGiaRegistrata.id}`); }}>{tr("Aprila e allega lì l’originale")}</button>{" "}{tr("invece di registrarne una seconda.")}
            </p>
          )}
          {propostaCommessa && orderId === propostaCommessa.id && !poId && (
            <p role="status" className="col-span-full rounded-md bg-primary/5 px-3 py-2 text-xs">
              Commessa {propostaCommessa.codice ?? ""} proposta dall’indirizzo scritto sulla bolla ({propostaCommessa.motivo}). Controlla prima di registrare.
            </p>
          )}
          {/* Dall'ordine il riferimento si sa già: il campo serve solo se la stessa bolla ne consegna altri. */}
          {(!daOrdine || altriOrdini || !!riferimentiOrdini.trim() || citati.citati) ? <div className="col-span-full space-y-1">
            <Label htmlFor="ddt-ordini-citati">{tr("Riferimenti ordini d’acquisto")}</Label>
            <Input id="ddt-ordini-citati" value={riferimentiOrdini} onChange={e => setRiferimentiOrdini(e.target.value)}
              placeholder={tr("Numeri degli ordini sulla bolla, separati da virgole")} />
            {citati.ordini.length > 0 && <>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={collegaCitati} onChange={e => setCollegaCitati(e.target.checked)} />
                {tr("Collega {ordini}", { ordini: citati.ordini.map(o => o.numero).join(", ") })}
              </label>
              {righeOrdiniCitati.isFetching && <p role="status" className="text-xs">{tr("Verifica delle righe d’ordine in corso.")}</p>}
              {righeOrdiniCitati.isError && <p role="alert" className="text-xs">{tr("Righe d’ordine da verificare dopo il salvataggio.")}</p>}
              {collegaCitati && abbinamentiCitati.some(Boolean) && <ul className="text-xs text-muted-foreground">
                {abbinamentiCitati.map((o, i) => o && (
                  <li key={i}>{righe[i].codice_articolo} · {citati.ordini.find(p => p.id === o.purchase_order_id)?.numero}</li>
                ))}
              </ul>}
            </>}
            {citati.pendenti.length > 0 && <p role="alert" className="text-xs text-orange-800 dark:text-orange-300">{tr("Ordini da verificare. {pendenti}", { pendenti: citati.pendenti.join(", ") })}</p>}
            {citati.citati && <p className="text-xs text-muted-foreground">{tr("Conferma le quantità in Consegne dopo il salvataggio.")}</p>}
          </div> : (
            <button type="button" className="col-span-full justify-self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setAltriOrdini(true)}>
              {tr("La bolla consegna anche altri ordini")}
            </button>
          )}
        </>}
        stato={
          lettura === "in_corso" ? (
            <p role="status" className="flex items-center gap-2 rounded-md bg-primary/5 px-3 py-2 text-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> {tr("Sto leggendo la bolla: i campi si riempiono da soli. Intanto puoi scrivere.")}
            </p>
          ) : lettura === "fatta" ? (
            <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              {tr(righe.length === 1 ? "Letta dall'AI: {n} riga. Controlla e correggi guardando l'originale." : "Letta dall'AI: {n} righe. Controlla e correggi guardando l'originale.", { n: righe.length })}
            </p>
          ) : lettura === "errore" ? (
            <p role="status" className="text-xs font-medium text-orange-800 dark:text-orange-300">
              {tr("Lettura non riuscita: scrivi i dati guardando l'originale.")}
            </p>
          ) : daOrdine && righePronte?.length && legate.some(Boolean) ? (
            <p role="status" className="text-xs text-muted-foreground">
              {tr("Le righe sono quelle che mancano dall'ordine: correggi le quantità guardando la bolla.")}
            </p>
          ) : null
        }
        carico={{ visibile: spuntaCarico, valore: caricaMagazzino, onChange: (v) => { caricoToccato.current = true; setCaricaMagazzino(v); } }}
        conferma={{ etichetta: "Registra bolla", onConferma: () => void registra(), inCorso: isSubmitting, bloccata }}
        etichettaChiudi="Indietro"
      >
        {daOrdine && (righeOrdiniCitati.isError || righeOrdiniCitati.isLoading || righeOrdine.length > 0) && (
          <SezioneBolla titolo={tr("Confronto con l'ordine")}>
            {righeOrdiniCitati.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {tr("Impossibile confrontare le righe: verifica l'ordine prima di confermare.")}{" "}
                <button type="button" className="underline" onClick={() => void righeOrdiniCitati.refetch()}>{tr("Riprova")}</button>
              </p>
            ) : righeOrdiniCitati.isLoading ? (
              <p role="status" className="text-xs text-muted-foreground">{tr("Confronto in corso…")}</p>
            ) : <>
              {confronto.length > 0 ? (
                <table className="w-full text-xs">
                  <thead className="text-muted-foreground">
                    <tr className="grid grid-cols-4 gap-x-2 sm:table-row">
                      <th scope="col" className="hidden pb-1 text-left font-medium sm:table-cell">{tr("Articolo")}</th>
                      {["Ordinato", "Ricevuto", "In bolla", "Residuo"].map((c) => <th key={c} scope="col" className="!whitespace-nowrap pb-1 text-right font-medium sm:pl-4">{tr(c)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {confronto.map((c) => (
                      <tr key={c.id} className="grid grid-cols-4 gap-x-2 border-t py-1.5 sm:table-row sm:py-0">
                        <td className="col-span-4 sm:w-full sm:py-1.5">{c.articolo}</td>
                        {[c.ordinato, c.ricevuto, c.inBolla].map((q, i) => (
                          <td key={i} className={cn("whitespace-nowrap text-right tabular-nums sm:py-1.5 sm:pl-4", i < 2 && "text-muted-foreground")}>{quantitaConUnita(q, c.unita)}</td>
                        ))}
                        <td className={cn("whitespace-nowrap text-right tabular-nums sm:py-1.5 sm:pl-4", c.inPiu > 0 && "font-medium text-orange-800 dark:text-orange-300")}>
                          {c.inPiu > 0 ? tr("{quantita} in più", { quantita: quantitaConUnita(c.inPiu, c.unita) }) : quantitaConUnita(c.residuo, c.unita)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : suMisura === 0 && (
                <p className="text-xs text-muted-foreground">{tr("Di quest'ordine è già arrivato tutto.")}</p>
              )}
              {righeFuoriOrdine.length > 0 && (
                <p className="mt-2 text-xs text-orange-800 dark:text-orange-300">
                  {tr("Non trovo nell'ordine: {righe}. Lo decidi quando confermi la consegna.", { righe: righeFuoriOrdine.map((r) => r.descrizione.trim()).join(", ") })}
                </p>
              )}
              {suMisura > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {tr(suMisura === 1 ? "1 articolo su misura: si spunta sulla pagina della bolla." : "{n} articoli su misura: si spuntano sulla pagina della bolla.", { n: suMisura })}
                </p>
              )}
            </>}
          </SezioneBolla>
        )}

        <SezioneBolla titolo={tr("Trasporto")}>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Chi ha portato la merce")}>
            {TRASPORTI.map((t) => (
              <button key={t.key} type="button" aria-pressed={trasportoACuraDi === t.key} className={bottoneScelta(trasportoACuraDi === t.key)}
                onClick={() => setTrasportoACuraDi(trasportoACuraDi === t.key ? null : t.key)}>
                {tr(t.label)}
              </button>
            ))}
            <span className="mx-1 self-center text-xs text-muted-foreground">{tr("Porto")}</span>
            {(["franco", "assegnato"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={porto === p} className={bottoneScelta(porto === p)}
                title={p === "franco" ? tr("Compreso nel prezzo: in fattura non arriva") : tr("A nostro carico: in fattura c'è anche il trasporto")}
                onClick={() => setPorto(porto === p ? null : p)}>
                {p === "franco" ? tr("Franco") : tr("Assegnato")}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {trasportoACuraDi !== "noi" && (
              <label className="col-span-2 space-y-1 text-xs text-muted-foreground">
                {trasportoACuraDi === "terzi" ? tr("Corriere") : tr("Chi l'ha portata")}
                <Input aria-label={tr("Corriere")} value={corriere} onChange={(e) => setCorriere(e.target.value)} placeholder={tr("GLS, DHL, il fornitore…")} className="h-9 text-sm text-foreground" />
              </label>
            )}
            <div className="space-y-1 text-xs text-muted-foreground">
              {trasportoACuraDi === "noi" ? tr("Targa del nostro mezzo") : tr("Targa mezzo")}
              <CampoConProposte
                ariaLabel={tr("Targa mezzo")}
                valore={targaMezzo}
                onChange={setTargaMezzo}
                proposte={trasportoACuraDi === "noi" ? proposte.data?.mezzi ?? [] : []}
                placeholder={trasportoACuraDi === "noi" ? tr("Cerca fra i mezzi o scrivi") : tr("AB123CD")}
                maiuscolo
              />
            </div>
            <div className="space-y-1 text-xs text-muted-foreground">
              {trasportoACuraDi === "noi" ? tr("Chi è andato") : tr("Autista")}
              <CampoConProposte
                ariaLabel={tr("Autista")}
                valore={autistaNome}
                onChange={setAutistaNome}
                proposte={trasportoACuraDi === "noi" ? proposte.data?.autisti ?? [] : []}
                placeholder={trasportoACuraDi === "noi" ? tr("Cerca fra il personale o scrivi") : tr("Mario Rossi")}
              />
            </div>
            {trasportoACuraDi !== "noi" && (
              <label className="space-y-1 text-xs text-muted-foreground">
                {tr("Telefono autista")}
                <Input type="tel" aria-label={tr("Telefono autista")} value={autistaTelefono} onChange={(e) => setAutistaTelefono(e.target.value)} className="h-9 text-sm text-foreground" />
              </label>
            )}
            <label className="space-y-1 text-xs text-muted-foreground">
              {tr("Ora arrivo")}
              <Input type="time" aria-label={tr("Ora arrivo")} value={oraArrivo} onChange={(e) => setOraArrivo(e.target.value)} className="h-9 text-sm text-foreground" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              {tr("Ora partenza")}
              <Input type="time" aria-label={tr("Ora partenza")} value={oraPartenza} onChange={(e) => setOraPartenza(e.target.value)} className="h-9 text-sm text-foreground" />
            </label>
          </div>
        </SezioneBolla>

        <SezioneBolla titolo={tr("Dove va la merce")}>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("Dove va la merce")}>
            <button type="button" aria-pressed={destinazioneEffettiva === "magazzino"} className={bottoneScelta(destinazioneEffettiva === "magazzino")} onClick={() => setDestinazione("magazzino")}>
              {tr("In magazzino")}
            </button>
            <button type="button" aria-pressed={destinazioneEffettiva === "cantiere"} disabled={!commessaNota} className={cn(bottoneScelta(destinazioneEffettiva === "cantiere"), "disabled:opacity-40")}
              title={commessaNota ? tr("Non passa dal magazzino: è già sul posto") : tr("Serve prima la commessa")} onClick={() => setDestinazione("cantiere")}>
              {tr("Direttamente in cantiere")}
            </button>
            {!commessaNota && <span className="text-[11px] text-muted-foreground">{tr("Per il cantiere scegli prima la commessa.")}</span>}
            {commessaNota && !destinazioneToccata && destinazioneDellOrdine === destinazioneEffettiva && <span className="text-[11px] text-muted-foreground">{tr("Dall'ordine")}</span>}
          </div>
          {destinazioneEffettiva === "magazzino" && (
            <div className="mt-2">
              {!nessunMagazzino ? (
                <WarehouseSelect value={magazzinoProposto} onChange={setWarehouseId} placeholder={tr("Scegli il magazzino")} />
              ) : warehouseId ? (
                <p className="text-xs text-emerald-800 dark:text-emerald-300">{tr("Magazzino creato: la merce entra lì.")}</p>
              ) : permessi.isAdmin ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="w-full text-xs text-muted-foreground">{tr("Non hai ancora un magazzino: crealo ora, oppure registra la bolla e il carico resta in sospeso.")}</p>
                  <Input aria-label={tr("Nome del magazzino")} value={nomeMagazzino} onChange={(e) => setNomeMagazzino(e.target.value)} className="h-9 max-w-xs text-sm" />
                  <Button type="button" size="sm" variant="outline" disabled={creandoMagazzino} onClick={() => void creaMagazzino()}>
                    {creandoMagazzino && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {tr("Crea il magazzino")}
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tr("Non hai magazzini: la bolla si registra lo stesso, e il carico resta in sospeso finché l'amministratore non ne crea uno (Impostazioni, Magazzini). Poi lo confermi dalla pagina della bolla.")}
                </p>
              )}
            </div>
          )}
        </SezioneBolla>

        <SezioneBolla titolo={tr("Ricevimento")}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {!daOrdine && <label className="space-y-1 text-xs text-muted-foreground">
              {tr("Stato")}
              <Select value={stato} onValueChange={(v) => { statoToccato.current = true; setStato(v as DDTStato); }}>
                <SelectTrigger className="h-9 text-sm text-foreground" aria-label={tr("Stato bolla")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATI.map((s) => <SelectItem key={s.key} value={s.key}>{tr(s.label)}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>}
            {/* Dall'ordine il totale sta già nel confronto, riga per riga. */}
            {!(daOrdine && righe.length > 0) && <label className="space-y-1 text-xs text-muted-foreground">
              {tr("Quantità ricevuta")}
              {righe.length ? <output aria-label={tr("Quantità ricevuta per unità")} className="block min-h-9 rounded-md border bg-muted/30 px-3 py-2 text-sm text-foreground">{formattaQuantitaPerUnita(righe, intlCampo(), tr)}</output>
                : <Input type="text" inputMode="decimal" aria-label={tr("Quantità ricevuta")} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" className="h-9 text-right text-sm tabular-nums text-foreground" />}
            </label>}
            <label className="col-span-2 space-y-1 text-xs text-muted-foreground">
              {tr("Ricevuto da")}
              <Input aria-label={tr("Ricevuto da")} value={ricevutoDaNome} onChange={(e) => setRicevutoDaNome(e.target.value)} placeholder={tr("Chi ha preso la merce")} className="h-9 text-sm text-foreground" />
            </label>
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <Switch checked={hasDamages} onCheckedChange={setHasDamages} aria-label={tr("Danni o non conformità")} />
            {tr("Danni o non conformità")}
          </label>
          {hasDamages && (
            <Textarea aria-label={tr("Descrizione non conformità")} value={nonConformita} onChange={(e) => setNonConformita(e.target.value)} rows={2}
              placeholder={tr("Pezzi mancanti, articoli danneggiati, imballo rotto…")} className="mt-2 text-sm" />
          )}
          <Textarea aria-label={tr("Note")} value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={tr("Note interne (facoltative)")} className="mt-2 text-sm" />
        </SezioneBolla>
      </FinestraBollaFotoRighe>}
    </>
  );
}

// ─── Allegati in più: packing list, foto dei danni, firma ──────────────────
function AltriAllegati({ files, onChange }: { files: LocalFile[]; onChange: (f: LocalFile[]) => void }) {
  const t = useT();
  const [pickerKind, setPickerKind] = useState<DDTAttachmentKind>("packing_list");
  return (
    <details className="rounded-md border bg-muted/10">
      <RigaApribile className="select-none px-3 py-2 text-xs font-medium">
        <Paperclip className="mr-2 inline h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        {t("Altri allegati (facoltativi)")}{files.length > 0 ? ` · ${files.length}` : ""}
      </RigaApribile>
      <div className="space-y-2 border-t p-3">
        <Select value={pickerKind} onValueChange={(v) => setPickerKind(v as DDTAttachmentKind)}>
          <SelectTrigger className="h-8 text-xs" aria-label={t("Tipo di allegato")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="packing_list">{t("Packing list")}</SelectItem>
            <SelectItem value="danni">{t("Foto danni / non conformità")}</SelectItem>
            <SelectItem value="firma">{t("Firma ricevente")}</SelectItem>
            <SelectItem value="altro">{t("Altro")}</SelectItem>
          </SelectContent>
        </Select>
        <DDTAttachmentUploader
          compact
          defaultKind={pickerKind}
          multiple
          onFilesSelected={(added) => onChange([...files, ...added.map((a) => ({ file: a.file, kind: a.kind, id: crypto.randomUUID() }))])}
        />
        {files.map((f) => (
          <p key={f.id} className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate">{f.file.name} · {f.kind}</span>
            <button type="button" className="text-rose-600 hover:underline" onClick={() => onChange(files.filter((x) => x.id !== f.id))}>{t("Rimuovi")}</button>
          </p>
        ))}
      </div>
    </details>
  );
}
