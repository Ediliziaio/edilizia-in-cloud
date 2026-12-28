// MP04 — Gestione completa template WhatsApp PER NUMERO/WABA.
//
// Regole Meta importanti applicate qui:
//  - I template sono PER WABA. Se l'azienda/admin ha più numeri su WABA diverse,
//    i template NON si mischiano: si sceglie il numero/WABA in alto e tutte le
//    operazioni (lista, crea, modifica, elimina) avvengono SOLO su quella WABA
//    (parametro wa_number_id passato all'edge function whatsapp-templates).
//  - La lista è LIVE da Meta (stato reale APPROVED/PENDING/REJECTED).
//  - "Sincronizza da Meta" aggiorna anche la copia DB (wa_meta_templates) usata
//    dal resto dell'app (broadcast, composer, finestra 24h).

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useWhatsAppNumbers, PURPOSE_LABELS, type WAPurpose } from "@/hooks/whatsapp/useWhatsAppNumbers";
import { useSyncMetaTemplates } from "@/hooks/whatsapp/useWAMetaTemplates";
import { useContactCustomFields } from "@/hooks/useOpportunityDetailData";
import {
  buildTemplateFieldOptions, fieldSample,
  type CustomFieldLike, type TemplateFieldOption,
} from "@/lib/whatsapp/templateVariableFields";
import { toast } from "sonner";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle, Loader2, RefreshCcw, Eye, Search, Plus, Pencil, Trash2,
  Bold, Italic, Variable,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AnteprimaTelefono, messaggioDaModello, type MessaggioTelefono } from "@/components/whatsapp/AnteprimaTelefono";
import { categoriaModello, nomeModello } from "@/lib/whatsapp/modelli";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Mette pezzi di interfaccia (grassetti, numeri) al posto dei segnaposto di una frase già tradotta. */
function conPezzi(frase: string, pezzi: Record<string, ReactNode>): ReactNode[] {
  return frase.split(/(\{\w+\})/).map((p, i) => {
    const nome = /^\{(\w+)\}$/.exec(p)?.[1];
    return <Fragment key={i}>{nome && nome in pezzi ? pezzi[nome] : p}</Fragment>;
  });
}

// ── Tipi locali (shape della risposta Meta /message_templates) ──
interface MetaComponent {
  type: string;
  format?: string;
  text?: string;
  example?: unknown;
  buttons?: unknown[];
  [k: string]: unknown;
}
interface MetaTemplate {
  id?: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components: MetaComponent[];
}

type HeaderKind = "none" | "text" | "image" | "video" | "document";
type ButtonKind = "QUICK_REPLY" | "URL" | "PHONE_NUMBER";
interface TemplateButton {
  type: ButtonKind;
  text: string;
  url?: string;       // solo URL
  phone?: string;     // solo PHONE_NUMBER
}

interface TemplateForm {
  id?: string;
  name: string;
  category: string;
  language: string;
  headerKind: HeaderKind;
  headerText: string;
  // Intestazione media (foto/video/PDF): handle = esempio per la creazione,
  // url = link pubblico che ogni invio allega.
  headerHandle: string;
  headerMediaUrl: string;
  headerMediaNome: string;
  bodyText: string;
  footerText: string;
  buttons: TemplateButton[];
  examples: Record<number, string>;
  // posizione variabile → chiave campo contatto ("" = testo fisso da examples).
  mapping: Record<number, string>;
}

const EMPTY_FORM: TemplateForm = {
  name: "", category: "UTILITY", language: "it",
  headerKind: "none", headerText: "", headerHandle: "", headerMediaUrl: "", headerMediaNome: "",
  bodyText: "", footerText: "", buttons: [], examples: {}, mapping: {},
};

const HEADER_FORMAT: Record<Exclude<HeaderKind, "none" | "text">, string> = {
  image: "IMAGE", video: "VIDEO", document: "DOCUMENT",
};

