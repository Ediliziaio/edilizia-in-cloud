import DOMPurify from "dompurify";
import { useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Mail, Info } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { useDunningTemplatesList, useUpdateDunningTemplate } from "@/hooks/superadmin/useDunningTemplates";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { Link } from "react-router-dom";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import type { DunningTemplate } from "@/hooks/superadmin/useDunningTemplates";

// ─── Valori esempio per l'anteprima ────────────────────────

const PREVIEW_VARS: Record<string, string> = {
  company_name: "Acme Edili",
  amount_due: "1.250,00",
  due_date: "15/04/2026",
  payment_link: "https://pagamento.example.com",
};

/** Sostituisce le variabili {{nome}} con i valori esempio */
function applyPreviewVars(html: string): string {
  return html.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    return PREVIEW_VARS[key] ?? `{{${key}}}`;
  });
}

// ─── Helpers cursore textarea ─────────────────────────

/** Inserisce testo nella posizione del cursore in una textarea */
function insertAtCursor(
  textarea: HTMLTextAreaElement,
  text: string,
  onUpdate: (value: string) => void
): void {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const before = textarea.value.substring(0, start);
  const after = textarea.value.substring(end);
  const newValue = before + text + after;
  onUpdate(newValue);
  // Ripristina la posizione del cursore dopo il testo inserito
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(start + text.length, start + text.length);
  });
}

// ─── Editor template ────────────────────────────────

interface DunningTemplateEditorProps {
  template: DunningTemplate;
}

