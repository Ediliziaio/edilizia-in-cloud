import { OfferteExtra } from "./OfferteExtra";
/**
 * Il lavoro extra, in tre passi (06/11/2026). Florin: «il popup delle varianti per la creazione non è troppo
 * complicato?». Prima: dodici campi, tre sezioni richiudibili, «Salva bozza», «Prepara PDF», «Crea link»,
 * «Copia link», «Invia per email», e la copia firmata dietro un dettaglio con cinque controlli.
 *
 * Ora: 1) cosa fai  2) rivedi  3) manda. Il salvataggio e il PDF li fa il passo, non l'utente; mandare al
 * cliente è un clic (salva, blocca il PDF, crea il link, manda l'email); «Firmato su carta» chiede il file,
 * il nome e la data, e basta.
 *
 * Le protezioni restano quelle di prima: il PDF si blocca quando parte, i documenti non si sovrascrivono,
 * l'approvazione vuole il permesso e una conferma, e la firma online passa sempre dal token.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { emailVera } from "@/lib/preventivatore/selezionaCliente";
import { createPdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { useQuery } from "@tanstack/react-query";
import { useCondizioniDocumento } from "@/hooks/useCondizioniDocumento";
import { toast } from "sonner";
import { Ban, Check, Copy, Loader2, Mail, PenLine, Trash2, Upload, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useVariationWorkflow, type WorkflowResponse, type WorkflowEvidence } from "@/hooks/useVariationWorkflow";
import { useRichiediFirma } from "@/hooks/useRichiediFirma";
import { eUnaFoto, fotoInPdfBase64, nomePdfDellaFoto } from "@/lib/orders/fotoFirmataInPdf";
import { emptyVariationDraft, variationImpact, type VariationDraft } from "@/lib/orders/variationDraft";
import { bozzaPulita, calaIlContratto, campoDaCorreggere, deltaBozza, leggiImporto } from "@/lib/orders/variationCampi";
import { variationDocumentContext } from "@/lib/orders/variationDocumentContext";
import { formatCurrency } from "@/lib/formatters";
import { conRigheVuote } from "@/lib/condizioni/campi";
import { VariationEditor, type VariationContext } from "./VariationEditor";
import { VariationTemplatePicker } from "./VariationTemplatePicker";
import { PdfBlobLivePreviewPanel } from "@/components/shared/PdfBlobLivePreviewPanel";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { OfficeSelect } from "./OfficeSelect";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { ORDER_RELATED_ACTIONS, orderRelatedAllowed } from "@/lib/authorization/orderRelatedAccess";

type Passo = "cosa" | "rivedi" | "manda";
const PASSI: { id: Passo; titolo: string }[] = [
  { id: "cosa", titolo: "Cosa fai" },
  { id: "rivedi", titolo: "Rivedi" },
  { id: "manda", titolo: "Manda" },
];

/** I pulsanti in fondo sul telefono: due per riga e il principale da solo sopra (22/12/2026: tre in fila si sovrapponevano). */
const PIEDE = "gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:[&>*]:h-auto max-sm:[&>*]:min-h-11 max-sm:[&>*]:min-w-0 max-sm:[&>*]:whitespace-normal max-sm:[&>*]:px-2 max-sm:[&>*]:leading-tight max-sm:[&>*:last-child:nth-child(odd)]:order-first max-sm:[&>*:last-child:nth-child(odd)]:col-span-2";

