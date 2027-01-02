import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { GIRO_CON_CANALE_MS, GIRO_SENZA_CANALE_MS, useSubappaltoRealtime } from "@/hooks/useSubappaltoRealtime";
import { ScadenzeFascicoloDitta } from "@/components/subappaltatori/ScadenzeFascicoloDitta";
import { ProposteSalDitta } from "@/components/subappaltatori/ProposteSalDitta";
import { RichiesteUfficio } from "@/components/subappaltatori/ScambiDitta";
import { UniformSelect } from "@/components/ui/uniform-select";
import { OrdiniServizioUfficio } from "@/components/subappaltatori/OrdiniServizioUfficio";
import { SalPaymentDialog } from "@/components/subappaltatori/SalPaymentDialog";
import { ListinoDitta } from "@/components/subappaltatori/ListinoDitta";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { SALContabilita, RitenuteContabilita } from "@/components/subappaltatori/ContabilitaSubappalto";
import { SchedaCommessaDialog } from "@/components/sicurezza/SchedaCommessaDialog";
import { PercorsiSubappaltatore } from "@/components/subappaltatori/PercorsiSubappaltatore";
import { LavoriMisureSubDialog } from "@/components/subappaltatori/LavoriMisureSubDialog";
import { FiscalReleaseDialog } from "@/components/fatturazione/FiscalReleaseDialog";
import { contrattoDaFirmare } from "@/lib/subappaltatori/salDaContratto";
import { VerbaleSalSubDialog } from "@/components/subappaltatori/VerbaleSalSubDialog";
import { ContestoSchedaCommessa } from "@/components/sicurezza/ContestoSchedaCommessa";
import { ImportaArchivioFascicolo } from "@/components/sicurezza/ImportaArchivioFascicolo";
import { DocumentiMensiliSub } from "@/components/subappaltatori/DocumentiMensiliSub";
import { SubcontractorSupplierLink } from "@/components/suppliers/SubcontractorSupplierLink";
import { FattureDebitiSubappaltatore } from "@/components/suppliers/FattureDebitiSubappaltatore";
import { usePermissions } from "@/hooks/usePermissions";
import { useSubappaltatoriAuthorization } from "@/hooks/useSubappaltatoriAuthorization";
import { QuadroDitta } from "@/components/subappaltatori/QuadroDitta";
import { ScegliContrattoDitta } from "@/components/subappaltatori/ContrattiDittaTabella";
import { riepilogoContratto } from "@/lib/subappaltatori/riconciliazioneContratto";
import { euroSub } from "@/lib/subappaltatori/lavoriMisure";
import { differenceInCalendarDays } from "date-fns";
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { format, isValid, parseISO } from 'date-fns';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CampoIndirizzo } from '@/components/shared/CampoIndirizzo';
import { EntityCustomFieldsSection } from '@/components/shared/EntityCustomFieldsSection';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Alert, AlertDescription,
} from '@/components/ui/alert';
import {
  ArrowLeft, HardHat, FileText, Euro, Loader2, Plus, AlertTriangle, ExternalLink,
  Upload, Trash2, Link2, FileArchive, Pencil, Phone,
} from 'lucide-react';
import { DATA_MASSIMA, dataPlausibile } from '@/lib/dataPlausibile';
import type {
  ContrattoSubappalto, SALSubappaltatore, RitenutaGaranzia,
  DocumentoSubappaltatore, StatoSALSub, TipoDocumentoSub,
} from '@/types/subappaltatori';
import { chiaveBozzaSal, leggiBozzaSal, salvaBozzaSal, togliBozzaSal, type DatiSal } from '@/lib/subappaltatori/bozzaSal';
import {
  TIPO_DOC_LABELS, classifyTipoDocumento, guessScadenzaFromName,
  SUBAPPALTATORI_DOCUMENTI_BUCKET as DOCUMENT_BUCKET,
} from '@/lib/sicurezza/bulkDocumenti';
import { SuggerimentoDocumento } from "@/components/subappaltatori/SuggerimentoDocumento";
import BulkDocumentiUploadDialog from './subappaltatore/BulkDocumentiUploadDialog';
import { chiaviContratti, useContrattiSubappaltatore } from '@/hooks/useContrattiSubappaltatore';
import { ContrattiSubappalto, type ContrattoCompleto } from '@/components/subappaltatori/ContrattiSubappalto';
import { parseDecimalITStrict } from '@/lib/parseDecimalIT';
import { OperaiSubappaltatore } from '@/components/subappaltatori/OperaiSubappaltatore';
import { IncarichiCantiere } from '@/components/sicurezza/IncarichiCantiere';
import { FascicoloDocumenti } from '@/components/sicurezza/FascicoloDocumenti';
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Con più contratti (una commessa ciascuno), su quale si guardano SAL e ritenute. */
function SceltaContratto({ contratti, valore, onCambia }: { contratti: ContrattoCompleto[]; valore: string; onCambia: (id: string) => void }) {
  const t = useT();
  // Con un contratto solo non c'è niente da scegliere.
  const nome = (c: ContrattoCompleto) => [c.commessa?.order_code, c.numero_contratto, c.senza_documento ? t("senza contratto scritto") : null, c.commessa?.description].filter(Boolean).join(' · ') || t("Contratto");
  if (contratti.length === 1 && valore) {
    const c=contratti[0];
    return <div className="min-w-0 text-sm">
      <p className="break-words font-semibold">{c.numero_contratto || t("Contratto")} <span className="ml-1 rounded-md bg-muted px-2 py-1 text-xs font-medium capitalize">{t(c.stato)}</span></p>
      <p className="mt-1 break-words text-xs text-muted-foreground">{[c.commessa?.order_code,c.commessa?.description].filter(Boolean).join(" · ")}</p>
    </div>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm sm:flex-row sm:items-center sm:gap-3">
      <span className="text-muted-foreground">{t("Contratto:")}</span>
      <UniformSelect className="h-10 w-full min-w-0 max-w-xl truncate rounded-md border bg-background px-2 text-sm" value={valore} onChange={(e) => onCambia(e.target.value)} aria-label={t("Contratto")}>
        {!valore && <option value="" disabled>{t("Scegli un contratto")}</option>}
        {contratti.map((c) => (
          <option key={c.id} value={c.id}>{nome(c)}</option>
        ))}
      </UniformSelect>
    </div>
  );
}

// ── Badge helpers ────────────────────────────────────────────────────────────

function DurcBadge({ scadenza, hasDoc }: { scadenza: string | null; hasDoc?: boolean }) {
  const t = useT();
  if (!scadenza) {
    // Distinzione: DURC caricato ma SENZA data di scadenza (da inserire) vs DURC
    // del tutto assente. Prima mostrava sempre "DURC mancante" → confondeva quando
    // il file DURC c'era (es. import massivo) ma la scadenza non era stata salvata.
    return hasDoc
      ? <Badge className="bg-orange-500 text-white">{t("DURC · scadenza mancante")}</Badge>
      : <Badge variant="outline">{t("DURC assente")}</Badge>;
  }
  const daysLeft = differenceInCalendarDays(parseISO(scadenza), new Date());
  if (daysLeft < 0) return <Badge className="bg-red-600 text-white">{t("DURC scaduto")}</Badge>;
  if (daysLeft <= 30) return <Badge className="bg-orange-500 text-white">{t("DURC {daysLeft}gg", { daysLeft: String(daysLeft ?? "") })}</Badge>;
  return <Badge className="bg-green-600 text-white">{t("DURC") + " · " + format(parseISO(scadenza),"dd/MM/yyyy")}</Badge>;
}

// TIPO_DOC_LABELS e DOCUMENT_BUCKET sono definiti in
// '@/lib/sicurezza/bulkDocumenti' e importati sopra (condivisi col
// caricamento massivo BulkDocumentiUploadDialog).

function isMissingCampoLinkColumn(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? '').toLowerCase();
  return message.includes('campo_subappaltatore_id') && (
    message.includes('column') ||
    message.includes('schema cache') ||
    message.includes('could not find')
  );
}

// ═══════════════════════════════════════════════════════════════════════════════

