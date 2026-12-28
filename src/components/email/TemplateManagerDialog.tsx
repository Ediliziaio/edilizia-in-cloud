import { testoRicerca } from '@/lib/conversazioni/aziendali';
import { useState,useId } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompanyEmailTemplates, type CompanyEmailTemplate } from "@/hooks/useCompanyEmailTemplates";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Loader2, X, Check } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

export interface TemplateManagerDialogProps {
  companyIdOverride?:string|null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CATEGORY_OPTIONS = [
  { value: "generale", label: "Generale" },
  { value: "preventivo", label: "Preventivo" },
  { value: "sollecito", label: "Sollecito pagamento" },
  { value: "benvenuto", label: "Benvenuto" },
  { value: "appuntamento", label: "Appuntamento" },
];

const CATEGORY_COLORS: Record<string, string> = {
  generale: "bg-slate-100 text-slate-700",
  preventivo: "bg-blue-100 text-blue-700",
  sollecito: "bg-amber-100 text-amber-700",
  benvenuto: "bg-green-100 text-green-700",
  appuntamento: "bg-violet-100 text-violet-700",
};

interface FormState {
  name: string;
  category: string;
  subject: string;
  body_text: string;
}

const EMPTY_FORM: FormState = { name: "", category: "generale", subject: "", body_text: "" };

export function TemplateManagerDialog({ open, onOpenChange, companyIdOverride }: TemplateManagerDialogProps) {
  const tr = useT();
  const formId=useId();
  const [search,setSearch]=useState('');
  const { templates, isLoading, isError, createMutation, updateMutation, deleteMutation } = useCompanyEmailTemplates(companyIdOverride);
  const qc = useQueryClient();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<CompanyEmailTemplate | null>(null);

  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (t: CompanyEmailTemplate) => {
    setEditingId(t.id);
    setForm({ name: t.name, category: t.category, subject: t.subject, body_text: t.body_text });
    setShowForm(true);
  };

  const cancelForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast.error(tr("Il nome del template è obbligatorio")); return; }
    if(!form.subject.trim()&&!form.body_text.trim()){toast.error(tr('Aggiungi almeno un oggetto o un testo al template.'));return;}
    try {
      if (editingId) {
        await updateMutation.mutateAsync({ id: editingId, ...form });
        toast.success(tr("Template aggiornato"));
      } else {
        await createMutation.mutateAsync(form);
        toast.success(tr("Template creato"));
      }
      cancelForm();
    } catch (e) {
      toast.error(tr("Errore salvataggio"), { description: messaggioErrore(e) });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(tr("Template eliminato"));
    } catch (e) {
      toast.error(tr("Errore eliminazione"), { description: messaggioErrore(e) });
    } finally {
      setDeleteTarget(null);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="text-base">{tr("Gestione template email")}</DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto space-y-3 pr-1">
            {/* Form nuovo/modifica */}
            {showForm ? (
              <div className="rounded-xl border bg-slate-50 p-4 space-y-3">
                <p className="text-sm font-medium text-slate-700">
                  {editingId ? tr("Modifica template") : tr("Nuovo template")}
                </p>
                <div className="space-y-1">
                  <Label htmlFor={`${formId}-name`} className="text-xs">{tr("Nome *")}</Label>
                  <Input
                    id={`${formId}-name`} value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder={tr("Es. Invio preventivo")}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${formId}-category`} className="text-xs">{tr("Categoria")}</Label>
                  <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v }))}>
                    <SelectTrigger id={`${formId}-category`} className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="text-sm">{tr(o.label)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${formId}-subject`} className="text-xs">{tr("Oggetto")}</Label>
                  <Input
                    id={`${formId}-subject`} value={form.subject}
                    onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                    placeholder={tr("Oggetto del messaggio")}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${formId}-body`} className="text-xs">{tr("Testo")}</Label>
                  <TestoCheCresce
                    id={`${formId}-body`} value={form.body_text}
                    onChange={(e) => setForm((f) => ({ ...f, body_text: e.target.value }))}
                    placeholder={tr("Scrivi il testo del template…")}
                    minRighe={8} maxAltezza={480}
                    className="text-sm"
                  />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <Button size="sm" onClick={handleSave} disabled={isSaving} className="gap-1.5">
                    {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    {editingId ? tr("Aggiorna") : tr("Crea template")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={cancelForm} disabled={isSaving}>
                    <X className="h-3.5 w-3.5 mr-1" /> {tr("Annulla")}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="outline" onClick={openNew} className="gap-1.5 w-full">
                <Plus className="h-3.5 w-3.5" /> {tr("Nuovo template")}
              </Button>
            )}

            {!showForm && <Separator />}

            {!showForm&&templates.length>0&&<Input aria-label={tr('Cerca nei template salvati')} placeholder={tr('Cerca nome o oggetto…')} value={search} onChange={e=>setSearch(e.target.value)} className="h-8 text-xs"/>}
            {/* Lista template */}
            {isLoading ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : isError ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <p className="text-xs text-muted-foreground italic">{tr("Impossibile caricare i template.")}</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => qc.invalidateQueries({ queryKey: ["company_email_templates"] })}
                >
                  {tr("Riprova")}
                </Button>
              </div>
            ) : templates.length === 0 ? (
              <p className="text-xs text-muted-foreground italic text-center py-4">
                {tr("Nessun template ancora — clicca «Nuovo template» per crearne uno.")}
              </p>
            ) : (
              <ul className="space-y-2">
                {templates.filter(t=>testoRicerca([t.name,t.subject,t.body_text].join(' ')).includes(testoRicerca(search))).map((t) => (
                  <li key={t.id} className="flex items-start gap-2 rounded-lg border bg-white p-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-medium truncate">{t.name}</span>
                        <Badge className={`text-[10px] px-1.5 py-0 ${CATEGORY_COLORS[t.category] ?? CATEGORY_COLORS.generale}`}>
                          {CATEGORY_OPTIONS.find((o) => o.value === t.category)?.label ?? t.category}
                        </Badge>
                      </div>
                      {t.subject && (
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">{t.subject}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        onClick={() => openEdit(t)}
                        aria-label={`${tr("Modifica template")} ${t.name}`} title={tr("Modifica")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                        onClick={() => setDeleteTarget(t)}
                        aria-label={`${tr("Elimina template")} ${t.name}`} title={tr("Elimina")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Elimina template")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Sei sicuro di voler eliminare il template «{name}»? Questa azione non può essere annullata.", { name: String(deleteTarget?.name ?? "") })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-rose-600 hover:bg-rose-700"
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