/** `bozzaIniziale`: un lavoro extra nuovo già scritto (dal preventivo accettato): nasce da salvare, chiudere lo salva. */
interface Props { id: string; existing: boolean; order: string; company: string; context: VariationContext; canEdit: boolean; onClose: () => void; bozzaIniziale?: VariationDraft; inline?: boolean }
export function VariationLifecycleDialog({ id, existing, order, company, context, canEdit, onClose, bozzaIniziale, inline = false }: Props) {
  const permissions = usePermissions();
  const { decide, loading: authorizationPending } = useActionPermissions();
  const orderAccess = useOrderAuthorization();
  const tr = useT();
  // La conferma dell'app: `window.confirm` nei pannelli non compare e risponde «no» da solo.
  const chiediConferma = useConfirm();
  // Chi non vede gli importi scrive la bozza e la salva (24/12/2026): il server non gli manda i prezzi, e il PDF, il link di
  // firma e le copie firmate il prezzo ce l'hanno stampato. Quelli li fa chi gli importi li vede.
  const vedeImporti=permissions.canViewOrderAmounts!==false;
  const [mostraOfferte,apriOfferte]=useState(false);
  const workflow = useVariationWorkflow(order, company);
  const { refresh } = workflow;
  const [form, setForm] = useState<VariationDraft>(() => (!existing && bozzaIniziale) ? bozzaIniziale : ({ ...emptyVariationDraft(), documentCompanyName: context.companyName, documentCompanyDetails: context.companyDetails, documentCustomerName: context.customerName, documentCustomerDetails: context.customerAddress }));
  const [receipt, setReceipt] = useState<WorkflowResponse | null>(null);
  const [saved, setSaved] = useState(existing || bozzaIniziale ? "" : JSON.stringify(form));
  const [busy, setBusy] = useState(existing);
  const [azione, setAzione] = useState("");
  const [error, setError] = useState("");
  const [passo, setPasso] = useState<Passo>("cosa");
  const [pdf, setPdf] = useState<{key: string; blob: Blob; name: string; downloadUrl: string} | null>(null);
  const [evidence, setEvidence] = useState<WorkflowEvidence[]>([]);
  const [selectedEvidence, setSelectedEvidence] = useState("");
  const [signer, setSigner] = useState(context.customerName ?? "");
  const [signedOn, setSignedOn] = useState("");
  const [emailCliente, setEmailCliente] = useState(emailVera(context.customerEmail) ?? "");
  const [nomeCliente, setNomeCliente] = useState(context.customerName ?? "");
  /** Il campo che ha fermato la variante: bordo rosso e cursore lì, finché non lo si corregge. */
  const [campoErrato, setCampoErrato] = useState<string | null>(null);
  /** X o Esc con qualcosa di non salvato: si chiede, non si salva di nascosto. */
  const [chiediUscita, setChiediUscita] = useState(false);
  /** L'ultimo salvataggio non è riuscito: si deve poter uscire lo stesso. */
  const [nonSalvata, setNonSalvata] = useState(false);
  const lock = useRef(false), alive = useRef(true);
  const editorRef = useRef<HTMLElement>(null);
  const pdfRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inline) editorRef.current?.focus();
  }, [inline]);
  useEffect(() => {
    if (passo === "manda" && pdf) pdfRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [passo, pdf]);
  // Una variante nuova parte con le condizioni di «Contratti e condizioni» (09/11/2026). È una COPIA sul documento:
  // si può correggere qui, e cambiare il modello domani non tocca le varianti già fatte.
  const condizioniAzienda = useCondizioniDocumento("commessa");
  const condizioniCopiate = useRef(false);
  // Troppo lunghe per il campo della variante: non si tagliano di nascosto, lo si dice.
  const condizioniTroppoLunghe = !existing && condizioniAzienda.disponibile && condizioniAzienda.testo.length > 10_000;
  useEffect(() => {
    if (condizioniTroppoLunghe) toast.warning(tr("Le tue condizioni per i lavori extra superano i 10.000 caratteri e qui non entrano: accorciale in Contratti e condizioni."), { id: "condizioni-troppo-lunghe" });
  }, [condizioniTroppoLunghe, tr]);
  useEffect(() => {
    if (existing || condizioniCopiate.current || !condizioniAzienda.disponibile || condizioniAzienda.testo.length > 10_000) return;
    condizioniCopiate.current = true;
    setForm((f) => {
      if (f.additionalTerms?.trim()) return f;
      const con = { ...f, additionalTerms: condizioniAzienda.testo };
      setSaved((s) => (s === JSON.stringify(f) ? JSON.stringify(con) : s));
      return con;
    });
  }, [existing, condizioniAzienda.disponibile, condizioniAzienda.testo]);
  const dirty = JSON.stringify(form) !== saved;
  const editable = canEdit && ((!existing && !receipt) || receipt?.variation.status === "bozza");
  const stato = receipt?.variation.status;
  const approvata = stato === "approvato";
  const archiviata = stato === "rifiutato" || stato === "annullato";
  const pending = stato === "in_attesa";

  const absorb = useCallback((data: WorkflowResponse) => {
    setReceipt(data);
    if (data.workspace) { setForm(data.workspace.content); setSaved(JSON.stringify(data.workspace.content)); }
    else if(data.variation) {const importo=data.variation.impatto_economico;const legacy={...emptyVariationDraft(),title:data.variation.titolo,description:data.variation.descrizione,amount:importo===null?"":String(Math.abs(importo)),kind:importo!==null&&importo<0?"riduzione" as const:"aggiunta" as const,days:String(data.variation.impatto_giorni)};setForm(legacy);setSaved(JSON.stringify(legacy));}
    if (Array.isArray(data.evidence)) setEvidence(data.evidence);
    else if (data.evidence) setEvidence(previous => [data.evidence as WorkflowEvidence, ...previous.filter(item => item.id !== (data.evidence as WorkflowEvidence).id)]);
  }, []);
  useEffect(() => {
    alive.current = true;
    if (existing) void workflow.request(id, "load").then(data => {
      if (!alive.current) return;
      absorb(data);
      // Una variante già partita o approvata si apre dove serve: l'ultimo passo.
      if (data.variation && data.variation.status !== "bozza") setPasso("manda");
    }).catch(e => { if (alive.current) setError(e.message); }).finally(() => { if (alive.current) setBusy(false); });
    return () => { alive.current = false; };
    // Dialog is keyed by company/order/id; no background reload can overwrite edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, order, company]);

  const aggiornamentoFirma = useQuery({
    queryKey: ["variation-signature-status", company, order, id, pending],
    // Il caricamento o la pubblicazione ha appena restituito lo stato corrente.
    initialData: pending && receipt ? receipt : undefined,
    gcTime: 0,
    queryFn: () => workflow.request(id, "load"),
    enabled: pending,
    refetchInterval: 8000,
    staleTime: 7500,
    meta: { silent: true },
  });
  useEffect(() => {
    const firmata = aggiornamentoFirma.data;
    if (!pending || !firmata || !["approvato","rifiutato","annullato"].includes(firmata.variation.status)) return;
    const aggiorna = window.setTimeout(() => {
      absorb(firmata);
      setPasso("manda");
      void refresh(firmata.variation.status === "approvato");
    }, 0);
    return () => window.clearTimeout(aggiorna);
  }, [pending, aggiornamentoFirma.data, absorb, refresh]);

  const phases = useQuery({ queryKey: ["variation-phase-options", order, company], enabled: editable,
    queryFn: async () => { const {data, error} = await supabase.from("order_work_phases").select("id,name,end_date").eq("order_id", order).eq("company_id", company).order("position"); if(error) throw error; return data ?? []; }, staleTime: 30_000 });
  // Chi potrà fare il lavoro extra: persone e ditte/squadre dell'azienda (06/11/2026).
  const chiPuo = useQuery({ queryKey: ["variation-chi-options", company], enabled: editable,
    queryFn: async () => {
      const [p, t] = await Promise.all([
        supabase.from("employees").select("id,first_name,last_name").eq("company_id", company).eq("is_active", true).order("last_name").limit(500),
        supabase.from("external_teams").select("id,name,kind").eq("company_id", company).order("name").limit(500),
      ]);
      return {
        persone: (p.data ?? []).map((e) => ({ id: e.id, nome: `${e.first_name ?? ""} ${e.last_name ?? ""}`.trim() })),
        ditte: (t.data ?? []).map((d) => ({ id: d.id, nome: d.name, squadra: d.kind === "interna" })),
      };
    }, staleTime: 60_000 });
  const { mutateAsync: richiediFirma } = useRichiediFirma();
  // La richiesta di firma elettronica già mandata per questo lavoro extra: il link resta quello.
  const firmaEsistente = useQuery({
    queryKey: ["variation-fea", id],
    enabled: vedeImporti && !!receipt && receipt.variation.status === "in_attesa",
    staleTime: 15_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data } = await db.from("signature_requests")
        .select("token, signer_email, signer_name, created_at")
        .eq("odv_id", id).in("status", ["pending", "otp_verified"])
        .order("created_at", { ascending: false }).limit(1);
      const riga = (data ?? [])[0] as { token: string; signer_email: string | null; signer_name: string | null } | undefined;
      return riga ? { link: `${window.location.origin}/firma-fea/${riga.token}`, email: riga.signer_email, nome: riga.signer_name } : null;
    },
  });
  const approval = useQuery({ queryKey: ["variation-approval-permission", company], enabled: canEdit,
    queryFn: async () => { const {data: session} = await supabase.auth.getSession(); const uid = session.session?.user.id; if(!uid) return false; const {data,error} = await supabase.rpc("has_permission_for_company", {_user_id:uid,_company_id:company,_permission:"can_approve_variations"}); if(error) throw error; return data === true; }, staleTime: 60_000 });
  const canUploadEvidence = canEdit && orderRelatedAllowed(permissions, decide,
    ORDER_RELATED_ACTIONS.evidence, canEdit, orderAccess.read, authorizationPending);
  const canRecordApproval = vedeImporti && canEdit && approval.isSuccess && orderRelatedAllowed(permissions, decide,
    ORDER_RELATED_ACTIONS.approveVariation, approval.data === true, orderAccess.read, authorizationPending);

  const run = async (etichetta: string, operation: () => Promise<void>) => {
    if(lock.current) return; lock.current = true; setBusy(true); setAzione(etichetta); setError(""); setCampoErrato(null); setNonSalvata(false);
    try { await operation(); } catch(e) { if(alive.current) setError(await frase(e)); }
    finally { lock.current = false; if(alive.current) { setBusy(false); setAzione(""); } }
  };
  /** La frase da mostrare: quella scritta dalla funzione, mai «Edge Function returned a non-2xx status code». */
  const frase = async (e: unknown): Promise<string> => {
    const ripiego = tr("Non è andata: riprova. Se succede ancora, scrivi all'assistenza.");
    const ctx = (e as { context?: Response } | null)?.context;
    if (ctx && typeof ctx.clone === "function") {
      try {
        const corpo = await ctx.clone().json() as { error?: unknown };
        if (typeof corpo.error === "string" && corpo.error.trim()) return corpo.error;
      } catch { /* la risposta non è JSON: si usa il messaggio sotto */ }
    }
    const m = e instanceof Error ? e.message : "";
    return !m || /non-2xx|FunctionsHttpError|fetch/i.test(m) ? ripiego : tr(m);
  };

  const campiAperti = !!form.additionalTerms && conRigheVuote(form.additionalTerms) !== form.additionalTerms;
  /** `perIlPdf`: i campi lasciati vuoti diventano righe da riempire. La bozza invece li tiene, da compilare dopo. */
  const save = async (perIlPdf = false) => {
    const bozza = bozzaPulita(form);
    const pulita = perIlPdf && bozza.additionalTerms ? { ...bozza, additionalTerms: conRigheVuote(bozza.additionalTerms) } : bozza;
    try {
      const data = await workflow.request(id,"save",{revision:receipt?.workspace?.revision ?? 0,content:pulita,context:variationDocumentContext(pulita,context)});
      if(alive.current) absorb(data); return data;
    } catch (e) { if (alive.current) setNonSalvata(true); throw e; }
  };
  /**
   * Quello che manca si dice subito, sul campo giusto (22/12/2026): prima l'avviso compariva in cima al
   * modulo, e da in fondo «Avanti» sembrava non fare niente.
   */
  const mancaQualcosa = (): boolean => {
    const manca = campoDaCorreggere(bozzaPulita(form));
    if (!manca) return false;
    setError(tr(manca.frase, manca.n ? { n: manca.n } : undefined)); setCampoErrato(manca.campo); setNonSalvata(false); setPasso("cosa");
    requestAnimationFrame(() => {
      const campo = document.getElementById(manca.campo);
      const chiuso = campo?.closest("details"); if (chiuso) chiuso.open = true;
      campo?.scrollIntoView?.({ block: "center" }); campo?.focus({ preventScroll: true });
    });
    return true;
  };
  const showDocument = async (fileId = "proposal") => {
    const result = await workflow.open(id,fileId);
    if(alive.current) setPdf({key:crypto.randomUUID(),blob:result.blob,name:result.name,downloadUrl:result.url});
  };
  const render = useCallback(async () => pdf ? createPdfPreviewUrl(pdf.blob) : "", [pdf]);
  const tornaAlPdf = (): void => void run("Apro…", async () => {
    await showDocument();
    if (alive.current) setPasso("rivedi");
  });
  /** «Salva bozza e chiudi»: salva e torna all'elenco. Se il salvataggio non riesce la finestra resta, col testo. */
  const close = () => {
    if (busy || lock.current) return;
    if (!dirty || !editable) { onClose(); return; }
    void run("Salvo…", async () => {
      await save();
      if (alive.current) {
        if (inline) toast.success(tr("Bozza salvata"));
        onClose();
      }
    });
  };

  /** X ed Esc: senza niente da perdere si esce, altrimenti si chiede. */
  const esci = () => {
    if (busy || lock.current) return;
    if (!dirty || !editable) onClose(); else setChiediUscita(true);
  };

  const fresh = !!receipt?.document && !dirty && receipt.document.source_revision === receipt.workspace?.revision;
  const evidenceForDocument = evidence.filter(item => item.document_id === receipt?.document?.id);
  const copiaFirmata = receipt?.variation.approval_evidence_id;
  // Il link di firma: quello della firma elettronica col codice. I vecchi link /firma-odv già mandati
  // restano validi e funzionanti, ma da oggi non se ne creano più.
  const link = firmaEsistente.data?.link ?? null;

  // La striscia sempre in vista: i conti si vedono mentre si scrive, anche se manca ancora il titolo.
  const cala = calaIlContratto(form);
  const chiusa = approvata || archiviata;
  const importo = receipt?.variation.impatto_economico == null ? null : Number(receipt.variation.impatto_economico);
  const delta = !vedeImporti ? null : receipt && !editable ? importo : deltaBozza(form);
  const conti = delta === null || !Number.isFinite(delta) ? null : variationImpact(context.currentNet, delta, context.vatRate);
  const vedeCosti = permissions.canViewCosts !== false;
  const costo = vedeCosti && form.estimatedCost?.trim() ? leggiImporto(form.estimatedCost) : null;

  /** Dal passo «Cosa fai» a «Rivedi»: salva e prepara il PDF da solo. */
  const vaiARivedi = (): void => { if (!mancaQualcosa()) void run("Preparo il PDF…", async () => {
    const data = dirty || !receipt || campiAperti ? await save(true) : receipt;
    const revisione = data.workspace?.revision;
    if (revisione === undefined) throw new Error(tr("Questo lavoro extra è stato scritto prima e non si può rifare da qui: aprilo da Economia → Documenti."));
    if (!fresh || dirty || campiAperti) {
      const next = await workflow.request(id,"document",{revision:revisione});
      absorb(next);
    }
    await showDocument();
    if (alive.current) setPasso("rivedi");
  }); };

  /**
   * Un clic solo: blocca il PDF, mette il lavoro extra in attesa e manda al cliente la firma
   * elettronica col codice OTP, la stessa dei preventivi (06/11/2026). Il cliente si identifica,
   * riceve il codice a sei cifre e firma: alla firma la variante è accettata e nasce la fase.
   */
  const mandaAlCliente = (): void => void run("Mando al cliente…", async () => {
    const email = emailCliente.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(tr("Scrivi l'email del cliente: è lì che arriva il link per firmare."));
    if (nomeCliente.trim().length < 2) throw new Error(tr("Scrivi il nome di chi firma."));
    let dati = receipt!;
    const revisione = dati.workspace?.revision;
    if (revisione === undefined || !dati.document) throw new Error(tr("Prepara prima il PDF: torna a «Rivedi»."));
    if (!pending) {
      dati = await workflow.request(id,"publish",{revision:revisione,document_hash:dati.document.document_hash,reviewed:true});
      absorb(dati);
    }
    // Un link c'è già (clic doppio, o mandato prima): non se ne crea un altro, se no al cliente
    // arrivano due email con due link diversi per lo stesso lavoro (06/11/2026, prova dal vivo).
    const giaMandato = await firmaEsistente.refetch();
    if (giaMandato.data?.link) {
      if (alive.current) setPasso("manda");
      toast.success(tr("Era già stato mandato: il link è qui sotto."));
      return;
    }
    // Da qui il lavoro extra è «in attesa» e non si modifica più: se la firma non parte lo si dice,
    // così non sembra che non sia successo niente (06/11/2026, revisione).
    const esito = await richiediFirma({
      tipo_documento: "odv", documento_id: id, tipo_firmatario: "b2c",
      signer_email: email, signer_name: nomeCliente.trim(), scadenza_giorni: 30,
    }).catch((e: unknown) => {
      throw new Error(tr("Il lavoro extra è pronto e in attesa, ma la richiesta di firma non è partita. Riprova da qui. ({motivo})", { motivo: e instanceof Error && e.message && !/non-2xx/i.test(e.message) ? e.message : tr("controlla l'email del cliente e la connessione") }));
    });
    if (alive.current) {
      await firmaEsistente.refetch();
      setPasso("manda");
    }
    toast.success(esito.otp_inviato ? tr("Mandato al cliente da firmare") : tr("Richiesta pronta: copia il link e mandalo tu."));
  });

  const copiaLink = () => { if (!link) return; void navigator.clipboard.writeText(link).then(() => toast.success(tr("Link copiato"))).catch(() => setError(tr("Copia non riuscita: seleziona il link e copialo a mano."))); };

  const caricaFirmata = (file: File) => {
    const evidenceId = crypto.randomUUID();
    void run("Carico la copia…", async () => {
      if (file.size > 10*1024*1024) throw new Error(tr("File troppo grande: massimo 10 MB."));
      // La foto del foglio firmato diventa un PDF di una pagina: il server accetta solo PDF veri.
      const foto = eUnaFoto(file);
      const base64 = foto
        ? await fotoInPdfBase64(file)
        : await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = () => reject(new Error(tr("File non leggibile"))); reader.readAsDataURL(file); });
      const data = await workflow.request(id,"upload_evidence",{evidence_id:evidenceId,file_name:foto ? nomePdfDellaFoto(file.name) : file.name,file_base64:base64,proposal_hash:receipt!.document!.document_hash});
      absorb(data);
      setSelectedEvidence(evidenceId);
      if (!signedOn) setSignedOn(new Date().toLocaleDateString("en-CA"));
    });
  };
  const registraFirmata = (): void => void run("Registro la firma…", async () => {
    const ok = await chiediConferma({
      title: tr("Il cliente ha accettato?"),
      description: cala ? tr("Il contratto scende dell'importo. Nelle Lavorazioni non nasce nessuna fase.") : tr("L'importo entra nel contratto e il lavoro extra diventa una fase delle Lavorazioni."),
      confirmLabel: tr("Sì, ha accettato"),
      cancelLabel: tr("Non ancora"),
    });
    if (!ok) return;
    absorb(await workflow.request(id,"approve_offline",{evidence_id:selectedEvidence,signer_name:signer,signed_on:signedOn,confirmed:true}));
    toast.success(tr("Lavoro extra approvato"));
  });

  /**
   * «Accettalo tu» (29/11/2026, richiesta di Florin): il lavoro extra concordato a voce entra nel contratto
   * senza PDF, senza link e senza firma. Salva la bozza se serve, poi registra l'accettazione in azienda.
   * Vuole lo stesso permesso della copia firmata: niente documento non vuol dire niente controllo.
   */
  const accettaQui = (): void => { if (editable && mancaQualcosa()) return; void run("Accetto…", async () => {
    const ok = await chiediConferma({
      title: tr("La accetti tu, senza documento?"),
      description: cala ? tr("Niente PDF e niente firma del cliente: il contratto scende dell'importo. Nelle Lavorazioni non nasce nessuna fase.") : tr("Niente PDF e niente firma del cliente: l'importo entra nel contratto e il lavoro extra diventa una fase delle Lavorazioni."),
      confirmLabel: tr("Sì, l'ho concordato"),
      cancelLabel: tr("Non ancora"),
    });
    if (!ok) return;
    if (dirty || !receipt || campiAperti) await save(true);
    absorb(await workflow.request(id, "approve_interno", { confirmed: true, signer_name: nomeCliente.trim() }));
    if (alive.current) setPasso("manda");
    toast.success(tr("Lavoro extra approvato"));
  }); };

  const annullabile = canEdit && !!receipt && ["bozza","in_attesa"].includes(receipt.variation.status);
  /** Una bozza mai diventata PDF si toglie del tutto; dal PDF in poi si annulla e resta nel registro. */
  const eliminabile = annullabile && stato === "bozza" && receipt?.eliminabile === true;
  const elimina = (): void => void run("Elimino…", async () => {
    const ok = await chiediConferma({
      title: tr("Eliminare questa bozza?"),
      description: tr("Sparisce dal registro e non si può recuperare. Al cliente non è mai arrivata."),
      confirmLabel: tr("Elimina bozza"), cancelLabel: tr("Lasciala com'è"), variant: "destructive",
    });
    if (!ok) return;
    await workflow.request(id, "delete_draft");
    toast.success(tr("Bozza eliminata"));
    if (alive.current) onClose();
  });
  const annulla = (): void => void run("Annullo…", async () => {
    const ok = await chiediConferma({
      title: tr("Annullare questo lavoro extra?"),
      description: tr("Resta nel registro come annullato. Il link smette di funzionare, i documenti restano."),
      confirmLabel: tr("Annulla lavoro extra"), cancelLabel: tr("Lasciala com'è"), variant: "destructive",
    });
    if (ok) { absorb(await workflow.request(id,"cancel")); setPdf(null); setPasso("manda"); }
  });

  const passoCorrente = PASSI.findIndex(p => p.id === passo);
  const titolo = receipt ? tr("Lavoro extra #{n}", { n: receipt.variation.numero_odv }) : existing ? tr("Lavoro extra") : tr("Nuovo lavoro extra");
  const sottotitolo = existing && !receipt ? "" : archiviata ? tr("Lavoro extra chiuso. Nessun importo aggiunto al contratto.")
    : approvata ? tr("Lavoro extra approvato e registrato nel contratto.")
    : pending ? tr("Mandata al cliente: aspetta la firma.")
    : !vedeImporti ? tr("Scrivi cosa si fa e quanto, poi salva la bozza.")
    : tr("Scrivi cosa fai, guardi il PDF, lo mandi. Niente parte senza il tuo clic.");

  const passi = !chiusa && <ol className="flex flex-wrap items-center gap-1.5 text-xs" aria-label={tr("A che punto sei")}>
        {PASSI.map((p, i) => {
          const fatto = i < passoCorrente;
          const ora = i === passoCorrente;
          const puoAndare = (vedeImporti || p.id !== "rivedi") && (i < passoCorrente || (i === 1 && fresh) || (i === 2 && pending));
          return <li key={p.id}>
            <button type="button" disabled={!puoAndare || busy} onClick={() => {
              if (p.id === "rivedi" && !pdf) tornaAlPdf();
              else setPasso(p.id);
            }}
              className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium",
                ora ? "border-primary bg-primary text-primary-foreground" : fatto ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "text-muted-foreground",
                puoAndare && !ora && "hover:bg-muted")}>
              {fatto ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span className="tabular-nums">{i + 1}</span>}{inline && p.id === "manda" ? tr("Firma") : tr(p.titolo)}
            </button>
          </li>;
        })}
      </ol>;
  // «Annulla» stava tra i pulsanti in fondo e sembrava chiudere la finestra: ora dice cosa fa e sta in alto.
  const indicatore = !chiusa && <div className="mt-2 flex items-center justify-between gap-2">
    {passi}
    {annullabile && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={eliminabile ? elimina : annulla}
      className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-destructive" aria-label={eliminabile ? tr("Elimina bozza") : tr("Annulla lavoro extra")} title={eliminabile ? tr("Elimina bozza") : tr("Annulla lavoro extra")}>
      {eliminabile ? <Trash2 className="h-4 w-4" aria-hidden /> : <Ban className="h-4 w-4" aria-hidden />}<span className="max-sm:hidden">{eliminabile ? tr("Elimina bozza") : tr("Annulla lavoro extra")}</span>
    </Button>}
  </div>;

  /** Quanto vale, sempre in vista: sotto il modulo mentre si scrive, in cima quando si manda. */
  const cifra = (etichetta: string, valore: number, forte = false) => <span className="text-muted-foreground max-sm:flex max-sm:flex-col max-sm:justify-end">{etichetta} <strong className={cn("font-semibold tabular-nums text-foreground", forte && "text-base")}>{formatCurrency(valore)}</strong></span>;
  const striscia = conti && <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-xs max-sm:grid max-sm:grid-cols-2 max-sm:items-end max-sm:gap-y-1 sm:text-sm" aria-label={tr("Quanto cambia")}>
    {cifra(tr("Questo lavoro extra"), conti.delta, true)}
    {conti.grossDelta !== null && cifra(tr("Con IVA {aliquota}%", { aliquota: conti.rate }), conti.grossDelta)}
    {/* Dopo l'approvazione il contratto comprende già la variante: sommarla ancora darebbe un numero sbagliato. */}
    {!chiusa && conti.revisedNet !== null && cifra(tr("Contratto se accetta"), conti.revisedNet)}
    {costo !== null && <span className="text-muted-foreground max-sm:flex max-sm:flex-col max-sm:justify-end">{tr("Margine")} <strong className={cn("font-semibold tabular-nums", conti.delta - costo < 0 ? "text-destructive" : "text-foreground")}>{formatCurrency(conti.delta - costo)}{conti.delta > 0 && costo >= 0 ? ` · ${((conti.delta - costo) * 100 / conti.delta).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%` : ""}</strong></span>}
  </div>;

  const anteprima = pdf && (
    // 26/11/2026: nel popup l'anteprima prende tutta l'altezza che resta, invece di un
    // riquadro al 58% dentro una finestra che scorreva: di un A4 se ne vedeva un terzo.
    <div ref={pdfRef} className={inline ? "h-[clamp(290px,41dvh,410px)]" : "min-h-[340px] flex-1"}>
      <PdfBlobLivePreviewPanel key={pdf.key} renderBlobUrl={render} depsKey={pdf.key} debounceMs={0}
        downloadFileName={pdf.name} downloadButtonLabel={inline ? tr("Scarica PDF") : undefined}
        requireRenderedDownload={inline} fitWholePage={inline} showDownloadOnMobile allowOpenInNewTab={!inline}
        headerLabel={tr("Anteprima del documento")} accentClass={inline ? "text-blue-700 dark:text-blue-300" : undefined} />
    </div>
  );

  const corpo = (
    // Sul telefono la finestra è a tutto schermo: il corpo prende lo spazio che resta e i pulsanti stanno in fondo.
    <div className={cn("min-h-0 p-4", !inline && "max-sm:flex-1", passo === "rivedi" && !inline
      ? "flex flex-col gap-3 overflow-hidden"
      : "space-y-4 overflow-y-auto")}>

      {passo === "cosa" && (!existing || receipt) && <>
        {editable && <VariationTemplatePicker companyId={company} draft={form} context={variationDocumentContext(form,context)} disabled={busy} onApply={draft => {setForm(draft);setPdf(null);setCampoErrato(null);}} />}
        {phases.isError && <p role="alert" className="text-sm text-destructive">{tr("Lavorazioni non disponibili.")} <Button variant="outline" size="sm" onClick={() => void phases.refetch()}>{tr("Riprova")}</Button></p>}
        <VariationEditor orderId={order} draft={form} campoErrato={campoErrato} mostraCosto={vedeCosti} mostraPrezzi={vedeImporti} setDraft={draft => {setForm(draft);setPdf(null);if (campoErrato) { setCampoErrato(null); setError(""); }}} phases={phases.data ?? []} chiPuo={chiPuo.data} context={variationDocumentContext(form,context)} busy={busy || !editable} review={false} onBack={()=>setPasso("cosa")} persistentDraft showPdfPreview={false} error="" />
        {editable && !cala && permissions.canViewCosts && permissions.canViewSubappaltatoriAmministrazione &&
          <details className="rounded-lg border p-3" onToggle={e=>apriOfferte(e.currentTarget.open)}>
            <summary className="cursor-pointer text-sm font-medium">{tr("Chiedi il costo ai subappaltatori")}</summary>
            {dirty || !receipt ? <Button className="mt-2" variant="outline" disabled={busy} onClick={()=>void run("Salvo…",async()=>{await save();})}>{tr("Salva la bozza per preparare le richieste")}</Button>
              : mostraOfferte && <OfferteExtra id={id} order={order} company={company} form={form} blocca={busy} applica={estimatedCost=>setForm({...form,estimatedCost})}/>}
          </details>}
      </>}

      {passo === "rivedi" && <>
        {anteprima ?? <p role="status" className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{busy ? tr("Preparo il PDF…") : tr("Il PDF si prepara quando arrivi qui.")}</p>}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!inline && pdf && <a href={pdf.downloadUrl} download={pdf.name} target="_blank" rel="noopener" className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium">{tr("Scarica il PDF")}</a>}
          {!inline && pdf && <a href={pdf.downloadUrl} target="_blank" rel="noopener" className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium">{tr("Apri a tutta pagina")}</a>}
          {receipt?.document?.attachments.map(file => <Button key={file.id} variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void run("Apro…", () => showDocument(file.id))}>{tr("Allegato: {nome}", { nome: file.name })}</Button>)}
          <span className="text-[11px] text-muted-foreground">{tr("Se cambi qualcosa, il PDF si rifà: quelli vecchi restano nei Documenti della commessa.")}</span>
        </div>
      </>}

      {passo === "manda" && <>
        {!archiviata && receipt && <div className="space-y-1 rounded-lg border bg-muted/30 px-3 py-2"><p className="break-words text-sm font-medium" dir="auto">{receipt.variation.titolo}</p>{striscia}</div>}
        {archiviata ? (
          <section className="space-y-2 rounded-lg border p-4">
            <h3 className="font-semibold">{stato==="rifiutato" ? tr("Lavoro extra rifiutato") : tr("Lavoro extra annullato")}</h3>
            <p>{receipt?.variation.titolo}</p>
            {vedeImporti && receipt?.document && <Button disabled={busy} variant="outline" onClick={()=>void run("Apro…",()=>showDocument())}>{tr("Apri il PDF del lavoro extra")}</Button>}
          </section>
        ) : approvata ? (
          <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-900"><Check className="h-4 w-4" />{receipt?.variation.approval_channel === "interno" ? tr("Accettato in azienda, senza documento") : receipt?.variation.approval_channel === "offline" ? tr("Accettato dal cliente con firma su carta") : tr("Accettato dal cliente online, dal link")}{receipt?.variation.firmato_da ? ` · ${receipt.variation.firmato_da}` : ""}.</p>
            <p className="text-sm text-emerald-900">{(importo === null ? cala : importo < 0) ? tr("Riduzione registrata. Non viene creata una fase.") : tr("Importo registrato. Nel registro dei lavori extra trovi la fase e il suo avanzamento.")}</p>
            {vedeImporti && <div className="flex flex-wrap gap-2">
              {copiaFirmata && <Button variant="outline" size="sm" disabled={busy}
                onClick={() => void run("Apro…", () => showDocument(copiaFirmata))}>{tr("Apri la copia firmata")}</Button>}
              {receipt?.document && <Button variant="outline" size="sm" disabled={busy} onClick={() => void run("Apro…", () => showDocument())}>{tr("Apri il PDF del lavoro extra")}</Button>}
              {evidence.filter(item => item.id !== copiaFirmata).map(item => <Button key={item.id} variant="outline" size="sm" disabled={busy} onClick={() => void run("Apro…", () => showDocument(item.id))}>{tr("Copia caricata: {nome}", { nome: String(item.file_name ?? "") })}</Button>)}
            </div>}
          </div>
        ) : <>
          {!vedeImporti ? <p className="text-xs text-muted-foreground">{tr("Il prezzo, il PDF e l'invio al cliente li fa chi vede gli importi di vendita.")}</p> : <div className="space-y-3 rounded-lg border p-4">
            <p className="text-sm font-medium">{tr("Mandalo al cliente da firmare")}</p>
            {link ? <>
              <p className="text-xs text-muted-foreground">
                {tr("Già mandato a {chi}. Firma elettronica col codice: il cliente apre il link, riceve un codice di sei cifre per email e firma.", { chi: firmaEsistente.data?.email ?? tr("il cliente") })}
              </p>
              <Input aria-label={tr("Link di firma")} readOnly value={link} className="text-xs" />
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={copiaLink}><Copy className="mr-1.5 h-3.5 w-3.5" />{tr("Copia link")}</Button>
                <Button variant="ghost" size="sm" onClick={() => window.open(link, "_blank", "noopener")}>{tr("Apri come il cliente")}</Button>
              </div>
            </> : <>
              <p className="text-xs text-muted-foreground">
                {cala ? tr("Firma elettronica col codice, come per i preventivi: il cliente si identifica, riceve un codice di sei cifre e firma. Alla firma il contratto scende dell'importo.") : tr("Firma elettronica col codice, come per i preventivi: il cliente si identifica, riceve un codice di sei cifre e firma. Alla firma il lavoro entra nel contratto e nelle Lavorazioni.")}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label htmlFor="odv-email">{tr("Email del cliente")}</Label>
                  <Input id="odv-email" type="email" inputMode="email" autoComplete="email" value={emailCliente} onChange={e => setEmailCliente(e.target.value)} disabled={busy} placeholder="cliente@esempio.it" /></div>
                <div className="space-y-1"><Label htmlFor="odv-nome">{tr("Chi firma")}</Label>
                  <Input id="odv-nome" value={nomeCliente} onChange={e => setNomeCliente(e.target.value)} disabled={busy} /></div>
              </div>
              <Button disabled={busy || !fresh} onClick={mandaAlCliente}>
                {busy && azione.startsWith("Mando") ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Mail className="mr-1.5 h-4 w-4" />}{tr("Mandalo al cliente da firmare")}
              </Button>
            </>}
          </div>}

          {receipt?.document && canEdit && <div className="space-y-3 rounded-lg border p-4">
            <p className="text-sm font-medium">{tr("Oppure: l'ha già firmato su carta")}</p>
            {!canRecordApproval ? <p className="text-xs text-muted-foreground">{tr("Puoi conservare la copia firmata, ma l'accettazione la registra chi ha il permesso sui lavori extra.")}</p>
              : <p className="text-xs text-muted-foreground">{tr("Carica la copia firmata: il PDF, o la foto del foglio fatta col telefono (diventa un PDF da sé). Fino a 10 MB. Con nome e data è accettato.")}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={!canUploadEvidence || busy || dirty} onClick={() => document.getElementById("variation-evidence")?.click()}><Upload className="mr-1.5 h-3.5 w-3.5" />{tr("Carica la copia firmata o la foto")}</Button>
              <Input id="variation-evidence" type="file" accept="application/pdf,.pdf,image/*" className="sr-only" aria-label={tr("Copia firmata: PDF o foto, fino a 10 MB")} disabled={!canUploadEvidence || busy || dirty}
                onChange={event => { const file = event.target.files?.[0]; event.target.value=""; if (file) caricaFirmata(file); }} />
              {evidenceForDocument.map(item => vedeImporti ? <Button key={item.id} variant="ghost" size="sm" disabled={busy} onClick={() => void run("Apro…", () => showDocument(item.id))}>{item.file_name}</Button>
                : <span key={item.id} className="min-w-0 break-all text-xs text-muted-foreground">{item.file_name}</span>)}
            </div>
            {canRecordApproval && evidenceForDocument.length > 0 && <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              {evidenceForDocument.length > 1 && <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="variation-copy">{tr("Quale copia")}</Label>
                <OfficeSelect id="variation-copy" label={tr("Copia firmata")} value={selectedEvidence} onValueChange={setSelectedEvidence}
                  options={[{value:"",label:tr("Scegli la copia")},...evidenceForDocument.map(item=>({value:item.id,label:item.file_name}))]} />
              </div>}
              <div className="space-y-1"><Label htmlFor="variation-signer">{tr("Chi ha firmato")}</Label><Input id="variation-signer" value={signer} maxLength={200} onChange={e=>setSigner(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="variation-signed-date">{tr("Quando")}</Label><Input id="variation-signed-date" type="date" value={signedOn} onChange={e=>setSignedOn(e.target.value)} /></div>
              <div className="sm:col-span-2">
                <Button disabled={busy || dirty || !selectedEvidence || signer.trim().length<2 || !signedOn} onClick={registraFirmata}><PenLine className="mr-1.5 h-4 w-4" />{tr("È accettato: mettilo nel contratto")}</Button>
              </div>
            </div>}
            {approval.isError && <p role="alert" className="text-sm text-destructive">{tr("Permesso non verificabile: puoi conservare la copia, non registrarla.")}</p>}
          </div>}
        </>}
        {anteprima}
      </>}
    </div>
  );
  // L'avviso sta fermo sopra i pulsanti: si legge dal punto in cui si è premuto.
  const avviso = error && <div id="variation-error" role="alert" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-destructive/40 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
    <span className="min-w-0 flex-1 basis-60">{error}</span>
    {existing && !receipt && <Button variant="outline" size="sm" onClick={() => void run("Riprovo…", async () => { const risposta=await workflow.request(id,"load"); absorb(risposta); if(risposta.variation.status!=="bozza")setPasso("manda"); })}>{tr("Riprova")}</Button>}
    {nonSalvata && editable && <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>{tr("Esci senza salvare")}</Button>}
  </div>;
  const uscita = <AlertDialog open={chiediUscita} onOpenChange={setChiediUscita}>
    <AlertDialogContent className="max-w-xl">
      <AlertDialogHeader>
        <AlertDialogTitle>{tr("Vuoi tenere quello che hai scritto?")}</AlertDialogTitle>
        <AlertDialogDescription>{existing || receipt ? tr("Le ultime modifiche non sono salvate.") : tr("Se la salvi resta nel registro come bozza: al cliente non arriva niente.")}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter className="flex-wrap gap-2 max-sm:flex-col-reverse max-sm:[&>*]:w-full max-sm:[&>*]:flex-none sm:space-x-0">
        <AlertDialogCancel className="mt-0">{tr("Continua a scrivere")}</AlertDialogCancel>
        <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => { setChiediUscita(false); onClose(); }}>{tr("Esci senza salvare")}</Button>
        <AlertDialogAction onClick={close}>{tr("Salva la bozza")}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  const azioni = <>
      <Button variant={!vedeImporti && dirty && editable ? "default" : "outline"} disabled={busy} onClick={close}>
        {dirty && editable ? (inline ? tr("Salva bozza") : tr("Salva bozza e chiudi")) : (inline ? tr("Torna ai lavori extra") : tr("Chiudi"))}
      </Button>
      {vedeImporti && canRecordApproval && ((!existing && !receipt) || ["bozza","in_attesa"].includes(stato ?? "")) && <Button variant="ghost" className="max-sm:border max-sm:text-xs" disabled={busy} onClick={accettaQui}>
        {busy && azione.startsWith("Accetto") ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4 max-sm:hidden" />}{tr("Accettala tu, senza documento")}
      </Button>}
      {vedeImporti && passo === "cosa" && editable && <Button disabled={busy} onClick={vaiARivedi}>{busy ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />{tr(azione)}</> : tr("Avanti: guarda il PDF")}</Button>}
      {passo === "rivedi" && <>
        {editable && <Button variant="outline" disabled={busy} onClick={() => setPasso("cosa")}>{tr("Correggi")}</Button>}
        <Button disabled={busy || !receipt?.document} onClick={() => { setPdf(null); setPasso("manda"); }}>{inline ? tr("Vai alla firma") : tr("Avanti: mandalo")}</Button>
      </>}
      {vedeImporti && passo === "manda" && !approvata && !archiviata && <Button variant="outline" disabled={busy} onClick={() => {
        if (editable) setPasso("cosa");
        else tornaAlPdf();
      }}>{editable ? tr("Correggi") : tr("Rivedi il PDF")}</Button>}
  </>;

  if (inline) return (
    <section ref={editorRef} tabIndex={-1} aria-label={titolo}
      className="flex h-[clamp(320px,53dvh,580px)] flex-col overflow-hidden rounded-lg border bg-card focus:outline-none">
      <header className="shrink-0 space-y-1 border-b bg-muted/30 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{titolo}</h3>
          {/* La stessa X del popup: esce senza salvare di nascosto. */}
          <Button type="button" variant="ghost" size="icon" className="-my-1.5 -mr-2 h-8 w-8 text-muted-foreground" disabled={busy} onClick={esci} aria-label={tr("Chiudi")} title={tr("Chiudi")}><X className="h-4 w-4" aria-hidden /></Button>
        </div>
        <p className={cn("text-xs text-muted-foreground", editable && "max-sm:sr-only")}>{sottotitolo}</p>
        {indicatore}
      </header>
      {corpo}
      {avviso}
      {passo !== "manda" && striscia && <div className="shrink-0 border-t bg-muted/30 px-4 py-2">{striscia}</div>}
      <div className={cn("mt-auto flex shrink-0 flex-wrap justify-end border-t bg-card p-3", PIEDE)}>{azioni}</div>
      {uscita}
    </section>
  );

  return <Dialog open onOpenChange={open => { if(!open) esci(); }}>
    <DialogContent onInteractOutside={event=>event.preventDefault()}
      // Il cursore parte dal titolo, non dal modello (facoltativo). Sul telefono no: aprirebbe la tastiera sopra tutto.
      onOpenAutoFocus={event => { if (existing || !window.matchMedia?.("(min-width: 640px)").matches) return; const campo = document.getElementById("variation-title"); if (campo) { event.preventDefault(); campo.focus(); } }}
      className={cn("flex max-h-[94dvh] flex-col gap-0 overflow-hidden p-0 sm:w-[94vw]", passo === "rivedi" ? "sm:max-w-7xl" : "sm:max-w-5xl")}>
      <DialogHeader className="shrink-0 border-b p-4 pr-10 max-sm:pb-3 max-sm:pt-1">
        <DialogTitle>{titolo}</DialogTitle>
        <DialogDescription className={cn(editable && "max-sm:sr-only")}>{sottotitolo}</DialogDescription>
        {indicatore}
      </DialogHeader>
      {corpo}
      {avviso}
      {passo !== "manda" && striscia && <div className="shrink-0 border-t bg-muted/30 px-4 py-2">{striscia}</div>}
      {/* Un riquadro semplice e non DialogFooter: quello sul telefono si allarga di 16px per parte, giusto dentro una
          finestra col suo margine; questa non ne ha, e i pulsanti uscivano dallo schermo e si coprivano (22/12/2026). */}
      <div className={cn("flex shrink-0 flex-wrap justify-end border-t p-4 max-sm:p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]", PIEDE)}>{azioni}</div>
    </DialogContent>
    {uscita}
  </Dialog>;
}