export default function SubappaltatoreDetail() {
  const t = useT();
  const schermoTelefono = useIsMobile();
  const schedaCommessa = useContext(ContestoSchedaCommessa);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { effectiveCompany,user } = useAuth();
  const companyId = effectiveCompany?.id ?? '';
  useSubappaltoRealtime(companyId, id);
  const permessi = usePermissions();
  // Consultazioni dei Subappaltatori (20300131023400): conta solo il «nega».
  const azioniSub = useSubappaltatoriAuthorization();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  // ── Fetch subappaltatore ─────────────────────────────────────────────────
  const { data: sub, isLoading: loadingSub, error: erroreSub, refetch: ricaricaSub } = useQuery({
    queryKey: ['subappaltatore', id, companyId],
    refetchInterval: GIRO_CON_CANALE_MS,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('subappaltatori_sicurezza')
        .select('*')
        .eq('id', id!)
        .eq('company_id', companyId)
        .single();
      if (error) throw error;
      return data as any;
    },
    enabled: !!id && !!companyId,
  });

  // ── Contratti: uno per ogni commessa; Contratto, SAL e Ritenute lavorano su
  // quello scelto (prima si vedeva solo il più recente) ──────────────────────
  const { data: contratti = [], isLoading: caricoContratti, error: erroreContratti, refetch: ricaricaContratti } = useContrattiSubappaltatore(id);
  // Dalla commessa si arriva col contratto da aprire (?tab=contratto&contratto=…, Ditte e contratti)
  // o coi suoi SAL (?tab=contabilita&contratto=…, Fatture e costi).
  const [parametri, setParametri] = useSearchParams();
  const contrattoSelId=parametri.get('contratto');
  const [sezione,setSezione]=useState<"panoramica"|"documenti"|"fatture">("panoramica");
  const cambia=(tab:string,cid=contrattoSelId,vista=parametri.get('vista'))=>{
    const p=new URLSearchParams(parametri);
    p.set("tab",tab);
    if(cid)p.set("contratto",cid);else p.delete("contratto");
    if(vista)p.set("vista",vista);else p.delete("vista");
    p.delete("invia");
    setParametri(p,{replace:true});
  };
  const setContrattoSelId=(cid:string)=>cambia(tabAttiva,cid);
  const [listinoAperto,setListinoAperto]=useState(parametri.get("tab")==="listino");
  const [prezziPendenti,setPrezziPendenti]=useState(false);
  const [contrattoDaAprire, setContrattoDaAprire] = useState<string | null>(() => parametri.get('tab') === 'contratto' || parametri.get('invia')==='1' || !parametri.get('tab') ? parametri.get('contratto') : null);
  // Da «Affida e manda il contratto» (11/11/2026): il contratto si apre con l'invio in firma già pronto.
  const [invioDaAprire, setInvioDaAprire] = useState<string | null>(() => (parametri.get('invia') === '1' ? parametri.get('contratto') : null));
  const tabAttiva = (() => {
    const scheda = parametri.get('tab');
    if(scheda==="listino"&&!permessi.canViewCosts)return "anagrafica";
    return scheda && ['lavori', 'contratto', 'operai', 'documenti', 'contabilita', 'listino'].includes(scheda) ? scheda : 'anagrafica';
  })();
  const setTabAttiva=(tab:string)=>{
    setDocumentoMirato(null);
    if(tab==="listino")setListinoAperto(true);
    setContrattoDaAprire(null);setSezione("panoramica");cambia(tab);
  };
  const [commessaPopup, setCommessaPopup] = useState<string | null>(null);
  const vistaContabilita=["sal","fatture","ritenute",...(permessi.canViewSubappaltatoriAmministrazione?["mensili"]:[])].find(v=>v===parametri.get('vista'))??'sal';
  const setVistaContabilita=(v:string)=>cambia("contabilita",contrattoSelId,v);
  const contratto = (contrattoSelId ? contratti.find((c) => c.id === contrattoSelId) ?? null : contratti.length===1 ? contratti[0] : null) as unknown as ContrattoSubappalto | null;

  // ── Fetch SAL ────────────────────────────────────────────────────────────
  const { data: salList = [], isLoading: salCaricamento, isError: salErrore, refetch: ricaricaSal } = useQuery({
    queryKey: ['sal-sub', contratto?.id, companyId],
    refetchInterval: GIRO_CON_CANALE_MS,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('sal_subappaltatori')
        .select('*')
        .eq('contratto_id', contratto!.id)
        .eq('company_id', companyId)
        .order('numero_sal');
      if (error) throw error;
      return (data ?? []) as SALSubappaltatore[];
    },
    enabled: !!contratto?.id,
  });

  // ── Fetch ritenute ───────────────────────────────────────────────────────
  const { data: ritenute = [], isLoading: ritenuteLoading, isError: ritenuteError, refetch: ricaricaRitenute } = useQuery({
    queryKey: ['ritenute-sub', contratto?.id, companyId],
    refetchInterval: GIRO_CON_CANALE_MS,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('ritenute_garanzia')
        .select('*')
        .eq('company_id', companyId)
        .eq('contratto_id', contratto!.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RitenutaGaranzia[];
    },
    enabled: !!contratto?.id,
  });

  // ── Fetch documenti ──────────────────────────────────────────────────────
  const { data: documenti = [], isLoading: attesaDoc, isError: erroreDoc, refetch: rileggiDoc } = useQuery({
    queryKey: ['documenti-sub', id],
    refetchInterval: GIRO_SENZA_CANALE_MS,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('documenti_subappaltatore')
        .select('*')
        .eq('subappaltatore_id', id!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as DocumentoSubappaltatore[];
    },
    enabled: !!id,
  });

  // ── Fetch documenti "fascicolo" (tabella subappaltatori_documenti) ─────────
  // Archivio DIVERSO da documenti_subappaltatore (sopra): qui finiscono i doc
  // caricati in massa / dal modulo Sicurezza, legati all'ANAGRAFICA
  // (campo_subappaltatore_id). Li mostriamo in sola lettura sulla scheda così
  // sono accessibili da qui. Stesso bucket (subappaltatori-documenti).
  const COMPLIANCE_TIPO_LABELS: Record<string, string> = {
    durc: 'DURC', visura: 'Visura camerale', dvr: 'DVR', pos: 'POS',
    soa: 'Attestazione SOA', polizza_rc: 'Polizza RC', cassa_edile: 'Cassa Edile',
    antimafia: 'Antimafia', iscrizione_albo: 'Iscrizione Albo',
    formazione_operai: 'Formazione operai', patente_crediti: 'Patente a crediti',
    documento_identita: "Documento d'identità", altro: 'Altro',
  };
  const { data: documentiCompliance = [], isLoading: attesaApp, isError: erroreApp, refetch: rileggiApp } = useQuery({
    queryKey: ['sub-doc-compliance', sub?.campo_subappaltatore_id],
    refetchInterval: GIRO_SENZA_CANALE_MS,
    enabled: !!sub?.campo_subappaltatore_id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('subappaltatori_documenti')
        .select('id, tipo, status, storage_path, scadenza, created_at')
        .eq('subappaltatore_id', sub!.campo_subappaltatore_id)
        .neq('status', 'superseded')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string; tipo: string; status: string;
        storage_path: string | null; scadenza: string | null; created_at: string;
      }>;
    },
  });

  const openComplianceDoc = async (path: string | null) => {
    if (!path) return;
    const { data, error } = await supabase.storage
      .from(DOCUMENT_BUCKET)
      .createSignedUrl(path, 60 * 5);
    if (error || !data?.signedUrl) {
      toast.error(t("Impossibile aprire il documento"));
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const { data: campoAccess } = useQuery({
    queryKey: ['subappaltatore-campo-access', sub?.campo_subappaltatore_id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('subappaltatori')
        .select('id, user_id, user_email, is_active')
        .eq('id', sub!.campo_subappaltatore_id)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; user_id: string | null; user_email: string | null; is_active: boolean | null } | null;
    },
    enabled: !!sub?.campo_subappaltatore_id,
  });

  const { data: inferredCampoAccess } = useQuery({
    queryKey: ['subappaltatore-campo-access-inferred', companyId, sub?.piva, sub?.email, sub?.pec, sub?.ragione_sociale],
    queryFn: async () => {
      let query = (supabase as any)
        .from('subappaltatori')
        .select('id, user_id, user_email, is_active')
        .eq('company_id', companyId)
        .limit(1);
      if (sub?.piva) {
        query = query.eq('piva', sub.piva);
      } else if (sub?.email || sub?.pec) {
        const email = sub.email || sub.pec;
        query = query.or(`email.eq.${email},user_email.eq.${email}`);
      } else {
        query = query.ilike('ragione_sociale', sub!.ragione_sociale);
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      return data as { id: string; user_id: string | null; user_email: string | null; is_active: boolean | null } | null;
    },
    enabled: !!companyId && !!sub && !sub.campo_subappaltatore_id,
  });

  // ── Fetch lavoro/commessa collegata ──────────────────────────────────────

  // ═══════════════════════════ MUTATIONS ═══════════════════════════════════

  // ── Anagrafica subappaltatore ────────────────────────────────────────────
  const [anagraficaDialog, setAnagraficaDialog] = useState(false);
  const [anagraficaForm, setAnagraficaForm] = useState({
    ragione_sociale: '',
    piva: '',
    indirizzo: '',
    email: '',
    pec: '',
    codice_fiscale: '',
    responsabile: '',
    telefono: '',
    tipo_lavori: '',
    durc_scadenza: '',
    note: '',
  });

  const openAnagraficaDialog = () => {
    setAnagraficaForm({
      ragione_sociale: sub?.ragione_sociale ?? '',
      piva: sub?.piva ?? '',
      indirizzo: sub?.indirizzo ?? '',
      email: sub?.email ?? '',
      pec: sub?.pec ?? '',
      codice_fiscale: sub?.codice_fiscale ?? '',
      responsabile: sub?.responsabile ?? '',
      telefono: sub?.telefono ?? '',
      tipo_lavori: sub?.tipo_lavori ?? '',
      durc_scadenza: sub?.durc_scadenza ?? '',
      note: sub?.note ?? '',
    });
    setAnagraficaDialog(true);
  };

  const campoEsistente = useRef(false);
  const findOrCreateCampoSubappaltatore = async (source: typeof anagraficaForm) => {
    const ragioneSociale = source.ragione_sociale.trim();
    const piva = source.piva.trim();
    const email = source.email.trim() || source.pec.trim();

    let query = (supabase as any)
      .from('subappaltatori')
      .select('id')
      .eq('company_id', companyId)
      .limit(1);

    if (piva) {
      query = query.eq('piva', piva);
    } else if (email) {
      query = query.or(`email.eq.${email},user_email.eq.${email}`);
    } else {
      query = query.ilike('ragione_sociale', ragioneSociale);
    }

    const { data: existing, error: findError } = await query.maybeSingle();
    if (findError) throw findError;
    if (existing?.id) { campoEsistente.current = true; return existing.id as string; }
    campoEsistente.current = false;

    const { data: created, error: createError } = await (supabase as any)
      .from('subappaltatori')
      .insert({
        company_id: companyId,
        ragione_sociale: ragioneSociale,
        responsabile: source.responsabile.trim() || null,
        telefono: source.telefono.trim() || null,
        email: source.email.trim() || null,
        piva: piva || null,
        indirizzo: source.indirizzo.trim() || null,
        user_email: email || null,
        notes: source.note.trim() || null,
        is_active: true,
      })
      .select('id')
      .single();
    if (createError) throw createError;
    return created.id as string;
  };

  const upsertCampoSubappaltatore = async (campoId: string, source: typeof anagraficaForm) => {
    const { error } = await (supabase as any)
      .from('subappaltatori')
      .update({
        ragione_sociale: source.ragione_sociale.trim(),
        responsabile: source.responsabile.trim() || null,
        telefono: source.telefono.trim() || null,
        email: source.email.trim() || null,
        piva: source.piva.trim() || null,
        indirizzo: source.indirizzo.trim() || null,
        notes: source.note.trim() || null,
      })
      .eq('id', campoId);
    if (error) throw error;
    // L'email di accesso all'app della ditta si scrive solo se manca: cambiarla toglierebbe l'accesso a chi la usa.
    const accesso = source.email.trim() || source.pec.trim();
    if (accesso) await (supabase as any).from('subappaltatori').update({ user_email: accesso }).eq('id', campoId).is('user_email', null);
  };

  const saveAnagraficaMutation = useMutation({
    mutationFn: async () => {
      if (!anagraficaForm.ragione_sociale.trim()) throw new Error(t("Ragione sociale obbligatoria"));
      if (!dataPlausibile(anagraficaForm.durc_scadenza)) throw new Error(t("Scadenza DURC non valida: controlla l'anno"));
      const campoId = sub?.campo_subappaltatore_id
        ? sub.campo_subappaltatore_id
        : await findOrCreateCampoSubappaltatore(anagraficaForm);
      await upsertCampoSubappaltatore(campoId, anagraficaForm);
      const payload: Record<string, unknown> = {
        ragione_sociale: anagraficaForm.ragione_sociale.trim(),
        campo_subappaltatore_id: campoId,
        piva: anagraficaForm.piva.trim() || null,
        indirizzo: anagraficaForm.indirizzo.trim() || null,
        email: anagraficaForm.email.trim() || null,
        pec: anagraficaForm.pec.trim() || null,
        codice_fiscale: anagraficaForm.codice_fiscale.trim() || null,
        responsabile: anagraficaForm.responsabile.trim() || null,
        telefono: anagraficaForm.telefono.trim() || null,
        tipo_lavori: anagraficaForm.tipo_lavori.trim() || null,
        durc_scadenza: anagraficaForm.durc_scadenza || null,
        note: anagraficaForm.note.trim() || null,
      };
      const { error } = await (supabase as any)
        .from('subappaltatori_sicurezza')
        .update(payload)
        .eq('id', id!);
      if (error && isMissingCampoLinkColumn(error)) {
        delete payload.campo_subappaltatore_id;
        const { error: retryError } = await (supabase as any)
          .from('subappaltatori_sicurezza')
          .update(payload)
          .eq('id', id!);
        if (retryError) throw new Error(retryError.message || retryError.details || retryError.hint || 'Errore');
        return;
      }
      if (error) throw new Error(error.message || error.details || error.hint || 'Errore');
      // La stessa ditta ha una scheda per commessa: nome, P.IVA e recapiti si correggono su tutte, e il nome
      // anche nelle ditte delle commesse che portano ancora il nome vecchio.
      const anagrafica = {
        ragione_sociale: payload.ragione_sociale, piva: payload.piva, codice_fiscale: payload.codice_fiscale,
        indirizzo: payload.indirizzo, email: payload.email, pec: payload.pec, telefono: payload.telefono, responsabile: payload.responsabile,
      };
      const { error: errAltre } = await (supabase as any).from('subappaltatori_sicurezza').update(anagrafica)
        .eq('company_id', companyId).eq('campo_subappaltatore_id', campoId).neq('id', id!);
      if (errAltre) throw new Error(t("Anagrafica salvata su questa scheda, ma non sulle altre schede della ditta. Riprova."));
      const nomeVecchio = sub?.ragione_sociale?.trim();
      if (nomeVecchio && nomeVecchio !== anagraficaForm.ragione_sociale.trim()) {
        await (supabase as any).from('external_teams').update({ name: anagraficaForm.ragione_sociale.trim() })
          .eq('company_id', companyId).eq('subappaltatore_id', campoId).eq('name', nomeVecchio);
      }
    },
    onSuccess: () => {
      toast.success(t("Anagrafica aggiornata su tutte le schede della ditta"));
      queryClient.invalidateQueries({ queryKey: ['subappaltatore', id] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatore-campo-access'] });
      queryClient.invalidateQueries({ queryKey: ['sub-campo-list', companyId] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
      setAnagraficaDialog(false);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const collegaCampoMutation = useMutation({
    mutationFn: async () => {
      if (!sub) throw new Error(t("Subappaltatore non trovato"));
      const source = {
        ragione_sociale: sub.ragione_sociale ?? '',
        piva: sub.piva ?? '',
        codice_fiscale: sub.codice_fiscale ?? '',
        indirizzo: sub.indirizzo ?? '',
        email: sub.email ?? '',
        pec: sub.pec ?? '',
        responsabile: sub.responsabile ?? '',
        telefono: sub.telefono ?? '',
        tipo_lavori: sub.tipo_lavori ?? '',
        durc_scadenza: sub.durc_scadenza ?? '',
        note: sub.note ?? '',
      };
      const campoId = await findOrCreateCampoSubappaltatore(source);
      // Trovata per P.IVA, email o nome: si collega e basta, i suoi dati non si sovrascrivono con quelli della scheda.
      if (!campoEsistente.current) await upsertCampoSubappaltatore(campoId, source);
      const { error } = await (supabase as any)
        .from('subappaltatori_sicurezza')
        .update({ campo_subappaltatore_id: campoId })
        .eq('id', id!);
      if (error && isMissingCampoLinkColumn(error)) return;
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Anagrafica app cantiere collegata"));
      queryClient.invalidateQueries({ queryKey: ['subappaltatore', id] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatore-campo-access'] });
      queryClient.invalidateQueries({ queryKey: ['sub-campo-list', companyId] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // ── Documenti ────────────────────────────────────────────────────────────
  const [documentoMirato,setDocumentoMirato]=useState<string|null>(null);
  const [docDialog, setDocDialog] = useState(false);
  const [bulkDocDialog, setBulkDocDialog] = useState(false);

  const [docFile, setDocFile] = useState<File | null>(null);
  const [docForm, setDocForm] = useState({
    tipo: 'durc' as TipoDocumentoSub,
    data_rilascio: '',
    data_scadenza: '',
    note: '',
  });
  // Setter inline rapido per la scadenza DURC (quando il DURC è caricato ma la
  // data non è stata registrata — es. import massivo).
  const [durcDateInput, setDurcDateInput] = useState('');

  const uploadDocumentMutation = useMutation({
    mutationFn: async () => {
      if (!dataPlausibile(docForm.data_rilascio) || (docForm.data_rilascio && docForm.data_scadenza && docForm.data_rilascio>docForm.data_scadenza)) throw new Error(t("Verifica la data di rilascio e la scadenza."));
      if (!docFile) throw new Error(t("Seleziona un file"));
      if (!dataPlausibile(docForm.data_scadenza)) throw new Error(t("Scadenza non valida: controlla l'anno"));
      const safeName = docFile.name.replace(/[^\w.-]+/g, '_');
      const filePath = `${companyId}/${id}/${Date.now()}-${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from(DOCUMENT_BUCKET)
        .upload(filePath, docFile, { contentType: docFile.type, upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await (supabase as any).from('documenti_subappaltatore').insert({
        company_id: companyId,
        subappaltatore_id: id!,
        tipo: docForm.tipo,
        nome_file: docFile.name,
        url: filePath,
        data_rilascio: docForm.data_rilascio || null,
        data_scadenza: docForm.data_scadenza || null,
        note: docForm.note.trim() || null,
      });
      if (error) throw new Error(error.message || error.details || error.hint || 'Errore');
      // Se carico un DURC con scadenza, allineo durc_scadenza della scheda così il
      // badge smette di dire "DURC mancante" (prima i due dati restavano scollegati).
      if (docForm.tipo === 'durc' && docForm.data_scadenza) {
        // Solo se è più recente di quella che c'è, e su tutte le schede della ditta (una per commessa).
        const nuova = docForm.data_scadenza;
        const { error: errDurc } = sub?.campo_subappaltatore_id
          ? await (supabase as any).from('subappaltatori_sicurezza').update({ durc_scadenza: nuova })
              .eq('company_id', companyId).eq('campo_subappaltatore_id', sub.campo_subappaltatore_id).or(`durc_scadenza.is.null,durc_scadenza.lt.${nuova}`)
          : await (supabase as any).from('subappaltatori_sicurezza').update({ durc_scadenza: nuova }).eq('id', id!);
        if (errDurc) throw new Error(t("Documento caricato, ma la scadenza del DURC sulla scheda non è aggiornata: impostala a mano."));
      }
    },
    onSuccess: () => {
      toast.success(t("Documento caricato"));
      queryClient.invalidateQueries({ queryKey: ['documenti-sub', id] });
      queryClient.invalidateQueries({ queryKey: ['sicurezza-documenti', companyId] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatore', id] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });

      setDocDialog(false);
      setDocFile(null);
      setDocForm({ tipo: 'durc', data_rilascio: '', data_scadenza: '', note: '' });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openDocument = async (doc: DocumentoSubappaltatore) => {
    if (doc.url.startsWith('http')) {
      window.open(doc.url, '_blank', 'noopener,noreferrer');
      return;
    }
    const { data, error } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUrl(doc.url, 60 * 5);
    if (error || !data?.signedUrl) {
      toast.error(t("Impossibile aprire il documento"));
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const deleteDocumentMutation = useMutation({
    mutationFn: async (doc: DocumentoSubappaltatore) => {
      const { data, error } = await (supabase as any)
        .from('documenti_subappaltatore')
        .delete()
        .eq('id', doc.id)
        .select('id');
      if (error) throw new Error(error.message || error.details || error.hint || 'Errore');
      if (!data?.length) throw new Error(t("Documento non eliminato: non hai il permesso o è già stato tolto."));
      if (doc.url && !doc.url.startsWith('http')) {
        await supabase.storage.from(DOCUMENT_BUCKET).remove([doc.url]);
      }
    },
    onSuccess: () => {
      toast.success(t("Documento eliminato"));
      queryClient.invalidateQueries({ queryKey: ['documenti-sub', id] });
      queryClient.invalidateQueries({ queryKey: ['sicurezza-documenti', companyId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Imposta/aggiorna SOLO la scadenza DURC sulla scheda (badge in alto si aggiorna).
  const setDurcMutation = useMutation({
    mutationFn: async (date: string) => {
      if (!dataPlausibile(date)) throw new Error(t("Scadenza DURC non valida: controlla l'anno"));
      const { data, error } = await (supabase as any)
        .from('subappaltatori_sicurezza')
        .update({ durc_scadenza: date || null })
        .eq('id', id!)
        .select('id');
      if (error) throw new Error(error.message || error.details || error.hint || 'Errore');
      if (!data?.length) throw new Error(t("Scadenza non aggiornata: non hai il permesso."));
    },
    onSuccess: () => {
      toast.success(t("Scadenza DURC aggiornata"));
      setDurcDateInput('');
      queryClient.invalidateQueries({ queryKey: ['subappaltatore', id] });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // ── Nuovo SAL ────────────────────────────────────────────────────────────
  const [salDestinazione,setSalDestinazione]=useState<string|null>(null);
  const [apriPdfSal,setApriPdfSal] = useState(false);
  const [passoSal, setPassoSal] = useState(0);
  const [salDialog, setSalDialog] = useState(false);
  const [salLavori, setSalLavori] = useState<ContrattoCompleto | null>(null);
  const [salControlloBase, setSalControlloBase] = useState(false);
  // Il contratto sullo schermo adesso: se cambia mentre si controlla la base lavori, il SAL non si apre sull'altro.
  const contrattoAttivo = useRef<string | undefined>(undefined);
  useEffect(() => { contrattoAttivo.current = contratto?.id; }, [contratto?.id]);
  const [salVerbale, setSalVerbale] = useState<SALSubappaltatore | null>(null);
  const [salForm, setSalForm] = useState({
    numero_sal: '',
    data_emissione: format(new Date(), 'yyyy-MM-dd'),
    importo_lordo: '',
    ritenuta_pct: contratto?.ritenuta_garanzia_pct != null ? contratto.ritenuta_garanzia_pct.toString() : '5',
    note: '',
    stato: 'ricevuto' as StatoSALSub,
    origine: 'preparato_impresa' as DatiSal['origine'],
  });

  // La bozza resta su questo dispositivo anche se la pagina si ricarica, con lo stesso id di richiesta:
  // ripresa dopo una risposta persa, non registra un secondo SAL.
  const [salRichiestaId, setSalRichiestaId] = useState<string>(() => crypto.randomUUID());
  const chiaveBozza=chiaveBozzaSal(user?.id,companyId,id,contratto?.id);
  const [giroBozza,setGiroBozza]=useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bozzaSal=useMemo(()=>leggiBozzaSal(chiaveBozza),[chiaveBozza,giroBozza]);
  useEffect(()=>{
    if(salDialog&&contratto?.id===salDestinazione&&(salForm.importo_lordo||salForm.note))salvaBozzaSal(chiaveBozza,salForm,salRichiestaId);
  },[salDialog,salForm,salRichiestaId,chiaveBozza,contratto?.id,salDestinazione]);
  // DURC: un AVVISO, non un blocco (Florin, 10/11/2026: «il DURC non deve bloccare i SAL»). Si vede
  // nella finestra del SAL e dopo il salvataggio; SAL e pagamenti si registrano comunque.
  const avvisoDurc = (): string | null => {
    if(erroreDoc||erroreApp)return t("Dati DURC non disponibili. Riprova in Documenti e sicurezza.");
    if(attesaDoc||attesaApp)return t("Verifica DURC in corso…");
    const daDocumenti = [
      ...documenti.filter((d) => d.tipo === 'durc' && d.data_scadenza).map((d) => d.data_scadenza as string),
      ...documentiCompliance.filter((d) => d.tipo === 'durc' && d.scadenza).map((d) => d.scadenza as string),
    ].sort();
    // Lo stesso DURC «effettivo» del badge: prima il badge diceva OK e il blocco no.
    // La scadenza più lontana tra scheda e documenti: un DURC nuovo caricato dalla ditta conta anche se
    // sulla scheda è rimasta la data vecchia (prima vinceva sempre la scheda e SAL e pagamenti restavano bloccati).
    const tutte = [...(sub?.durc_scadenza ? [sub.durc_scadenza] : []), ...daDocumenti].sort();
    const scad = tutte.length ? tutte[tutte.length - 1] : null;
    if(new Set(tutte).size>1)return t("Scadenze DURC discordanti. Confronta le date in archivio.");
    if(scad && !hasDurcDoc)return t("Scadenza DURC senza file. Verifica il documento in archivio.");
    if(!scad && [...documenti,...documentiCompliance].some(d=>d.tipo==="durc"))return t("DURC presente senza data di scadenza.");
    if (!scad) return t("DURC mancante: il SAL si registra, ma chiedi il DURC alla ditta e caricalo con la data di scadenza.");
    const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
    if (parseISO(scad) < oggi) {
      return t("DURC scaduto il {data}: il SAL si registra, ma chiedi alla ditta il DURC nuovo.", { data: new Date(scad).toLocaleDateString(intlCampo()) });
    }
    return null;
  };

  // ── SAL senza contratto (10/12/2026) ─────────────────────────────────────
  // Una ditta che lavora senza contratto scritto ha comunque i suoi SAL: il database crea (o ritrova) un
  // contratto «senza documento» sulla commessa scelta, senza importo, e il SAL si registra lì come gli altri.
  const [senzaContratto, setSenzaContratto] = useState<{ orderId: string } | null>(null);
  const commesseSenzaContratto = useQuery({
    queryKey: ['sal-senza-contratto-commesse', companyId, id],
    enabled: !!senzaContratto && !!companyId && !!id,
    queryFn: async () => {
      const [ordini, assegnate] = await Promise.all([
        supabase.from('orders').select('id, order_code, description').eq('company_id', companyId)
          .is('deleted_at', null).order('created_at', { ascending: false }).limit(500),
        (supabase as any).from('subappaltatori_assegnazioni').select('order_id').eq('subappaltatore_id', id),
      ]);
      if (ordini.error) throw ordini.error;
      if (assegnate.error) throw assegnate.error;
      const suoi = new Set(((assegnate.data ?? []) as Array<{ order_id: string | null }>).map((a) => a.order_id));
      const tutte = (ordini.data ?? []) as Array<{ id: string; order_code: string | null; description: string | null }>;
      // Prima le commesse su cui la ditta è assegnata: di solito il SAL è lì.
      return [...tutte.filter((o) => suoi.has(o.id)), ...tutte.filter((o) => !suoi.has(o.id))].map((o) => ({ ...o, assegnata: suoi.has(o.id) }));
    },
  });
  const senzaContrattoMutation = useMutation({
    mutationFn: async (orderId: string) => {
      const { data, error } = await supabase.rpc('subappalto_lavori_senza_contratto' as never, { p_subappaltatore: id, p_order: orderId } as never);
      if (error) throw new Error(error.message);
      const contrattoId = data as unknown as string;
      // Un contratto scritto con la base lavori si fattura dai lavori misurati, come da «Nuovo SAL».
      const { data: base, error: errBase } = await supabase.from('subappalto_quadri_lavori' as never).select('id')
        .eq('company_id', companyId).eq('contratto_id', contrattoId).limit(1);
      if (errBase) throw new Error(t("Non è stato possibile verificare la base lavori. Riprova prima di registrare il SAL."));
      const { data: aggiornati } = await ricaricaContratti();
      return { contrattoId, conLavori: (base as unknown[] | null)?.length
        ? ((aggiornati ?? []) as ContrattoCompleto[]).find((c) => c.id === contrattoId) ?? null : null };
    },
    onSuccess: ({ contrattoId, conLavori }) => {
      setSalDestinazione(contrattoId);
      setContrattoSelId(contrattoId);
      setSenzaContratto(null);
      if (conLavori) { setSalLavori(conLavori); return; }
      setSalRichiestaId(crypto.randomUUID());
      const scelto = contratti.find((c) => c.id === contrattoId);
      setSalForm((f) => ({ ...f, stato:"ricevuto",data_emissione:format(new Date(),"yyyy-MM-dd"), numero_sal: '', importo_lordo: '', note: '',
        ritenuta_pct: scelto?.ritenuta_garanzia_pct != null ? String(scelto.ritenuta_garanzia_pct) : '0' }));
      setApriPdfSal(false);setPassoSal(0);setSalDialog(true);
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const saveSalMutation = useMutation({
    mutationFn: async () => {
      if (!contratto?.id||contratto.id!==salDestinazione) throw new Error(t("Contratto non trovato"));
      if (erroreSalForm || salErrore || salCaricamento || passoSal !== 2) throw new Error(erroreSalForm || t("Ricontrolla i dati del SAL."));
      const importoLordo = parseDecimalITStrict(salForm.importo_lordo);
      if (!(importoLordo > 0)) throw new Error(t("Scrivi l'importo del SAL"));
      // Lo 0% è una ritenuta valida: prima `|| 5` la trasformava in 5%.
      const ritenutaPct = salForm.ritenuta_pct.trim() ? parseDecimalITStrict(salForm.ritenuta_pct) : Number(contratto.ritenuta_garanzia_pct ?? 0);
      const numero = salForm.numero_sal.trim() ? Number(salForm.numero_sal) : null;
      if (numero !== null && (!Number.isInteger(numero) || numero < 1)) throw new Error(t("Indica un numero SAL intero e positivo"));
      if (!Number.isFinite(ritenutaPct) || ritenutaPct < 0 || ritenutaPct > 100) throw new Error(t("Ritenuta non valida"));
      const comuni = { p_company: companyId, p_contratto: contratto.id, p_id: salRichiestaId, p_data: salForm.data_emissione,
        p_lordo: importoLordo, p_ritenuta: ritenutaPct, p_stato: salForm.stato, p_note: salForm.note.trim() || null };
      let { data, error } = await supabase.rpc('sal_sub_prepara' as never, { ...comuni, p_origine: salForm.origine, p_numero: numero } as never);
      let senzaOrigine = false;
      if (error?.code === 'PGRST202') {
        // Il database non ha ancora la funzione nuova: si registra come prima, e si dice che l'origine non c'è.
        senzaOrigine = true;
        const gia = salList.find((s) => s.id === salRichiestaId)?.numero_sal;
        ({ data, error } = await supabase.rpc('sal_sub_registra_con_garanzia' as never, {
          ...comuni, p_numero: numero ?? gia ?? prossimoSal } as never));
      }
      if (error) throw new Error(error.message);
      const esito = data as unknown;
      if (!esito || typeof esito !== 'object' || !('id' in esito) || esito.id !== salRichiestaId) throw new Error(t("Registrazione SAL non confermata: rileggi i dati prima di riprovare"));
      return { senzaOrigine };
    },
    onSuccess: ({ senzaOrigine }) => {
      togliBozzaSal(chiaveBozza);setGiroBozza(n=>n+1);
      toast.success(t("SAL e relativa garanzia registrati"));
      if (senzaOrigine) toast.warning(t("Il SAL è salvato, ma il sistema non ha potuto annotare chi l’ha preparato."));
      if(apriPdfSal && contratto?.id===salDestinazione) {
        void supabase.from("sal_subappaltatori").select("*").eq("company_id",companyId).eq("contratto_id",contratto!.id)
          .eq("id",salRichiestaId).single().then(({data,error})=>{
            if(error||!data) toast.warning(t("SAL salvato. Apri il verbale dall’elenco SAL."));
            else setSalVerbale(data as SALSubappaltatore);
          });
      }
      const durc = avvisoDurc();
      if (durc) toast.warning(durc);
      setSalRichiestaId(crypto.randomUUID());
      if (contratto?.order_id) void queryClient.invalidateQueries({ queryKey: ['order-subcontract-statistics', contratto.order_id, companyId] });
      queryClient.invalidateQueries({ queryKey: ['sal-sub', contratto?.id] });
      queryClient.invalidateQueries({ queryKey: chiaviContratti.salTutti(id) });
      queryClient.invalidateQueries({ queryKey: ['ritenute-sub', contratto?.id] });
      queryClient.invalidateQueries({ queryKey: ['ritenute-sub-tutte', id] });
      setSalDialog(false);
      setSalForm({ numero_sal: '', data_emissione: format(new Date(), 'yyyy-MM-dd'), importo_lordo: '', ritenuta_pct: contratto?.ritenuta_garanzia_pct?.toString() ?? '5', note: '', stato: 'ricevuto', origine: 'preparato_impresa' });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Lo svincolo usa anteprima/versione/riferimento del flusso fiscale condiviso.
  const [ritenutaDaSvincolare, setRitenutaDaSvincolare] = useState<string | null>(null);


  // ── Approva / Contesta SAL ───────────────────────────────────────────────
  const [contestaNote, setContestaNote] = useState("");
  const [salDaContestare, setSalDaContestare] = useState<SALSubappaltatore | null>(null);

  const approvaSALMutation = useMutation({
    mutationFn: async (sal: SALSubappaltatore) => {
      if (sal.revisione === undefined) throw new Error(t("Versione del SAL non disponibile. Ricarica la scheda."));
      const { data, error } = await supabase
        .from("sal_subappaltatori")
        .update({ stato: "verificato" })
        .eq("id", sal.id)
        .eq("company_id", sal.company_id)
        .eq("revisione", sal.revisione)
        .eq("stato", "ricevuto")
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("SAL non approvato: non hai il permesso, o è già cambiato. Ricarica la pagina."));
    },
    onSuccess: () => {
      toast.success(t("SAL approvato"));
      if (contratto?.order_id) void queryClient.invalidateQueries({ queryKey: ['order-subcontract-statistics', contratto.order_id, companyId] });
      queryClient.invalidateQueries({ queryKey: ['sal-sub', contratto?.id] });
      queryClient.invalidateQueries({ queryKey: chiaviContratti.salTutti(id) });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || t("Errore durante l’approvazione"));
      void ricaricaSal();
    },
  });

  const contestaSALMutation = useMutation({
    mutationFn: async ({ sal, note }: { sal: SALSubappaltatore; note: string }) => {
      if (sal.revisione === undefined) throw new Error(t("Versione del SAL non disponibile. Ricarica la scheda."));
      const { data, error } = await supabase
        .from("sal_subappaltatori")
        .update({ stato: "contestato", note_contestazione: note } as never)
        .eq("id", sal.id)
        .eq("company_id", sal.company_id)
        .eq("revisione", sal.revisione)
        .eq("stato", sal.stato)
        .in("stato", ["ricevuto", "verificato"])
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("SAL non contestato: non hai il permesso, o è già cambiato. Ricarica la pagina."));
    },
    onSuccess: () => {
      toast.success(t("SAL contestato"), { description: t("Se era fatto dalle misure, le misure tornano libere: puoi rifare il SAL da «Lavori e quantità».") });
      if (contratto?.order_id) void queryClient.invalidateQueries({ queryKey: ['order-subcontract-statistics', contratto.order_id, companyId] });
      setSalDaContestare(null);
      setContestaNote("");
      queryClient.invalidateQueries({ queryKey: ['sal-sub', contratto?.id] });
      // La contestazione annulla la ritenuta del SAL (trigger): anche il registro delle ritenute si rilegge.
      queryClient.invalidateQueries({ queryKey: ['ritenute-sub', contratto?.id] });
      queryClient.invalidateQueries({ queryKey: ['ritenute-sub-tutte', id] });
      queryClient.invalidateQueries({ queryKey: chiaviContratti.salTutti(id) });
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
    },
    onError: (err: Error) => {
      toast.error(err.message || t("Errore durante la contestazione"));
      void ricaricaSal();
    },
  });

  // ── Registra pagamento SAL ───────────────────────────────────────────────
  const [paymentSAL, setPaymentSAL] = useState<SALSubappaltatore | null>(null);
  // ─────────────────────────────────────────────────────────────────────────

  if (loadingSub) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (!sub) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{erroreSub ? t("Scheda non disponibile nell’azienda corrente. Verifica gli accessi o riprova.") : t("Subappaltatore non trovato")}</p>
        {erroreSub && <Button variant="outline" onClick={()=>void ricaricaSub()}>{t("Riprova")}</Button>}
        <Button variant="link" onClick={() => navigate('/azienda/manodopera?tab=subappaltatori')}>{schedaCommessa ? t("Torna alla commessa") : t("Torna alla lista")}</Button>
      </div>
    );
  }

  // I SAL contestati non contano: né nell'eseguito né nelle ritenute.

  const salGaranziaDaRiconciliare = salList.filter(s => Math.abs(
    Math.round((s.stato === 'contestato' ? 0 : Number(s.ritenuta_importo)) * 100) -
    ritenute.filter(r => r.sal_id === s.id && r.stato !== 'annullata').reduce((n,r) => n + Math.round(Number(r.importo) * 100), 0)
  ) > 1);
  const appCantiere = campoAccess ?? inferredCampoAccess ?? null;
  const hasAppCantiere = Boolean(sub.campo_subappaltatore_id || appCantiere?.id);

  const selezionato=contratti.find(c=>c.id===contratto?.id);
  const conti=selezionato && !salCaricamento && !salErrore ? riepilogoContratto(selezionato,salList,[],[]) : null;
  const contrattoInBozza=contrattoDaFirmare(selezionato);
  const avvisoSal=selezionato && conti && (["completato","risolto","sospeso"].includes(selezionato.stato)||(conti.valore>0&&conti.eseguito>=conti.valore));
  const supera=salForm.stato!=="contestato" && conti && conti.valore>0 && (parseDecimalITStrict(salForm.importo_lordo)||0)>conti.residuo;
  const lordoInserito=parseDecimalITStrict(salForm.importo_lordo);
  const percentualeInserita=parseDecimalITStrict(salForm.ritenuta_pct);
  const prossimoSal=Math.max(0,...salList.map(s=>Number(s.numero_sal)))+1;
  const erroreSalForm=salForm.numero_sal.trim()&&(!Number.isInteger(Number(salForm.numero_sal))||Number(salForm.numero_sal)<1)?t("Indica un numero SAL intero e positivo"):
    salForm.numero_sal.trim()&&salList.some(x=>Number(x.numero_sal)===Number(salForm.numero_sal)&&x.id!==salRichiestaId)?t("Questo numero SAL è già presente sul contratto."):
    !salForm.data_emissione||!dataPlausibile(salForm.data_emissione)?t("Controlla la data di emissione."):
    passoSal>0&&salForm.stato==="verificato"&&contrattoInBozza?t("Il contratto con la ditta è ancora in bozza: fallo firmare, poi approva il SAL."):
    passoSal>0&&salForm.stato==="contestato"&&!salForm.note.trim()?t("Indica il motivo della contestazione nelle note."):
    lordoInserito>0&&Math.abs(lordoInserito*100-Math.round(lordoInserito*100))>1e-6?t("Usa al massimo due decimali per il lordo."):
    !(percentualeInserita>=0&&percentualeInserita<=100)?t("Indica una ritenuta da 0 a 100."):
    salForm.importo_lordo&&!(lordoInserito>0)?t("Inserisci un importo positivo, ad esempio 1.250,00."):null;
  // Chiudere non perde niente: quello che è scritto resta in bozza, e si butta solo con «Scarta bozza».
  const chiudiSal=()=>{
    if(saveSalMutation.isPending)return;
    if(salForm.importo_lordo||salForm.note){
      if(salvaBozzaSal(chiaveBozza,salForm,salRichiestaId))toast.success(t("Bozza salvata su questo dispositivo"));
      else toast.warning(t("Il browser non conserva la bozza: i dati restano finché non chiudi la pagina."));
    }
    setGiroBozza(n=>n+1);setSalDialog(false);
  };
  const scartaSal=async()=>{
    if(saveSalMutation.isPending)return;
    if(!await confirm({title:t("Scartare la bozza?"),description:t("L’importo e le note di questo SAL andranno persi."),confirmLabel:t("Scarta bozza")}))return;
    togliBozzaSal(chiaveBozza);setGiroBozza(n=>n+1);setSalDialog(false);
  };
  const scriveSal=!!(permessi.canEditOrders&&permessi.canViewSubappaltatoriAmministrazione&&permessi.canViewCosts&&!permessi.solaLettura);
  const apriSal=async(origine:DatiSal["origine"])=>{
    if(!contratto||salControlloBase)return;
    if(avvisoSal&&!await confirm({title:t("Verifica il contratto prima di procedere"),description:[selezionato?.numero_contratto,selezionato?.stato,t("Residuo lavori"),euroSub(conti?.residuo??0),t("Controlla extra, rettifiche e commessa prima di creare un altro SAL.")].join(" · "),confirmLabel:t("Continua con il SAL")}))return;
    setSalControlloBase(true);
    try {
      const {data,error}=await supabase.from('subappalto_quadri_lavori' as never).select('id').eq('company_id',companyId).eq('contratto_id',contratto.id).limit(1);
      if(error)throw error;
      if(contrattoAttivo.current!==contratto.id){toast.warning(t("Verifica il contratto. Riapri il SAL dopo aver aggiornato la pagina."));return;}
      if(data?.length){
        const completo=contratti.find(c=>c.id===contratto.id);
        if(!completo)throw Error(t("Contratto non disponibile"));
        setSalLavori(completo);return;
      }
    } catch {
      toast.error(t("Non è stato possibile verificare la base lavori. Riprova prima di registrare il SAL."));return;
    } finally {setSalControlloBase(false);}
    const bozza=leggiBozzaSal(chiaveBozza);
    setSalRichiestaId(bozza?.richiesta??crypto.randomUUID());
    setSalForm(bozza?.dati??{data_emissione:format(new Date(),"yyyy-MM-dd"),stato:"ricevuto",note:"",importo_lordo:"",numero_sal:"",origine,
      ritenuta_pct:contratto.ritenuta_garanzia_pct!=null?String(contratto.ritenuta_garanzia_pct):"5"});
    setSalDestinazione(contratto.id);setApriPdfSal(false);setPassoSal(0);setSalDialog(true);
  };
  const chiudiDocumento=async()=>{
    if(uploadDocumentMutation.isPending)return;
    if((docFile||docForm.note||docForm.data_scadenza||docForm.data_rilascio)&&!await confirm({title:t("Chiudere senza caricare?"),description:t("Il file e i dati inseriti saranno rimossi dal modulo."),confirmLabel:t("Scarta modifiche")}))return;

    setDocFile(null);
    setDocForm({tipo:"durc",data_rilascio:"",data_scadenza:"",note:""});
    setDocDialog(false);
  };
  const erroreDocumenti=erroreDoc||erroreApp;
  const caricoDocumenti=attesaDoc||attesaApp;
  // DURC "effettivo": il campo durc_scadenza della scheda OPPURE, se vuoto, la
  // scadenza del DURC caricato più recente (tra documenti idoneità e fascicolo).
  // Così il badge non dice "mancante" quando un DURC con scadenza c'è davvero.
  const durcDocScadenze = [
    ...documenti.filter((d) => d.tipo === 'durc' && d.data_scadenza).map((d) => d.data_scadenza as string),
    ...documentiCompliance.filter((d) => d.tipo === 'durc' && d.scadenza).map((d) => d.scadenza as string),
  ].sort();
  // Come il blocco di SAL e pagamenti: vale la scadenza più lontana tra scheda e documenti.
  const effectiveDurc = [...(sub.durc_scadenza ? [sub.durc_scadenza] : []), ...durcDocScadenze].sort().pop() ?? null;
  // Esiste un documento DURC caricato (anche senza scadenza)? Distingue
  // "DURC presente · scadenza mancante" da "DURC assente".
  const hasDurcDoc =
    documenti.some((d) => d.tipo === 'durc') ||
    documentiCompliance.some((d) => d.tipo === 'durc');

  const scadenzeDiverse=new Set([sub.durc_scadenza,...durcDocScadenze].filter(Boolean)).size>1;
  const notaDurc=erroreDocumenti?t("DURC non disponibile"):caricoDocumenti?t("Verifica DURC…"):scadenzeDiverse?t("Scadenze DURC discordanti"):!hasDurcDoc&&effectiveDurc?t("Scadenza DURC senza file"):!effectiveDurc?(hasDurcDoc?t("DURC senza scadenza"):t("DURC assente")):differenceInCalendarDays(parseISO(effectiveDurc),new Date())<=30?t("Controlla la scadenza DURC")+" · "+format(parseISO(effectiveDurc),"dd/MM/yyyy"):null;
  const nomeFileDoc=docFile?.name.replaceAll("_"," ")??"";
  const suggerimentoTipo=classifyTipoDocumento(nomeFileDoc);
  const suggerimentoData=guessScadenzaFromName(docFile?.name??"");
  const telefono=String(sub.telefono??"").replace(/[^0-9+]/g,"").replace(/^00/,"+");
  const wa=/^\+[1-9]\d{7,14}$/.test(telefono)?telefono.slice(1):/^3\d{8,9}$/.test(telefono)?"39"+telefono:null;
  const economico=permessi.canViewSubappaltatoriAmministrazione && permessi.canViewCosts;
  const contrattoDaScegliere=!contratto&&contratti.length>1&&!contrattoSelId&&["sal","ritenute"].includes(vistaContabilita);
  return (
    <div className={`${schedaCommessa ? 'space-y-3' : 'space-y-4'} max-sm:space-y-3`}>
      {/* Da telefono la testata è quella di tutte le pagine; dentro la commessa resta il titolo piccolo. */}
      {schermoTelefono && !schedaCommessa ? <TestataScheda titolo={sub.ragione_sociale} icona={HardHat}
        indietro={{ etichetta: t("Torna indietro"), onClick: () => navigate('/azienda/manodopera?tab=subappaltatori') }}
        nuovo={{ etichetta: t("Modifica dati"), icona: Pencil, onClick: openAnagraficaDialog }}
        altre={[
          ...(sub.telefono ? [{ etichetta: t("Chiama"), icona: Phone, href: `tel:${sub.telefono}` }] : []),
          { etichetta: t("Documenti e sicurezza"), icona: FileText, onSelect: () => setTabAttiva("documenti") },
        ]}
        azioni={<NuovaAttivitaCollegata kind="subappaltatori_sicurezza" id={id} />} /> : <div className={`rounded-2xl border border-primary/15 bg-primary/[0.08] px-4 shadow-sm sm:px-6 py-3 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between max-sm:gap-2">
          <div className="flex min-w-0 items-start gap-3">
        {!schedaCommessa && <Button aria-label={t("Indietro")} variant="ghost" size="icon" className="max-sm:hidden" onClick={() => navigate('/azienda/manodopera?tab=subappaltatori')}>
          <ArrowLeft className="h-5 w-5" />
        </Button>}
        <div className="flex-1 min-w-0">
              <h1 className={`${schedaCommessa ? 'text-lg' : 'text-xl'} font-bold break-words max-sm:text-lg max-sm:leading-tight`}>{sub.ragione_sociale}</h1>
              <p className="text-sm text-muted-foreground max-sm:text-xs">{sub.tipo_lavori ?? t("Subappaltatore")}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="text-sm font-medium underline-offset-4 hover:underline" onClick={()=>setTabAttiva("documenti")}>{notaDurc?<Badge className="bg-orange-100 text-orange-950 hover:bg-orange-200">{notaDurc}</Badge>:<DurcBadge scadenza={effectiveDurc} hasDoc={hasDurcDoc} />}</button>
            {/* «Collega app cantiere» qui non c'è più: era lo stesso bottone del
                riquadro «Account app cantiere» in Anagrafica, dove si spiega cosa fa. */}
            {sub.telefono && (
              <Button asChild variant="outline" size="sm" className="tap-compact h-7 px-2.5 text-xs sm:hidden">
                <a href={`tel:${sub.telefono}`}><Phone className="mr-1 h-3.5 w-3.5" />{t("Chiama")}</a>
              </Button>
            )}
            <NuovaAttivitaCollegata kind="subappaltatori_sicurezza" id={id} className="tap-compact max-sm:h-7" />
            <Button variant="outline" size="sm" className="tap-compact max-sm:h-7 max-sm:px-2.5 max-sm:text-xs" onClick={openAnagraficaDialog}>
              {t("Modifica dati")}
            </Button>
          </div>
        </div>
      </div>}

      <Tabs value={tabAttiva === 'contratto' ? 'lavori' : tabAttiva} onValueChange={setTabAttiva} activationMode="manual" className={schermoTelefono && !schedaCommessa ? "eic-workspace" : undefined}>
        <PercorsiSubappaltatore mostraListino={!!permessi.canViewCosts} barra={schermoTelefono && !schedaCommessa ? { aperta: tabAttiva === 'contratto' ? 'lavori' : tabAttiva, onCambia: setTabAttiva } : undefined} />
        {schermoTelefono && !schedaCommessa && <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{sub.tipo_lavori ?? t("Subappaltatore")}
          <button type="button" className="inline-flex min-h-10 items-center" onClick={()=>setTabAttiva("documenti")}>{notaDurc?<Badge className="bg-orange-100 text-orange-950 hover:bg-orange-200">{notaDurc}</Badge>:<DurcBadge scadenza={effectiveDurc} hasDoc={hasDurcDoc} />}</button></p>}
        {prezziPendenti && tabAttiva!=="listino" && <Button variant="outline" onClick={()=>setTabAttiva("listino")}>{t("Prezzi non salvati · Torna al listino")}</Button>}

        {/* ─── Tab 1: Anagrafica ─────────────────────────────────────────────── */}
        <TabsContent value="anagrafica" className="space-y-4 mt-4 max-sm:mt-3 max-sm:space-y-3">
          {!azioniSub.scheda ? <p className="text-sm text-muted-foreground">{t("Non hai il permesso di consultare la scheda di questo subappaltatore.")}</p> : (<>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("Azioni rapide della ditta")}>
            {economico && azioniSub.sal && <Button size="sm" onClick={()=>cambia("contabilita",contratto?.id??null,"sal")}><Euro className="mr-1 size-4"/>{t("Gestisci SAL")}</Button>}
            {!permessi.solaLettura && <Button size="sm" variant="outline" onClick={()=>setDocDialog(true)}><Upload className="mr-1 size-4"/>{t("Carica documento")}</Button>}
            {permessi.canViewSicurezzaCantiere && <Button size="sm" variant="outline" onClick={()=>setTabAttiva("operai")}><HardHat className="mr-1 size-4"/>{t("Pianifica squadra")}</Button>}
            {economico && azioniSub.sal && <Button size="sm" variant="outline" onClick={()=>cambia("contabilita",contratto?.id??null,"fatture")}><FileText className="mr-1 size-4"/>{t("Controlla fatture")}</Button>}
          </div>
          {/* Sul computer: contratti e cose da sistemare a sinistra, chi è la ditta a destra. */}
          <div className={economico ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px] [&>*]:min-w-0" : "space-y-4"}>
          <div className="space-y-4 empty:hidden">
          {economico&&azioniSub.contratto&&azioniSub.sal&&<QuadroDitta key={id} subId={id!} durc={notaDurc} documenti={()=>setTabAttiva("documenti")} apri={(cid,dest)=>{setSezione(dest);setContrattoDaAprire(cid);cambia("contratto",cid)}}/>}
          {permessi.canViewSicurezzaCantiere && id && <ScadenzeFascicoloDitta companyId={companyId} subId={id}
            apri={doc=>{setDocumentoMirato(doc);cambia("documenti")}}/>}
          </div>
          <div className={`grid items-start gap-4 [&>*]:min-w-0 ${economico ? "" : "xl:grid-cols-2"}`}>
          <Card>
            <CardHeader className="pb-3 max-sm:p-3">
              <CardTitle className="text-base flex items-center gap-2">
                <HardHat className="size-4" aria-hidden="true" /> {t("Contatti e dati della ditta")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 max-sm:space-y-2 max-sm:p-3">
              <div className="rounded-lg border bg-muted/40 p-3 max-sm:px-2.5 max-sm:py-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between max-sm:flex-row max-sm:items-center max-sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium max-sm:text-[13px]">{hasAppCantiere ? t("Account app cantiere") : <><span className="sm:hidden">{t("App cantiere non collegata")}</span><span className="max-sm:hidden">{t("Account app cantiere")}</span></>}</p>
                    <p className={`text-xs text-muted-foreground ${hasAppCantiere ? 'max-sm:truncate max-sm:text-[11px]' : 'max-sm:hidden'}`}>
                      {hasAppCantiere
                        ? appCantiere?.user_id
                          ? t("Account attivo: {email}", { email: appCantiere.user_email ?? t("email non indicata") })
                          : appCantiere?.user_email
                            ? t("Email pronta per invito: {user_email}", { user_email: String(appCantiere.user_email ?? "") })
                            : t("Scheda collegata, account non ancora invitato")
                        : t("Collega questa anagrafica agli account app cantiere per evitare doppioni.")}
                    </p>
                  </div>
                  {hasAppCantiere && permessi.isAdmin && <Button size="sm" variant="outline" className="shrink-0" onClick={()=>navigate("/azienda/impostazioni/persone?tab=subappaltatori&ditta="+encodeURIComponent(sub.campo_subappaltatore_id||appCantiere?.id))}>{t("Gestisci accesso")}</Button>}
                  {!hasAppCantiere && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="tap-compact max-sm:h-7 max-sm:shrink-0 max-sm:px-2.5 max-sm:text-xs"
                      onClick={() => collegaCampoMutation.mutate()}
                      disabled={collegaCampoMutation.isPending}
                    >
                      <Link2 className="mr-1.5 h-4 w-4 max-sm:h-3.5 max-sm:w-3.5" />
                      <span className="max-sm:hidden">{t("Collega app cantiere")}</span>
                      <span className="sm:hidden">{t("Collega")}</span>
                    </Button>
                  )}
                </div>
              </div>
              <dl className={`grid gap-x-4 gap-y-2 sm:grid-cols-2 ${economico ? "xl:grid-cols-1" : ""}`}>
                {[
                  { label: t("Partita IVA"), value: sub.piva },
                  { label: t("Codice fiscale"), value: sub.codice_fiscale },
                  { label: t("Responsabile"), value: sub.responsabile },
                  { label: t("Telefono"), value: sub.telefono, href: sub.telefono && `tel:${sub.telefono}` },
                  { label: 'Email', value: sub.email, href: sub.email && `mailto:${sub.email}` },
                  { label: 'PEC', value: sub.pec, href: sub.pec && `mailto:${sub.pec}` },
                  { label: t("Indirizzo"), value: sub.indirizzo },
                  { label: t("Note"), value: sub.note },
                ].map(({ label, value, href }) => value ? <div key={label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="break-words text-sm font-medium">{href
                    ? <a className="underline-offset-2 hover:underline" href={href}>{value}</a> : value}</dd>
                </div> : null)}
              </dl>
              {wa && <Button asChild size="sm" variant="outline"><a href={"https://wa.me/"+wa} target="_blank" rel="noopener noreferrer">{t("Apri WhatsApp")} <ExternalLink className="ml-1 size-4"/></a></Button>}
              <SubcontractorSupplierLink subcontractorId={id!} />
              <EntityCustomFieldsSection entityType="subappaltatore" entityId={id!} soloSeConfigurati className="border-t pt-3" />
              {!effectiveDurc && <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <label className="text-sm text-muted-foreground" htmlFor="scadenza-durc-ditta">{t("Scadenza DURC")}</label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="scadenza-durc-ditta"
                      type="date"
                      max={DATA_MASSIMA}
                      value={durcDateInput}
                      onChange={(e) => setDurcDateInput(e.target.value)}
                      className="h-8 w-auto text-xs"
                      aria-label={t("Data scadenza DURC")}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={!durcDateInput || setDurcMutation.isPending}
                      onClick={() => setDurcMutation.mutate(durcDateInput)}
                    >
                      {setDurcMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("Salva scadenza")}
                    </Button>
                  </div>
              </div>}
            </CardContent>
          </Card>

          <IncarichiCantiere key={`${companyId}:${id}`} companyId={companyId} subId={id!} />
          </div>
          </div>
        </>)}
        </TabsContent>
        <TabsContent value="operai" className="mt-4">
          <OperaiSubappaltatore key={`${companyId}:${id}`} companyId={companyId} subId={id!} />
        </TabsContent>
        <TabsContent value="documenti" className="mt-4 space-y-4">
          {/* Ordini di servizio e contestazioni alla ditta che usa l'app (piano campo completo 3.4). */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
            <div className="mr-auto text-sm"><strong>{notaDurc??t("Scadenza DURC")}</strong>
            {!erroreDocumenti&&!caricoDocumenti&&<p className="text-muted-foreground">{t("Scheda")} · {sub.durc_scadenza?format(parseISO(sub.durc_scadenza),"dd/MM/yyyy"):"—"} · {t("Documenti")} · {durcDocScadenze.map(s=>format(parseISO(s),"dd/MM/yyyy")).join(", ")||"—"}</p>}</div>
            {erroreDocumenti&&<Button variant="outline" onClick={()=>{void rileggiDoc();if(sub.campo_subappaltatore_id)void rileggiApp()}}>{t("Riprova")}</Button>}
            {!permessi.solaLettura&&<><Button variant="outline" onClick={()=>setBulkDocDialog(true)}>{t("Importa ZIP")}</Button>
            <Button onClick={()=>setDocDialog(true)}>{t("Carica documento")}</Button></>}
          </div>
          {companyId&&id&&sub?.campo_subappaltatore_id&&permessi.canViewSicurezzaCantiere&&<RichiesteUfficio key={id} id={id} companyId={companyId} email={campoAccess?.user_email??null} destinatario={campoAccess?.is_active?campoAccess.user_id:null} scrive={!permessi.solaLettura} apri={openComplianceDoc}/>}
          <FascicoloDocumenti key={`${companyId}:${id}`} companyId={companyId} subId={id!} documentoSelezionato={documentoMirato} onDeseleziona={()=>setDocumentoMirato(null)} />
          {sub?.campo_subappaltatore_id && companyId && <OrdiniServizioUfficio key={id} companyId={companyId} dittaId={sub.campo_subappaltatore_id} solaLettura={permessi.solaLettura}
            cantieri={Array.from(new Map(contratti.filter(c=>c.order_id).map(c=>[c.order_id,{id:c.order_id,nome:[c.commessa?.order_code,c.commessa?.description].filter(Boolean).join(" · ")||c.numero_contratto||c.descrizione_lavori}])).values())} />}
          {!erroreDocumenti&&!caricoDocumenti&&<details className="rounded-xl border bg-muted/20 p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              {t("Archivio documenti")} <span className="ml-1 text-xs font-normal text-muted-foreground">{documenti.length + documentiCompliance.length}</span>
            </summary>
            <div className="mt-3 space-y-3">
          {/* Documenti */}
          {/* Mobile: niente import ZIP né spiegazione; «Carica» per fotografare
              o scegliere il documento. */}
          <Card>
            <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
              <CardTitle className="text-base flex items-center justify-between gap-2 max-sm:text-sm">
                <span className="flex items-center gap-2">
                  <FileText className="h-4 w-4 max-sm:hidden" /> <span className="max-sm:hidden">{t("Documenti idoneità")}</span><span className="sm:hidden">{t("Documenti")}</span>
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" className="max-sm:hidden" onClick={() => setBulkDocDialog(true)}>
                    <FileArchive className="h-4 w-4 mr-1.5" />
                    {t("Importa ZIP")}
                  </Button>
                  <Button size="sm" className="tap-compact max-sm:h-7 max-sm:px-2.5 max-sm:text-xs" onClick={() => setDocDialog(true)}>
                    <Upload className="h-4 w-4 mr-1.5 max-sm:h-3.5 max-sm:w-3.5" />
                    <span className="max-sm:hidden">{t("Carica documento")}</span>
                    <span className="sm:hidden">{t("Carica")}</span>
                  </Button>
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="max-sm:p-3 max-sm:pt-0">
              <p className="text-xs text-muted-foreground mb-3 max-sm:hidden">
                {t("Carica qui DURC, visura camerale, POS, polizze e altri documenti di idoneità. Per il DURC indica la data di scadenza: aggiorna in automatico il badge in alto.")}
              </p>
              {documenti.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("Nessun documento caricato.")}</p>
              ) : (
                <div className="space-y-2">
                  {documenti.map((doc) => {
                    const daysLeft = doc.data_scadenza
                      ? differenceInCalendarDays(parseISO(doc.data_scadenza), new Date())
                      : null;
                    return (
                      <div key={doc.id} className="flex items-center justify-between border rounded-lg p-3 max-sm:px-2.5 max-sm:py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium max-sm:truncate max-sm:text-[13px]">
                            {t(TIPO_DOC_LABELS[doc.tipo])}
                            {doc.nome_file && <span className="text-muted-foreground ml-1">— {doc.nome_file}</span>}
                          </p>
                          {doc.data_scadenza && (
                            <p className={`text-xs mt-0.5 ${daysLeft === null ? 'text-muted-foreground' : daysLeft < 0 ? 'text-red-600' : daysLeft <= 30 ? 'text-amber-600' : 'text-muted-foreground'}`}>
                              {t("Scade: {data}", { data: format(parseISO(doc.data_scadenza), 'dd/MM/yyyy') })}
                              {daysLeft !== null && (daysLeft < 0 ? ` ${t("(scaduto)")}` : daysLeft <= 30 ? ` (${t("{daysLeft}gg", { daysLeft: String(daysLeft ?? "") })})` : '')}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                        <ImportaArchivioFascicolo fonte={doc} companyId={companyId} subId={id!} />
                        <Button aria-label={t("Apri")} variant="ghost" size="sm" onClick={() => openDocument(doc)}>
                            <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            aria-label={t("Elimina documento {valore}", { valore: String(TIPO_DOC_LABELS[doc.tipo] ?? "") })}
                            onClick={async () => {
                              if (
                                await confirm({
                                  title: t("Eliminare il documento?"),
                                  description: t("Il documento \"{documento}\" verrà rimosso definitivamente dal subappaltatore.", { documento: `${t(TIPO_DOC_LABELS[doc.tipo])}${doc.nome_file ? ` — ${doc.nome_file}` : ''}` }),
                                  confirmLabel: t("Elimina"),
                                  variant: 'destructive',
                                })
                              ) {
                                deleteDocumentMutation.mutate(doc);
                              }
                            }}
                            disabled={deleteDocumentMutation.isPending}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Documenti fascicolo (sola lettura) — da subappaltatori_documenti,
              legati all'anagrafica. Visure/DURC/accordi caricati in massa o dal
              modulo Sicurezza, resi accessibili anche da qui. */}
          {sub.campo_subappaltatore_id && documentiCompliance.length > 0 && (
            <Card>
              <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
                <CardTitle className="text-base flex items-center gap-2 max-sm:text-sm">
                  <FileText className="h-4 w-4 max-sm:hidden" /> {t("Documenti caricati")}
                  <Badge variant="secondary" className="ml-1">{documentiCompliance.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="max-sm:p-3 max-sm:pt-0">
                <p className="text-xs text-muted-foreground mb-3 max-sm:hidden">
                  {t("Documenti importati dall'anagrafica o dall'import massivo (modulo Sicurezza), in sola lettura.")}
                </p>
                <div className="space-y-2">
                  {documentiCompliance.map((doc) => {
                    const daysLeft = doc.scadenza
                      ? differenceInCalendarDays(parseISO(doc.scadenza), new Date())
                      : null;
                    return (
                      <div key={doc.id} className="flex items-center justify-between border rounded-lg p-3 max-sm:px-2.5 max-sm:py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium max-sm:text-[13px]">
                            {t(COMPLIANCE_TIPO_LABELS[doc.tipo] ?? doc.tipo)}
                          </p>
                          {doc.scadenza && (
                            <p className={`text-xs mt-0.5 ${daysLeft === null ? 'text-muted-foreground' : daysLeft < 0 ? 'text-red-600' : daysLeft <= 30 ? 'text-amber-600' : 'text-muted-foreground'}`}>
                              {t("Scade: {data}", { data: format(parseISO(doc.scadenza), 'dd/MM/yyyy') })}
                              {daysLeft !== null && (daysLeft < 0 ? ` ${t("(scaduto)")}` : daysLeft <= 30 ? ` (${t("{daysLeft}gg", { daysLeft: String(daysLeft ?? "") })})` : '')}
                            </p>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void openComplianceDoc(doc.storage_path)}
                          aria-label={t("Apri documento")}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
            </div>
          </details>}
        </TabsContent>

        {/* ─── Lavori e contratti ──────────────────────────────────────────── */}
        <TabsContent value="lavori" className="space-y-4 mt-4 max-sm:mt-3 max-sm:space-y-3">
              {!azioniSub.contratto ? <p className="text-sm text-muted-foreground">{t("Non hai il permesso di consultare i contratti di questo subappaltatore.")}</p> : (<>
              <ContrattiSubappalto sezioneIniziale={sezione} onApriCommessa={(oid)=>{if(schedaCommessa) navigate("/azienda/ordini/"+oid);else setCommessaPopup(oid)}} companyId={companyId} sub={sub} selezionatoId={contratto?.id ?? null} richiestaApertura={contrattoDaAprire} onAperturaGestita={() => {setContrattoDaAprire(null);setSezione("panoramica");if(tabAttiva==="contratto")cambia("lavori")}} invioRichiesto={invioDaAprire}
                onInvioGestito={() => { setInvioDaAprire(null); setParametri((p) => { const n = new URLSearchParams(p); n.delete('invia'); return n; }, { replace: true }); }}
                onSeleziona={(cid) => setContrattoSelId(cid)}
                onApriAnagrafica={openAnagraficaDialog}
                onApriContabilita={(cid) => { setContrattoDaAprire(null); cambia("contabilita",cid,"sal"); }} />
              </>)}
        </TabsContent>

        {/* ─── Listino della ditta (10/11/2026): i suoi prezzi sulle voci dell'azienda ─── */}
        {permessi.canViewCosts && (
          <TabsContent forceMount value="listino" className="mt-4 max-sm:mt-3 data-[state=inactive]:hidden">
            {sub.campo_subappaltatore_id
              ? (listinoAperto||tabAttiva==="listino") && <ListinoDitta key={id} onPendenti={setPrezziPendenti} companyId={companyId} anagraficaId={sub.campo_subappaltatore_id} nomeDitta={sub.ragione_sociale} />
              : <p className="text-sm text-muted-foreground">{t("Questa scheda non è ancora collegata alla ditta: il listino vale per la ditta in tutte le commesse, quindi prima va collegata (Panoramica → «Collega app cantiere»).")}</p>}
          </TabsContent>
        )}

        {/* ─── Tab 3: SAL Ricevuti ────────────────────────────────────────────── */}
        <TabsContent value="contabilita" className="space-y-4 mt-4 max-sm:mt-3 max-sm:space-y-3">
          {!contratto&&!caricoContratti&&contrattoSelId&&["sal","ritenute"].includes(vistaContabilita)&&<p role="alert">{t("Contratto non disponibile. Scegli un contratto della ditta.")}</p>}
          {contratti.length>0&&!(contrattoDaScegliere&&economico)&&vistaContabilita!=="fatture"&&vistaContabilita!=="mensili"&&(
            <div className="grid items-center gap-4 rounded-xl border bg-card p-4 lg:grid-cols-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1 basis-48"><SceltaContratto contratti={contratti} valore={contratto?.id??""} onCambia={setContrattoSelId}/></div>
                {contratto&&<Button size="sm" variant="outline" onClick={()=>{setSezione("panoramica");setContrattoDaAprire(contratto.id);cambia("contratto",contratto.id)}}>{t("Apri contratto")}</Button>}
              </div>
              {conti&&conti.valore>0&&<div className="min-w-0 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-1"><span className="font-medium">{t("Avanzamento lavori")}</span><strong>{Math.round(conti.eseguito/conti.valore*100)}%</strong></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:Math.min(100,Math.max(0,conti.eseguito/conti.valore*100))+"%"}}/></div>
                <div className="flex flex-wrap justify-between gap-1 text-muted-foreground"><span>{euroSub(conti.eseguito)} / {euroSub(conti.valore)}</span><span>{t("Residuo lavori")} <strong className="text-foreground">{euroSub(conti.residuo)}</strong></span></div>
              </div>}
            </div>)}
          {erroreContratti&&vistaContabilita==="sal"&&<p role="alert">{t("Contratti non disponibili.")} <Button variant="link" onClick={()=>void ricaricaContratti()}>{t("Riprova")}</Button></p>}
          {contrattoDaScegliere&&!economico&&<p role="status" className="rounded-lg bg-muted p-3 text-sm">{t("Seleziona un contratto per consultare i suoi SAL e le ritenute.")}</p>}
          <Tabs value={vistaContabilita} onValueChange={setVistaContabilita}>
            <TabsList className="h-auto flex-wrap"><TabsTrigger value="sal">{t("SAL e verbali")}</TabsTrigger><TabsTrigger value="fatture">{t("Fatture e pagamenti")}</TabsTrigger><TabsTrigger value="ritenute">{t("Ritenute")}</TabsTrigger>{permessi.canViewSubappaltatoriAmministrazione && <TabsTrigger value="mensili">{t("Documenti mensili")}</TabsTrigger>}</TabsList>
            {contrattoDaScegliere&&economico&&<div className="mt-4"><ScegliContrattoDitta subId={id!} onApri={setContrattoSelId}/></div>}
            {permessi.canViewSubappaltatoriAmministrazione && <TabsContent value="mensili" className="mt-4">{caricoContratti ? <p className="text-sm text-muted-foreground">{t("Caricamento contratti…")}</p> : erroreContratti ? <p role="alert" className="text-sm text-destructive">{t("Contratti non disponibili.")} <Button variant="link" onClick={()=>void ricaricaContratti()}>{t("Riprova")}</Button></p> : <DocumentiMensiliSub key={`${companyId}:${id}`} companyId={companyId} subId={id!} contratti={contratti}/>}</TabsContent>}
            <TabsContent value="fatture" className="mt-4"><div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><strong>{t("Fatture dell’intera ditta")}</strong>{!sub.piva&&!permessi.solaLettura&&<Button variant="outline" onClick={openAnagraficaDialog}>{t("Completa anagrafica")}</Button>}</div><FattureDebitiSubappaltatore subId={id!} partitaIva={sub.piva ?? null} /></TabsContent>
            <TabsContent value="sal" className="space-y-4 mt-4">
              {!azioniSub.sal ? <p className="text-sm text-muted-foreground">{t("Non hai il permesso di consultare i SAL di questo subappaltatore.")}</p> : (<>
              {contratto && economico && sub.campo_subappaltatore_id && <ProposteSalDitta key={contratto.id} contratto={contratto.id} app={false} scrive={!!permessi.canEditOrders&&!permessi.solaLettura}/>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold">{t("Stati di avanzamento lavori")}</h3>
            {scriveSal&&(
            <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={caricoContratti||!!erroreContratti} onClick={()=>setSenzaContratto({orderId:""})}>{t("SAL senza contratto")}</Button>
            {contratto&&!bozzaSal&&<Button size="sm" variant="outline" disabled={salCaricamento||salErrore||salControlloBase} onClick={()=>void apriSal("ricevuto_dalla_ditta")}>{t("Registra SAL ricevuto")}</Button>}
            {contratto&&<Button size="sm" disabled={salCaricamento||salErrore||salControlloBase} onClick={()=>void apriSal("preparato_impresa")}>
              <Plus className="h-4 w-4 mr-1" />
              {salControlloBase?t("Apertura…"):bozzaSal?t("Riprendi bozza SAL"):t("Prepara SAL per la ditta")}
            </Button>}
            </div>)}
          </div>
          {!scriveSal&&<p role="note" className="rounded-lg bg-muted px-3 py-2 text-sm">{permessi.solaLettura?t("Il tuo accesso è in sola lettura: puoi consultare i SAL, non registrarli."):
            t("Per preparare o registrare un SAL servono questi permessi: {permessi}.",{permessi:[!permessi.canEditOrders&&t("modifica delle commesse"),!permessi.canViewSubappaltatoriAmministrazione&&t("amministrazione dei subappaltatori"),!permessi.canViewCosts&&t("costi")].filter(Boolean).join(", ")})}</p>}
          {avvisoSal&&conti&&<p className="rounded-lg border border-primary/15 bg-primary/5 px-3 py-2 text-sm">{conti.valore>0&&conti.residuo===0?t("L’importo dei lavori è interamente contabilizzato. Controlla eventuali lavori extra prima di aggiungere un SAL."):t("Controlla lo stato del contratto e i lavori extra prima di aggiungere un SAL.")}</p>}
          {!contratto&&!contratti.length&&!caricoContratti&&!erroreContratti&&(
            <Alert className="border-amber-500/40 bg-amber-50/50 dark:bg-amber-900/10">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <AlertDescription className="text-amber-800 dark:text-amber-200 max-sm:text-xs">
                {t("Non c'è un contratto di subappalto: crealo nella scheda Contratto, oppure registra il SAL con «SAL senza contratto».")}
              </AlertDescription>
            </Alert>
          )}

          {!contratto?null:salCaricamento ? <p role="status">{t("Caricamento SAL…")}</p> : salErrore ? <p role="alert">{t("SAL non disponibili.")} <Button variant="link" onClick={() => void ricaricaSal()}>{t("Riprova")}</Button></p> : salList.length === 0 && contratto ? (
            <Card>
              <CardContent className="py-10 text-center">
                <p className="text-sm text-muted-foreground">{t("Nessun SAL registrato per questo contratto.")}</p>
              </CardContent>
            </Card>
          ) : (
            <SALContabilita key={`${companyId}:${contratto?.id}`} sal={salList} contratto={contratto?.numero_contratto || 'Contratto'}
              canWrite={permessi.canEditOrders && permessi.canViewSubappaltatoriAmministrazione && permessi.canViewCosts && !permessi.solaLettura}
              approvazioneInCorso={approvaSALMutation.isPending}
              contrattoInBozza={contrattoInBozza}
              onApriContratto={()=>{const cid=contratto?.id;if(!cid)return;setSezione("panoramica");setContrattoDaAprire(cid);cambia("contratto",cid)}}
              onVerbale={setSalVerbale} onApprova={(sal) => approvaSALMutation.mutate(sal)} onContesta={setSalDaContestare}
              onPagamento={setPaymentSAL} />
          )}
        </>)}
            </TabsContent>

        {/* ─── Tab 4: Ritenute & Pagamenti ──────────────────────────────────── */}
        <TabsContent value="ritenute" className="space-y-4 mt-4 max-sm:mt-3 max-sm:space-y-3">
          <p className="text-xs text-muted-foreground">{t("Le ritenute seguono il contratto. Lo svincolo richiede un riferimento documentale e non registra un pagamento al subappaltatore.")}</p>
          {ritenuteLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Caricamento garanzie…")}</p> : ritenuteError ? <Alert variant="destructive"><AlertDescription>{t("Registro garanzie non disponibile.")} <Button variant="outline" size="sm" onClick={() => void ricaricaRitenute()}>{t("Riprova")}</Button></AlertDescription></Alert> : <>
          {salGaranziaDaRiconciliare.length > 0 && <Alert className="border-amber-400 bg-amber-50"><AlertTriangle className="h-4 w-4"/><AlertDescription>{t("Registro da riconciliare per {n} SAL: gli importi delle ritenute nei SAL non coincidono con le registrazioni di garanzia. I totali sotto descrivono soltanto il registro disponibile, non attestano il residuo effettivo. Verifica gli originali prima di registrare uno svincolo.", { n: salGaranziaDaRiconciliare.length })}</AlertDescription></Alert>}
          {ritenute.length === 0 ? <Card><CardContent className="py-8 text-center"><p className="text-sm font-medium">{t("Nessuna ritenuta nel registro")}</p><p className="mt-2 text-sm text-muted-foreground">{t("I nuovi SAL registrano la relativa garanzia. Per gli importi storici mancanti occorre verificare e riconciliare il registro.")}</p></CardContent></Card> :
            <RitenuteContabilita key={`${companyId}:${contratto?.id}`} ritenute={ritenute} sal={salList} contratto={contratto?.numero_contratto || 'Contratto'}
              canRelease={permessi.isAdmin && !permessi.solaLettura} onSvincola={setRitenutaDaSvincolare} onVerbale={setSalVerbale}/>}

          </>}
        </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>

      {/* ── Dialog Anagrafica ─────────────────────────────────────────────── */}
      <Dialog open={anagraficaDialog} onOpenChange={setAnagraficaDialog}>
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle><span className="max-sm:hidden">{t("Modifica anagrafica subappaltatore")}</span><span className="sm:hidden">{t("Modifica dati")}</span></DialogTitle>
            <DialogDescription className="max-sm:sr-only">{t("Completa i dati fiscali, operativi e di contatto.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t("Ragione sociale *")}</Label>
                <Input value={anagraficaForm.ragione_sociale} onChange={(e) => setAnagraficaForm(f => ({ ...f, ragione_sociale: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Partita IVA o identificativo fiscale")}</Label>
                <Input value={anagraficaForm.piva} onChange={(e) => setAnagraficaForm(f => ({ ...f, piva: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Tipo lavori")}</Label>
                <Input value={anagraficaForm.tipo_lavori} onChange={(e) => setAnagraficaForm(f => ({ ...f, tipo_lavori: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Responsabile")}</Label>
                <Input value={anagraficaForm.responsabile} onChange={(e) => setAnagraficaForm(f => ({ ...f, responsabile: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Telefono")}</Label>
                <Input value={anagraficaForm.telefono} onChange={(e) => setAnagraficaForm(f => ({ ...f, telefono: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input type="email" value={anagraficaForm.email} onChange={(e) => setAnagraficaForm(f => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>PEC</Label>
                <Input type="email" value={anagraficaForm.pec} onChange={(e) => setAnagraficaForm(f => ({ ...f, pec: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Codice Fiscale")}</Label>
                <Input value={anagraficaForm.codice_fiscale} onChange={(e) => setAnagraficaForm(f => ({ ...f, codice_fiscale: e.target.value }))} placeholder={t("Es. RSSMRA80A01H501U")} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Scadenza DURC")}</Label>
                <Input type="date" max={DATA_MASSIMA} value={anagraficaForm.durc_scadenza} onChange={(e) => setAnagraficaForm(f => ({ ...f, durc_scadenza: e.target.value }))} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="subappaltatore-dettaglio-indirizzo">{t("Indirizzo sede")}</Label>
                <CampoIndirizzo id="subappaltatore-dettaglio-indirizzo" value={anagraficaForm.indirizzo} onChange={(v) => setAnagraficaForm(f => ({ ...f, indirizzo: v }))} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t("Note")}</Label>
                <Textarea value={anagraficaForm.note} onChange={(e) => setAnagraficaForm(f => ({ ...f, note: e.target.value }))} rows={3} className="max-sm:min-h-[60px]" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="max-sm:hidden" onClick={() => setAnagraficaDialog(false)} disabled={saveAnagraficaMutation.isPending}>{t("Annulla")}</Button>
            <Button onClick={() => saveAnagraficaMutation.mutate()} disabled={saveAnagraficaMutation.isPending || !anagraficaForm.ragione_sociale.trim()}>
              {saveAnagraficaMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("Salva anagrafica")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog Documento ──────────────────────────────────────────────── */}
      <Dialog open={docDialog} onOpenChange={v=>{if(!v)void chiudiDocumento()}}>
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("Carica documento")}</DialogTitle>
            <DialogDescription >{sub.ragione_sociale} · {t("Archivio documenti")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ditta-tipo">{t("Tipo documento")}</Label>
              <Select value={docForm.tipo} onValueChange={(v) => {setDocForm(f => ({ ...f, tipo: v as TipoDocumentoSub }))}}>
                <SelectTrigger id="ditta-tipo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(TIPO_DOC_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-4">
              <Label htmlFor="ditta-file">{t("File *")}</Label>
              <Input id="ditta-file" type="file" className="cursor-pointer bg-background" onChange={ (e) => {
                const f = e.target.files?.[0] ?? null;
                setDocFile(f);
              }} />
              <SuggerimentoDocumento file={docFile} tipi={TIPO_DOC_LABELS} tipo={docForm.tipo} senzaData={!docForm.data_scadenza}
                applica={(tipo,data)=>setDocForm(prev=>({...prev,tipo:tipo as TipoDocumentoSub,data_scadenza:prev.data_scadenza||data||""}))}/>
              {docFile && <p className="text-xs text-muted-foreground">{docFile.name} · {Math.ceil(docFile.size/1024)} KB</p>}
              {docFile && suggerimentoTipo!=="altro" && suggerimentoTipo!==docForm.tipo &&
                <Button type="button" size="sm" variant="outline" onClick={()=>{setDocForm(f=>({...f,tipo:suggerimentoTipo}))}}>
                  {t("Tipo suggerito dal nome")} · {t(TIPO_DOC_LABELS[suggerimentoTipo])}
                </Button>}
              {suggerimentoData && isValid(parseISO(suggerimentoData)) && !docForm.data_scadenza &&
                <Button type="button" size="sm" variant="outline" className="h-auto whitespace-normal" onClick={()=>setDocForm(f=>({...f,data_scadenza:suggerimentoData}))}>
                  {t("Usa come scadenza la data nel nome")} · {format(parseISO(suggerimentoData),"dd/MM/yyyy")}
                </Button>}
            </div>
            <p className="text-xs text-muted-foreground">{t("La scadenza alimenta gli avvisi della ditta. Controlla la data prima del caricamento.")}</p>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <div className="space-y-1.5">
                <Label htmlFor="ditta-data_rilascio">{t("Data rilascio")}</Label>
                <Input type="date" id="ditta-data_rilascio" value={docForm.data_rilascio} onChange={(e) => setDocForm(f => ({ ...f, data_rilascio: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ditta-data_scadenza">{t("Scadenza")}</Label>
                <Input type="date" max={DATA_MASSIMA} id="ditta-data_scadenza" value={docForm.data_scadenza} onChange={(e) => setDocForm(f => ({ ...f, data_scadenza: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ditta-note">{t("Note")}</Label>
              <Textarea id="ditta-note" value={docForm.note} onChange={(e) => setDocForm(f => ({ ...f, note: e.target.value }))} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={()=>void chiudiDocumento()} disabled={uploadDocumentMutation.isPending}>{t("Annulla")}</Button>
            <Button onClick={() => uploadDocumentMutation.mutate()} disabled={uploadDocumentMutation.isPending || !docFile}>
              {uploadDocumentMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("Carica")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog Importa documenti da ZIP ──────────────────────────────── */}
      <BulkDocumentiUploadDialog
        open={bulkDocDialog}
        onOpenChange={setBulkDocDialog}
        companyId={companyId}
        subappaltatoreId={id ?? ''}
      />

      {ritenutaDaSvincolare && <FiscalReleaseDialog key={ritenutaDaSvincolare} companyId={companyId} id={ritenutaDaSvincolare} onClose={() => setRitenutaDaSvincolare(null)} onReleased={async () => {
        await Promise.all([
          queryClient.invalidateQueries({queryKey:['ritenute-sub',contratto?.id]}),
          queryClient.invalidateQueries({queryKey:['ritenute-sub-tutte',id]}),
          queryClient.invalidateQueries({queryKey:['order-subcontract-statistics',contratto?.order_id,companyId]}),
        ]);
      }} />}
      {salLavori && <LavoriMisureSubDialog key={salLavori.id} companyId={companyId} contratto={salLavori} sezioneIniziale="sal" onApriStorico={() => setSalLavori(null)} onClose={() => setSalLavori(null)} onApriVerbale={async (salId) => {
        const {data,error} = await supabase.from('sal_subappaltatori').select('*').eq('company_id',companyId).eq('contratto_id',salLavori.id).eq('id',salId).single();
        if (error || !data) throw Error(t("SAL salvato, ma lettura del verbale non riuscita. Riprova."));
        setSalLavori(null); setSalVerbale(data as SALSubappaltatore);
      }} />}
      {commessaPopup && <SchedaCommessaDialog origineDitta={sub.ragione_sociale} contestoOrigine="impresa" key={commessaPopup} companyId={companyId} orderId={commessaPopup} destinazione={{to:`/azienda/ordini/${commessaPopup}`}} onClose={() => setCommessaPopup(null)} />}
      {salVerbale && <VerbaleSalSubDialog key={`${companyId}:${salVerbale.id}`} companyId={companyId} sal={salVerbale} onClose={() => setSalVerbale(null)} />}
      {/* ── Dialog Pagamento SAL ──────────────────────────────────────────── */}
      {paymentSAL && <SalPaymentDialog key={paymentSAL.id} sal={paymentSAL}
        avvisoDurc={avvisoDurc()}
        obsoleto={salErrore || !salList.some(s => s.id === paymentSAL.id && s.stato === paymentSAL.stato &&
          Number(s.pagato_registrato ?? 0) === Number(paymentSAL.pagato_registrato ?? 0) &&
          Number(s.importo_netto) === Number(paymentSAL.importo_netto))}
        onClose={()=>setPaymentSAL(null)} onSaved={()=>{refreshFinancialQueries(queryClient);void queryClient.invalidateQueries({queryKey:chiaviContratti.salTutti(id)});setPaymentSAL(null);}} />}

      {/* Dialog contestazione SAL */}
      <Dialog open={!!salDaContestare} onOpenChange={() => { setSalDaContestare(null); setContestaNote(""); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("Contesta SAL")}</DialogTitle>
            <DialogDescription className="max-sm:sr-only">{t("Inserisci le motivazioni della contestazione.")}</DialogDescription>
          </DialogHeader>
          <div>
            <Label>{t("Note contestazione")}</Label>
            <Textarea
              value={contestaNote}
              onChange={e => setContestaNote(e.target.value)}
              placeholder={t("Es: Importo non corretto, mancano documenti...")}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" className="max-sm:hidden" onClick={() => setSalDaContestare(null)}>{t("Annulla")}</Button>
            <Button
              variant="destructive"
              onClick={() => salDaContestare && contestaSALMutation.mutate({ sal: salDaContestare, note: contestaNote.trim() })}
              disabled={!contestaNote.trim() || contestaSALMutation.isPending}
            >
              {t("Conferma contestazione")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog SAL senza contratto: si sceglie la commessa ────────────────── */}
      <Dialog open={!!senzaContratto} onOpenChange={(o) => { if (!o) setSenzaContratto(null); }}>
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle>{t("SAL senza contratto")}</DialogTitle>
            <DialogDescription>
              {t("Scegli la commessa. Se la ditta ha già un contratto attivo lì, il SAL va su quello; altrimenti si crea un contratto «senza documento», senza importo e senza firma, che raccoglie SAL, pagamenti e ritenute.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="sal-senza-contratto-commessa">{t("Commessa")}</Label>
            {commesseSenzaContratto.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Caricamento commesse…")}</p>
              : commesseSenzaContratto.isError ? <p role="alert" className="text-sm text-destructive">{t("Commesse non disponibili.")}</p>
              : (
                <UniformSelect id="sal-senza-contratto-commessa" className="h-10 w-full rounded-md border bg-background px-2 text-sm"
                  value={senzaContratto?.orderId ?? ''} onChange={(e) => setSenzaContratto({ orderId: e.target.value })}>
                  <option value="">{t("Scegli la commessa")}</option>
                  {(commesseSenzaContratto.data ?? []).map((o) => (
                    <option key={o.id} value={o.id}>{[o.order_code, o.description].filter(Boolean).join(' · ')}{o.assegnata ? ` — ${t("assegnata alla ditta")}` : ''}</option>
                  ))}
                </UniformSelect>
              )}
          </div>
          <DialogFooter>
            {senzaContratto?.orderId&&<p className="text-sm text-muted-foreground">{contratti.some(c=>c.order_id===senzaContratto.orderId&&c.stato==="attivo")?t("Esiste un contratto attivo per questa commessa. Controlla il contratto proposto."):t("Proseguendo puoi creare una scheda senza documento anche se poi annulli il SAL.")}</p>}
            <Button variant="outline" className="max-sm:hidden" onClick={() => setSenzaContratto(null)} disabled={senzaContrattoMutation.isPending}>{t("Annulla")}</Button>
            <Button onClick={() => senzaContratto?.orderId && senzaContrattoMutation.mutate(senzaContratto.orderId)}
              disabled={!senzaContratto?.orderId || senzaContrattoMutation.isPending}>
              {senzaContrattoMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("Continua col SAL")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog Nuovo SAL ──────────────────────────────────────────────── */}
      <Dialog open={salDialog} onOpenChange={v=>{if(!v)chiudiSal()}}>
        <DialogContent ampiezza="conferma" struttura="scorrevole" className="p-0 gap-0 [&>.commessa-modal-body]:p-5">
          <DialogHeader className="border-b bg-primary/5 p-5 pr-12">
            <DialogTitle className="flex items-center gap-2">
              <Euro className="h-5 w-5 text-primary" />
              {salForm.origine==="preparato_impresa"?t("Prepara SAL per la ditta"):t("Registra SAL ricevuto")}
            </DialogTitle>
            <DialogDescription>{sub.ragione_sociale} · {selezionato?.numero_contratto}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4" key={passoSal}>
            <ol className="grid grid-cols-3 gap-2 text-xs" aria-label={t("Passaggi del SAL")}>
              {[t("Importi"),t("Verifica"),t("Riepilogo")].map((nome,i)=><li key={nome} aria-current={passoSal===i?"step":undefined}
                className={"border-t-2 pt-2 "+(i<=passoSal?"border-primary text-primary font-medium":"text-muted-foreground")}>{i+1}. {nome}</li>)}
            </ol>
            <p className="text-sm break-words">{[selezionato?.commessa?.order_code,selezionato?.descrizione_lavori].filter(Boolean).join(" · ")}</p>
            {(!contratto||contratto.id!==salDestinazione||salErrore)&&<p role="alert">{t("Verifica il contratto. Riapri il SAL dopo aver aggiornato la pagina.")}</p>}
            {conti&&<div className="rounded-lg border bg-muted/30 p-3 text-sm">{t("Residuo lavori")} <strong>{conti.valore>0?euroSub(conti.residuo):t("Importo contrattuale non definito")}</strong>
              {supera&&<p role="alert" className="font-medium text-amber-800">{t("Il SAL supera il residuo. Verifica importi ed eventuali lavori extra.")}</p>}</div>}
            {avvisoDurc() && (
              <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{avvisoDurc()}</p>
            )}
            {passoSal===0 && <>
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">{t("Chi ha scritto questo SAL")}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {([["preparato_impresa",t("Lo prepariamo noi"),t("La ditta non deve entrare nell’app. Non risulta accettato da lei.")],
                    ["ricevuto_dalla_ditta",t("Ce l’ha mandato la ditta"),t("Riporti gli importi del documento che hai ricevuto.")]] as const).map(([v,nome,nota])=>
                    <label key={v} className={"flex cursor-pointer gap-2 rounded-lg border p-3 text-sm "+(salForm.origine===v?"border-primary bg-primary/5":"")}>
                      <input type="radio" name="origine-sal" className="mt-1" checked={salForm.origine===v}
                        onChange={()=>setSalForm(f=>({...f,origine:v,stato:v==="preparato_impresa"&&f.stato==="contestato"?"ricevuto":f.stato}))}/>
                      <span><span className="font-medium">{nome}</span><span className="block text-xs text-muted-foreground">{nota}</span></span>
                    </label>)}
                </div>
              </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nuovo-sal-numero_sal">{t("N. SAL")}</Label>
                <Input id="nuovo-sal-numero_sal"
                  type="number"
                  value={salForm.numero_sal}
                  onChange={(e) => setSalForm(f => ({ ...f, numero_sal: e.target.value }))}
                  placeholder={t("Automatico ({n})",{n:prossimoSal})}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nuovo-sal-data_emissione">{t("Data emissione")}</Label>
                <Input id="nuovo-sal-data_emissione" type="date" value={salForm.data_emissione} onChange={(e) => setSalForm(f => ({ ...f, data_emissione: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nuovo-sal-importo_lordo">{t("Importo lordo (€)")}</Label>
                <Input id="nuovo-sal-importo_lordo"
                  inputMode="decimal"
                  value={salForm.importo_lordo}
                  onChange={(e) => setSalForm(f => ({ ...f, importo_lordo: e.target.value }))}
                  placeholder="0,00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nuovo-sal-ritenuta_pct">{t("Ritenuta %")}</Label>
                <Input id="nuovo-sal-ritenuta_pct"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={salForm.ritenuta_pct}
                  onChange={(e) => setSalForm(f => ({ ...f, ritenuta_pct: e.target.value }))}
                />
              </div>
            </div>
            </>}
            {passoSal===1 && <>
            <div className="space-y-1.5">
              <Label htmlFor="stato-sal">{t("Stato")}</Label>
              <Select value={salForm.stato} onValueChange={(v) => setSalForm(f => ({ ...f, stato: v as StatoSALSub }))}>
                <SelectTrigger id="stato-sal"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ricevuto">{salForm.origine==="preparato_impresa"?t("Da verificare"):t("Ricevuto")}</SelectItem>
                  <SelectItem value="verificato" disabled={contrattoInBozza}>{t("Verificato")}</SelectItem>
                  {salForm.origine==="ricevuto_dalla_ditta"&&<SelectItem value="contestato">{t("Contestato")}</SelectItem>}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{salForm.stato==="ricevuto"?t("Da controllare prima di approvare il pagamento."):salForm.stato==="contestato"?t("Escluso dai totali. Descrivi il motivo nelle note."):t("Il SAL risulterà approvato. Il pagamento si registra a parte.")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nuovo-sal-note">{t("Note")}</Label>
              <Textarea id="nuovo-sal-note" value={salForm.note} onChange={(e) => setSalForm(f => ({ ...f, note: e.target.value }))} rows={2} />
            </div>
            </>}
            {passoSal===2 && <div className="space-y-2 rounded-lg border p-3 text-sm" aria-live="polite">
              <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={apriPdfSal} disabled={saveSalMutation.isPending} onChange={e=>setApriPdfSal(e.target.checked)}/>{t("Apri l’anteprima del verbale PDF dopo il salvataggio")}</label>
              <strong>{salForm.numero_sal.trim()?t("SAL #{numero_sal}",{numero_sal:salForm.numero_sal}):t("SAL #{numero_sal} (il numero si conferma al salvataggio)",{numero_sal:String(prossimoSal)})} · {salForm.data_emissione && format(parseISO(salForm.data_emissione),"dd/MM/yyyy")}</strong>
              <p>{t("Stato")} · {salForm.stato==="verificato"?t("Verificato"):salForm.stato==="contestato"?t("Contestato"):salForm.origine==="preparato_impresa"?t("Da verificare"):t("Ricevuto")}</p>
              <p>{salForm.origine==="preparato_impresa"?t("Preparato dalla nostra impresa. Alla ditta non parte nessun avviso."):t("Ricevuto dalla ditta")}</p>
              {salForm.note && <p className="whitespace-pre-wrap break-words">{salForm.note}</p>}
              {conti && <p>{t("Già contabilizzato")} · {euroSub(conti.eseguito)}</p>}
              <p>{t("Lordo del periodo")} · {euroSub(lordoInserito)}</p>
              {conti && salForm.stato!=="contestato" && <p>{t("Totale dopo il SAL")} · {euroSub(conti.eseguito+lordoInserito)}</p>}
              <p className="text-xs text-muted-foreground">{salForm.stato==="contestato"?t("Il SAL contestato resta escluso dai totali."):t("Il versamento si registra separatamente.")}</p>
            </div>}
            {erroreSalForm&&<p role="alert" className="text-sm text-destructive">{erroreSalForm}</p>}
            {!erroreSalForm && lordoInserito>0 && (
              <div className="bg-muted rounded-lg p-3 text-sm space-y-1">
                {(() => {
                  // Come il salvataggio: «1.234,56» è milleduecento, non 1,23.
                  const lordo = lordoInserito;
                  const pct = percentualeInserita;
                  const ritenuta = Math.round(lordo * pct / 100 * 100) / 100;
                  const netto = Math.round((lordo - ritenuta) * 100) / 100;
                  return (
                    <>
                      <div className="flex justify-between">
                        <span>{t("Ritenuta di garanzia")}</span>
                        <span className="font-medium text-amber-600">{euroSub(ritenuta)}</span>
                      </div>
                      <div className="flex justify-between font-semibold border-t pt-1">
                        <span>{t("Netto prima degli acconti")}</span>
                        <span className="text-green-600">{euroSub(netto)}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{t("Se il contratto ha un acconto già fatturato, al salvataggio se ne scala la quota da questo netto.")}</p>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
          <DialogFooter>
            {(salForm.importo_lordo||salForm.note)?<>
              <Button variant="ghost" onClick={()=>void scartaSal()} disabled={saveSalMutation.isPending}>{t("Scarta bozza")}</Button>
              <Button variant="outline" onClick={chiudiSal} disabled={saveSalMutation.isPending}>{t("Salva bozza")}</Button>
            </>:<Button variant="outline" onClick={chiudiSal}>{t("Annulla")}</Button>}
            {passoSal>0 && <Button variant="outline" disabled={saveSalMutation.isPending} onClick={()=>setPassoSal(p=>p-1)}>{t("Indietro")}</Button>}
            {passoSal<2 ? <Button disabled={!contratto||contratto.id!==salDestinazione||salCaricamento||!!salErrore||!!erroreSalForm||!(lordoInserito>0)}
              onClick={()=>setPassoSal(p=>p+1)}>{passoSal===0?t("Continua"):t("Rivedi SAL")}</Button> :
            <Button onClick={async () => {if(supera&&salForm.stato!=="contestato"&&!await confirm({title:t("Importo oltre il residuo"),description:t("Confermi la registrazione di un SAL superiore al residuo lavori?"),confirmLabel:t("Conferma SAL")}))return;saveSalMutation.mutate()}} disabled={!contratto||contratto.id!==salDestinazione||salCaricamento||salErrore||saveSalMutation.isPending || !!erroreSalForm || !(lordoInserito>0)}>
              {saveSalMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {salForm.origine==="preparato_impresa"?t("Salva SAL"):t("Registra SAL")}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
