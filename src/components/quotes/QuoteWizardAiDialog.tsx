import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ListChecks, Map, MessageSquare } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { SilvioAvatar } from '@/components/silvio/SilvioAvatar';
import { formatCurrency } from '@/lib/formatters';
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** «668,8 m²», non «668.8 m²»: le quantità nella revisione all'italiana. */
const quantitaIt = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 3 });
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { createWizardQuoteChatTransport } from '@/lib/preventivi/wizardQuoteTransport';
import { createQuoteCadReader } from '@/lib/preventivi/quoteCadTransport';
import { createLocalQuoteAudioTransport, createQuoteAudioTransport } from '@/lib/preventivi/localQuoteAudioTransport';
import { consentiSimulazionePreventivoAi } from '@/lib/preventivi/localSimulation';
import { quoteChatReleaseFlag } from '@/lib/preventivi/quoteRollout';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import type { ControlliCostiSilvio } from '@/lib/preventivi/modificaCostoSilvio';
import type { QuoteProject } from '@/lib/preventivi/quoteProject';
import type { QuoteDraft } from '@/lib/preventivi/quoteDraft';
import { cloneWizardDraft, wizardDraftFingerprint, type NativeComputoModule, type WizardAiChange } from '@/lib/preventivi/wizardAiDraft';
import { createWizardAiMemory, type WizardAiMemoryScope, type WizardAiSavedDraft, type WizardAiSnapshot } from '@/lib/preventivi/wizardAiMemory';
import { idAttivitaValido } from '../../../shared/aiAttivita';
import { ConversazioneProgettoSilvio, type MessaggioSilvio } from './conversazioneProgettoSilvio';
import type { OrigineComputoPianta } from '@/lib/computo/computoDallaPianta';
import './QuoteWizardAiDialog.css';

const Workspace = lazy(() => import('./dev/QuoteAssistedWorkspace'));
export type WizardAiReview = { changes: WizardAiChange[]; pending: number; error?: string };
export type QuoteWizardAiDialogProps = {
  title: string; companyId: string; open: boolean; onOpenChange: (open: boolean) => void;
  document: ChatDocument; project: QuoteProject; fingerprint: string;
  preview: (document: ChatDocument, chapters: Record<string, string>, visible?: boolean) => ReactNode;
  costPreview?: (document: ChatDocument, chapters: Record<string, string>, controlli: ControlliCostiSilvio) => ReactNode;
  costEditable?: boolean;
  progettoOperativo?: ReactNode;
  progettoCollegato?: OrigineComputoPianta;
  progettoInModifica?: boolean;
  apriProgetto?: boolean;
  onAggiornaChatPreventivo?: (continuazione: WizardAiSnapshot, chiusura: boolean) => void;
  continuazione?: WizardAiSnapshot;
  chiediChiusura?: boolean | number;
  review: (document: ChatDocument, chapters: Record<string, string>) => WizardAiReview;
  onApply: (document: ChatDocument, chapters: Record<string, string>, richiestaId?: string) => void | Promise<void>;
  chapters?: boolean;
  computo?: Record<string, import('./dev/QuoteLineEditor').ComputoLineMetadata>;
  chapterMaxLength?: number;
  /** Il listino aziendale del modulo come fonte di prezzi della chat (id riservato di quoteListinoSource). */
  listinoSourceId?: string;
  preferredSourceId?: string;
  onPriceSourceChange?: (id:string,region?:string)=>void;
  /** Un file da far leggere subito a Silvio (es. la planimetria del passo Progetto). */
  initialFile?: File;
  initialFiles?: File[];
  nativeDraftId?: string;
  initialInput?: string;
  presentation?: "dialog" | "main-chat";
  initialMessages?: Array<{ role: "user" | "assistant"; text: string }>;
  autoStart?: boolean;
  commercial?: { draft: QuoteDraft; defaultVat: number | null; module?: NativeComputoModule };
  /** I dati del passo 2 in parole: li legge solo l'AI, non entrano nelle note né nel documento. */
  datiLavoro?: string;
};

export function QuoteWizardAiIssue({ open, onOpenChange, message }: { open: boolean; onOpenChange: (open: boolean) => void; message: string }) {
  const t = useT();
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogTitle>{t("Bozza AI non disponibile")}</DialogTitle><DialogDescription>{t("Il preventivo originale non è stato modificato.")}</DialogDescription><p role="alert" className="text-sm text-orange-800">{message}</p><Button onClick={() => onOpenChange(false)}>{t("Torna al wizard")}</Button></DialogContent></Dialog>;
}

