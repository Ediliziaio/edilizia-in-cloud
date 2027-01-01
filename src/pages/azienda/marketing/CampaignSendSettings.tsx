import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { CampaignReview, PersonalizedPreview } from "@/components/email-marketing/CampaignReview";
import { SavedSegments } from "@/components/email-marketing/SavedSegments";
import { useDebounce } from "@/hooks/useDebounce";
import { applyAudience, readAudience } from "../../../../supabase/functions/send-email-campaign/policy";
import { checkFiles, fileDigest, filePath, readFiles, type CampaignFile } from "../../../../supabase/functions/_shared/campaignAttachments";
import { campaignCost } from "../../../../supabase/functions/_shared/campaignCost";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";
import { useState, useRef } from "react";
import DOMPurify from "dompurify";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent,
  DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Loader2,
  Mail,
  Monitor,
  Paperclip,
  Send,
  Smartphone,
  Users,
  X,
} from "lucide-react";

import { Slider } from "@/components/ui/slider";
import { CampaignAbResults } from "@/components/email-marketing/CampaignAbResults";
import { EmailCreditsBanner } from "@/components/email-marketing/EmailCreditsBanner";
import { useEmailMarketingBase } from "@/components/email-marketing/useEmailMarketingBase";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isValidEmail = (value: string) => EMAIL_RE.test(value.trim());
const toDatetimeLocal = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
};
const toIsoOrNull = (value: string) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const isFutureDatetime = (value: string) => {
  const iso = toIsoOrNull(value);
  return !!iso && new Date(iso).getTime() > Date.now();
};
const hasUnsubscribeToken = (html?: string | null) => /\{\{\s*unsubscribe_url\s*\}\}/.test(html || "");


export default function CampaignSendSettings() {
  const access = useMarketingEmailAccess();
  const { id } = useParams();
  const { effectiveCompany: company } = useAuth();
  const tr = useT();
  const { data: campaign, isLoading, refetch } = useQuery({
    queryKey: ["campaign-send-settings", id, company?.id, access.key],
    refetchOnWindowFocus: false,
    enabled: !!id && !!company?.id && access.list,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_campaigns")
        .select("*")
        .eq("id", id!)
        .eq("company_id", company!.id)
        .single();
      if (error) throw error;
      return data;
    },
  });

  if (!access.loading && !access.list) return <p>{tr("Accesso negato")}</p>;
  if (isLoading || access.loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!campaign) return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-muted-foreground">{tr("Campagna non trovata")}</p>
      <Button onClick={() => refetch()}>{tr("Riprova")}</Button>
    </div>
  );
  return <CampaignForm key={company?.id + ":" + campaign.id} campaign={campaign} />;
}

