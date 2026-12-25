/**
 * SopralluogoEditor — pagina di compilazione sul cantiere (mobile-first)
 *
 * Layout:
 *  Header sticky: codice + status badge + completamento %
 *  Header collassabile (campi template)
 *  Lista aree (con add elementi e foto)
 *  Note generali + audio
 *  Azioni in testata: PDF · Firma · Riassunto AI; consultazione separata dalla modifica.
 *
 * Auto-save con debounce 600ms su qualsiasi modifica.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { sameSurveyJson, mergeSurveyAreaEdit, unisciIntestazione } from "@/lib/surveys/autosave";
import { copySurveyValues } from "@/lib/surveys/copyElement";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient, useIsMutating } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  updateSurvey, addArea, updateArea, deleteArea,
  addElement, deleteElement, logActivity,
} from "@/lib/api/surveys";
import type {
  SurveyAreaRow, SurveyElementRow,
} from "@/types/surveys";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ArrowLeft, X, ClipboardList, Plus, Save, FileSignature, Sparkles,
  Loader2, MapPin, Calendar, UserPlus, AlertCircle, CheckCircle2, UserRound, Target, Archive, Ban, RotateCcw,
} from "lucide-react";
import { SurveyAssignDialog } from "@/components/sopralluoghi/SurveyAssignDialog";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { SectionRenderer } from "@/components/surveys/engine/SectionRenderer";
import { AreaCard } from "@/components/surveys/engine/AreaCard";
import { AudioRecorder } from "@/components/surveys/engine/AudioRecorder";
import { PhotoChecklist } from "@/components/surveys/engine/PhotoChecklist";
import { FreePhotoUpload } from "@/components/surveys/engine/FreePhotoUpload";
import {useAuth} from "@/contexts/AuthContext";
import {usePermissions} from "@/hooks/usePermissions";
import {useSurveyDetail,useSurveyReferences} from "@/hooks/useSurveyDetail";
import {surveyAddress} from "@/lib/surveys/report";
import {SurveyWorkspace} from "@/components/sopralluoghi/SurveyWorkspace";
import { PosizioniCommessaPanel } from "@/components/sopralluoghi/PosizioniCommessaPanel";
import { RigheDelRilievo } from "@/components/sopralluoghi/RigheDelRilievo";
import type { TemplateSchema } from "@/types/surveys";
import {SurveyPdfTools} from "@/components/sopralluoghi/SurveyPdfTools";
import { DocumentoDalRilievo } from "@/components/sopralluoghi/DocumentoDalRilievo";
import { TipoSopralluogoBadge } from "@/components/sopralluoghi/TipoSopralluogoBadge";
import { TecnicoDalCommerciale } from "@/components/sopralluoghi/TecnicoDalCommerciale";
import {SurveyElementEditDialog} from "@/components/sopralluoghi/SurveyElementEditDialog";
import { useSurveyAccess } from "@/contexts/SurveyAccessContext";
import { submitFieldSurvey } from "@/lib/surveys/fieldAccess";
import { SurveyOfficeReview } from "@/components/sopralluoghi/SurveyOfficeReview";
import { surveyCompletion } from "@/lib/surveys/completion";
import { StatoRilievoTelefono } from "@/components/sopralluoghi/StatoRilievoTelefono";
import { chiaveModifiche, leggiModifiche, modificheDaTenere, noteRiprese, scriviModifiche } from "@/lib/surveys/modificheInAttesa";
import { readSurveyDraft, surveyDraftKey } from "@/lib/surveys/elementDraft";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  draft:       { label: "Bozza",       color: "bg-slate-100 text-slate-700" },
  in_progress: { label: "In corso",    color: "bg-orange-100 text-orange-700" },
  completed:   { label: "Da revisionare",  color: "bg-emerald-100 text-emerald-700" },
  reviewed:    { label: "Revisionato", color: "bg-sky-100 text-sky-700" },
  signed:      { label: "Firmato",     color: "bg-violet-100 text-violet-700" },
  converted:   { label: "Convertito",  color: "bg-teal-100 text-teal-700" },
  archived:    { label: "Archiviato",  color: "bg-slate-100 text-slate-500" },
  cancelled:   { label: "Annullato",   color: "bg-rose-100 text-rose-700" },
};

export default function SopralluogoEditor() {
  const { id } = useParams<{ id: string }>();
  const [params,setParams]=useSearchParams();
  const {solaLettura}=usePermissions();
  const access = useSurveyAccess();
  const writable = access.field ? access.canEdit : !solaLettura;
  const {user,effectiveCompany}=useAuth();
  if(!id) return null;
  const setEdit=(edit:boolean)=>setParams(previous=>{const next=new URLSearchParams(previous);if(edit) next.set("modifica","1");else next.delete("modifica");return next;});
  const key=`${effectiveCompany?.id}:${user?.id}:${id}`;
  return params.get("modifica")==="1"&&writable
    ? <SurveyEditorForm key={key} id={id} onBack={()=>setEdit(false)}/>
    : <SurveyWorkspace key={key} surveyId={id} onEdit={writable?()=>setEdit(true):undefined}/>;
}

export type SurveyEditorHandle = { requestClose: (close: () => void) => void };
export const SurveyEditorForm = forwardRef<SurveyEditorHandle, {id:string;onBack:()=>void;expectedOrderId?:string;embedded?:boolean}>(function SurveyEditorForm({id,onBack,expectedOrderId,embedded=false},ref) {
  const access = useSurveyAccess();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const {user,effectiveCompany}=useAuth();
  const qc = useQueryClient();
  const tr = useT();

  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [editingElement,setEditingElement]=useState<SurveyElementRow|null>(null);
  const areaDraftsRef = useRef(new Map<string, Partial<SurveyAreaRow>>());
  const [areaDrafts, setAreaDrafts] = useState(new Map<string, Partial<SurveyAreaRow>>());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [aiSummary, setAiSummary] = useState<any | null>(null);

  // Confirm dialog (sostituisce confirm() nativo, mobile-hostile con guanti)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
    action?: string;
    /** Cancella qualcosa: solo allora il pulsante è rosso. */
    elimina?: boolean;
  } | null>(null);

  // Conta mutazioni di auto-save attualmente in volo (header debounce + area + element)
  const pendingWrites = useIsMutating({ mutationKey: ["sopralluogo-autosave", id] });

  const aiSummaryMut = useMutation({
    mutationFn: async () => {
      if (!id) return;
      const { data, error } = await supabase.functions.invoke("survey-ai-assistant", {
        body: { action: "summary", survey_id: id },
      });
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = data as any;
      if (!r?.ok) throw new Error(r?.error ?? "AI summary fallito");
      return r;
    },
    onSuccess: (r) => setAiSummary(r),
    onError: (e) => toast.error("AI riassunto fallito", { description: String(e) }),
  });

  // Local state per auto-save debounced
  const [headerData, setHeaderData] = useState<Record<string, unknown>>({});
  const [generalNotes, setGeneralNotes] = useState("");
  // Telefono: ciò che non è ancora arrivato al gestionale resta scritto qui e si ripresenta alla riapertura.
  const inLinea = useOnlineStatus();
  const chiave = telefono && user?.id ? chiaveModifiche(user.id, id) : null;
  const [ripreso, setRipreso] = useState(false);
  const [alSicuro, setAlSicuro] = useState(true);
  const [fallito, setFallito] = useState(false);
  const [tentativo, setTentativo] = useState(0);

  const { data: detail, isLoading, isError, refetch } = useSurveyDetail(id, expectedOrderId);
  const references = useSurveyReferences(detail?.survey);

  // A chi si riferisce il sopralluogo: opportunità, contatto o cliente. Serve
  // solo per mostrarlo in testata (il collegamento si sceglie alla creazione).
  const svLink = detail?.survey;
  const { data: riferitoA } = useQuery({
    queryKey: ["sopralluogo-riferito-a", svLink?.id, svLink?.opportunity_id, svLink?.contact_id, svLink?.client_id],
    enabled: !access.field && !!svLink && !!(svLink.opportunity_id || svLink.contact_id || svLink.client_id),
    queryFn: async (): Promise<{ tipo: string; nome: string; to: string | null } | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const nomePersona = (r: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
        [r?.first_name, r?.last_name].filter(Boolean).join(" ").trim();
      if (svLink!.opportunity_id) {
        const { data } = await db.from("marketing_opportunities").select("name").eq("id", svLink!.opportunity_id).maybeSingle();
        return { tipo: "Opportunità", nome: data?.name || "Opportunità", to: "/azienda/marketing/opportunita" };
      }
      if (svLink!.contact_id) {
        const { data } = await db.from("marketing_contacts").select("first_name, last_name").eq("id", svLink!.contact_id).maybeSingle();
        return { tipo: "Contatto", nome: nomePersona(data) || "Contatto", to: "/azienda/marketing/contatti" };
      }
      const { data } = await db.from("profiles").select("first_name, last_name").eq("id", svLink!.client_id).maybeSingle();
      return { tipo: "Cliente", nome: nomePersona(data) || "Cliente", to: null };
    },
  });

  // L'ultima versione del server con cui i campi sono allineati: distingue ciò che ho cambiato io
  // da ciò che ha cambiato un collega.
  const vista = useRef<{ id: string; header: Record<string, unknown>; notes: string } | null>(null);
  useEffect(() => {
    if (!detail) return;
    const header = detail.survey.header_data ?? {};
    const notes = detail.survey.notes ?? "";
    const prima = vista.current?.id === detail.survey.id ? vista.current : null;
    vista.current = { id: detail.survey.id, header, notes };
    setHeaderData((mia) => (prima ? unisciIntestazione(mia, prima.header, header) : header));
    setGeneralNotes((mie) => (prima && mie !== prima.notes ? mie : notes));
    if (ripreso || detail.survey.client_signature_at || detail.survey.status === "signed") return;
    setRipreso(true);
    const rimaste = chiave ? leggiModifiche(chiave) : null;
    if (!rimaste) return;
    setHeaderData({ ...header, ...rimaste.header });
    setGeneralNotes(noteRiprese(rimaste, notes));
    for (const [areaId, patch] of Object.entries(rimaste.areas)) editArea(areaId, patch);
  }, [detail]); // eslint-disable-line react-hooks/exhaustive-deps -- Si riprende una volta sola, alla prima lettura.

  const daTenere = useMemo(() => detail && telefono ? modificheDaTenere(
    { header: headerData, notes: generalNotes, areas: areaDrafts },
    { header: detail.survey.header_data ?? {}, notes: detail.survey.notes ?? "", areas: detail.areas },
  ) : null, [detail, telefono, headerData, generalNotes, areaDrafts]);
  useEffect(() => {
    // Prima di aver ripreso le modifiche rimaste non si tocca la copia: la cancellerebbe.
    if (!chiave || !ripreso) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- L'esito della scrittura si conosce solo qui.
    setAlSicuro(scriviModifiche(chiave, daTenere));
    if (!daTenere) setFallito(false);
  }, [chiave, ripreso, daTenere]);
  useEffect(() => {
    if (!telefono || !daTenere) return;
    const riprova = () => setTentativo((n) => n + 1);
    window.addEventListener("online", riprova);
    const ogni = setInterval(riprova, 20_000);
    return () => { window.removeEventListener("online", riprova); clearInterval(ogni); };
  }, [telefono, daTenere]);
  useEffect(() => {
    if (!tentativo || pendingWrites > 0) return;
    for (const [areaId, patch] of areaDraftsRef.current) updateAreaMut.mutate({ id: areaId, patch });
  }, [tentativo]); // eslint-disable-line react-hooks/exhaustive-deps -- Un giro per ogni tentativo.

  // Avvisa l'utente se prova a chiudere la tab/scheda mentre c'è del salvataggio
  // in corso O modifiche locali non ancora propagate (header debounced)
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      const headerDirty = detail
        ? (!sameSurveyJson(headerData, detail.survey.header_data ?? {})
          || generalNotes !== (detail.survey.notes ?? ""))
        : false;
      if (telefono && alSicuro) return;
      if (pendingWrites > 0 || areaDrafts.size > 0 || autoSaveStatus === "saving" || headerDirty) {
        e.preventDefault();
        // Browser moderni ignorano il testo; basta returnValue
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [pendingWrites, areaDrafts.size, autoSaveStatus, headerData, generalNotes, detail, telefono, alSicuro]);

  // Auto-save header (debounced 600ms)
  useEffect(() => {
    if (!detail || !id || detail.survey.client_signature_at || detail.survey.status==="signed") return;
    const timer = setTimeout(async () => {
      const headerChanged = !sameSurveyJson(headerData, detail.survey.header_data ?? {});
      const notesChanged = generalNotes !== (detail.survey.notes ?? "");
      if (!headerChanged && !notesChanged) return;
      setAutoSaveStatus("saving");
      try {
        // Solo il campo cambiato: l'altro può averlo appena scritto un collega.
        await updateSurvey(id, {
          ...(headerChanged && { header_data: headerData }),
          ...(notesChanged && { notes: generalNotes }),
        });
        if (vista.current?.id === id) vista.current = { id, header: headerData, notes: generalNotes };
        setAutoSaveStatus("saved");
        qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
      } catch {
        setAutoSaveStatus("error");
        setFallito(true);
        // Da telefono lo dice la riga in cima, che resta: qui si riprova ogni venti secondi.
        if (!telefono) toast.error(tr("Errore nel salvataggio automatico delle note"));
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [headerData, generalNotes, id, detail, qc, tr, telefono, tentativo]);

  // Riporta l'indicatore a "idle" 2.5s dopo "saved" (UX pulita)
  useEffect(() => {
    if (autoSaveStatus !== "saved") return;
    const t = setTimeout(() => setAutoSaveStatus("idle"), 2500);
    return () => clearTimeout(t);
  }, [autoSaveStatus]);

  const updateStatusMut = useMutation({
    mutationFn: async (status: string) => {
      if (!id) return;
      if (access.field && status === "completed") return submitFieldSurvey(id);
      const patch: Record<string, string | null> = { status };
      const now = new Date().toISOString();
      if (status === "in_progress" && !detail?.survey.started_at) patch.started_at = now;
      if (status === "completed" && !detail?.survey.completed_at) patch.completed_at = now;
      await updateSurvey(id, patch);
      await logActivity(id, `status_change:${status}`);
    },
    onSuccess: () => {
      toast.success(tr("Stato aggiornato"));
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
      qc.invalidateQueries({ queryKey: ["sopralluoghi-list"] });
      qc.invalidateQueries({ queryKey: ["field-survey-access"] });
      qc.invalidateQueries({ queryKey: ["field-surveys"] });
    },
    onError: (e) => toast.error(tr("Aggiornamento stato fallito"), { description: String(e) }),
  });

  const addAreaMut = useMutation({
    mutationFn: async () => {
      if (!id || !detail) return;
      const nextPos = detail.areas.length;
      const suggestion = detail.template.schema.area_definition?.name_suggestions?.[nextPos] ?? "";
      return addArea(id, { name: suggestion || `${detail.template.area_label} ${nextPos + 1}`, position: nextPos });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (e) => toast.error(tr("Aggiunta area fallita"), { description: String(e) }),
  });

  const updateAreaMut = useMutation({
    mutationKey: ["sopralluogo-autosave", id],
    scope: { id: `sopralluogo-aree:${effectiveCompany?.id}:${id}` },
    mutationFn: async ({ id: areaId, patch }: { id: string; patch: Partial<SurveyAreaRow> }) => {
      await updateArea(areaId, patch);
    },
    onMutate: () => {
      // Reset stato "error" precedente quando si parte con una nuova mutazione
      setAutoSaveStatus("saving");
    },
    onSuccess: (_, input) => {
      setAutoSaveStatus("saved");
      qc.setQueriesData({ queryKey: ["sopralluogo", id] }, (old: import("@/lib/api/surveys").SurveyDetail | undefined) => old?.survey.company_id === effectiveCompany?.id ? { ...old, areas: old.areas.map((a) => a.id === input.id ? { ...a, ...input.patch } : a) } : old);
      if (areaDraftsRef.current.get(input.id) === input.patch) {
        areaDraftsRef.current.delete(input.id);
        setAreaDrafts(new Map(areaDraftsRef.current));
      }
      if (areaDraftsRef.current.size === 0) void qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (err) => {
      console.error("[sopralluogo] autosave mutation failed", err);
      setAutoSaveStatus("error");
      setFallito(true);
      if (!telefono) toast.error(tr("Salvataggio fallito"), { description: tr("Riprovo automaticamente al prossimo input") });
    },
  });

  function editArea(areaId: string, patch: Partial<SurveyAreaRow>) {
    const area = detail?.areas.find((a) => a.id === areaId);
    if (!area) return;
    const current = { ...area, ...areaDraftsRef.current.get(areaId) };
    const next = mergeSurveyAreaEdit(current, patch);
    areaDraftsRef.current.set(areaId, next);
    setAreaDrafts(new Map(areaDraftsRef.current));
    updateAreaMut.mutate({ id: areaId, patch: next });
  }

  const deleteAreaMut = useMutation({
    mutationFn: deleteArea,
    onSuccess: () => {
      toast.success(tr("Area eliminata"));
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (e) => toast.error(tr("Eliminazione area fallita"), { description: String(e) }),
  });

  const addElementMut = useMutation({
    mutationFn: async ({ areaId, elementType }: { areaId: string; elementType: string }) => {
      if (!id || !detail) return;
      const existing = detail.elements.filter((e) => e.area_id === areaId);
      return addElement(id, areaId, {
        element_type: elementType,
        position: existing.length,
      });
    },
    onSuccess: (created) => {
      if(created) {
        qc.setQueriesData({queryKey:["sopralluogo",id]},(old: import("@/lib/api/surveys").SurveyDetail|undefined)=>old&&old.survey.company_id===effectiveCompany?.id?{...old,elements:old.elements.some(e=>e.id===created.id)?old.elements:[...old.elements,created]}:old);
        setEditingElement(created);
      }
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (e) => toast.error(tr("Aggiunta elemento fallita"), { description: String(e) }),
  });


  const deleteElementMut = useMutation({
    mutationFn: deleteElement,
    onSuccess: () => {
      toast.success(tr("Elemento eliminato"));
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (e) => toast.error(tr("Eliminazione fallita"), { description: String(e) }),
  });

  // Duplica un elemento (mutation con feedback errore — prima era addElement diretto)
  const duplicateElementMut = useMutation({
    mutationKey: ["sopralluogo-autosave", id],
    mutationFn: async (input: {
      areaId: string;
      elementType: string;
      values: Record<string, unknown> | null | undefined;
      quantity: number | null | undefined;
      position: number;
    }) => {
      if (!id || !detail || !effectiveCompany?.id || detail.survey.company_id !== effectiveCompany.id || detail.survey.client_signature_at || detail.survey.status === "signed") throw new Error("Sopralluogo non modificabile.");
      const sourceType = detail.template.schema.element_types.find((t) => t.key === input.elementType);
      if (!sourceType) throw new Error("Tipo di elemento non disponibile.");
      return addElement(id, input.areaId, {
        element_type: input.elementType,
        values: copySurveyValues(sourceType, input.values ?? {}, "all") as SurveyElementRow["values"],
        quantity: 1,
        position: input.position,
      });
    },
    onSuccess: () => {
      toast.success(tr("Elemento duplicato"));
      qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
    },
    onError: (e) => toast.error(tr("Duplicazione fallita"), { description: String(e) }),
  });

  // Calcolo % completamento (campi obbligatori header + area + element + foto)
  const completionPct = useMemo(() => detail ? surveyCompletion({...detail,survey:{...detail.survey,header_data:headerData}}) : 0, [detail,headerData]);

  const onMediaChange = () => {
    qc.invalidateQueries({ queryKey: ["sopralluogo", id] });
  };

  const unsaved=!!detail && (!sameSurveyJson(headerData,detail.survey.header_data ?? {}) || generalNotes!==(detail.survey.notes ?? "") || areaDrafts.size>0 || pendingWrites>0 || autoSaveStatus==="saving" || autoSaveStatus==="error" || addAreaMut.isPending || deleteAreaMut.isPending || addElementMut.isPending || deleteElementMut.isPending);
  // Da telefono si può uscire anche senza linea: le modifiche sono già al sicuro e partono alla riapertura.
  const trattieni = telefono && alSicuro ? [addAreaMut, deleteAreaMut, addElementMut, deleteElementMut].some((m) => m.isPending && !m.isPaused) : unsaved;
  useImperativeHandle(ref,()=>({requestClose(close) {
    if (trattieni) { toast.warning(tr("Attendi il salvataggio del rilievo o correggi l'errore prima di chiudere.")); return; }
    close();
  }}),[trattieni, tr]);

  if (isLoading) {
    return (
      <div className="container mx-auto p-4 space-y-3">
        <Skeleton className="h-12" />
        <Skeleton className="h-32" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (isError || !detail) {
    return (
      <div className="container mx-auto p-4">
        <div className="mx-auto max-w-md rounded-xl border border-red-200 dark:border-red-900/40 bg-card p-6 sm:p-10 text-center">
          <AlertCircle className="h-10 w-10 mx-auto mb-3 text-red-500/70" />
          <p className="font-semibold mb-1">
            {isError ? tr("Impossibile caricare il sopralluogo") : tr("Sopralluogo non trovato")}
          </p>
          <p className="text-sm text-muted-foreground mb-4">
            {isError
              ? tr("Si è verificato un errore. Controlla la connessione e riprova.")
              : tr("Il sopralluogo potrebbe essere stato eliminato o il link non è più valido.")}
          </p>
          <div className="flex items-center justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => embedded ? onBack() : navigate("/azienda/sopralluoghi")}>
              {tr("Torna alla lista")}
            </Button>
            {isError && (
              <Button size="sm" className="" onClick={() => refetch()}>
                {tr("Riprova")}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { survey, template, areas, elements, media } = detail;
  if(survey.client_signature_at || survey.status==="signed") return <SurveyWorkspace surveyId={id} expectedOrderId={expectedOrderId} embedded={embedded}/>;
  const statusCfg = STATUS_LABEL[survey.status] ?? STATUS_LABEL.draft;

  // La mossa ovvia, in chiaro. Prima l'unico modo di avviare un sopralluogo
  // era aprire una tendina di 8 stati in gergo interno ("Revisionato",
  // "Convertito") e indovinare "In corso": nessuno dei sopralluoghi creati è
  // mai stato avviato. La tendina resta per i casi fuori percorso.
  const prossimoPasso: { stato: string; etichetta: string } | null =
    survey.status === "draft"       ? { stato: "in_progress", etichetta: tr("Inizia sopralluogo") }
  : survey.status === "in_progress" ? { stato: "completed",   etichetta: access.field ? tr("Consegna all’ufficio") : tr("Invia in revisione") }
  : null;
  // Da telefono, nella pagina dell'ufficio: la testata di tutte le pagine; stato, salvataggio e passo restano in cima.
  const daPagina = telefono && !embedded && !access.field;
  const comandi = <>
            <SurveyPdfTools detail={detail} companyName={effectiveCompany?.name || "Azienda"} references={references.data} disabled={unsaved||references.isPending}/>
            {!access.field && <Button variant="outline" className="min-h-10 rounded-xl gap-2" onClick={()=>navigate(`/azienda/sopralluoghi/${id}/firma`)} disabled={unsaved}><FileSignature className="h-4 w-4"/>{tr("Firma")}</Button>}
            {!access.field && <DocumentoDalRilievo detail={detail} disabled={unsaved} />}
            {!access.field && <TecnicoDalCommerciale survey={survey} disabled={unsaved} />}
            {!access.field && <Button variant="ghost" className="min-h-10 rounded-xl gap-2" disabled={aiSummaryMut.isPending||unsaved} onClick={()=>aiSummaryMut.mutate()}>{aiSummaryMut.isPending?<Loader2 className="h-4 w-4 animate-spin"/>:<Sparkles className="h-4 w-4"/>}{tr("Riassunto AI")}</Button>}
            {!access.field && <NuovaAttivitaCollegata kind="surveys" id={id} className="min-h-10 rounded-xl max-sm:w-10" />}
  </>;
  // Media a livello sopralluogo (né area né elemento): foto generali + audio generale.
  const daCompletare = elements.filter((e) => !e.is_complete).length;
  const consegna = () => setConfirmDialog({title:tr("Consegnare il rilievo alla revisione?"),description:tr("La compilazione risulta al {pct}%. I dati mancanti restano segnalati. Dopo la consegna l’operatore non potrà modificare finché l’ufficio non restituisce il rilievo.",{pct:completionPct}),onConfirm:()=>updateStatusMut.mutate("completed"),action:tr("Consegna all’ufficio")});
  // Da telefono gli stati fuori percorso stanno nel «⋯», non in una tendina sempre in vista.
  const altriStati = !access.field && !["completed", "reviewed"].includes(survey.status)
    ? (["draft", "archived", "cancelled"] as const).filter((s) => s !== survey.status).map((s) => ({
        etichetta: tr(s === "draft" ? "Riporta in bozza" : s === "archived" ? "Archivia il sopralluogo" : "Annulla il sopralluogo"),
        icona: s === "draft" ? RotateCcw : s === "archived" ? Archive : Ban,
        disabled: updateStatusMut.isPending || unsaved,
        onSelect: () => s === "draft" ? updateStatusMut.mutate(s) : setConfirmDialog({
          title: tr(s === "archived" ? "Archiviare il sopralluogo?" : "Annullare il sopralluogo?"),
          description: tr("Le misure e le foto restano. Potrai riportarlo in bozza."),
          onConfirm: () => updateStatusMut.mutate(s), action: tr("Conferma"),
        }),
      }))
    : [];
  const conBozza = (elementId: string) => {
    if (!telefono || !user?.id || !effectiveCompany?.id) return false;
    try { return !!readSurveyDraft(window.localStorage, surveyDraftKey({ userId: user.id, companyId: effectiveCompany.id, surveyId: id, elementId })); } catch { return false; }
  };
  const passoTelefono = (dove: "draft" | "in_progress") => telefono && prossimoPasso && survey.status === dove && (
    <Button className="min-h-12 w-full gap-2 rounded-xl text-base" disabled={updateStatusMut.isPending || unsaved} onClick={() => dove === "draft" ? updateStatusMut.mutate("in_progress") : consegna()}>
      {updateStatusMut.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}{prossimoPasso.etichetta}
    </Button>
  );
  const generalMedia = media.filter((m) => !m.area_id && !m.element_id);


  return (
    <div className="pb-8">
      {daPagina && <TestataScheda titolo={template.name} icona={ClipboardList} azioni={comandi}
        indietro={{ etichetta: tr("Torna al riepilogo"), disabled: trattieni, onClick: onBack }}
        altre={[{ etichetta: tr("Assegna"), icona: UserPlus, onSelect: () => setAssignDialogOpen(true) }, ...altriStati]} />}
      {telefono && <>
        <div className="sticky top-0 z-30 border-b bg-background px-3 pb-2 pt-3">
          <div className="flex items-center gap-2">
            {!daPagina && <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" onClick={onBack} disabled={trattieni} aria-label={tr("Torna al riepilogo")}><ArrowLeft className="h-5 w-5" /></Button>}
            <span className="font-mono text-sm font-semibold">{survey.code}</span>
            <TipoSopralluogoBadge tipo={(survey as { tipo?: string | null }).tipo} />
            <span className="ms-auto text-[13px] font-medium tabular-nums text-muted-foreground">
              {daCompletare ? tr("{n} da completare", { n: daCompletare }) : tr("Compilato al {pct}%", { pct: completionPct })}
            </span>
          </div>
          <StatoRilievoTelefono surveyId={id} alSicuro={alSicuro} daSalvare={!!daTenere && fallito}
            salvando={autoSaveStatus === "saving" || pendingWrites > 0 || (!!daTenere && !fallito)} onRiprova={() => setTentativo((n) => n + 1)} />
          <Progress value={completionPct} className="h-1.5" />
        </div>
        <div className="space-y-2 px-3 pt-3 empty:hidden">
          {passoTelefono("draft")}
          {!daPagina && <div className="flex flex-wrap items-center gap-2">{comandi}</div>}
        </div>
      </>}
      {/* Sticky header */}
      {!telefono && <div className="sticky top-0 z-30 bg-background border-b">
        <div className="container mx-auto p-3 flex items-center gap-3 flex-wrap">
          {!daPagina && <Button variant="ghost" size="sm" onClick={onBack} disabled={unsaved} aria-label={tr("Torna al riepilogo")}>
            <ArrowLeft className="h-4 w-4" />
            <span className="ml-1 hidden sm:inline">{tr("Riepilogo")}</span>
          </Button>}
          <div className={cn("flex-1 min-w-0", daPagina && "flex-none basis-full")}>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm font-semibold">{survey.code}</span>
              <TipoSopralluogoBadge tipo={(survey as { tipo?: string | null }).tipo} />
              <Badge variant="outline" className={cn("text-[10px]", statusCfg.color)}>
                {tr(statusCfg.label)}
              </Badge>
              {(autoSaveStatus === "saving" || pendingWrites > 0) && <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> {tr("Salvataggio…")}</span>}
              {autoSaveStatus === "saved" && pendingWrites === 0 && <span className="text-[10px] text-emerald-600 flex items-center gap-1"><Save className="h-3 w-3" /> {tr("Salvato")}</span>}
              {autoSaveStatus === "error" && <span className="text-[10px] text-rose-600">{tr("Errore salvataggio")}</span>}
            </div>
            <p dir="auto" className="text-xs text-muted-foreground truncate">
              {!daPagina && <>{template.name} · </>}{survey.address ?? tr("Indirizzo non specificato")}
            </p>
          </div>
          {!access.field && !daPagina && <Button
            variant="outline" size="sm"
            onClick={() => setAssignDialogOpen(true)}
            className="gap-1.5 h-8"
            title={tr("Assegna")}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{tr("Assegna")}</span>
          </Button>}
          {prossimoPasso && (
            <Button
              size="sm"
              className="h-8 gap-1.5"
              disabled={updateStatusMut.isPending || unsaved}
              onClick={() => prossimoPasso.stato === "completed" ? consegna() : updateStatusMut.mutate(prossimoPasso.stato)}
            >
              {updateStatusMut.isPending
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : <CheckCircle2 className="h-3.5 w-3.5" />}
              {prossimoPasso.etichetta}
            </Button>
          )}
          {!access.field && !["completed","reviewed"].includes(survey.status) && <Select value={survey.status} onValueChange={(v) => updateStatusMut.mutate(v)}>
            <SelectTrigger className="w-32 h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_LABEL).filter(([key])=>key!=="reviewed").map(([k, v]) => (
                <SelectItem key={k} value={k}>{tr(v.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>}
        </div>
        <div className="px-3 pb-2">
          <div className="mb-3 flex flex-wrap items-center gap-2 empty:hidden">
            {!daPagina && comandi}
            {unsaved&&<span className="text-xs text-orange-800">{tr("Attendi il salvataggio prima di esportare o uscire.")}</span>}
          </div>
          <div className="flex items-center gap-2">
            <Progress value={completionPct} className="flex-1 h-1.5" />
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {daCompletare
                ? tr("{n} elementi su {totale} da completare", { n: daCompletare, totale: elements.length })
                : tr("Compilato al {pct}%", { pct: completionPct })}
            </span>
          </div>
        </div>
      </div>}

      <div className="container mx-auto p-3 md:p-4 space-y-3 max-w-4xl">
        <SurveyOfficeReview detail={detail}/>
        {/* Address quick info */}
        {(survey.address || survey.scheduled_at || riferitoA) && (
          <Card>
            <CardContent className="p-3 flex items-center gap-3 flex-wrap text-xs">
              {riferitoA && (
                riferitoA.to ? (
                  <Link to={riferitoA.to} className="flex items-center gap-1 text-orange-600 hover:underline">
                    {riferitoA.tipo === "Opportunità" ? <Target className="h-3 w-3" /> : <UserRound className="h-3 w-3" />}
                    {tr(riferitoA.tipo)}: <span dir="auto">{riferitoA.nome}</span>
                  </Link>
                ) : (
                  <span className="flex items-center gap-1">
                    <UserRound className="h-3 w-3 text-orange-600" />
                    {tr(riferitoA.tipo)}: <span dir="auto">{riferitoA.nome}</span>
                  </span>
                )
              )}
              {survey.address && (
                <span dir="auto" className="flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-orange-600" />
                  {surveyAddress(survey)}
                </span>
              )}
              {survey.scheduled_at && (
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-orange-600" />
                  {tr("{data} alle {ora}", { data: format(new Date(survey.scheduled_at), "d MMM yyyy", { locale: dateFnsCampo() }), ora: format(new Date(survey.scheduled_at), "HH:mm") })}
                </span>
              )}
              {!access.field && survey.order_id && (
                <Link
                  to={`/azienda/ordini/${survey.order_id}`}
                  className="flex items-center gap-1 max-md:min-h-11 text-primary hover:underline"
                >
                  <ClipboardList className="h-3 w-3" />
                  {tr("Vedi commessa")}
                </Link>
              )}
            </CardContent>
          </Card>
        )}

        {/* Header sezioni template */}
        {(template.schema.header_schema ?? []).map((section) => (
          <SectionRenderer
            key={section.key}
            section={section}
            values={headerData}
            onChange={(k, v) => setHeaderData((prev) => ({ ...prev, [k]: v }))}
          />
        ))}

        {!access.field && <RigheDelRilievo surveyId={survey.id} orderId={survey.order_id} />}
        {survey.order_id && (
          <PosizioniCommessaPanel
            surveyId={survey.id}
            schema={((survey as { template_schema_snapshot?: TemplateSchema | null }).template_schema_snapshot ?? template.schema) as TemplateSchema}
            canEdit
          />
        )}

        {/* Aree */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <MapPin className="h-4 w-4 text-orange-600" />
              {template.area_label_plural}
            </h2>
            <span className="text-xs text-muted-foreground">{areas.length} {areas.length === 1 ? template.area_label.toLowerCase() : template.area_label_plural.toLowerCase()}</span>
          </div>

          {areas
            .sort((a, b) => a.position - b.position)
            .map((area) => (
              <AreaCard
                key={area.id}
                area={{ ...area, ...areaDrafts.get(area.id) }}
                areaDefinition={template.schema.area_definition}
                elementTypes={template.schema.element_types ?? []}
                elements={elements.filter((e) => e.area_id === area.id)}
                media={media}
                surveyId={survey.id}
                onAreaChange={editArea}
                onAreaDelete={() => {
                  setConfirmDialog({
                    title: tr("Eliminare \"{nome}\"?", { nome: area.name }),
                    description: tr("Verranno eliminati anche tutti gli elementi e le foto di questa area. L'azione non è reversibile."),
                    onConfirm: () => deleteAreaMut.mutate(area.id),
                    elimina: true,
                  });
                }}
                conBozza={conBozza}
                onElementAdd={(elType) => addElementMut.mutate({ areaId: area.id, elementType: elType })}
                onElementOpen={(eid)=>setEditingElement(elements.find(e=>e.id===eid)??null)}
                onElementDuplicate={(eid) => {
                  const orig = elements.find((e) => e.id === eid);
                  if (!orig) return;
                  duplicateElementMut.mutate({
                    areaId: area.id,
                    elementType: orig.element_type,
                    values: orig.values,
                    quantity: orig.quantity,
                    position: elements.filter((e) => e.area_id === area.id).length,
                  });
                }}
                onElementDelete={(eid) => {
                  setConfirmDialog({
                    title: tr("Eliminare questo elemento?"),
                    description: tr("Verranno eliminate anche tutte le foto associate. L'azione non è reversibile."),
                    onConfirm: () => deleteElementMut.mutate(eid),
                    elimina: true,
                  });
                }}
                onMediaAdded={onMediaChange}
                onMediaDeleted={onMediaChange}
              />
            ))}

          <Button
            variant="outline"
            onClick={() => addAreaMut.mutate()}
            disabled={addAreaMut.isPending || (telefono && !inLinea)}
            className="min-h-11 w-full gap-2 border-dashed border-2 border-border hover:bg-muted/50"
          >
            {addAreaMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {tr("Aggiungi {area}", { area: template.area_label.toLowerCase() })}
          </Button>
          {telefono && !inLinea && <p className="text-[13px] text-muted-foreground">{tr("Per aggiungere serve la linea. Foto, note e misure si possono scrivere lo stesso.")}</p>}
        </div>

        {/* Note generali */}
        <Card>
          <CardHeader className="p-3 pb-2">
            <CardTitle className="text-sm">{tr("Note generali")}</CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0 space-y-3">
            <Textarea
              value={generalNotes}
              onChange={(e) => setGeneralNotes(e.target.value)}
              placeholder={tr("Osservazioni, vincoli, contesto…")}
              rows={3}
            />
            {(template.schema.general_required_photos?.length ?? 0) > 0 && (
              <PhotoChecklist
                items={template.schema.general_required_photos}
                surveyId={survey.id}
                media={generalMedia}
                onMediaAdded={onMediaChange}
                onMediaDeleted={onMediaChange}
              />
            )}
            <FreePhotoUpload
              surveyId={survey.id}
              media={generalMedia}
              onMediaAdded={onMediaChange}
              onMediaDeleted={onMediaChange}
              label={tr("Foto generali")}
            />
            <AudioRecorder
              surveyId={survey.id}
              existingAudio={generalMedia.find((m) => m.type === "audio") ?? null}
              onAudioAdded={onMediaChange}
              onAudioDeleted={onMediaChange}
              autoTranscribe
            />
          </CardContent>
        </Card>

        {/* Firma cliente */}
        {survey.client_signature_url ? (
          <Card className="border-violet-200 bg-violet-50/30">
            <CardContent className="p-3 flex items-center gap-3">
              <FileSignature className="h-5 w-5 text-violet-600" />
              <div className="flex-1">
                <p className="text-sm font-semibold">{tr("Firmato dal cliente")}</p>
                <p dir="auto" className="text-[11px] text-muted-foreground">
                  {survey.client_signature_name ?? tr("Firmatario non specificato")}
                  {survey.client_signature_at && ` · ${format(new Date(survey.client_signature_at), "d MMM yyyy HH:mm", { locale: dateFnsCampo() })}`}
                </p>
              </div>
              <img loading="lazy"
                src={survey.client_signature_url}
                alt={tr("Firma cliente")}
                className="h-12 border rounded bg-white"
              />
            </CardContent>
          </Card>
        ) : null}
        {passoTelefono("in_progress")}
      </div>

      <SurveyAssignDialog
        surveyId={survey.id}
        open={assignDialogOpen}
        onOpenChange={setAssignDialogOpen}
      />
      {editingElement&&<SurveyElementEditDialog key={editingElement.id} detail={detail} element={editingElement} onNextElement={setEditingElement} onClose={()=>setEditingElement(null)}/>}

      {/* Confirm dialog (sostituisce confirm() nativo) */}
      <AlertDialog open={!!confirmDialog} onOpenChange={(o) => !o && setConfirmDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDialog?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirmDialog?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className={confirmDialog?.elimina ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
              onClick={() => {
                confirmDialog?.onConfirm();
                setConfirmDialog(null);
              }}
            >
              {confirmDialog?.action || tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* AI Summary panel */}
      {aiSummary && (
        <div className="container mx-auto p-3 md:p-4 max-w-4xl mb-20">
          <Card className="bg-card">
            <CardHeader className="p-3 pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                {tr("Riassunto AI")}
              </CardTitle>
              <Button
                variant="ghost" size="icon" onClick={() => setAiSummary(null)}
                className="h-9 w-9" aria-label={tr("Chiudi")}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="p-3 pt-0 space-y-3 text-sm">
              {aiSummary.summary && (
                <p className="leading-relaxed">{aiSummary.summary}</p>
              )}
              {aiSummary.estimated_complexity && (
                <Badge variant="outline" className={
                  aiSummary.estimated_complexity === "alta" ? "bg-rose-100 text-rose-700" :
                  aiSummary.estimated_complexity === "media" ? "bg-orange-100 text-orange-700" :
                  "bg-emerald-100 text-emerald-700"
                }>
                  {tr("Complessità: {livello}", { livello: tr(aiSummary.estimated_complexity) })}
                </Badge>
              )}
              {Array.isArray(aiSummary.key_dimensions) && aiSummary.key_dimensions.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-foreground mb-1">{tr("Misure chiave")}</p>
                  <ul className="space-y-0.5 text-xs">
                    {aiSummary.key_dimensions.map((d: { label: string; value: string }, i: number) => (
                      <li key={i}><span className="font-medium">{d.label}:</span> {d.value}</li>
                    ))}
                  </ul>
                </div>
              )}
              {Array.isArray(aiSummary.complications) && aiSummary.complications.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-foreground mb-1">{tr("Criticità")}</p>
                  <ul className="space-y-0.5 text-xs">
                    {aiSummary.complications.map((c: string, i: number) => (
                      <li key={i} className="flex items-start gap-1.5"><span className="text-orange-600">•</span> {c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {Array.isArray(aiSummary.recommended_actions) && aiSummary.recommended_actions.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-foreground mb-1">{tr("Azioni consigliate")}</p>
                  <ul className="space-y-0.5 text-xs">
                    {aiSummary.recommended_actions.map((a: string, i: number) => (
                      <li key={i} className="flex items-start gap-1.5"><span className="text-primary">•</span> {a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

    </div>
  );
});