function DunningTemplateEditor({ template }: DunningTemplateEditorProps) {
  // Stato locale del form
  const [subject, setSubject] = useState(template.subject);
  const [bodyHtml, setBodyHtml] = useState(template.body_html);
  const [bodyText, setBodyText] = useState(template.body_text);
  const [isActive, setIsActive] = useState(template.is_active);

  // Tab modifica / anteprima
  const [editorTab, setEditorTab] = useState<"modifica" | "anteprima">("modifica");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mutation = useUpdateDunningTemplate();

  // Ricalcola il corpo di anteprima con variabili sostituite
  const previewBody = applyPreviewVars(bodyHtml);

  /** Inserisce la variabile {{nome}} nel textarea alla posizione del cursore */
  const insertVariable = useCallback((varName: string) => {
    const textarea = textareaRef.current;
    if (textarea) {
      insertAtCursor(textarea, `{{${varName}}}`, setBodyHtml);
    } else {
      setBodyHtml((prev) => prev + `{{${varName}}}`);
    }
  }, []);

  const handleSave = () => {
    mutation.mutate({
      id: template.id,
      subject,
      body_html: bodyHtml,
      body_text: bodyText,
      is_active: isActive,
    });
  };

  return (
    <Tabs value={editorTab} onValueChange={(v) => setEditorTab(v as "modifica" | "anteprima")} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="min-w-0 flex-1 text-sm font-semibold max-sm:basis-full">
          Passo {template.step_number} — {template.step_name}
          <span className="block text-xs font-normal text-muted-foreground">Parte dopo {template.trigger_days_overdue === 1 ? "1 giorno" : `${template.trigger_days_overdue} giorni`} di ritardo</span>
        </h2>
        <div className="flex items-center gap-2">
          <Switch id="dunning-active" checked={isActive} onCheckedChange={setIsActive} />
          <Label htmlFor="dunning-active" className="cursor-pointer text-xs">{isActive ? "Modello attivo" : "Modello spento"}</Label>
        </div>
        <Button onClick={handleSave} disabled={mutation.isPending} size="sm" className="h-8">
          {mutation.isPending ? "Salvataggio..." : "Salva"}
        </Button>
      </div>

      <div className="space-y-1">
        <Label htmlFor="dunning-subject" className="text-xs">Oggetto email</Label>
        <Input id="dunning-subject" className="h-9" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Oggetto del messaggio..." />
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="dunning-body-html" className="text-xs">Testo dell'email (HTML)</Label>
            <TabsList className="h-8">
              <TabsTrigger value="modifica" className="text-xs">Modifica</TabsTrigger>
              <TabsTrigger value="anteprima" className="text-xs">Anteprima</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="modifica" className="mt-0">
            <Textarea
              id="dunning-body-html"
              ref={textareaRef}
              className="resize-y font-mono text-sm"
              rows={14}
              value={bodyHtml}
              onChange={(e) => setBodyHtml(e.target.value)}
              placeholder="<p>Inserisci il corpo HTML del messaggio...</p>"
            />
          </TabsContent>
          <TabsContent value="anteprima" className="mt-0">
            <div
              className="prose prose-sm min-h-[200px] max-w-none overflow-auto rounded-md border bg-white p-3 text-sm text-slate-900"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(previewBody) }}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Con dati d'esempio: {PREVIEW_VARS.company_name}, {PREVIEW_VARS.amount_due} €, scadenza {PREVIEW_VARS.due_date}
            </p>
          </TabsContent>
          {template.variables.available.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Dati dell'azienda da inserire nel testo:</span>
              {template.variables.available.map((varName) => (
                <Button key={varName} type="button" variant="outline" size="sm" className="h-7 px-2 font-mono text-xs font-normal" onClick={() => insertVariable(varName)}>{`{{${varName}}}`}</Button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dunning-body-text" className="flex h-8 items-center text-xs">Senza grafica, per chi legge solo testo</Label>
          <Textarea
            id="dunning-body-text"
            className="resize-y font-mono text-sm"
            rows={14}
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            placeholder="Versione testo semplice del messaggio..."
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {template.updated_at ? `Ultimo aggiornamento: ${format(new Date(template.updated_at), "dd/MM/yyyy HH:mm", { locale: it })}` : "Mai modificato"}
      </p>
    </Tabs>
  );
}

// ─── Pagina principale ────────────────────────────────────

/** Pagina di gestione e modifica dei template email dunning */
export default function DunningTemplatesPage() {
  const { data: templates, isLoading, isError, refetch } = useDunningTemplatesList();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Template selezionato (oppure il primo disponibile)
  const selectedTemplate =
    templates?.find((t) => t.id === selectedId) ?? templates?.[0] ?? null;
  const attivi = (templates ?? []).filter((t) => t.is_active).length;
  const ultimoGiorno = (templates ?? []).length
    ? Math.max(...(templates ?? []).map((t) => t.trigger_days_overdue ?? 0))
    : null;

  return (
    <PaginaAzienda titolo="Modelli di sollecito" icona={Mail} azioni={<Button asChild variant="outline" size="sm" className={BOTTONE_SECONDARIO}><Link to="/admin/fatturato?tab=dunning">Recupero pagamenti</Link></Button>}>
      <NumeriPagina titolo="Sequenza" icona={Mail} inAttesa={isLoading} numeri={[
        { nome: "Passi", valore: templates?.length ?? "—" },
        { nome: "Attivi", valore: templates ? attivi : "—" },
        { nome: "Spenti", valore: templates ? templates.length - attivi : "—" },
        { nome: "Ultimo sollecito", valore: ultimoGiorno == null ? "—" : `${ultimoGiorno} giorni`, dettaglio: "dopo la scadenza" },
      ]} />

      {/* Avviso onesto: process-dunning ha i testi scritti nel codice e non
          legge dunning_email_templates; li usa solo execute-playbooks. */}
      <p role="note" className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Questi testi li usano solo le procedure automatiche (playbook). Le email che partono da sole a chi non paga hanno testi fissi: cambiarli qui non le cambia.</span>
      </p>

      {isError ? (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button>}>I modelli non sono stati letti.</Avviso>
      ) : !isLoading && !templates?.length ? (
        <Card><CardContent className="p-0"><StatoVuoto icona={Mail} titolo="Nessun modello ancora" testo="I passi della sequenza li aggiunge chi cura la parte tecnica: da qui si cambiano i testi." /></CardContent></Card>
      ) : (
        <div className="grid items-start gap-3 md:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
          <Card className="overflow-hidden"><CardContent className="p-0">
            <h2 className="border-b px-3 py-2 text-sm font-semibold">Sequenza dei solleciti</h2>
            {isLoading ? (
              <div className="space-y-2 p-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
            ) : (
              <ul className="divide-y">
                {templates?.map((template) => {
                  const scelto = selectedTemplate?.id === template.id;
                  return (
                    <li key={template.id}>
                      <button type="button" aria-current={scelto} onClick={() => setSelectedId(template.id)}
                        className={cn("w-full border-l-2 px-3 py-2 text-left hover:bg-muted/40", scelto ? "border-l-orange-500 bg-muted/50" : "border-l-transparent")}>
                        <span className="block truncate text-sm font-medium">{template.step_number}. {template.step_name}</span>
                        <span className="block text-xs text-muted-foreground">
                          Dopo {template.trigger_days_overdue === 1 ? "1 giorno" : `${template.trigger_days_overdue} giorni`} · <span className={template.is_active ? "text-emerald-700 dark:text-emerald-400" : undefined}>{template.is_active ? "Attivo" : "Spento"}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent></Card>

          <Card><CardContent className="p-3">
            {isLoading || !selectedTemplate ? (
              <div className="space-y-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-56 w-full" />
              </div>
            ) : (
              // Usa la key per resettare lo stato locale quando cambia il template selezionato
              <DunningTemplateEditor key={selectedTemplate.id} template={selectedTemplate} />
            )}
          </CardContent></Card>
        </div>
      )}
    </PaginaAzienda>
  );
}