function statusColor(status: string | null): string {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED": return "bg-green-100 text-green-800";
    case "PENDING": return "bg-orange-100 text-orange-800 hover:bg-orange-100 dark:bg-orange-500/20 dark:text-orange-200";
    case "REJECTED": return "bg-red-100 text-red-800";
    case "PAUSED": return "bg-gray-200 text-gray-700";
    // stati d'allarme Meta: prima cadevano nel default grigio neutro e un
    // template FLAGGED/DISABLED sembrava uno stato sconosciuto, non un problema
    case "DISABLED": return "bg-red-100 text-red-800";
    case "FLAGGED": return "bg-red-100 text-red-800";
    case "IN_APPEAL": return "bg-orange-100 text-orange-800 hover:bg-orange-100 dark:bg-orange-500/20 dark:text-orange-200";
    case "PENDING_DELETION": return "bg-gray-200 text-gray-700";
    case "REINSTATED": return "bg-green-100 text-green-800";
    default: return "bg-muted text-muted-foreground";
  }
}
function statusLabel(status: string | null): string {
  switch ((status ?? "").toUpperCase()) {
    case "APPROVED": return "Approvato";
    case "PENDING": return "In attesa";
    case "REJECTED": return "Rifiutato";
    case "PAUSED": return "Sospeso";
    case "DISABLED": return "Disabilitato da Meta";
    case "FLAGGED": return "Segnalato da Meta";
    case "IN_APPEAL": return "In appello";
    case "PENDING_DELETION": return "In eliminazione";
    case "REINSTATED": return "Ripristinato";
    default: return status ?? "—";
  }
}
function detectVars(text: string): number[] {
  const nums = [...(text || "").matchAll(/\{\{(\d+)\}\}/g)].map((m) => parseInt(m[1], 10));
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}
function bodyTextOf(t: MetaTemplate): string {
  return t.components?.find((c) => c.type === "BODY")?.text || "";
}
function parseToForm(t: MetaTemplate): TemplateForm {
  const header = t.components?.find((c) => c.type === "HEADER");
  const body = t.components?.find((c) => c.type === "BODY");
  const footer = t.components?.find((c) => c.type === "FOOTER");
  const btnComp = t.components?.find((c) => c.type === "BUTTONS");
  const fmt = String(header?.format ?? "").toUpperCase();
  const headerKind: HeaderKind = !header ? "none"
    : fmt === "IMAGE" ? "image" : fmt === "VIDEO" ? "video" : fmt === "DOCUMENT" ? "document" : "text";
  const rawButtons = Array.isArray(btnComp?.buttons) ? btnComp!.buttons as Array<Record<string, unknown>> : [];
  const buttons: TemplateButton[] = rawButtons.map((b) => ({
    type: (String(b.type ?? "QUICK_REPLY").toUpperCase() as ButtonKind),
    text: String(b.text ?? ""),
    url: typeof b.url === "string" ? b.url : undefined,
    phone: typeof b.phone_number === "string" ? b.phone_number : undefined,
  })).filter((b) => ["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type));
  return {
    id: t.id,
    name: t.name,
    category: (t.category || "UTILITY").toUpperCase(),
    language: t.language || "it",
    headerKind,
    headerText: headerKind === "text" ? (header?.text ?? "") : "",
    headerHandle: "",
    // In modifica il link resta quello salvato lato server: qui non lo conosciamo,
    // ma se non si ricarica il file il server lo preserva (persistTemplateRow).
    headerMediaUrl: "",
    headerMediaNome: "",
    bodyText: body?.text ?? "",
    footerText: footer?.text ?? "",
    buttons,
    examples: {},
    mapping: {},
  };
}
// Valore di esempio per la variabile v: se mappata a un campo usa il sample del
// campo, altrimenti il testo fisso digitato.
function exampleFor(form: TemplateForm, v: number, customFields: CustomFieldLike[]): string {
  const mapped = form.mapping[v];
  if (mapped) return fieldSample(mapped, customFields);
  return (form.examples[v] ?? "").trim();
}
function buildComponents(form: TemplateForm, customFields: CustomFieldLike[]): MetaComponent[] {
  const comps: MetaComponent[] = [];
  // Intestazione: testo, oppure foto/video/PDF (con l'handle di esempio caricato).
  if (form.headerKind === "text" && form.headerText.trim()) {
    comps.push({ type: "HEADER", format: "TEXT", text: form.headerText.trim() });
  } else if (form.headerKind !== "none" && form.headerKind !== "text" && form.headerHandle) {
    comps.push({
      type: "HEADER",
      format: HEADER_FORMAT[form.headerKind],
      example: { header_handle: [form.headerHandle] },
    });
  }
  const body: MetaComponent = { type: "BODY", text: form.bodyText.trim() };
  const vars = detectVars(form.bodyText);
  if (vars.length && vars.every((v) => exampleFor(form, v, customFields).length > 0)) {
    body.example = { body_text: [vars.map((v) => exampleFor(form, v, customFields))] };
  }
  comps.push(body);
  if (form.footerText.trim()) {
    comps.push({ type: "FOOTER", text: form.footerText.trim() });
  }
  // Bottoni: risposta rapida (testo), link a un sito (URL), chiama (numero).
  const buttons = form.buttons
    .map((b) => {
      const text = b.text.trim();
      if (!text) return null;
      if (b.type === "URL") {
        const url = (b.url ?? "").trim();
        return url ? { type: "URL", text, url } : null;
      }
      if (b.type === "PHONE_NUMBER") {
        const phone = (b.phone ?? "").trim();
        return phone ? { type: "PHONE_NUMBER", text, phone_number: phone } : null;
      }
      return { type: "QUICK_REPLY", text };
    })
    .filter(Boolean) as Array<Record<string, unknown>>;
  if (buttons.length) comps.push({ type: "BUTTONS", buttons });
  return comps;
}

export default function TemplatesPage() {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const { data: numbers = [], isLoading: numbersLoading } = useWhatsAppNumbers();
  const queryClient = useQueryClient();
  const sync = useSyncMetaTemplates();
  const { data: customFieldsRaw = [] } = useContactCustomFields();
  const customFields: CustomFieldLike[] = useMemo(
    () => (customFieldsRaw as Array<{ id: string; name: string }>).map((f) => ({ id: f.id, name: f.name })),
    [customFieldsRaw],
  );

  // Numeri usabili per i template: attivi e con WABA collegata.
  const usableNumbers = useMemo(
    () => numbers.filter((n) => n.stato === "active" && n.waba_id),
    [numbers],
  );

  const [waNumberId, setWaNumberId] = useState<string | null>(null);
  useEffect(() => {
    if (!waNumberId && usableNumbers.length > 0) setWaNumberId(usableNumbers[0].id);
    if (waNumberId && !usableNumbers.some((n) => n.id === waNumberId)) {
      setWaNumberId(usableNumbers[0]?.id ?? null);
    }
  }, [usableNumbers, waNumberId]);

  const selectedNumber = usableNumbers.find((n) => n.id === waNumberId) || null;
  // Numeri che CONDIVIDONO la stessa WABA (quindi stessi template).
  const sameWaba = useMemo(
    () => (selectedNumber
      ? usableNumbers.filter((n) => n.waba_id === selectedNumber.waba_id && n.id !== selectedNumber.id)
      : []),
    [usableNumbers, selectedNumber],
  );

  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<MetaTemplate | null>(null);
  const [daEliminare, setDaEliminare] = useState<MetaTemplate | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; mode: "create" | "edit"; form: TemplateForm }>(
    { open: false, mode: "create", form: EMPTY_FORM },
  );

  // ── Lista LIVE da Meta, filtrata per numero/WABA ──
  const listQuery = useQuery({
    queryKey: ["wa", "templates", "live", companyId, waNumberId],
    enabled: !!companyId && !!waNumberId,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("whatsapp-templates", {
        body: { action: "list", company_id: companyId, wa_number_id: waNumberId },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return (data?.templates || []) as MetaTemplate[];
    },
  });

  // Mappature variabili già salvate per i template di questo numero (per la modifica).
  const mappingsQuery = useQuery({
    queryKey: ["wa", "templates", "mappings", companyId, waNumberId],
    enabled: !!companyId && !!waNumberId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("wa_meta_templates")
        .select("template_name, template_language, variable_mapping")
        .eq("company_id", companyId!)
        .eq("wa_number_id", waNumberId!);
      if (error) throw error;
      return data ?? [];
    },
  });

  const mappingFor = (name: string, language: string): Record<number, string> => {
    const row = (mappingsQuery.data ?? []).find(
      (r) => r.template_name === name && r.template_language === language,
    );
    const raw = (row?.variable_mapping ?? {}) as Record<string, string>;
    const out: Record<number, string> = {};
    Object.entries(raw).forEach(([k, v]) => {
      const n = parseInt(k, 10);
      if (!Number.isNaN(n) && typeof v === "string") out[n] = v;
    });
    return out;
  };

  const templates = listQuery.data ?? [];
  const filtered = templates.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [t.name, t.language, t.category, t.status, bodyTextOf(t)]
      .some((v) => (v ?? "").toLowerCase().includes(q));
  });

  const invalidate = () => {
    // prefisso intero: crea/modifica/elimina devono aggiornare anche la copia
    // DB (useWAMetaTemplates) usata da Composer e Broadcast — prima restava
    // stale finché non si premeva "Sincronizza da Meta".
    queryClient.invalidateQueries({ queryKey: ["wa", "templates"] });
  };

  // ── Mutations (sempre con wa_number_id → niente mix tra WABA) ──
  const saveMutation = useMutation({
    mutationFn: async (form: TemplateForm) => {
      const isEdit = editor.mode === "edit";
      const components = buildComponents(form, customFields);
      // Mappatura posizione → campo (solo variabili presenti nel body e mappate).
      const vars = detectVars(form.bodyText);
      const variable_mapping: Record<string, string> = {};
      vars.forEach((v) => { if (form.mapping[v]) variable_mapping[String(v)] = form.mapping[v]; });

      const body = isEdit
        ? {
            action: "edit", company_id: companyId, wa_number_id: waNumberId, variable_mapping,
            template: {
              id: form.id, name: form.name, language: form.language,
              category: form.category, components,
            },
          }
        : {
            action: "create", company_id: companyId, wa_number_id: waNumberId, variable_mapping,
            // Link del media dell'intestazione: lo allegherà ogni invio del modello.
            header_media_url: form.headerMediaUrl || null,
            template: {
              name: form.name.toLowerCase().replace(/[^a-z0-9_]/g, "_"),
              category: form.category,
              language: form.language,
              components,
            },
          };
      const { data, error } = await supabase.functions.invoke("whatsapp-templates", { body });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      toast.success(editor.mode === "edit"
        ? tr("Modello aggiornato: ora aspetta di nuovo il sì di Meta")
        : tr("Modello mandato a Meta: appena lo approva puoi usarlo"));
      setEditor((p) => ({ ...p, open: false }));
      invalidate();
    },
    onError: (err: Error) => toast.error(tr("Errore"), { description: err.message }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (templateName: string) => {
      const { data, error } = await supabase.functions.invoke("whatsapp-templates", {
        body: { action: "delete", company_id: companyId, wa_number_id: waNumberId, template_name: templateName },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => { toast.success(tr("Modello eliminato")); invalidate(); },
    onError: (err: Error) => toast.error(tr("Errore eliminazione"), { description: err.message }),
  });

  const numberLabel = (n: typeof usableNumbers[number]) => {
    const name = n.display_name || n.nome_account || PURPOSE_LABELS[n.purpose as WAPurpose] || "Numero";
    return `${name} · ${n.numero || "—"}`;
  };

  const openCreate = () => setEditor({ open: true, mode: "create", form: EMPTY_FORM });
  const openEdit = (t: MetaTemplate) => {
    const form = parseToForm(t);
    form.mapping = mappingFor(t.name, t.language);
    setEditor({ open: true, mode: "edit", form });
  };

  // ── Empty state: nessun numero collegato ──
  if (!numbersLoading && usableNumbers.length === 0) {
    return (
      <div className="space-y-3">
        {/* Niente titolo: siamo nella scheda «Template» dell'hub WhatsApp. */}
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <AlertTriangle aria-hidden="true" className="eic-icona-vuoto mx-auto mb-3" />
            <p className="font-medium">{tr("Nessun numero WhatsApp attivo")}</p>
            <p className="mt-1 text-sm">
              {tr("Collega un numero nella scheda Numeri: poi qui crei i modelli.")}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    // Da 768 niente margine proprio: lo dà l'hub (prima si sommava a quello
    // della card che conteneva la pagina).
    <div className="space-y-3">
      <Card>
        {/* Una riga: numero, ricerca, azioni. I modelli sono del numero scelto (Meta li tiene per account). */}
        <CardHeader className="gap-2 space-y-0">
          <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
            <Select value={waNumberId ?? undefined} onValueChange={setWaNumberId}>
              <SelectTrigger className="w-full md:w-72" aria-label={tr("Numero WhatsApp")}>
                <SelectValue placeholder={tr("Seleziona un numero")} />
              </SelectTrigger>
              <SelectContent>
                {usableNumbers.map((n) => (
                  <SelectItem key={n.id} value={n.id}>{numberLabel(n)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative w-full md:w-64">
              <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" placeholder={tr("Cerca nome, testo, stato...")} aria-label={tr("Cerca nome, testo, stato...")} />
            </div>
            <div className="flex gap-2 md:ml-auto">
              <Button
                variant="outline"
                title={tr("Rilegge da Meta quali modelli sono stati approvati o rifiutati.")}
                onClick={() => sync.mutate(waNumberId ?? undefined, { onSuccess: () => invalidate() })}
                disabled={sync.isPending}
              >
                {sync.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCcw className="mr-2 h-4 w-4" />}
                {tr("Aggiorna da Meta")}
              </Button>
              <Button onClick={openCreate} disabled={!waNumberId}>
                <Plus className="mr-2 h-4 w-4" /> {tr("Nuovo modello")}
              </Button>
            </div>
          </div>
          {sameWaba.length > 0 && (
            <p className="text-xs text-muted-foreground" title={selectedNumber?.waba_id ? `WABA ${selectedNumber.waba_id}` : undefined}>
              {tr("Gli stessi modelli valgono anche per:")} {sameWaba.map((n) => n.display_name || n.numero).join(", ")}
            </p>
          )}
        </CardHeader>
        <CardContent>
          {listQuery.isLoading && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {!listQuery.isLoading && listQuery.isError && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-destructive" />
              <p className="font-medium">{tr("Modelli non caricati")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {(listQuery.error as Error)?.message || tr("Riprova tra poco.")}
              </p>
              <Button className="mt-4" variant="outline" onClick={() => listQuery.refetch()} disabled={listQuery.isFetching}>
                <RefreshCcw className={`mr-2 h-4 w-4 ${listQuery.isFetching ? "animate-spin" : ""}`} />
                {tr("Riprova")}
              </Button>
            </div>
          )}
          {!listQuery.isLoading && !listQuery.isError && templates.length === 0 && (
            <div className="py-8 text-center text-sm text-muted-foreground">
              {tr("Nessun modello su questo numero. Serve per scrivere a chi non ti ha scritto nelle ultime 24 ore: creane uno con «Nuovo modello».")}
            </div>
          )}
          {!listQuery.isLoading && !listQuery.isError && templates.length > 0 && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr("Nome")}</TableHead>
                    <TableHead>{tr("Messaggio")}</TableHead>
                    <TableHead>{tr("Categoria")}</TableHead>
                    <TableHead>{tr("Stato")}</TableHead>
                    <TableHead className="text-right">{tr("Azioni")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((t) => {
                    return (
                      <TableRow key={(t.id ?? t.name) + t.language} className="cursor-pointer whitespace-nowrap" onClick={() => setPreview(t)}>
                        <TableCell className="font-medium" title={t.name}>{nomeModello(t.name)}{t.language !== "it" && <span className="ml-1.5 text-xs font-normal uppercase text-muted-foreground">{t.language}</span>}</TableCell>
                        <TableCell className="max-w-md truncate text-muted-foreground" title={bodyTextOf(t)}>{bodyTextOf(t)}</TableCell>
                        <TableCell>{tr(categoriaModello(t.category))}</TableCell>
                        <TableCell>
                          <Badge className={statusColor(t.status)}>{tr(statusLabel(t.status))}</Badge>
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8"
                              onClick={() => setPreview(t)} aria-label={tr("Anteprima {name}", { name: t.name })}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8"
                              disabled={mappingsQuery.isLoading || mappingsQuery.isError}
                              title={mappingsQuery.isLoading ? tr("Carico le mappature…") : mappingsQuery.isError ? tr("Mappature variabili non caricate: riapri la pagina prima di modificare (salvando ora le azzereresti)") : undefined}
                              onClick={() => openEdit(t)} aria-label={tr("Modifica {name}", { name: t.name })}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              disabled={deleteMutation.isPending}
                              onClick={() => setDaEliminare(t)}
                              aria-label={tr("Elimina {name}", { name: t.name })}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              {filtered.length === 0 && (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {tr("Nessun modello corrisponde alla ricerca.")}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Anteprima ── */}
      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-h-[90vh] max-w-sm overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{nomeModello(preview?.name)}</DialogTitle>
            <DialogDescription>{tr(categoriaModello(preview?.category))} · {tr(statusLabel(preview?.status ?? ""))}</DialogDescription>
          </DialogHeader>
          {preview && <>
            <AnteprimaTelefono messaggio={messaggioDaModello(preview.components)} mittente={selectedNumber?.display_name ?? selectedNumber?.numero} />
            {detectVars(bodyTextOf(preview)).length > 0 && <p className="text-center text-xs text-muted-foreground">{tr("Gli spazi tra parentesi graffe si riempiono da soli con i dati del contatto.")}</p>}
          </>}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daEliminare} onOpenChange={(aperto) => { if (!aperto) setDaEliminare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare il modello «{nome}»?", { nome: nomeModello(daEliminare?.name) })}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Sparisce anche da Meta. Automazioni e invii che lo usano non partiranno più.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (daEliminare) deleteMutation.mutate(daEliminare.name); }}>{tr("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Editor crea/modifica ── */}
      <TemplateEditorDialog
        open={editor.open}
        mode={editor.mode}
        initial={editor.form}
        isSaving={saveMutation.isPending}
        customFields={customFields}
        companyId={companyId}
        waNumberId={waNumberId}
        mittente={selectedNumber?.display_name ?? selectedNumber?.numero}
        onOpenChange={(o) => setEditor((p) => ({ ...p, open: o }))}
        onSubmit={(form) => saveMutation.mutate(form)}
      />
    </div>
  );
}

/** Il modello che si sta scrivendo, come messaggio da mostrare: gli spazi già spiegati prendono il loro esempio. */
function messaggioDaForm(form: TemplateForm, customFields: CustomFieldLike[]): MessaggioTelefono {
  const conEsempi = (testo: string) => testo.replace(/\{\{(\d+)\}\}/g, (segno, n: string) => exampleFor(form, Number(n), customFields) || segno);
  return {
    titolo: form.headerKind === "text" ? form.headerText : undefined,
    media: form.headerKind === "none" || form.headerKind === "text" ? null : HEADER_FORMAT[form.headerKind] as MessaggioTelefono["media"],
    mediaUrl: form.headerMediaUrl,
    testo: conEsempi(form.bodyText),
    piede: form.footerText,
    bottoni: form.buttons,
  };
}

// ── Dialog editor (condiviso crea/modifica) ──
function TemplateEditorDialog({
  open, mode, initial, isSaving, customFields, companyId, waNumberId, mittente, onOpenChange, onSubmit,
}: {
  mittente?: string | null;
  open: boolean;
  mode: "create" | "edit";
  initial: TemplateForm;
  isSaving: boolean;
  customFields: CustomFieldLike[];
  companyId: string | null;
  waNumberId: string | null;
  onOpenChange: (o: boolean) => void;
  onSubmit: (form: TemplateForm) => void;
}) {
  const t = useT();
  const [form, setForm] = useState<TemplateForm>(initial);
  useEffect(() => { if (open) setForm(initial); }, [open, initial]);
  const [caricando, setCaricando] = useState(false);

  const vars = detectVars(form.bodyText);
  const set = (patch: Partial<TemplateForm>) => setForm((p) => ({ ...p, ...patch }));

  // Carica il file dell'intestazione: al server (handle su Meta + copia pubblica),
  // poi tiene handle+url nel form. Meta accetta foto/video/PDF fino a ~16 MB.
  const caricaMediaHeader = async (file: File, kind: Exclude<HeaderKind, "none" | "text">) => {
    if (!companyId || !waNumberId) { toast.error(t("Scegli prima il numero WhatsApp.")); return; }
    if (file.size > 16 * 1024 * 1024) { toast.error(t("Il file supera 16 MB.")); return; }
    setCaricando(true);
    try {
      const b64 = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(",")[1] ?? "");
        r.onerror = () => rej(new Error(t("lettura file non riuscita")));
        r.readAsDataURL(file);
      });
      const { data, error } = await supabase.functions.invoke("whatsapp-templates", {
        body: { action: "carica_media_header", company_id: companyId, wa_number_id: waNumberId,
          file_base64: b64, mime: file.type, filename: file.name },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      set({ headerKind: kind, headerHandle: data.handle, headerMediaUrl: data.url, headerMediaNome: file.name });
      toast.success(t("File caricato"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Caricamento non riuscito"));
    } finally {
      setCaricando(false);
    }
  };

  const fieldOptions = buildTemplateFieldOptions(customFields);
  const groupedOptions = fieldOptions.reduce<Record<string, TemplateFieldOption[]>>((acc, o) => {
    (acc[o.group] ??= []).push(o);
    return acc;
  }, {});

  const insertVar = () => {
    const next = (vars.length ? Math.max(...vars) : 0) + 1;
    set({ bodyText: `${form.bodyText}{{${next}}}` });
  };
  const wrap = (sym: string) => set({ bodyText: `${form.bodyText}${sym}testo${sym}` });

  // Meta richiede variabili posizionali CONTIGUE a partire da 1 ({{1}},{{2}},…).
  const varsContiguous = vars.length === 0 || vars.every((v, i) => v === i + 1);

  const canSave = (mode === "edit"
    ? !!form.bodyText.trim()
    : !!form.name.trim() && !!form.bodyText.trim()) && varsContiguous;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto lg:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{mode === "edit" ? t("Modifica modello") : t("Nuovo modello")}</DialogTitle>
          <DialogDescription>
            {mode === "edit"
              ? t("Nome e lingua non si cambiano. Dopo il salvataggio Meta deve approvarlo di nuovo.")
              : t("Meta lo controlla prima di farlo usare: di servizio di solito in poche ore, promozionale in 24-48 ore.")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1.5 md:col-span-1">
              <Label>{t("Nome del modello *")}</Label>
              <Input
                placeholder={t("es. {esempio}", { esempio: "promemoria_appuntamento" })}
                value={form.name}
                disabled={mode === "edit"}
                onChange={(e) => set({ name: e.target.value })}
              />
              <p className="text-[11px] text-muted-foreground">{t("minuscole, numeri, _")}</p>
            </div>
            <div className="space-y-1.5">
              <Label>{t("Categoria")}</Label>
              <Select value={form.category} onValueChange={(v) => set({ category: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="UTILITY">{t("Di servizio")}</SelectItem>
                  <SelectItem value="MARKETING">{t("Promozionale")}</SelectItem>
                  <SelectItem value="AUTHENTICATION">{t("Codice di accesso")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("Lingua")}</Label>
              <Select value={form.language} onValueChange={(v) => set({ language: v })} disabled={mode === "edit"}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="it">{t("Italiano")}</SelectItem>
                  <SelectItem value="en">{t("Inglese")}</SelectItem>
                  <SelectItem value="es">{t("Spagnolo")}</SelectItem>
                  <SelectItem value="de">{t("Tedesco")}</SelectItem>
                  <SelectItem value="fr">{t("Francese")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("Intestazione (opzionale)")}</Label>
            <div className="flex flex-wrap gap-1.5">
              {([
                { k: "none", label: t("Nessuna") },
                { k: "text", label: t("Testo") },
                { k: "image", label: t("Foto") },
                { k: "video", label: t("Video") },
                { k: "document", label: t("PDF/Documento") },
              ] as const).map((o) => (
                <Button
                  key={o.k}
                  type="button"
                  size="sm"
                  variant={form.headerKind === o.k ? "scelta" : "outline"}
                  className="h-8"
                  onClick={() => set({ headerKind: o.k, headerText: o.k === "text" ? form.headerText : "",
                    ...(o.k === "none" || o.k === "text" ? { headerHandle: "", headerMediaUrl: "", headerMediaNome: "" } : {}) })}
                >
                  {o.label}
                </Button>
              ))}
            </div>
            {form.headerKind === "text" && (
              <Input
                placeholder={t("Titolo in cima al messaggio (max 60 caratteri)")}
                maxLength={60}
                value={form.headerText}
                onChange={(e) => set({ headerText: e.target.value })}
              />
            )}
            {(form.headerKind === "image" || form.headerKind === "video" || form.headerKind === "document") && (
              <div className="rounded-md border bg-muted/30 p-2.5 space-y-1.5">
                <input
                  type="file"
                  accept={form.headerKind === "image" ? "image/*" : form.headerKind === "video" ? "video/mp4,video/3gpp" : "application/pdf"}
                  disabled={caricando || !waNumberId}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) caricaMediaHeader(f, form.headerKind as "image" | "video" | "document"); e.target.value = ""; }}
                  className="block w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-primary file:px-2 file:py-1 file:text-primary-foreground"
                />
                {caricando && <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> {t("Carico il file…")}</p>}
                {form.headerMediaUrl && !caricando && (
                  <p className="text-[11px] text-emerald-700">{t("Caricato: {nome} ✓", { nome: form.headerMediaNome || t("file") })}</p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {t("{tipo} fino a 16 MB. Il file caricato è l'esempio per l'approvazione e viene allegato a ogni invio.", { tipo: form.headerKind === "image" ? t("Foto JPG/PNG") : form.headerKind === "video" ? t("Video MP4") : "PDF" })}
                </p>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>{t("Testo del messaggio *")}</Label>
              <div className="flex gap-1">
                <Button type="button" variant="outline" size="icon" className="h-7 w-7" title={t("Grassetto")} onClick={() => wrap("*")}>
                  <Bold className="h-3.5 w-3.5" />
                </Button>
                <Button type="button" variant="outline" size="icon" className="h-7 w-7" title={t("Corsivo")} onClick={() => wrap("_")}>
                  <Italic className="h-3.5 w-3.5" />
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-7 gap-1" title={t("Inserisci variabile")} onClick={insertVar}>
                  <Variable className="h-3.5 w-3.5" /> {t("Variabile")}
                </Button>
              </div>
            </div>
            <TestoCheCresce
              minRighe={5} maxAltezza={360}
              placeholder={"Ciao {{1}}, ti ricordiamo l'appuntamento del {{2}}. *Grassetto*, _corsivo_."}
              value={form.bodyText}
              onChange={(e) => set({ bodyText: e.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">
              {conPezzi(t("Personalizza con {uno}, {due}… Formattazione WhatsApp: {grassetto}, {corsivo}, {barrato}."), {
                uno: <code>{"{{1}}"}</code>, due: <code>{"{{2}}"}</code>,
                grassetto: <code>*{t("grassetto")}*</code>, corsivo: <code>_{t("corsivo")}_</code>, barrato: <code>~{t("barrato")}~</code>,
              })}
            </p>
          </div>

          {vars.length > 0 && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
              <Label className="text-xs">{t("Cosa scrivere negli spazi vuoti")}</Label>
              <p className="text-[11px] text-muted-foreground">
                {t("In fase di invio il valore si compila in automatico dal contatto. Scegli \"Testo fisso\" per usare un valore uguale per tutti.")}
              </p>
              {!varsContiguous && (
                <p className="flex items-center gap-1 text-[11px] font-medium text-destructive">
                  <AlertTriangle className="h-3 w-3" />
                  {t("Le variabili devono essere numerate in ordine: {esempio} senza salti.", { esempio: "{{1}}, {{2}}, {{3}}…" })}
                </p>
              )}
              <div className="space-y-2">
                {vars.map((v) => {
                  const mapped = form.mapping[v] || "";
                  return (
                    <div key={v} className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                      <span className="w-10 shrink-0 font-mono text-xs text-muted-foreground">{`{{${v}}}`}</span>
                      <Select
                        value={mapped || "__fixed__"}
                        onValueChange={(val) =>
                          set({ mapping: { ...form.mapping, [v]: val === "__fixed__" ? "" : val } })
                        }
                      >
                        <SelectTrigger className="h-8 sm:w-60"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__fixed__">{t("Testo fisso…")}</SelectItem>
                          {Object.entries(groupedOptions).map(([group, opts]) => (
                            <SelectGroup key={group}>
                              <SelectLabel>{t(group)}</SelectLabel>
                              {opts.map((o) => (
                                <SelectItem key={o.key} value={o.key}>{t(o.label)}</SelectItem>
                              ))}
                            </SelectGroup>
                          ))}
                        </SelectContent>
                      </Select>
                      {mapped ? (
                        <span className="text-[11px] text-muted-foreground">{t("es. {esempio}", { esempio: fieldSample(mapped, customFields) })}</span>
                      ) : (
                        <Input
                          className="h-8 flex-1"
                          placeholder={t("Valore di esempio (per Meta)")}
                          value={form.examples[v] ?? ""}
                          onChange={(e) => set({ examples: { ...form.examples, [v]: e.target.value } })}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>{t("Piè di pagina (opzionale)")}</Label>
            <Input
              placeholder={t("es. {esempio}", { esempio: "Rispondi STOP per annullare" })}
              value={form.footerText}
              onChange={(e) => set({ footerText: e.target.value })}
            />
          </div>

          {/* Bottoni: risposta rapida, link a un sito, chiama */}
          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("Bottoni (opzionale)")}</Label>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1" disabled={form.buttons.length >= 10}
                  onClick={() => set({ buttons: [...form.buttons, { type: "QUICK_REPLY", text: "" }] })}>
                  <Plus className="h-3 w-3" /> {t("Risposta rapida")}
                </Button>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1"
                  disabled={form.buttons.filter((b) => b.type === "URL").length >= 2}
                  onClick={() => set({ buttons: [...form.buttons, { type: "URL", text: "", url: "https://" }] })}>
                  <Plus className="h-3 w-3" /> {t("Link al sito")}
                </Button>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1"
                  disabled={form.buttons.some((b) => b.type === "PHONE_NUMBER")}
                  onClick={() => set({ buttons: [...form.buttons, { type: "PHONE_NUMBER", text: "Chiamaci", phone: "+39" }] })}>
                  <Plus className="h-3 w-3" /> {t("Chiama")}
                </Button>
              </div>
            </div>
            {form.buttons.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                {t("Aggiungi bottoni sotto il messaggio: fino a 10 a risposta rapida, 2 link a un sito, 1 per chiamare. Alla risposta rapida il cliente tocca il bottone e l'assistente AI riceve la risposta.")}
              </p>
            ) : (
              <div className="space-y-2">
                {form.buttons.map((b, i) => (
                  <div key={i} className="flex flex-col gap-1.5 rounded border bg-background p-2 sm:flex-row sm:items-center">
                    <span className="w-24 shrink-0 text-[11px] font-medium text-muted-foreground">
                      {b.type === "URL" ? t("Link") : b.type === "PHONE_NUMBER" ? t("Chiama") : t("Risposta")}
                    </span>
                    <Input className="h-8" placeholder={t("Testo del bottone (max 25)")} maxLength={25}
                      value={b.text}
                      onChange={(e) => set({ buttons: form.buttons.map((x, j) => j === i ? { ...x, text: e.target.value } : x) })} />
                    {b.type === "URL" && (
                      <Input className="h-8" placeholder="https://iltuosito.it"
                        value={b.url ?? ""}
                        onChange={(e) => set({ buttons: form.buttons.map((x, j) => j === i ? { ...x, url: e.target.value } : x) })} />
                    )}
                    {b.type === "PHONE_NUMBER" && (
                      <Input className="h-8" placeholder="+39 351 234 5678"
                        value={b.phone ?? ""}
                        onChange={(e) => set({ buttons: form.buttons.map((x, j) => j === i ? { ...x, phone: e.target.value } : x) })} />
                    )}
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("Togli il bottone")}
                      onClick={() => set({ buttons: form.buttons.filter((_, j) => j !== i) })}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
        <div className="lg:sticky lg:top-0"><AnteprimaTelefono messaggio={messaggioDaForm(form, customFields)} mittente={mittente} /></div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>{t("Annulla")}</Button>
          <Button onClick={() => onSubmit(form)} disabled={!canSave || isSaving}>
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {mode === "edit" ? t("Salva modifiche") : t("Invia per approvazione")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
