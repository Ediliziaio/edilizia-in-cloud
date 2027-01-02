import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { CampaignChanged, CampaignConflict, saveEditorRevision } from "@/components/email-marketing/CampaignConflict";
import { EmailStudio } from "@/components/email-marketing/EmailStudio";
import { useState, useRef, useEffect, useCallback } from "react";
import DOMPurify from "dompurify";
import { useParams, useNavigate } from "react-router-dom";
import { useEmailMarketingBase } from "@/components/email-marketing/useEmailMarketingBase";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import {
  ArrowLeft,
  Save,
  Eye,
  Send,
  Pencil,
  Check,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Link,
  Image,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Code,
  Undo,
  Redo,
  Loader2,
  Variable,
} from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const FONT_FAMILIES = [
  "Arial", "Georgia", "Helvetica", "Times New Roman", "Verdana", "Courier New", "Trebuchet MS",
];

const FONT_SIZES = ["10", "12", "14", "16", "18", "20", "24", "28", "32", "36", "48"];

const VARIABLES = [
  { label: "Nome contatto", value: "{{contact.first_name}}" },
  { label: "Cognome contatto", value: "{{contact.last_name}}" },
  { label: "Email contatto", value: "{{contact.email}}" },
  { label: "Telefono", value: "{{phone}}" },
  { label: "Città", value: "{{city}}" },
  { label: "Provincia", value: "{{province}}" },
  { label: "Azienda contatto", value: "{{contact_company}}" },
  { label: "Link disiscrizione", value: "{{unsubscribe_url}}" },
];
const sanitizeUrl = (url: string): string => {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:", "mailto:"].includes(parsed.protocol)) return "#";
    return parsed.toString();
  } catch {
    return "#";
  }
};

const escapeHtml = (str: string): string =>
  str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

  const ToolbarBtn = ({ execCmd, icon: Icon, cmd, value, title }: { execCmd: (cmd: string, value?: string) => void; icon: any; cmd: string; value?: string; title: string }) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button aria-label={title} variant="ghost" size="icon" className="h-8 w-8" onClick={() => execCmd(cmd, value)}>
          <Icon className="h-4 w-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );

export default function CampaignEditor() {
  const { id } = useParams();
  const { effectiveCompany } = useAuth();
  return <EditorSession key={[effectiveCompany?.id, id].join(":")} />;
}