/** Restore only this account/company/quote revision, never a simulation's draft. */
export default function QuoteWizardAiDialog(props: QuoteWizardAiDialogProps) {
  const t = useT();
  const { user } = useAuth();
  const [initialSeed] = useState(() => cloneWizardDraft({ document: props.document, project: props.project, fingerprint: props.fingerprint, companyId: props.companyId }));
  const [memory] = useState(() => createWizardAiMemory());
  const [scope] = useState<WizardAiMemoryScope>(() => ({ ownerId: user?.id ?? '', companyId: props.companyId,
    path: JSON.stringify(props.presentation === "main-chat" ? ["main-chat", initialSeed.fingerprint] : [window.location.pathname, props.title, initialSeed.fingerprint]) }));
  const [loaded, setLoaded] = useState<{ saved: WizardAiSavedDraft | null; issue?: string } | null>(null);
  useEffect(() => {
    let active = true;
    void memory.load(scope).then(saved => {
      if (saved && saved.fingerprint !== initialSeed.fingerprint) throw new Error('Revisione della bozza non coerente.');
      if (active) setLoaded({ saved });
    }).catch(() => {
      if (active) setLoaded({ saved: null, issue: 'Non riesco a leggere la memoria di questo browser. Puoi continuare a lavorare, ma non salvare e chiudere finché non è disponibile.' });
    });
    return () => { active = false; };
  }, [memory, scope, initialSeed]);
  if (!loaded && props.presentation === "main-chat") return <p role="status" className="p-4">{t("Preparo la conversazione…")}</p>;
  if (!loaded) return <Dialog open={props.open} onOpenChange={props.onOpenChange}><DialogContent className={props.computo ? 'quote-wizard-ai-dialog quote-wizard-ai-computo' : undefined}><DialogTitle>Silvio AI · {props.title}</DialogTitle><DialogDescription>{t("Apro il preventivo…")}</DialogDescription></DialogContent></Dialog>;
  return <WizardAiSession {...props} initialSeed={initialSeed} memory={memory} scope={scope} saved={loaded.saved} storageIssue={loaded.issue} />;
}