function CampaignForm({campaign}: {campaign: Tables<"email_campaigns">}) {
  const access = useMarketingEmailAccess();
  const version = useRef(campaign.updated_at);
  const raw = campaign.segment_json;
  const seg = (() => {
    try { return readAudience(raw); } catch { return null; }
  })();
  const tr = useT();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const emailBase = useEmailMarketingBase();
  const qc = useQueryClient();
  const { effectiveCompany: company, user, role } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [senderName, setSenderName] = useState(campaign.sender_name || "");
  const [senderEmail, setSenderEmail] = useState(campaign.sender_email || "");
  const [subject, setSubject] = useState(campaign.subject || "");
  const [previewText, setPreviewText] = useState(campaign.preview_text || "");
  const [sendMode, setSendMode] = useState(campaign.send_mode || "immediate");
  const [scheduledAt, setScheduledAt] = useState(toDatetimeLocal(campaign.scheduled_at));
  const [trackClicks, setTrackClicks] = useState(campaign.track_clicks || false);
  const [utmTracking, setUtmTracking] = useState(campaign.utm_tracking || false);
  const [autoTag, setAutoTag] = useState(campaign.auto_tag || false);
  const [resendToUnopened, setResendToUnopened] = useState(campaign.resend_to_unopened || false);
  const [recipientMode, setRecipientMode] = useState(raw == null ? "list" : "segment");
  const [tagInput, setTagInput] = useState(Array.isArray(seg?.tags) ? seg.tags.join(", ") : "");
  const [allTags, setAllTags] = useState(seg?.tag_match === "all");
  const [groups, setGroups] = useState<string[]>(() => seg?.groups?.map(g => g.join(", ")) ?? []);
  const parsedGroups = groups.map(group => [...new Set(group.split(",").map(tag => tag.trim()).filter(Boolean))]);
  const [showSample, setShowSample] = useState(false);
  const settledInput = useDebounce(JSON.stringify([tagInput, groups]));
  const editing = recipientMode === "segment" && settledInput !== JSON.stringify([tagInput, groups]);
  const segmentTags = [...new Set(tagInput.split(",").map(tag => tag.trim()).filter(Boolean))];
  const [segmentSource, setSegmentSource] = useState(typeof seg?.source === "string" ? seg.source : "");
  const [segmentContactType, setSegmentContactType] = useState(typeof seg?.contact_type === "string" ? seg.contact_type : "");
  const [additionalOpen, setAdditionalOpen] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);

  // New state for 3 features
  const [attachedFiles, setAttachedFiles] = useState<(File | CampaignFile)[]>(() => readFiles(campaign.attachment_manifest));
  const [filesDirty, setFilesDirty] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [testEmailOpen, setTestEmailOpen] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState("");

  // A/B Testing state
  const [abTestEnabled, setAbTestEnabled] = useState(campaign.ab_test_enabled || false);
  const [abSubjectB, setAbSubjectB] = useState(campaign.ab_subject_b || "");
  const [abSplitPercent, setAbSplitPercent] = useState(campaign.ab_split_percent ?? 50);
  const [abWinnerCriteria, setAbWinnerCriteria] = useState(campaign.ab_winner_criteria || "open_rate");
  const [abTestDurationHours, setAbTestDurationHours] = useState(campaign.ab_test_duration_hours ?? 4);

  // I filtri delle campagne precedenti si sommano al segmento scelto.
  const inheritedTags = (() => {
    try { return readAudience(campaign.recipient_filter, true).tags ?? []; }
    catch { return []; } // Il conteggio rifiuta i filtri non validi e impedisce l’invio.
  })();
  const emptySegment = recipientMode === "segment" && (parsedGroups.some(group => !group.length) ||
    (!groups.length && !segmentTags.length && !segmentSource && !segmentContactType));
  const buildSegmentJson = () => {
    if (recipientMode !== "segment") return null;
    return {
      ...(parsedGroups.length ? { groups: parsedGroups } : {}),
      tags: segmentTags.length > 0 ? segmentTags : undefined,
      ...(segmentTags.length && allTags ? { tag_match: "all" as const } : {}),
      source: segmentSource || undefined,
      contact_type: segmentContactType || undefined,
    };
  };

  const audienceKey = ["recipient-count", company?.id, user?.id, campaign.id, campaign.recipient_filter, buildSegmentJson(), access.key, showSample];
  const { data: audience, isError: countError, refetch: retryCount, isFetching: fetching } = useQuery({
    queryKey: audienceKey,
    enabled: !!company?.id && !emptySegment && !editing && !campaign.reinvio_di,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (access.positiveMutation) {
        const { data, error } = await supabase.rpc("authorization_marketing_campaign_recipient_count" as never, {
          _company: company!.id, _campaign: id, _override: access.positiveEdit,
          _segment: access.positiveEdit ? buildSegmentJson() : null,
        } as never);
        if (error || data == null || !Number.isSafeInteger(Number(data))) throw new Error(tr("Verifica non disponibile"));
        return { count: Number(data), sample: [], optedOut: "—", missing: "—" };
      }
      const segment = readAudience(buildSegmentJson());
      const filter = readAudience(campaign.recipient_filter, true);
      const base = (fields: string, head = true) => applyAudience(
        supabase.from("marketing_contacts").select(fields, { count: "exact", head })
          .eq("company_id", company!.id).is("deleted_at", null) as any, segment, filter);
      const eligible = base(showSample ? "id,first_name,last_name,email" : "id", !showSample)
        .eq("unsubscribed", false).not("optout_email", "is", true).not("email", "is", null);
      const [result, optedOut, missing] = await Promise.all([
        (showSample ? eligible.order("id").limit(5) : eligible).abortSignal(signal),
        showSample ? base("id").or("unsubscribed.eq.true,optout_email.eq.true").abortSignal(signal) : null,
        showSample ? base("id").eq("unsubscribed", false).not("optout_email", "is", true).is("email", null).abortSignal(signal) : null,
      ]);
      if (result.error) throw result.error;
      return {
        count: Number(result.count ?? 0),
        sample: (result.data ?? []) as Pick<Tables<"marketing_contacts">, "id" | "first_name" | "last_name" | "email">[],
        optedOut: optedOut?.count ?? "—", missing: missing?.count ?? "—",
      };
    },
  });
  const counting = editing || fetching;
  const estimate = audience?.count;
  const verification = useQuery({
    queryKey: ["email-audience-check", ...audienceKey.slice(0, -1), campaign.updated_at],
    enabled: false, gcTime: 0, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("preview-email-audience", {
        body: { companyId: company?.id, campaignId: campaign.id, segment: buildSegmentJson() },
      });
      if (error || !data || !["candidates", "eligible", "invalid", "duplicates", "suppressed", "alreadySent"]
        .every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)) throw new Error("Verifica non disponibile");
      return data as Record<string, number>;
    },
  });
  const verified = !verification.isError && !verification.isFetching && verification.data?.candidates === estimate
    ? verification.data : undefined;
  const recipientCount = emptySegment || counting || countError || verification.isFetching ? 0 : verified?.eligible ?? estimate ?? 0;

  const quota = useQuery({
    queryKey: ["company-email-quota", company?.id],
    enabled: !!company?.id,
    staleTime: 30000,
    queryFn: async () => {
      const {data,error} = await supabase.rpc("get_company_email_quota", {p_company_id: company!.id});
      if (error) throw error;
      return data;
    },
  });
  const pricing = quota.isError ? null : campaignCost(quota.data, company?.id ?? "", recipientCount);
  const money = (n: number) => n.toLocaleString(intlCampo(), {style:"currency",currency:"EUR",maximumFractionDigits:6});

  // Upload before scheduling. Reusing the same immutable object makes a retry safe.
  const uploadFiles = async () => {
    if (!company?.id) throw new Error("Azienda non disponibile");
    if (access.positiveMutation && (filesDirty || attachedFiles.length)) throw new Error(tr("Gli allegati non sono disponibili per questa operazione."));
    checkFiles(attachedFiles);
    const manifest: CampaignFile[] = [];
    for (const file of attachedFiles) {
      if ("digest" in file) {
        manifest.push(file);
        continue;
      }
      const entry = {name:file.name,size:file.size,digest:await fileDigest(await file.arrayBuffer())};
      const bucket = supabase.storage.from("campaign-attachments");
      const key = filePath(company.id,entry);
      const {error} = await bucket.upload(key, file, {upsert:false});
      if (error) {
        const {data} = await bucket.download(key);
        if (!data || data.size !== file.size || await fileDigest(await data.arrayBuffer()) !== entry.digest)
          throw new Error("Upload fallito: " + file.name);
      }
      manifest.push(entry);
    }
    return manifest;
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!(access.edit)) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      const manifest = await uploadFiles();
      const payload: TablesUpdate<"email_campaigns"> = {
        attachment_manifest: manifest,
        sender_name: senderName || null,
        sender_email: senderEmail || null,
        subject,
        preview_text: previewText || null,
        send_mode: sendMode,
        track_clicks: trackClicks,
        utm_tracking: utmTracking,
        auto_tag: autoTag,
        resend_to_unopened: resendToUnopened,
        scheduled_at: sendMode === "scheduled" && scheduledAt ? toIsoOrNull(scheduledAt) : null,
        segment_json: buildSegmentJson(),
        ab_test_enabled: abTestEnabled,
        ab_subject_b: abTestEnabled ? abSubjectB || null : null,
        ab_split_percent: abTestEnabled ? abSplitPercent : 50,
        ab_winner_criteria: abTestEnabled ? abWinnerCriteria : "open_rate",
        ab_test_duration_hours: abTestEnabled ? abTestDurationHours : 4,
      };
      const { data: saved, error } = await supabase
        .from("email_campaigns")
        .update(payload)
        .eq("id", id!)
        .eq("company_id", company.id)
        .eq("updated_at", version.current)
        .eq("status", campaign.status)
        .in("status", ["draft", "scheduled", "failed"])
        .select("id,updated_at").single();
      if (error) throw error;
      version.current = saved.updated_at;
      setAttachedFiles(manifest);
      setFilesDirty(false);
    },
    onSuccess: () => {
      toast.success(tr("Impostazioni salvate"));

      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      qc.invalidateQueries({queryKey:queryKeys.campaignEditor.sendSettings(id)});
      qc.invalidateQueries({ queryKey: ["campaign-editor", id] });
      qc.invalidateQueries({ queryKey: ["campaign-builder", id] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const sendMut = useMutation({
    mutationFn: async () => {
      if (!(access.send)) throw new Error("Accesso negato");
      if (attachedFiles.length && access.positiveMutation) throw new Error("Gli allegati non sono disponibili per questa operazione.");
      if (!company?.id) throw new Error("Azienda non disponibile");
      if (!isValidEmail(senderEmail)) {
        throw new Error("Email del mittente non valida");
      }
      if (!subject.trim()) throw new Error("Oggetto obbligatorio");
      if (!campaign?.html_content) {
        throw new Error("Contenuto email obbligatorio");
      }
      if (!hasUnsubscribeToken(campaign.html_content)) {
        throw new Error("Inserisci il link di disiscrizione {{unsubscribe_url}} nel footer prima dell'invio");
      }
      if (!verified || emptySegment || recipientCount <= 0) {
        throw new Error("Nessun destinatario valido per questa campagna");
      }
      if (sendMode === "scheduled" && !isFutureDatetime(scheduledAt)) {
        throw new Error("La data di programmazione deve essere futura");
      }
      if (abTestEnabled && !abSubjectB?.trim()) {
        throw new Error("Oggetto variante B obbligatorio per A/B test");
      }

      // Save settings first
      const manifest = await uploadFiles();
      const payload: TablesUpdate<"email_campaigns"> = {
        attachment_manifest: manifest,
        sender_name: senderName || null,
        sender_email: senderEmail,
        subject,
        preview_text: previewText || null,
        send_mode: sendMode,
        track_clicks: trackClicks,
        utm_tracking: utmTracking,
        auto_tag: autoTag,
        resend_to_unopened: resendToUnopened,
        scheduled_at: sendMode === "scheduled" && scheduledAt ? toIsoOrNull(scheduledAt) : null,
        status: sendMode === "scheduled" ? "scheduled" : campaign?.status === "scheduled" ? "draft" : campaign?.status,
        segment_json: buildSegmentJson(),
        ab_test_enabled: abTestEnabled,
        ab_subject_b: abTestEnabled ? abSubjectB || null : null,
        ab_split_percent: abTestEnabled ? abSplitPercent : 50,
        ab_winner_criteria: abTestEnabled ? abWinnerCriteria : "open_rate",
        ab_test_duration_hours: abTestEnabled ? abTestDurationHours : 4,
      };
      if (access.edit) {
        const { data: saved, error: saveError } = await supabase
        .from("email_campaigns")
        .update(payload)
        .eq("id", id!)
        .eq("company_id", company.id)
        .eq("updated_at", version.current)
        .eq("status", campaign.status)
        .in("status", ["draft", "scheduled", "failed"])
        .select("id,updated_at").single();
      if (saveError) throw saveError;
      version.current = saved.updated_at;
      setAttachedFiles(manifest);
      setFilesDirty(false);

      if (sendMode === "scheduled") {
          return { scheduled: true, sent: 0, failed: 0 };
        }
      } else if (sendMode === "scheduled") {
        const { error } = await supabase.rpc(
          "authorization_marketing_campaign_schedule" as never,
          {
            _company: company.id,
            _campaign: id,
            _at: toIsoOrNull(scheduledAt),
          } as never,
        );
        if (error) throw error;
        return { scheduled: true, sent: 0, failed: 0 };
      }

      // Invoke the send-email-campaign edge function
      const { data, error } = await supabase.functions.invoke("send-email-campaign", {
        body: { campaignId: id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (role === "super_admin" && user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id, action: "send_email_campaign", target_type: "email_campaign",
          target_id: id, details: { campaign_id: id, company_id: company?.id, sent: data?.sent, failed: data?.failed },
        });
      }
      return data;
    },
    onSuccess: (data: any) => {
      if (data?.scheduled) {
        toast.success(tr("Campagna programmata correttamente"));
      } else {
        toast.success(tr("Campagna inviata! {inviate} email inviate, {fallite} fallite.", { inviate: data?.sent || 0, fallite: data?.failed || 0 }));
      }
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      qc.invalidateQueries({queryKey:queryKeys.campaignEditor.sendSettings(id)});
      qc.invalidateQueries({ queryKey: ["email-credits-balance"] });
      qc.invalidateQueries({queryKey:["company-email-quota",company?.id]});
      navigate(emailBase);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const testEmailMut = useMutation({
    mutationFn: async () => {
      if (!(access.send)) throw new Error("Accesso negato");
      if (filesDirty) throw new Error("Salva gli allegati prima di inviare la prova.");
      if (!isValidEmail(testEmailAddress)) throw new Error("Inserisci un indirizzo email valido");
      const { data, error } = await supabase.functions.invoke("send-test-email", {
        body: { to: testEmailAddress, campaignId: id },
      });
      // Il motivo vero (es. destinatario fuori dall'azienda) sta nel body.
      if (error) {
        throw new Error(await edgeErrorMessage(error, "Invio del test non riuscito"));
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      toast.success(tr("Email di test inviata!"));
      setTestEmailOpen(false);
      setTestEmailAddress("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    if(access.positiveMutation){toast.error(tr("Gli allegati non sono disponibili per questa operazione."));return;}
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    try {
      checkFiles([...attachedFiles,...files]);
      setAttachedFiles([...attachedFiles,...files]);
      setFilesDirty(true);
    } catch (error) {
      if (error instanceof Error) toast.error(error.message);
    }
  };

  const removeFile = (index: number) => {
    setFilesDirty(true);
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const requiredFields = [
    { target: "senderEmail", label: tr("Email mittente valida"), ok: isValidEmail(senderEmail) },
    { target: "subject", label: tr("Oggetto"), ok: !!subject.trim() },
    { target: "builder", label: tr("Contenuto email"), ok: !!(campaign?.html_content) },
    { target: "builder", label: tr("Link disiscrizione"), ok: hasUnsubscribeToken(campaign?.html_content) },
    { target: "audience", label: tr("Destinatari validi"), ok: recipientCount > 0 },
    ...(sendMode === "scheduled" ? [{ target: "scheduledAt", label: tr("Data programmazione futura"), ok: isFutureDatetime(scheduledAt) }] : []),
    ...(abTestEnabled ? [{ target: "abSubjectB", label: tr("Oggetto variante B"), ok: !!abSubjectB?.trim() }] : []),
  ];
  const locked = !!campaign.reinvio_di || !["draft", "scheduled", "failed"].includes(campaign.status);
  const firstMissing = requiredFields.find(field => !field.ok);
  const goToField = (target: string) => {
    if (target === "builder") {
      const openEditor = () => navigate(`${emailBase}/campagna/${id}/${campaign.json_content ? "builder" : "editor"}`);
      if (campaign.status === "draft") saveMut.mutate(undefined, { onSuccess: openEditor });
      else openEditor();
      return;
    }
    const field = document.getElementById("campaign-" + target);
    field?.scrollIntoView?.({ block: "center" });
    field?.focus({ preventScroll: true });
  };
  const missingCount = requiredFields.filter((f) => !f.ok).length;


  if (access.loading) return <p>{tr("Caricamento...")}</p>;
  if (!access.list) return <p>{tr("Accesso negato")}</p>;


  return (
    <div className="flex flex-col h-screen bg-muted/30">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2 justify-between px-2 md:px-4 py-2 bg-background border-b shrink-0">
        <Button variant="ghost" size="sm" aria-label={tr("Torna al builder")} disabled={saveMut.isPending || sendMut.isPending} onClick={() => goToField("builder")}>
          <ArrowLeft className="h-4 w-4 mr-1" /> <span className="hidden md:inline">{tr("Torna al builder")}</span>
        </Button>
        <div className="order-last flex w-full min-w-0 items-center gap-3 md:order-none md:w-auto md:flex-1">
          <strong className="truncate text-sm">{campaign.name}</strong>
          <span className="text-xs tabular-nums text-muted-foreground">{requiredFields.length - missingCount}/{requiredFields.length}</span>
          {firstMissing && !locked && <button type="button" disabled={saveMut.isPending || sendMut.isPending}
            className="truncate text-xs text-primary underline underline-offset-4" onClick={() => goToField(firstMissing.target)}>
            {tr("Da completare")} · {firstMissing.label}
          </button>}
        </div>
        <div className="flex gap-2">
          {campaign.status !== "scheduled" && <Button variant="outline" size="sm" onClick={() => saveMut.mutate()} disabled={!access.edit || locked || saveMut.isPending || sendMut.isPending}>
            {saveMut.isPending ? tr("Salvataggio...") : tr("Salva")}
          </Button>}
          {/* disabilitato anche su campagne già inviate/in invio: il server
              rifiuta comunque (409), ma la UI non deve invitare al doppio invio */}
          <Button size="sm" onClick={() => { setConfirmSendOpen(true); void verification.refetch(); }}
            disabled={!access.send || locked || saveMut.isPending || sendMut.isPending || missingCount > 0 || ["sending", "sent", "completed"].includes(campaign?.status ?? "")}
            title={["sending", "sent", "completed"].includes(campaign?.status ?? "") ? tr("Campagna già inviata o in invio — duplicala per rispedirla") : undefined}>
            <Send className="h-4 w-4 mr-1" />
            {sendMut.isPending ? tr("Invio...") : campaign?.status === "sent" || campaign?.status === "completed" ? tr("Già inviata") : campaign?.status === "sending" ? tr("In invio…") : tr("Rivedi e invia")}
          </Button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto p-6 max-md:p-3 flex flex-col lg:flex-row gap-6">
          {/* Main column */}
          <div className="flex-1 space-y-6">
            {/* Saldo crediti: bloccato (rosso) o in esaurimento (giallo) PRIMA
                di compilare — non solo l'errore al momento dell'invio. */}
            <EmailCreditsBanner warnBelowEur={5} />
            {access.positiveMutation && <p className="text-sm text-muted-foreground">{tr("Gli allegati non sono disponibili per questa operazione.")}</p>}
            {/* Header */}
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-semibold text-foreground">{tr("Invia o programma")}</h1>
                <p className="text-sm text-muted-foreground">{campaign?.name}</p>
              </div>
              <div>
                <input disabled={access.positiveMutation}
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.xlsx"
                  multiple
                  className="hidden"
                  onChange={handleFilesSelected}
                />
                <Button variant="outline" size="sm" disabled={!access.edit || access.positiveMutation || saveMut.isPending || sendMut.isPending} onClick={() => fileInputRef.current?.click()}>
                  <Paperclip className="h-4 w-4 mr-1" /> {tr("Allega file")}
                </Button>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">PDF, PNG, JPG, XLSX · {attachedFiles.length}/10 · {(attachedFiles.reduce((sum,file)=>sum+file.size,0)/1048576).toLocaleString(intlCampo(),{maximumFractionDigits:2})}/5 MB {filesDirty && tr("● Modifiche non salvate")}</p>
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachedFiles.map((file, i) => (
                  <span
                    key={`${file.name}-${i}`}
                    className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-xs text-foreground"
                  >
                    <Paperclip className="h-3 w-3" />
                    {file.name} · {Math.ceil(file.size/1024)} KB
                    <button
                      type="button"
                      disabled={saveMut.isPending || sendMut.isPending} aria-label={tr("Rimuovi") + " " + file.name} onClick={() => removeFile(i)}
                      className="ml-1 rounded-full hover:bg-destructive/20 p-0.5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Send mode tabs */}
            <Tabs value={sendMode} onValueChange={setSendMode}>
              <TabsList className="w-full justify-start">
                <TabsTrigger value="immediate">{tr("Invia adesso")}</TabsTrigger>
                <TabsTrigger value="scheduled">{tr("Programma")}</TabsTrigger>
                <TabsTrigger value="batch">{tr("Batch")}</TabsTrigger>
                <TabsTrigger value="smart">{tr("Invio intelligente")}</TabsTrigger>
              </TabsList>
            </Tabs>

            {sendMode === "scheduled" && (
              <div className="space-y-2">
                <Label>{tr("Data e ora di invio")}</Label>
                <Input
                  disabled={!access.send}
                  type="datetime-local"
                  id="campaign-scheduledAt" value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </div>
            )}

            <Separator />

            {/* Sender info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{tr("Nome del mittente")}</Label>
                <Input
                  disabled={!access.edit}
                  placeholder={tr("es. La tua azienda")}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  maxLength={50}
                />
              </div>
              <div className="space-y-2">
                <Label>{tr("Email del mittente *")}</Label>
                <Input
                  disabled={!access.edit}
                  type="email"
                  placeholder="noreply@tuodominio.com"
                  id="campaign-senderEmail" value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {tr("Usa un'email con dominio verificato per migliorare la deliverability")}
                </p>
              </div>
            </div>

            <Separator />

            {/* Subject */}
            <div className="space-y-2">
              <Label>{tr("Oggetto *")}</Label>
              <Input
                disabled={!access.edit}
                placeholder={tr("L'oggetto della tua email...")}
                id="campaign-subject" value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={200}
              />
            </div>

            <div className="space-y-2">
              <Label>{tr("Testo di anteprima")}</Label>
              <Textarea
                disabled={!access.edit}
                placeholder={tr("Testo che appare dopo l'oggetto nell'inbox...")}
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
                rows={2}
                maxLength={500}
              />
            </div>

            <Separator />

            <CampaignReview companyId={company?.id ?? ""} subject={subject} html={campaign.html_content ?? ""}
              apply={value => { setAbSubjectB(value); setAbTestEnabled(true); }} />
            {/* A/B Testing */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{tr("A/B Test")}</p>
                  <p className="text-xs text-muted-foreground">{tr("Testa due varianti di oggetto")}</p>
                </div>
                <Switch
                  disabled={!access.edit}
                  checked={abTestEnabled} onCheckedChange={setAbTestEnabled} />
              </div>

              {abTestEnabled && (
                <div className="space-y-4 p-3 rounded-md border bg-muted/30">
                  <div className="space-y-2">
                    <Label className="text-xs">{tr("Oggetto variante A")}</Label>
                    <Input
                      value={subject} disabled className="h-8 text-xs bg-muted/50" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">{tr("Oggetto variante B *")}</Label>
                    <Input
                      disabled={!access.edit}
                      placeholder={tr("L'oggetto alternativo...")}
                      id="campaign-abSubjectB" value={abSubjectB}
                      onChange={(e) => setAbSubjectB(e.target.value)}
                      maxLength={200}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">{tr("Distribuzione A/B: {abSplitPercent}% / {valore}%", { abSplitPercent: String(abSplitPercent ?? ""), valore: 100 - abSplitPercent })}</Label>
                    <Slider
                      disabled={!access.edit}
                      value={[abSplitPercent]}
                      onValueChange={(v) => setAbSplitPercent(v[0])}
                      min={10}
                      max={90}
                      step={5}
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>{tr("Variante A: {abSplitPercent}%", { abSplitPercent: String(abSplitPercent ?? "") })}</span>
                      <span>{tr("Variante B: {valore}%", { valore: 100 - abSplitPercent })}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{tr("Criterio vincitore")}</Label>
                      <Select
                        disabled={!access.edit}
                        value={abWinnerCriteria} onValueChange={setAbWinnerCriteria}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="open_rate">{tr("Tasso apertura")}</SelectItem>
                          <SelectItem value="click_rate">{tr("Tasso click")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{tr("Durata test (ore)")}</Label>
                      <Select
                        disabled={!access.edit}
                        value={String(abTestDurationHours)} onValueChange={(v) => setAbTestDurationHours(Number(v))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="2">{tr("2 ore")}</SelectItem>
                          <SelectItem value="4">{tr("4 ore")}</SelectItem>
                          <SelectItem value="8">{tr("8 ore")}</SelectItem>
                          <SelectItem value="12">{tr("12 ore")}</SelectItem>
                          <SelectItem value="24">{tr("24 ore")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {tr("I destinatari verranno divisi casualmente tra variante A e B. Il confronto dei risultati sarà visibile nei log della campagna.")}
                  </p>
                </div>
              )}
            </div>

            <Separator />

            {/* Recipients */}
            <div className="space-y-3">
              <Label className="text-base font-medium">{tr("Destinatari")}</Label>
              <div className="space-y-2">
                {[
                  { value: "list", label: inheritedTags.length ? tr("Tag") + " · " + inheritedTags.join(", ") : tr("Invia a tutti i contatti iscritti") },
                  { value: "segment", label: tr("Filtra per segmento") },
                ].map((opt) => (
                  <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      disabled={!access.edit}
                      id={recipientMode === opt.value ? "campaign-audience" : undefined} name="recipient-mode"
                      value={opt.value}
                      checked={recipientMode === opt.value}
                      onChange={(e) => setRecipientMode(e.target.value)}
                      className="accent-primary"
                    />
                    <span className="text-sm">{opt.label}</span>
                  </label>
                ))}
              </div>

              {recipientMode === "segment" && (
                <div className="space-y-3 p-3 rounded-md border bg-muted/30">
                  {!access.positiveMutation && access.edit && company?.id && user?.id && <SavedSegments companyId={company.id} owner={user.id}
                    segment={emptySegment ? null : buildSegmentJson()} apply={value => {
                      setTagInput(value.tags?.join(", ") ?? "");
                      setAllTags(value.tag_match === "all");
                      setGroups(value.groups?.map(group => group.join(", ")) ?? []);
                      setSegmentSource(value.source ?? "");
                      setSegmentContactType(value.contact_type ?? "");
                    }} />}
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Filtra per tag")}</Label>
                    <Input
                      disabled={!access.edit}
                      placeholder={tr("Inserisci tag separati da virgola...")}
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                    />
                    <div className="flex items-center gap-1 pt-1">
                      {[false, true].map(all => (
                        <Button key={String(all)} type="button" size="sm" className="h-7 text-xs"
                          variant={allTags === all ? "scelta" : "outline"} aria-pressed={allTags === all}
                          onClick={() => setAllTags(all)}>
                          {all ? tr("Tutti") + " · AND" : tr("Qualsiasi") + " · OR"}
                        </Button>
                      ))}
                    </div>
                    <p className="break-words text-xs text-muted-foreground">
                      {segmentTags.length ? segmentTags.join(allTags ? " AND " : " OR ") : tr("Filtra per tag")}
                    </p>
                  </div>
                  {groups.map((group, i) => <div key={i} className="space-y-1">
                    <label className="text-xs" htmlFor={"tag-group-" + i}>AND · {tr("Gruppo")} {i+2} · {tr("Qualsiasi")} (OR)</label>
                    <div className="flex gap-2">
                      <Input id={"tag-group-" + i} placeholder={tr("Inserisci tag separati da virgola...")} value={group}
                        onChange={e => setGroups(groups.map((v, j) => i === j ? e.target.value : v))} />
                      <Button type="button" size="sm" variant="outline" onClick={() => setGroups(groups.filter((_, j) => i !== j))}>{tr("Rimuovi")}</Button>
                    </div>
                  </div>)}
                  {groups.length < 4 && <Button type="button" variant="outline" size="sm" onClick={() => setGroups([...groups, ""])}>+ {tr("Gruppo")} · AND</Button>}
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Filtra per sorgente")}</Label>
                    <Select
                      disabled={!access.edit}
                      value={segmentSource || "all"} onValueChange={(v) => setSegmentSource(v === "all" ? "" : v)}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder={tr("Qualsiasi sorgente")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{tr("Qualsiasi")}</SelectItem>
                        <SelectItem value="meta">Meta</SelectItem>
                        <SelectItem value="google">Google</SelectItem>
                        <SelectItem value="website">{tr("Sito web")}</SelectItem>
                        <SelectItem value="manual">{tr("Manuale")}</SelectItem>
                        <SelectItem value="import">{tr("Importato")}</SelectItem>
                        <SelectItem value="referral">{tr("Referral")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{tr("Filtra per tipo contatto")}</Label>
                    <Select
                      disabled={!access.edit}
                      value={segmentContactType || "all"} onValueChange={(v) => setSegmentContactType(v === "all" ? "" : v)}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue placeholder={tr("Qualsiasi tipo")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{tr("Qualsiasi")}</SelectItem>
                        <SelectItem value="lead">Lead</SelectItem>
                        <SelectItem value="prospect">{tr("Prospect")}</SelectItem>
                        <SelectItem value="customer">{tr("Cliente")}</SelectItem>
                        <SelectItem value="lost">{tr("Perso")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            <Separator />

            {/* Additional settings */}
            <Collapsible open={additionalOpen} onOpenChange={setAdditionalOpen}>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="w-full justify-between px-0">
                  <span className="font-medium">{tr("Impostazioni aggiuntive")}</span>
                  {additionalOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-4 pt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{tr("Traccia clic sui link")}</p>
                    <p className="text-xs text-muted-foreground">{tr("Monitora quali link vengono cliccati")}</p>
                  </div>
                  <Switch
                    disabled={!access.edit}
                    checked={trackClicks} onCheckedChange={setTrackClicks} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{tr("Tracciamento UTM")}</p>
                    <p className="text-xs text-muted-foreground">{tr("Aggiungi parametri UTM ai link")}</p>
                  </div>
                  <Switch
                    disabled={!access.edit}
                    checked={utmTracking} onCheckedChange={setUtmTracking} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{tr("Aggiungi etichette automatiche")}</p>
                    <p className="text-xs text-muted-foreground">{tr("Tagga i contatti che interagiscono")}</p>
                  </div>
                  <Switch
                    disabled={!access.edit}
                    checked={autoTag} onCheckedChange={setAutoTag} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{tr("Rinvia a chi non ha aperto")}</p>
                    <p className="text-xs text-muted-foreground">{tr("Invia nuovamente dopo 48h a chi non ha aperto")}</p>
                  </div>
                  <Switch
                    disabled={!access.edit}
                    checked={resendToUnopened} onCheckedChange={setResendToUnopened} />
                </div>
              </CollapsibleContent>
            </Collapsible>
          </div>

          {/* Sidebar */}
          <div className="w-full lg:w-80 space-y-4 shrink-0">
            {/* Credits balance */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  {tr("💳 Saldo Crediti Email")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{pricing ? money(pricing.balance) : "—"}</p>
                {pricing && recipientCount > 0 && (
                  <div className="mt-2 space-y-1 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>{tr("Destinatari stimati")} · {recipientCount.toLocaleString(intlCampo())}</span>
                      <strong>≈ {money(pricing.total)}</strong>
                    </div>
                    <p className="text-xs text-muted-foreground">{tr("Invio previsto a ~{recipientCount} destinatari · il costo viene scalato dal saldo al momento dell'invio", { recipientCount: String(recipientCount) })}</p>
                    {pricing.total > 0 && pricing.balance <= 0 && <p className="text-xs text-destructive">{tr("⚠️ Saldo crediti esaurito: ricarica prima di inviare")}</p>}
                  </div>
                )}
                {!pricing && !quota.isLoading && <Button variant="outline" type="button" onClick={() => quota.refetch()}>{tr("Riprova")}</Button>}
              </CardContent>
            </Card>

            {/* Recipient count */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Users className="h-4 w-4" /> {tr("Destinatari stimati")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div aria-live="polite">
                  {campaign.reinvio_di ? "—" : emptySegment ? <p className="text-sm font-medium text-amber-800">{tr("Filtra per tag")} / {tr("Filtra per sorgente")} / {tr("Tipo contatto")}</p>
                    : countError ? <Button type="button" variant="outline" onClick={() => retryCount()}>{tr("Riprova")}</Button>
                    : <p className="text-2xl font-bold">{counting || verification.isFetching ? "…" : recipientCount.toLocaleString(intlCampo())}</p>}
                </div>
                {campaign.reinvio_di ? <p className="text-xs">{tr("Rinvia a chi non ha aperto")}</p> : <>
                  <p className="text-xs text-muted-foreground">{tr("contatti iscritti con email")}</p>
                  <Button type="button" size="sm" variant="outline" className="mt-2 w-full" disabled={emptySegment || counting || countError || verification.isFetching}
                    onClick={() => verification.refetch()}>
                    {verification.isFetching ? tr("Caricamento…") : verification.isError ? tr("Riprova") : tr("Verifica destinatari")}
                  </Button>
                  {(verification.isError || (verification.data && !verified && !counting && !verification.isFetching)) && <p role="alert" className="text-xs text-destructive">{tr("Verifica non disponibile")}</p>}
                  {verified && !counting && !emptySegment && !countError && <dl className="mt-2 space-y-1 text-xs tabular-nums">
                    {[[tr("Contatti"), verified.candidates], [tr("Indirizzi non validi"), verified.invalid],
                      [tr("Indirizzi duplicati"), verified.duplicates], [tr("Esclusioni"), verified.suppressed],
                      [tr("Inviate"), verified.alreadySent], [tr("Destinatari"), verified.eligible]].map(([label, count]) =>
                      <div key={label} className="flex justify-between last:border-t last:pt-1 last:font-semibold"><dt>{label}</dt><dd>{count}</dd></div>)}
                  </dl>}
                  <button type="button" className="mt-2 text-xs font-medium text-primary underline underline-offset-4"
                    disabled={access.positiveMutation} aria-expanded={showSample} onClick={() => setShowSample(value => !value)}>
                    {showSample ? tr("Nascondi") : tr("Mostra")} · {tr("Campione prima delle esclusioni")}
                  </button>
                  {!access.positiveMutation && showSample && !campaign.reinvio_di && audience && !counting && !countError && !emptySegment && (
                    <div className="mt-2 space-y-2 text-xs">
                      <ul className="divide-y">
                        {audience.sample.map(row => <li key={row.id} className="break-words py-1.5">
                          <span className="block font-medium">{row.first_name} {row.last_name}</span>
                          <span className="text-muted-foreground">{row.email}</span>
                        </li>)}
                      </ul>
                      <div className="flex justify-between"><span>{tr("Disiscritti")} / opt-out</span><strong>{audience.optedOut}</strong></div>
                      <div className="flex justify-between"><span>{tr("Senza email")}</span><strong>{audience.missing}</strong></div>
                    </div>
                  )}
                </>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{tr("Anteprima email")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="text-xs text-muted-foreground">{senderName || senderEmail || "—"}</p>
                <p className="break-words font-semibold">{subject || tr("Oggetto")}</p>
                <p className="line-clamp-2 break-words text-muted-foreground">{previewText || "—"}</p>
                <div className="flex justify-between border-t pt-2 text-xs text-muted-foreground">
                  <span>{tr("Oggetto")} · {subject.length}</span>
                  <span>{tr("Testo di anteprima")} · {previewText.length}</span>
                </div>
              </CardContent>
            </Card>

            {/* Quick actions */}
            <Card>
              <CardContent className="pt-4 space-y-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setPreviewOpen(true)}
                >
                  <Eye className="h-4 w-4 mr-2" /> {tr("Anteprima nel browser")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    setTestEmailAddress((attuale) => attuale || user?.email || "");
                    setTestEmailOpen(true);
                  }}
                >
                  <Mail className="h-4 w-4 mr-2" /> {tr("Invia email di test")}
                </Button>
              </CardContent>
            </Card>

            {/* A/B Results */}
            {id && <CampaignAbResults campaignId={id} />}

            {/* Email preview */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">{tr("Anteprima email")}</CardTitle>
              </CardHeader>
              <CardContent>
                {campaign?.html_content ? (
                  <div
                    className="border rounded-md p-3 text-xs max-h-64 overflow-auto bg-background"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(campaign.html_content) }}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground text-center py-6">{tr("Nessun contenuto")}</p>
                )}
              </CardContent>
            </Card>

            {/* Required fields */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  {missingCount > 0 ? (
                    <>
                      <AlertCircle className="h-4 w-4 text-destructive" />
                      {missingCount} {missingCount === 1 ? tr("campo obbligatorio mancante") : tr("campi obbligatori mancanti")}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-green-500" />
                      {tr("Tutti i campi compilati")}
                    </>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {requiredFields.map((f) => (
                  <button type="button" disabled={locked || sendMut.isPending || saveMut.isPending} onClick={() => goToField(f.target)} key={f.label} className="flex items-center gap-2 text-xs hover:underline">
                    {f.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                      :
                      <AlertCircle className="h-3.5 w-3.5 text-destructive" />}
                    <span className={f.ok ? "text-muted-foreground" : "text-foreground font-medium"}>{f.label}</span>
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      {/* Send confirmation dialog */}
      <AlertDialog open={confirmSendOpen} onOpenChange={setConfirmSendOpen}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {sendMode === "scheduled" ? tr("Conferma programmazione") : tr("Conferma invio")}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>{tr("Stai per")} {" "}
                  {sendMode === "scheduled" ? tr("programmare") : tr("inviare")}
                  {" "} {tr("la campagna con i seguenti parametri:")}</p>
                <div className="bg-muted rounded-md p-3 space-y-1.5 text-sm [&>div]:gap-3 [&>div>span:last-child]:text-right">
                  <strong className="block text-foreground">{campaign.name}</strong>
                  {verification.isFetching || counting ? <p role="status">{tr("Verifica destinatari")}…</p>
                    : !verified ? <div role="alert" className="flex items-center justify-between text-destructive">
                      {tr("Verifica non disponibile")}
                      <Button type="button" variant="outline" onClick={() => { void retryCount(); void verification.refetch(); }}>{tr("Riprova")}</Button>
                    </div> : <div className="flex justify-between">
                      <span>{tr("Esclusioni")}</span><strong>{verified.candidates - verified.eligible}</strong>
                    </div>}
                  {resendToUnopened && <div className="font-medium text-foreground">{tr("Invia nuovamente dopo 48h a chi non ha aperto")}</div>}
                  {abTestEnabled && <div>{tr("Oggetto variante B")} · {abSubjectB}</div>}
                  <div>{recipientMode === "segment" ? [tr("Filtra per segmento"), segmentTags.join(allTags ? " AND " : " OR "), ...parsedGroups.map(group => "AND (" + group.join(" OR ") + ")"), segmentSource, segmentContactType].filter(Boolean).join(" · ") : !inheritedTags.length && tr("Invia a tutti i contatti iscritti")}</div>
                  {!!inheritedTags.length && <div>{tr("Tag")} · {inheritedTags.join(", ")}</div>}
                  {verified && !counting && pricing && <div className="flex justify-between"><span>{tr("Costo stimato")}</span><strong>≈ {money(pricing.total)}</strong></div>}
                  {pricing && <div className="flex justify-between"><span>{tr("Saldo")}</span><span>{money(pricing.balance)}</span></div>}
                  {pricing?.blocked && <p role="alert" className="text-destructive">{tr("Campagna") + " · " + tr("Bloccata")}</p>}
                  {!pricing && <Button variant="outline" disabled={quota.isFetching} onClick={() => quota.refetch()}>{tr("Riprova")}</Button>}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tr("Oggetto:")}</span>
                    <span className="font-medium text-foreground">{subject || "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tr("Mittente:")}</span>
                    <span className="font-medium text-foreground">{senderName ? `${senderName} <${senderEmail}>` : senderEmail || "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{tr("Destinatari:")}</span>
                    <span className="font-medium text-foreground">{!verified || counting ? "—" : tr("~{recipientCount} contatti", { recipientCount: recipientCount.toLocaleString(intlCampo()) })}</span>
                  </div>
                  {sendMode === "scheduled" && scheduledAt && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{tr("Data invio:")}</span>
                      <span className="font-medium text-foreground">{new Date(scheduledAt).toLocaleString(intlCampo(), { timeZoneName: "short" })}</span>
                    </div>
                  )}
                  {attachedFiles.length > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{tr("Allegati:")}</span>
                      <span className="font-medium text-foreground">{attachedFiles.map(file => file.name).join(", ")}</span>
                    </div>
                  )}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => sendMut.mutate()} disabled={!access.send || !verified || locked || !!missingCount || saveMut.isPending || sendMut.isPending || !pricing || pricing.blocked}>
              {sendMut.isPending ? tr("Invio...") : sendMode === "scheduled" ? tr("Programma") : tr("Invia adesso")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Browser preview dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>{tr("Anteprima email")}</span>
              <div className="flex gap-1">
                <Button aria-label="Computer"
                  variant={previewDevice === "desktop" ? "scelta" : "outline"}
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPreviewDevice("desktop")}
                >
                  <Monitor className="h-4 w-4" />
                </Button>
                <Button aria-label={tr("Telefono")}
                  variant={previewDevice === "mobile" ? "scelta" : "outline"}
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPreviewDevice("mobile")}
                >
                  <Smartphone className="h-4 w-4" />
                </Button>
              </div>
            </DialogTitle>
          </DialogHeader>
          <PersonalizedPreview companyId={company?.id ?? ""} brand={company?.name ?? ""} subject={subject}
            html={campaign.html_content ?? ""} mobile={previewDevice === "mobile"} />
        </DialogContent>
      </Dialog>

      {/* Test email dialog */}
      <Dialog open={testEmailOpen} onOpenChange={setTestEmailOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Invia email di test")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label>{tr("Indirizzo email destinatario")}</Label>
            <Input
              disabled={!access.send}
              type="email"
              placeholder="test@esempio.com"
              value={testEmailAddress}
              onChange={(e) => setTestEmailAddress(e.target.value)}
              maxLength={100}
            />
            <p className="text-xs text-muted-foreground">
              {tr("L'email verrà inviata con oggetto prefissato [TEST], al tuo indirizzo o a quello di un collega dell'azienda.")}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTestEmailOpen(false)}>
              {tr("Annulla")}
            </Button>
            <Button
              onClick={() => testEmailMut.mutate()}
              disabled={!access.send || testEmailMut.isPending || !isValidEmail(testEmailAddress)}
            >
              {testEmailMut.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />{" "}
                    {tr("Invio...")}
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-1" /> {tr("Invia test")}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