function EditorSession() {
  const t = useT();
  const access = useMarketingEmailAccess();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const emailBase = useEmailMarketingBase();
  const qc = useQueryClient();
  const { effectiveCompany: company } = useAuth();
  const editorRef = useRef<HTMLDivElement>(null);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fontFamily, setFontFamily] = useState("Arial");
  const [fontSize, setFontSize] = useState("14");
  const [blockFormat, setBlockFormat] = useState("paragraph");

  // Dialog states for link and image insertion
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");

  const { data: campaign, isLoading } = useQuery({
    queryKey: [...queryKeys.campaignEditor.detail(id), company?.id, access.key],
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

  const version = useRef<string | null>(null);
  const initialized = useRef(false);
  useEffect(() => {
    if (campaign && !initialized.current && editorRef.current) {
      initialized.current = true;
      version.current = campaign.updated_at;
      setName(campaign.name);
      if (editorRef.current && campaign.html_content) {
        editorRef.current.innerHTML = DOMPurify.sanitize(campaign.html_content);
      }
    }
  }, [campaign]);

  const revision = useRef(0);
  useEffect(() => {
    if (autoSaveStatus === "saved") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [autoSaveStatus]);

  const [conflict, setConflict] = useState<number | null>(null);
  const saveMut = useMutation({
    scope: { id: ["email-save", company?.id, id].join(":") },
    mutationFn: async (payload: { name?: string; html_content?: string }) => {
      if (!access.edit) throw new Error("Accesso negato");
      if (!company?.id) throw new Error("Azienda non disponibile");
      await saveEditorRevision(company.id, id!, version, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.emailCampaigns.all });
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.builder(id) });
      qc.invalidateQueries({ queryKey: queryKeys.campaignEditor.sendSettings(id) });
    },
    onError: (e: any) => {
      setAutoSaveStatus("unsaved");
      if (e instanceof CampaignChanged) setConflict(revision.current);
      else toast.error("Errore salvataggio: " + e.message);
    },
  });

  const persist = useCallback((payload: Parameters<typeof saveMut.mutate>[0], next?: string) => {
    const current = ++revision.current;
    saveMut.mutate(payload, { onSuccess: () => {
      if (current !== revision.current) return;
      setAutoSaveStatus("saved");
      if (next) navigate(next);
    } });
  }, [saveMut, navigate]);

  const triggerAutoSave = useCallback((nextName?: string) => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    revision.current++;
    setAutoSaveStatus("unsaved");
    if (conflict !== null) {
      setConflict(revision.current);
      return;
    }
    autoSaveTimer.current = setTimeout(() => {
      if (!editorRef.current) return;
      setAutoSaveStatus("saving");
      persist({ html_content: editorRef.current.innerHTML, name: nextName ?? name });
    }, 3000);
  }, [name, persist, conflict]);

  // Cleanup timer on unmount to prevent memory leak
  useEffect(() => {
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, []);

  const handleManualSave = (next?: string) => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    if (!editorRef.current) return;
    setAutoSaveStatus("saving");
    persist({ html_content: editorRef.current.innerHTML, name }, next);
  };

  // NOTE: execCommand è deprecato nelle specifiche HTML. Percorso di migrazione consigliato:
  //   1. Installare @tiptap/react @tiptap/starter-kit @tiptap/extension-link @tiptap/extension-image
  //   2. Sostituire il <div contentEditable> con <EditorContent editor={editor} />
  //   3. Sostituire execCmd("bold") → editor.chain().focus().toggleBold().run()
  //   4. Sostituire execCmd("italic") → editor.chain().focus().toggleItalic().run()
  //   5. Salvare il contenuto con editor.getHTML() invece di editorRef.current.innerHTML
  // Per ora l'implementazione rimane basata su execCommand con fallback graceful.
  const execCmd = (cmd: string, value?: string) => {
    try {
      const supported = document.queryCommandSupported?.(cmd) ?? true;
      if (!supported) {
        console.warn(`[CampaignEditor] execCommand "${cmd}" non supportato in questo browser.`);
        return;
      }
      document.execCommand(cmd, false, value);
    } catch (e) {
      console.warn(`[CampaignEditor] execCommand "${cmd}" fallito:`, e);
    }
    editorRef.current?.focus();
    triggerAutoSave();
  };

  const handleInsertLink = () => {
    const selection = window.getSelection();
    setLinkText(selection?.toString() || "");
    setLinkUrl("");
    setLinkDialogOpen(true);
  };

  const confirmInsertLink = () => {
    if (!linkUrl) return;
    const safeUrl = sanitizeUrl(linkUrl);
    if (linkText) {
      execCmd("insertHTML", `<a href="${safeUrl}" target="_blank">${escapeHtml(linkText)}</a>`);
    } else {
      execCmd("createLink", safeUrl);
    }
    setLinkDialogOpen(false);
  };

  const handleInsertImage = () => {
    setImageUrl("");
    setImageAlt("");
    setImageDialogOpen(true);
  };

  const confirmInsertImage = () => {
    if (!imageUrl) return;
    const safeUrl = sanitizeUrl(imageUrl);
    execCmd("insertHTML", `<img loading="lazy" src="${safeUrl}" alt="${escapeHtml(imageAlt)}" style="max-width:100%" />`);
    setImageDialogOpen(false);
  };

  const insertVariable = (variable: string) => {
    execCmd("insertHTML", variable);
  };

  const handleFontFamily = (f: string) => {
    setFontFamily(f);
    execCmd("fontName", f);
  };

  const handleFontSize = (s: string) => {
    setFontSize(s);
    const sizeMap: Record<string, string> = { "10": "1", "12": "2", "14": "3", "16": "4", "18": "5", "20": "5", "24": "6", "28": "6", "32": "7", "36": "7", "48": "7" };
    execCmd("fontSize", sizeMap[s] || "3");
  };

  if (access.loading) return <p>{t("Caricamento...")}</p>;
  if (!access.list) return <p>{t("Accesso negato")}</p>;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex flex-col items-center justify-center h-screen gap-4">
        <p className="text-muted-foreground">{t("Campagna non trovata")}</p>
        <Button onClick={() => navigate(emailBase)}>{t("Torna alla lista")}</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-muted/30">
      {conflict !== null && company?.id && id && <CampaignConflict companyId={company.id} campaignId={id}
        name={name} revision={conflict} kind="html" read={() => editorRef.current?.innerHTML ?? ""} />}
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-background border-b shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="hidden md:inline-flex" onClick={() => autoSaveStatus === "saved" ? navigate(emailBase) : handleManualSave(emailBase)}>
            <ArrowLeft className="h-4 w-4 mr-1" /> {t("Indietro")}
          </Button>
          <Separator orientation="vertical" className="h-6" />
          <span className="text-xs text-muted-foreground">
            {autoSaveStatus === "saved" && t("✓ Salvato")}
            {autoSaveStatus === "saving" && t("Salvataggio...")}
            {autoSaveStatus === "unsaved" && t("● Modifiche non salvate")}
          </span>
        </div>

        {/* Editable campaign name */}
        <div className="flex items-center gap-2">
          {editingName ? (
            <div className="flex items-center gap-1">
              <Input
                className="h-8 w-64 text-center font-medium"
                value={name}
                onChange={(e) => { setName(e.target.value); triggerAutoSave(e.target.value); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { setEditingName(false); handleManualSave(); }
                }}
                autoFocus
              />
              <Button aria-label={t("Salva")} variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setEditingName(false); handleManualSave(); }}>
                <Check className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <button
              className="flex items-center gap-1 text-sm font-medium hover:text-primary transition-colors"
              onClick={() => setEditingName(true)}
            >
              {name}
              <Pencil className="h-3 w-3 text-muted-foreground" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {id && <EmailStudio campaignId={id} read={()=>editorRef.current?.innerHTML ?? ""}
            restore={html=>{if(typeof html==="string"&&editorRef.current){editorRef.current.innerHTML=DOMPurify.sanitize(html);triggerAutoSave();}}} />}
          <Button data-guida-mail="anteprima" variant="outline" size="sm" onClick={() => { setPreviewHtml(DOMPurify.sanitize(editorRef.current?.innerHTML || "")); setPreviewOpen(true); }}>
            <Eye className="h-4 w-4 mr-1" /> {t("Anteprima")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleManualSave()} disabled={!access.edit || saveMut.isPending}>
            <Save className="h-4 w-4 mr-1" /> {t("Salva")}
          </Button>
          <Button size="sm" disabled={saveMut.isPending} onClick={() => handleManualSave(`${emailBase}/campagna/${id}/impostazioni`)}>
            <Send className="h-4 w-4 mr-1" /> {t("Invia o programma")}
          </Button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-1 px-4 py-1.5 bg-background border-b flex-wrap shrink-0">
        <Select value={blockFormat} onValueChange={(v) => {
          setBlockFormat(v);
          if (v === "paragraph") {
            execCmd("formatBlock", "p");
          } else {
            execCmd("formatBlock", v);
          }
        }}>
          <SelectTrigger data-guida-mail="paragrafo" className="w-[120px] h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="paragraph">{t("Paragrafo")}</SelectItem>
            <SelectItem value="h1">{t("Titolo 1")}</SelectItem>
            <SelectItem value="h2">{t("Titolo 2")}</SelectItem>
            <SelectItem value="h3">{t("Titolo 3")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={fontFamily} onValueChange={handleFontFamily}>
          <SelectTrigger data-guida-mail="font" className="w-[130px] h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FONT_FAMILIES.map((f) => (
              <SelectItem key={f} value={f} style={{ fontFamily: f }}>{t(f)}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={fontSize} onValueChange={handleFontSize}>
          <SelectTrigger data-guida-mail="dimensione" className="w-[70px] h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FONT_SIZES.map((s) => (
              <SelectItem key={s} value={s}>{t("{s}px", { s: String(s ?? "") })}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Separator orientation="vertical" className="h-6 mx-1" />

        <ToolbarBtn execCmd={execCmd} icon={Bold} cmd="bold" title={t("Grassetto")} />
        <ToolbarBtn execCmd={execCmd} icon={Italic} cmd="italic" title={t("Corsivo")} />
        <ToolbarBtn execCmd={execCmd} icon={Underline} cmd="underline" title={t("Sottolineato")} />
        <ToolbarBtn execCmd={execCmd} icon={Strikethrough} cmd="strikeThrough" title={t("Barrato")} />

        <Separator orientation="vertical" className="h-6 mx-1" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button aria-label={t("Inserisci link")} variant="ghost" size="icon" className="h-8 w-8" onClick={handleInsertLink}>
              <Link className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("Link")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button aria-label={t("Inserisci immagine")} variant="ghost" size="icon" className="h-8 w-8" onClick={handleInsertImage}>
              <Image className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("Immagine")}</TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="h-6 mx-1" />

        <ToolbarBtn execCmd={execCmd} icon={AlignLeft} cmd="justifyLeft" title={t("Allinea a sinistra")} />
        <ToolbarBtn execCmd={execCmd} icon={AlignCenter} cmd="justifyCenter" title={t("Centra")} />
        <ToolbarBtn execCmd={execCmd} icon={AlignRight} cmd="justifyRight" title={t("Allinea a destra")} />
        <ToolbarBtn execCmd={execCmd} icon={AlignJustify} cmd="justifyFull" title={t("Giustifica")} />

        <Separator orientation="vertical" className="h-6 mx-1" />

        <ToolbarBtn execCmd={execCmd} icon={List} cmd="insertUnorderedList" title={t("Elenco puntato")} />
        <ToolbarBtn execCmd={execCmd} icon={ListOrdered} cmd="insertOrderedList" title={t("Elenco numerato")} />
        <ToolbarBtn execCmd={execCmd} icon={Code} cmd="formatBlock" value="pre" title={t("Codice")} />

        <Separator orientation="vertical" className="h-6 mx-1" />

        {/* Variables dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 text-xs gap-1">
              <Variable className="h-4 w-4" /> {t("Variabili")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {VARIABLES.map((v) => (
              <DropdownMenuItem key={v.value} onClick={() => insertVariable(v.value)}>
                {t(v.label)} <span className="ml-auto text-xs text-muted-foreground pl-3">{v.value}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Separator orientation="vertical" className="h-6 mx-1" />

        <ToolbarBtn execCmd={execCmd} icon={Undo} cmd="undo" title={t("Annulla")} />
        <ToolbarBtn execCmd={execCmd} icon={Redo} cmd="redo" title={t("Ripristina")} />
      </div>

      {/* Editor area */}
      <div className="flex-1 overflow-auto flex justify-center py-8 px-4">
        <div
          ref={editorRef}
          className="bg-background w-full max-w-[700px] min-h-[600px] p-8 border rounded-md shadow-sm focus:outline-none"
          contentEditable={access.edit}
          suppressContentEditableWarning
          onInput={() => triggerAutoSave()}
          style={{ fontFamily, fontSize: `${fontSize}px`, lineHeight: 1.6 }}
        />
      </div>

      {/* Preview dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Anteprima email")}</DialogTitle>
          </DialogHeader>
          <div
            className="border rounded-md p-6 bg-background"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </DialogContent>
      </Dialog>

      {/* Insert Link Dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Inserisci link")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("URL *")}</Label>
              <Input
                placeholder="https://esempio.com"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && confirmInsertLink()}
                autoFocus
              />
            </div>
            <div className="space-y-1">
              <Label>{t("Testo del link")}</Label>
              <Input
                placeholder={t("Clicca qui")}
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t("Lascia vuoto per usare il testo selezionato")}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLinkDialogOpen(false)}>{t("Annulla")}</Button>
            <Button onClick={confirmInsertLink} disabled={!linkUrl.trim()}>{t("Inserisci")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Insert Image Dialog */}
      <Dialog open={imageDialogOpen} onOpenChange={setImageDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Inserisci immagine")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{t("URL immagine *")}</Label>
              <Input
                placeholder="https://esempio.com/immagine.jpg"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && confirmInsertImage()}
                autoFocus
              />
            </div>
            <div className="space-y-1">
              <Label>{t("Testo alternativo")}</Label>
              <Input
                placeholder={t("Descrizione immagine")}
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
              />
            </div>
            {imageUrl && (
              <div className="border rounded-md p-2">
                <img loading="lazy" src={imageUrl} alt={imageAlt} className="max-h-32 mx-auto" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImageDialogOpen(false)}>{t("Annulla")}</Button>
            <Button onClick={confirmInsertImage} disabled={!imageUrl.trim()}>{t("Inserisci")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