/** Native autosave remains outside: saving the conversation never applies quote rows. */
function WizardAiSession(props: QuoteWizardAiDialogProps & { initialSeed: { document: ChatDocument; project: QuoteProject; fingerprint: string; companyId: string }; memory: ReturnType<typeof createWizardAiMemory>; scope: WizardAiMemoryScope; saved: WizardAiSavedDraft | null; storageIssue?: string }) {
  const t = useT();
  const inline = props.presentation === 'main-chat';
  const [priceSourceSlot,setPriceSourceSlot] = useState<HTMLDivElement|null>(null);
  const reviewQuantity = (value:number|null) => value == null || !Number.isFinite(value) ? t("da definire") : quantitaIt(value);
  const reviewPrice = (value:number|null) => value == null || !Number.isFinite(value) ? t("da definire") : formatCurrency(value);
  const { effectiveCompany, user } = useAuth();
  const { costPreview } = props;
  const ownerId = props.scope.ownerId || null;
  const seed = props.initialSeed;
  const [ripresa] = useState<WizardAiSnapshot | null>(() => {
    if (props.saved || !props.continuazione) return props.saved;
    const precedente = props.continuazione.snapshot;
    return { ...props.continuazione, snapshot: {
      ...precedente, document: { ...seed.document, revision: precedente.document.revision + 1 },
      pendingEdits: null, savedBudget: null, budgetFollowUp: false, interrupted: false,
      // I pulsanti delle risposte erano riferiti alle misure della revisione precedente.
      messages: precedente.messages.map(({ role, text, diagnostic, origineProgetto, riferimentoProgetto }) => ({
        role, text, diagnostic, origineProgetto, riferimentoProgetto,
      })),
    } };
  });
  const [document, setDocument] = useState(ripresa?.snapshot.document ?? seed.document);
  const [messaggi, setMessaggi] = useState<MessaggioSilvio[]>(() => ripresa?.snapshot.messages ?? [
    { role: 'assistant', text: 'Descrivi i lavori per il preventivo. Nella scheda Progetto puoi intervenire sulla planimetria collegata.' },
  ]);
  const conversazione = useMemo(() => props.progettoCollegato ? { messaggi, setMessaggi } : null, [props.progettoCollegato, messaggi]);
  const [busy, setBusy] = useState(false);
  const [chapters, setChapters] = useState<Record<string, string>>(props.saved?.chapters ?? {});
  const [reviewing, setReviewing] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [closing, setClosing] = useState(Boolean(props.chiediChiusura));
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [erroreProgetto, setErroreProgetto] = useState('');
  const snapshotRef = useRef<WizardAiSnapshot | null>(ripresa);
  const [sessionId] = useState(() => ripresa?.snapshot.sessionId ?? crypto.randomUUID());
  const revisionRef = useRef(props.saved?.revision ?? null);
  const savingRef = useRef(false);
  const autoQueue = useRef<WizardAiSnapshot | null>(null);
  const autoSave = useRef<Promise<void> | null>(null);
  const chaptersRef = useRef(chapters);
  useLayoutEffect(() => { chaptersRef.current = chapters; }, [chapters]);
  const [lastApplied, setLastApplied] = useState<string | null>(null);
  const flushAutoSave = useCallback(async function drain(): Promise<void> {
    if (autoSave.current) {
      await autoSave.current;
      if (autoQueue.current) await drain();
      return;
    }
    const run = async () => {
      while (autoQueue.current) {
        const next = autoQueue.current; autoQueue.current = null;
        try {
          const saved = await props.memory.save(props.scope, revisionRef.current, seed.fingerprint, next, chaptersRef.current);
          revisionRef.current = saved.revision;
        } catch (e) {
          // Keep the latest unsaved snapshot available for an explicit retry.
          autoQueue.current ??= next;
          throw e;
        }
      }
    };
    const pending = run();
    autoSave.current = pending;
    try { await pending; }
    catch (e) {
      setError(e instanceof Error ? e.message : t("Non riesco a conservare la conversazione in questo browser."));
      throw e;
    } finally { if (autoSave.current === pending) autoSave.current = null; }
    // A snapshot can arrive between the last loop check and promise settlement.
    if (autoQueue.current) await drain();
  }, [props.memory, props.scope, seed.fingerprint, t]);
  const receiveSnapshot = useCallback((state: WizardAiSnapshot) => {
    snapshotRef.current = state;
    if (inline) { autoQueue.current = state; void flushAutoSave().catch(() => {}); }
  }, [inline, flushAutoSave]);
  const applyingRef = useRef(false);
  const receive = useCallback((next: ChatDocument, pending: boolean) => { setDocument(next); setBusy(pending); }, []);
  const endpoint = (import.meta.env.VITE_QUOTE_CHAT_LOCAL_ENDPOINT as string | undefined) ?? `${window.location.origin}/functions/v1/ai-preventivo-conversazione`;
  const getToken = useCallback(async () => {
    if (!ownerId) return null;
    const { data: { session } } = await supabase.auth.getSession();
    return session?.user.id === ownerId ? session.access_token : null;
  }, [ownerId]);
  const transport = useMemo(() => createWizardQuoteChatTransport({ localEndpoint: endpoint,
    backendUrl: import.meta.env.VITE_SUPABASE_URL, companyId: props.companyId, dev: import.meta.env.DEV,
    hostname: window.location.hostname, productionEnabled: quoteChatReleaseFlag(), getToken,
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY }), [endpoint, getToken, props.companyId]);
  const transcribe = useMemo(() => consentiSimulazionePreventivoAi(import.meta.env.DEV, window.location.hostname, props.companyId)
    ? createLocalQuoteAudioTransport({ endpoint, companyId: props.companyId, getToken,
      publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY }) : createQuoteAudioTransport({backendUrl:import.meta.env.VITE_SUPABASE_URL,companyId:props.companyId,getToken,publishableKey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}), [endpoint, getToken, props.companyId]);
  const cadReader = useMemo(() => createQuoteCadReader({ companyId: props.companyId, dev: import.meta.env.DEV, hostname: window.location.hostname,
    enabled: import.meta.env.VITE_QUOTE_CAD_ENABLED, endpoint: import.meta.env.VITE_QUOTE_CAD_ENDPOINT, getToken }), [props.companyId, getToken]);
  const identityChanged = effectiveCompany?.id !== seed.companyId || props.companyId !== seed.companyId || (user?.id ?? null) !== ownerId;
  const conflict = identityChanged || seed.fingerprint !== props.fingerprint;
  let review: WizardAiReview;
  try { review = props.review(document, chapters); }
  catch (e) {
    // A temporarily empty chapter must NOT unmount its own correction field.
    let fallback: WizardAiReview = { changes: [], pending: 0 };
    try { fallback = props.review(document, {}); } catch { /* Other validation errors stay visible below. */ }
    review = { ...fallback, error: e instanceof Error ? e.message : t("Bozza non applicabile.") };
  }
  const [progettoAperto, setProgettoAperto] = useState(() => Boolean(
    props.apriProgetto && props.progettoOperativo && !review.changes.length && !review.pending && !ripresa?.snapshot.pendingEdits,
  ));
  const [chatVisitata, setChatVisitata] = useState(!progettoAperto);
  const conflictRef = useRef(conflict);
  useLayoutEffect(() => { conflictRef.current = conflict; }, [conflict]);
  useLayoutEffect(() => { if (reviewing && !conflict) reviewHeading.current?.focus({ preventScroll: true }); }, [reviewing, conflict]);
  const haConversazione = () => {
    const corrente = snapshotRef.current?.snapshot;
    return Boolean((conversazione?.messaggi ?? corrente?.messages)?.some(m => m.role === 'user' || m.riferimentoProgetto) ||
      corrente?.input.trim() || corrente?.plan || corrente?.pendingEdits || snapshotRef.current?.photoAttachments?.length);
  };
  const snapshotCorrente = (): WizardAiSnapshot | null => {
    if (!conversazione) return snapshotRef.current;
    const messaggiDaSalvare = conversazione.messaggi.map(({ replyKey: _replyKey, ...m }) => m);
    const attuale = snapshotRef.current;
    return { blob: attuale?.blob ?? null, photoAttachments: attuale?.photoAttachments, snapshot: {
      version: 1, document, sessionId, input: '', sourceId: props.listinoSourceId ?? null, model: null,
      project: seed.project, interrupted: false, plan: null, rooms: [], selectedRoom: null, rectangle: null,
      ...attuale?.snapshot, messages: messaggiDaSalvare,
    } };
  };
  const aggiornaChat = (chiusura: boolean) => {
    if (!conflict || identityChanged || !props.onAggiornaChatPreventivo) return false;
    const continuazione = snapshotCorrente();
    if (!continuazione) return false;
    props.onAggiornaChatPreventivo(continuazione, chiusura);
    return true;
  };
  const cambiaVista = (progetto: boolean) => {
    if (progetto === progettoAperto || savingRef.current || applyingRef.current) return;
    if (props.progettoInModifica) {
      setErroreProgetto(t("Conferma o scarta la proposta della pianta prima di cambiare vista."));
      return;
    }
    if (progetto && (busy || reviewing || (!conflict && (review.changes.length || review.pending || snapshotRef.current?.snapshot.pendingEdits)))) {
      setErroreProgetto(t("Concludi le proposte del preventivo prima di passare al progetto."));
      return;
    }
    setErroreProgetto('');
    if (!progetto && aggiornaChat(false)) return;
    if (!progetto) setChatVisitata(true);
    setProgettoAperto(progetto);
  };
  const close = () => {
    if (applyingRef.current || savingRef.current) return;
    if (inline) {
      const current = snapshotCorrente();
      if (current) autoQueue.current = current;
      void flushAutoSave().then(() => props.onOpenChange(false)).catch(() => {});
      return;
    }
    if (progettoAperto && props.progettoInModifica) {
      setErroreProgetto(t("Conferma o scarta la proposta della pianta prima di chiudere."));
      return;
    }
    if (progettoAperto && !haConversazione()) { props.onOpenChange(false); return; }
    if (progettoAperto && aggiornaChat(true)) return;
    setCloseError('');
    setClosing(true);
  };
  const finishClose = async (save: boolean) => {
    if (savingRef.current || applyingRef.current || save && (conflict || busy)) return;
    savingRef.current = true; setSaving(true); setCloseError('');
    try {
      if (save) {
        if (props.storageIssue && await props.memory.load(props.scope))
          throw new Error(t("La memoria è di nuovo disponibile e contiene una bozza. Non la sovrascrivo: chiudi e riapri Silvio AI per riprenderla."));
        const snapshot = snapshotCorrente();
        if (!snapshot) throw new Error(t("La chat si sta preparando. Attendi un momento e riprova."));
        const saved = await props.memory.save(props.scope, revisionRef.current, seed.fingerprint, snapshot, chapters);
        revisionRef.current = saved.revision;
        if (conflictRef.current) throw new Error(t("Account o preventivo cambiato durante il salvataggio. La copia precedente resta separata."));
      }
      props.onOpenChange(false);
    } catch (e) { setCloseError(e instanceof Error ? e.message : t("Salvataggio non riuscito. La chat resta aperta: riprova.")); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const { chiediChiusura, onOpenChange } = props;
  const exitRequested = useRef<boolean | number | undefined>(undefined);
  useEffect(() => {
    if (!chiediChiusura) { exitRequested.current = undefined; return; }
    if (!inline || exitRequested.current === chiediChiusura || applying) return;
    exitRequested.current = chiediChiusura;
    // Finish local persistence before returning to the ordinary chat. No modal.
    if (snapshotRef.current) autoQueue.current = snapshotRef.current;
    void flushAutoSave().then(() => onOpenChange(false)).catch(() => { exitRequested.current = undefined; });
  }, [inline, chiediChiusura, flushAutoSave, onOpenChange, applying]);
  useEffect(() => {
    if (!inline || !snapshotRef.current) return;
    autoQueue.current = snapshotRef.current;
    void flushAutoSave().catch(() => {});
  }, [chapters, inline, flushAutoSave]);
  const currentAppliedKey = wizardDraftFingerprint([document, chapters]);
  const alreadyApplied = inline && lastApplied === currentAppliedKey;
  const apply = async () => {
    if (applyingRef.current || conflict || busy || review.error || !review.changes.length || alreadyApplied) return;
    applyingRef.current = true; setApplying(true); setError('');
    try {
      const sessione = snapshotRef.current?.snapshot.sessionId;
      if (idAttivitaValido(sessione) && quoteChatReleaseFlag() === 'true'
        && !consentiSimulazionePreventivoAi(import.meta.env.DEV, window.location.hostname, props.companyId)) {
        await props.onApply(cloneWizardDraft(document), { ...chapters }, sessione);
      } else {
        await props.onApply(cloneWizardDraft(document), { ...chapters });
      }
      if (inline) {
        setLastApplied(currentAppliedKey); setReviewing(false);
        if (snapshotRef.current) autoQueue.current = snapshotRef.current;
        await flushAutoSave();
        return;
      }
      // The applied draft is no longer a resumable AI proposal. Its fingerprint
      // is obsolete; cleanup failure must never repeat the native write.
      if (revisionRef.current) await props.memory.remove(props.scope, revisionRef.current).catch(() => {});
      props.onOpenChange(false);
    }
    catch (e) { setError(e instanceof Error ? e.message : t("Nessuna modifica applicata.")); }
    finally { applyingRef.current = false; setApplying(false); }
  };
  const contents = <>

    {!inline && <header className="quote-wizard-ai-title">
      {props.computo && <SilvioAvatar size={28} bg="navy" title="" />}
      <div className="min-w-0 flex-1">
        <DialogTitle>Silvio AI <span>· {props.title}</span></DialogTitle>
        <DialogDescription className={props.computo ? 'sr-only' : undefined}>
          {props.computo ? t("Rivedi le voci della bozza e conferma per applicarle al computo.") : t("Stesso preventivo, stesso modello. Le modifiche restano separate fino alla conferma.")}
        </DialogDescription>
      </div>
      {props.computo && <div ref={setPriceSourceSlot} className="quote-price-source-slot" />}
      {!progettoAperto && <span className="quote-wizard-ai-badge">{props.computo ? props.saved ? t("Bozza ripresa") : t("Bozza chat") : t("Bozza di lavoro")}</span>}
    </header>}
    {props.progettoOperativo && !identityChanged && <div role="group" aria-label={t("Area di lavoro di Silvio")} className="flex shrink-0 gap-1 border-b bg-white px-4 py-2">
      <Button type="button" size="sm" variant={progettoAperto ? 'ghost' : 'secondary'} aria-pressed={!progettoAperto}
        disabled={applying || saving} onClick={() => cambiaVista(false)}><MessageSquare aria-hidden="true" className="size-4" /> {t("Chat preventivo")}</Button>
      <Button type="button" size="sm" variant={progettoAperto ? 'secondary' : 'ghost'} aria-pressed={progettoAperto}
        disabled={applying || saving} onClick={() => cambiaVista(true)}><Map aria-hidden="true" className="size-4" /> {t("Progetto")}</Button>
    </div>}
    {erroreProgetto && <p role="alert" className="quote-wizard-ai-alert">{erroreProgetto}</p>}
    {progettoAperto && !identityChanged && <section aria-label={t("Progetto nel popup di Silvio")} className="quote-wizard-ai-body quote-wizard-ai-project min-w-0 space-y-3 p-2 sm:p-4">
      {props.progettoOperativo}
    </section>}
    {conflict ? (!progettoAperto || identityChanged) && <div role="alert" className="quote-wizard-ai-alert">{identityChanged ? t("L’account o l’azienda attiva è cambiata.") : t("Il preventivo è cambiato mentre lavoravi qui.")} {t("Chiudi e riapri Silvio AI per ripartire dai dati aggiornati. Nessuna modifica verrà applicata.")}</div> :
    chatVisitata && <fieldset hidden={progettoAperto} disabled={applying || saving || progettoAperto} className="quote-wizard-ai-body min-w-0"><Suspense fallback={<p role="status" className="p-8">{t("Preparo chat e modello del preventivo…")}</p>}><Workspace companyId={props.companyId} companyName={effectiveCompany?.name} simulated={false}
      transport={transport} transcribeAudio={transcribe} cadReader={cadReader} onBack={close}
      embedded={{ title: props.title, document: seed.document, project: seed.project, initial: ripresa ?? undefined, onSnapshot: receiveSnapshot, savedLocally: !!props.saved, commercial: props.commercial, datiLavoro: props.datiLavoro, fixedSourceId: props.listinoSourceId, preferredSourceId: props.preferredSourceId, onPriceSourceChange: props.onPriceSourceChange, priceSourceSlot, initialFile: props.initialFile, initialFiles: props.initialFiles, nativeDraftId: props.nativeDraftId, initialInput: props.initialInput, presentation: props.presentation, initialMessages: props.initialMessages, autoStart: props.autoStart, onChange: receive, proposedWork: props.computo ? review.changes : undefined, reviewValid: !review.error, lineMetadata: props.computo,
        progettoCollegato: props.progettoCollegato, sessionId: conversazione ? sessionId : undefined,
        preview: (document, visible) => props.preview(document, chapters, visible),
        costPreview: costPreview ? (document, controlli) => costPreview(document, chapters, controlli) : undefined,
        costEditable: props.costEditable }} /></Suspense></fieldset>}
    {reviewing && !conflict && !progettoAperto && <section className="quote-wizard-ai-review" aria-label={t("Riepilogo modifiche prima di applicare")}>
      <h3 ref={reviewHeading} tabIndex={-1}><ListChecks size={18} aria-hidden="true" />{t(inline ? "Controlla il preventivo prima di salvarlo" : "Controlla cosa cambia nel preventivo")}</h3>
      {review.error && <p role="alert">{review.error}</p>}
      <ul>{review.changes.map(change => <li key={change.id}><span className="quote-wizard-ai-change" data-kind={change.kind}>{change.kind}</span><div className="min-w-0 flex-1"><strong>{change.title}</strong><p className="mt-1 text-xs text-slate-500">{change.before && <>{t("Prima: {quantita} {unita} × {prezzo}", { quantita: reviewQuantity(change.before.quantity), unita: change.before.unit, prezzo: reviewPrice(change.before.price) })}</>}{change.before && change.after && ' → '}{change.after && <>{t("Dopo: {quantita} {unita} × {prezzo}", { quantita: reviewQuantity(change.after.quantity), unita: change.after.unit, prezzo: reviewPrice(change.after.price) })}</>}</p>{change.nota && <p className="mt-1 text-xs text-slate-600">{change.nota}</p>}</div>
        {props.chapters && change.kind !== 'esclusione' ? <label>{t("Capitolo")}<input aria-label={t("Capitolo di {voce}", { voce: change.title })} maxLength={props.chapterMaxLength ?? 200} value={chapters[change.id] ?? change.chapter} onChange={e => setChapters(value => ({ ...value, [change.id]: e.target.value }))} /></label> : <small>{change.chapter}</small>}</li>)}</ul>
      {!!review.pending && <p>{t("{n} nuove proposte incomplete o non confermate restano fuori dal computo.", { n: review.pending })}</p>}
    </section>}
    {!progettoAperto && error && <p role="alert" className="quote-wizard-ai-alert">{error}</p>}
    {!progettoAperto && !reviewing && review.error && <p role="alert" className="quote-wizard-ai-alert">{review.error}</p>}
    {progettoAperto ? <footer className="quote-wizard-ai-footer">
      <Button type="button" variant="outline" onClick={close}>{t("Chiudi")}</Button>
    </footer> : <footer className="quote-wizard-ai-footer">
      <p>{busy ? t("Silvio sta lavorando…") : <>
        {alreadyApplied ? t("Preventivo salvato. Puoi continuare a parlarne qui o aprirlo dall’elenco dei preventivi.") : props.computo && !inline && !review.changes.length && !review.pending && !review.error ? t("Nessuna modifica al preventivo. La conversazione si salva separatamente.") : (!props.computo || !!review.changes.length) && <>{t(review.changes.length === 1 ? "{n} modifica da rivedere" : "{n} modifiche da rivedere", { n: review.changes.length })}</>}
        {!!review.pending && <>{review.changes.length || !props.computo ? ' · ' : ''}{t(review.pending === 1 ? "{n} voce da completare o confermare." : "{n} voci da completare o confermare.", { n: review.pending })} {props.computo ? t(inline ? "Apri una riga della tabella qui nella chat." : "Apri una riga nella scheda «Voci».") : t("Apri «Voci del preventivo», completa i dati e spunta «Inclusa».")}</>}
      </>}</p>
      {!inline && <Button variant="outline" disabled={applying || saving} onClick={close}>{t("Chiudi")}</Button>}
      {reviewing && <Button variant="ghost" disabled={applying || saving} onClick={() => setReviewing(false)}>{t("Torna alla chat")}</Button>}
      <Button disabled={conflict || busy || applying || saving || !!review.error || !review.changes.length || alreadyApplied} onClick={() => reviewing ? void apply() : setReviewing(true)}>
        {applying ? t(inline ? "Salvo…" : "Applico…") : reviewing ? t(inline ? "Salva preventivo" : "Conferma e applica al preventivo") : t(inline ? "Rivedi e salva" : "Rivedi e applica")}
      </Button>
    </footer>}
    {!inline && <AlertDialog open={closing} onOpenChange={open => { if (!savingRef.current) setClosing(open); }}>
      <AlertDialogContent className="z-[60] max-w-xl rounded-2xl">
        <AlertDialogTitle>{t("Vuoi salvare il lavoro con Silvio AI?")}</AlertDialogTitle>
        <AlertDialogDescription>{t("Salva chat, foto, disegni e lavorazioni in questo browser per riprenderli qui. Il preventivo nel gestionale si aggiorna solo con «Rivedi e applica». Chiudendo senza salvare perdi le modifiche alla chat successive all’ultimo salvataggio.")}</AlertDialogDescription>
        {busy && <p role="status" className="text-sm text-slate-600">{t("Silvio sta ancora lavorando. Attendi per salvare, oppure chiudi senza salvare per interrompere la richiesta.")}</p>}
        {conflict && <p role="status" className="text-sm text-amber-800">{t("Account, azienda o preventivo cambiato: salvataggio disabilitato per non mescolare i dati.")}</p>}
        {closeError && <p role="alert" className="text-sm text-red-700">{closeError}</p>}
        <div className="flex flex-wrap justify-end gap-2 [&>button]:rounded-xl">
          <AlertDialogCancel disabled={saving}>{t("Continua a lavorare")}</AlertDialogCancel>
          <Button variant="ghost" className="text-red-700" disabled={saving} onClick={() => void finishClose(false)}>{t("Chiudi senza salvare")}</Button>
          <Button disabled={saving || conflict || busy} onClick={() => void finishClose(true)}>{saving ? t("Chiusura…") : t("Salva e chiudi")}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>}
  </>;
  return <ConversazioneProgettoSilvio.Provider value={conversazione}>{inline
    ? <section aria-label={t("Computo nella chat di Silvio")} className="quote-wizard-ai-inline">{contents}</section>
    : <Dialog open={props.open} onOpenChange={open => { if (!open) close(); }}><DialogContent className={`quote-wizard-ai-dialog top-[50%] p-0${props.computo ? ' quote-wizard-ai-computo' : ''}`} onInteractOutside={e => e.preventDefault()}>{contents}</DialogContent></Dialog>
  }</ConversazioneProgettoSilvio.Provider>;
}
