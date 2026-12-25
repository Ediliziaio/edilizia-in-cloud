/**
 * SettingsSopralluoghi — i modelli con cui si fa un sopralluogo
 *
 * Funzionalità:
 *  - Elenco di tutti i modelli (quelli di serie e quelli dell'azienda)
 *  - Interruttore per usare o no un modello nell'azienda (di base: tutti attivi)
 *  - «Anteprima»: come lo vede il tecnico e l'elenco di tutti i campi
 *  - «Copia» → una copia modificabile, dell'azienda
 *  - Elimina un modello dell'azienda (quelli di serie sono protetti)
 *
 * Permessi: la pagina si apre con «Personalizzazione» in vista. Chi lo ha solo in vista consulta
 * (elenco e anteprima); chi lo ha in modifica attiva, copia, crea, modifica ed elimina.
 */
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  listTemplatesWithSettings, toggleTemplateEnabled, cloneTemplate,
  deleteTemplate, createBlankTemplate, type TemplateWithSettings,
} from "@/lib/api/surveys";
import { SurveyTemplateEditor } from "./SurveyTemplateEditor";
import { SurveyTemplatePreview } from "./SurveyTemplatePreview";
import type { SurveyCategory } from "@/types/surveys";
import type { TemplateSchema } from "@/types/surveys";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Copy, Eye, FileEdit, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { GeneraModelloAi } from "@/components/sopralluoghi/GeneraModelloAi";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { AvvisoSolaLetturaImpostazioni } from "@/components/impostazioni/AvvisoSolaLetturaImpostazioni";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CATEGORY_ICON: Record<string, string> = {
  infissi: "🪟",
  bagno: "🛁",
  fotovoltaico: "☀️",
  ristrutturazione: "🏗️",
  cucina: "🍳",
  cappotto: "🏠",
  tetto: "🏘️",
  impianti: "⚡",
  pavimentazioni: "🪜",
  porte_interne: "🚪",
  climatizzazione: "❄️",
  pergole: "⛱️",
  piscine: "🏊",
  custom: "📋",
};

const CHIAVE = "survey-templates-with-settings";
const MSG_SOLA_LETTURA = "Non puoi modificare i modelli: serve «Personalizzazione» in modifica.";

/** Un rifiuto deciso dalla pagina (permesso, dato mancante): il messaggio è già in italiano e si mostra com'è. */
class ErroreControllo extends Error {}

/**
 * Difesa oltre ai pulsanti nascosti: una funzione di scrittura chiamata senza il permesso di modifica
 * non parte e dice perché. Restituisce true se ha rifiutato.
 */
type Tr = (testo: string, valori?: Record<string, string | number>) => string;

function rifiutaSolaLettura(puoModificare: boolean, t: Tr): boolean {
  if (puoModificare) return false;
  toast.error(t("Modello non modificato"), { description: t(MSG_SOLA_LETTURA) });
  return true;
}

/** Il motivo di un errore, in italiano e senza la parola «template» che l'API scrive nei suoi messaggi. */
function motivo(e: unknown, ripiego: string, t: Tr): string {
  if (e instanceof ErroreControllo) return e.message;
  const messaggio = e instanceof Error ? e.message : "";
  const usato = /usato da (\d+) riliev/i.exec(messaggio);
  if (usato) {
    const n = Number(usato[1]);
    return t(n === 1 ? "Questo modello è già stato usato in {n} sopralluogo: finché esistono non si può eliminare." : "Questo modello è già stato usato in {n} sopralluoghi: finché esistono non si può eliminare.", { n });
  }
  return userErrorMessage(e, ripiego);
}

export default function SettingsSopralluoghi() {
  const tr = useT();
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const { isFeatureEnabled } = useFeatureFlags();
  const enabled = isFeatureEnabled("surveys_module");
  // La pagina si apre con «Personalizzazione» in vista: per cambiare qualcosa serve averlo in modifica.
  const permissions = usePermissions();
  const puoModificare = Boolean(permissions.isAdmin || permissions.canEditSettingsCustomization);

  const { data: templates, isLoading, isError, error, refetch } = useQuery({
    // L'azienda sta nella chiave: cambiandola non restano a schermo i modelli di quella di prima.
    queryKey: [CHIAVE, companyId],
    queryFn: listTemplatesWithSettings,
    enabled,
  });

  const [editing, setEditing] = useState<TemplateWithSettings | null>(null);
  const [previewing, setPreviewing] = useState<TemplateWithSettings | null>(null);
  const [cloneDialog, setCloneDialog] = useState<TemplateWithSettings | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<TemplateWithSettings | null>(null);
  const [newDialogOpen, setNewDialogOpen] = useState(false);

  const toggleMut = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      toggleTemplateEnabled(id, enabled),
    onSuccess: (_esito, { enabled }) => {
      toast.success(enabled ? tr("Modello attivato") : tr("Modello disattivato"));
      qc.invalidateQueries({ queryKey: [CHIAVE] });
    },
    onError: (e) => toast.error(tr("Modello non aggiornato"), {
      description: motivo(e, tr("Non sono riuscito ad attivare o disattivare il modello. Riprova."), tr),
    }),
  });

  const attiva = (id: string, attivo: boolean) => {
    if (rifiutaSolaLettura(puoModificare, tr)) return;
    toggleMut.mutate({ id, enabled: attivo });
  };

  // Il titolo della pagina lo mette già il layout delle impostazioni: qui non se ne ripete uno.
  if (!enabled) {
    return (
      <div className="rounded-lg border bg-card px-4 py-3 text-sm">
        <p className="font-semibold">{tr("Modulo Sopralluoghi non attivo")}</p>
        <p className="mt-0.5 text-muted-foreground">
          {tr("Le impostazioni dei sopralluoghi sono disponibili solo per le aziende con il modulo Sopralluoghi abilitato.")}
        </p>
      </div>
    );
  }

  const list = templates ?? [];
  const activeCount = list.filter((t) => t.enabled_for_company).length;
  const propri = list.filter((t) => !t.is_system);
  const diSerie = list.filter((t) => t.is_system);
  const riepilogo = tr(activeCount === 1 ? "{n} attivo su {totale}" : "{n} attivi su {totale}", { n: activeCount, totale: list.length });

  const righe = (modelli: TemplateWithSettings[]) => modelli.map((t) => (
    <TemplateRow
      key={t.id}
      template={t}
      puoModificare={puoModificare}
      isToggling={toggleMut.isPending && toggleMut.variables?.id === t.id}
      onToggle={(en) => attiva(t.id, en)}
      onEdit={t.is_system || !puoModificare ? undefined : () => setEditing(t)}
      onPreview={() => setPreviewing(t)}
      onClone={() => setCloneDialog(t)}
      onDelete={() => setDeleteDialog(t)}
    />
  ));

  return (
    <div className="space-y-4">
      {!puoModificare && <AvvisoSolaLetturaImpostazioni permesso="Personalizzazione" />}

      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{!isLoading && !isError && riepilogo}</p>
        {puoModificare && (
          <NuovoInTestata sempre dati={{ etichetta: tr("Nuovo modello"), onClick: () => setNewDialogOpen(true) }}>
            <Button size="sm" onClick={() => setNewDialogOpen(true)} className="gap-1.5">
              <Plus className="h-4 w-4" />
              {tr("Nuovo modello")}
            </Button>
          </NuovoInTestata>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm">
          <div>
            <p className="font-medium">{tr("Non riesco a leggere i modelli")}</p>
            <p className="text-muted-foreground">{userErrorMessage(error, tr("Non sono riuscito a caricare i modelli. Riprova."))}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>{tr("Riprova")}</Button>
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-lg border px-4 py-3 text-sm">
          <p className="font-medium">{tr("Nessun modello disponibile")}</p>
          <p className="text-muted-foreground">
            {tr("I modelli di serie (Infissi, Bagno, Fotovoltaico, Ristrutturazione) dovrebbero esserci. Se non li vedi, scrivici.")}
          </p>
        </div>
      ) : (
        <>
          {propri.length > 0 && <SezioneImpostazione id="modelli-tuoi" titolo={tr("I tuoi modelli")}>{righe(propri)}</SezioneImpostazione>}
          {diSerie.length > 0 && (
            <SezioneImpostazione id="modelli-di-serie" titolo={tr("Modelli di serie")}
              descrizione={puoModificare ? tr("Pronti all'uso. Per cambiarne uno, fanne una copia.") : undefined}>
              {righe(diSerie)}
            </SezioneImpostazione>
          )}
        </>
      )}

      {/* Clone dialog */}
      {cloneDialog && (
        <CloneDialog
          source={cloneDialog}
          puoModificare={puoModificare}
          onClose={() => setCloneDialog(null)}
          onCloned={() => {
            setCloneDialog(null);
            qc.invalidateQueries({ queryKey: [CHIAVE] });
          }}
        />
      )}

      {/* Preview interattiva */}
      {previewing && (
        <SurveyTemplatePreview
          template={previewing}
          onClose={() => setPreviewing(null)}
        />
      )}

      {/* Editor a campi (solo i modelli dell'azienda) */}
      {editing && (
        <SurveyTemplateEditor
          templateId={editing.id}
          initialName={editing.name}
          initialDescription={editing.description}
          initialCategory={editing.category as SurveyCategory}
          initialAreaLabel={editing.area_label}
          initialAreaLabelPlural={editing.area_label_plural}
          initialElementLabel={editing.element_label}
          initialSchema={editing.schema}
          puoModificare={puoModificare}
          onClose={() => setEditing(null)}
        />
      )}

      {/* Nuovo modello */}
      {newDialogOpen && (
        <NewTemplateDialog
          systemTemplates={list.filter((t) => t.is_system)}
          puoModificare={puoModificare}
          onClose={() => setNewDialogOpen(false)}
          onCreated={async (newId) => {
            setNewDialogOpen(false);
            // Attendi il refetch effettivo prima di cercare in cache
            await qc.refetchQueries({ queryKey: [CHIAVE] });
            const fresh = (qc.getQueryData<TemplateWithSettings[]>([CHIAVE, companyId]) ?? [])
              .find((t) => t.id === newId);
            if (fresh) setEditing(fresh);
            else toast.success(tr("Modello creato. Modificalo dalla lista."));
          }}
        />
      )}

      {/* Delete confirm */}
      {deleteDialog && (
        <AlertDialog open onOpenChange={() => setDeleteDialog(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{tr("Eliminare «{name}»?", { name: String(deleteDialog.name ?? "") })}</AlertDialogTitle>
              <AlertDialogDescription>
                {tr("Il modello verrà eliminato per sempre. Si può eliminare solo un modello che nessun sopralluogo ha mai usato.")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (rifiutaSolaLettura(puoModificare, tr)) return;
                  try {
                    await deleteTemplate(deleteDialog.id);
                    toast.success(tr("Modello eliminato"));
                    qc.invalidateQueries({ queryKey: [CHIAVE] });
                    setDeleteDialog(null);
                  } catch (e) {
                    toast.error(tr("Modello non eliminato"), {
                      description: motivo(e, tr("Non sono riuscito a eliminare il modello. Riprova."), tr),
                    });
                  }
                }}
              >
                {tr("Elimina")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────────

function TemplateRow({
  template, puoModificare, isToggling, onToggle, onEdit, onPreview, onClone, onDelete,
}: {
  template: TemplateWithSettings;
  puoModificare: boolean;
  isToggling: boolean;
  onToggle: (enabled: boolean) => void;
  onEdit?: () => void;
  onPreview: () => void;
  onClone: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const { campi, foto } = useMemo(() => {
    const schema = template.schema as TemplateSchema;
    const conta = (sezioni: { fields?: unknown[] }[] | undefined) => (sezioni ?? []).reduce((n, s) => n + (s.fields?.length ?? 0), 0);
    const tipi = schema?.element_types ?? [];
    return {
      campi: conta(schema?.header_schema) + (schema?.area_definition?.fields?.length ?? 0) + tipi.reduce((n, e) => n + conta(e.sections), 0),
      foto: (schema?.general_required_photos?.length ?? 0) + (schema?.area_definition?.required_photos?.length ?? 0)
        + tipi.reduce((n, e) => n + (e.required_photos?.length ?? 0), 0),
    };
  }, [template.schema]);

  const statoId = `modello-stato-${template.id}`;
  const acceso = template.enabled_for_company;

  return (
    <div data-modello={template.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:flex-nowrap">
      <span className={cn("shrink-0 text-xl", !acceso && "opacity-50 grayscale")} aria-hidden="true">{CATEGORY_ICON[template.category] ?? "📋"}</span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium", !acceso && "text-muted-foreground")}>{template.name}</p>
        <p className="text-xs text-muted-foreground">
          {template.description && <span className="hidden sm:inline">{template.description} · </span>}
          {t("{campi} campi · {foto} foto", { campi, foto })}
        </p>
      </div>
      <div className="order-last flex w-full items-center justify-end gap-1 sm:order-none sm:w-auto sm:shrink-0">
        {onEdit && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onEdit}>
            <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />{t("Modifica")}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="gap-1.5" onClick={onPreview} title={t("Prova il modello come lo vede il tecnico")}>
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />{t("Anteprima")}
        </Button>
        {puoModificare && (
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={onClone} title={t("Fai una copia che puoi modificare")}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />{t("Copia")}
          </Button>
        )}
        {puoModificare && !template.is_system && (
          <Button variant="ghost" size="icon" onClick={onDelete} className="h-9 w-9 text-destructive" aria-label={t("Elimina")}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
      <Switch
        checked={acceso}
        disabled={!puoModificare || isToggling}
        onCheckedChange={onToggle}
        className="shrink-0"
        aria-label={t("Usa il modello {name}", { name: String(template.name ?? "") })}
        aria-describedby={statoId}
      />
      <span id={statoId} className="sr-only">{acceso ? t("Attivo") : t("Disattivo")}</span>
    </div>
  );
}

function NewTemplateDialog({
  systemTemplates, puoModificare, onClose, onCreated,
}: {
  systemTemplates: TemplateWithSettings[];
  puoModificare: boolean;
  onClose: () => void;
  onCreated: (newId: string) => void | Promise<void>;
}) {
  const tr = useT();
  const [mode, setMode] = useState<"blank" | "clone" | "ai">("blank");
  const [modelloAi, setModelloAi] = useState<{ schema: TemplateSchema; avvisi: string[] } | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("custom");
  const [description, setDescription] = useState("");
  const [sourceId, setSourceId] = useState<string>("");
  // Vale come «bozza» appena si cambia qualcosa rispetto alla finestra appena aperta.
  const modificato = mode !== "blank" || name !== "" || category !== "custom" || description !== "" || sourceId !== "";
  const confermaUscita = useSettingsDraftGuard(modificato);

  const createMut = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new ErroreControllo(tr("Scrivi il nome del modello."));
      if (mode === "clone") {
        if (!sourceId) throw new ErroreControllo(tr("Scegli il modello di serie da copiare."));
        return cloneTemplate(sourceId, name);
      }
      if (mode === "ai") {
        if (!modelloAi) throw new ErroreControllo(tr("Genera prima l'anteprima del modello."));
        return createBlankTemplate({ name, category, description: description || null, schema: modelloAi.schema });
      }
      return createBlankTemplate({ name, category, description: description || null });
    },
    onSuccess: (id) => {
      toast.success(mode === "clone" ? tr("Modello copiato: ora puoi personalizzarlo") : mode === "ai" ? tr("Modello creato dall'AI: controllalo nell'editor") : tr("Modello creato"));
      onCreated(id);
    },
    onError: (e) => toast.error(tr("Modello non creato"), {
      description: motivo(e, tr("Non sono riuscito a creare il modello. Riprova."), tr),
    }),
  });

  const chiudi = () => {
    if (createMut.isPending) return;
    if (confermaUscita()) onClose();
  };

  const crea = () => {
    if (rifiutaSolaLettura(puoModificare, tr)) return;
    createMut.mutate();
  };

  const canSubmit = name.trim().length >= 3 && (mode === "blank" || (mode === "clone" && sourceId) || (mode === "ai" && !!modelloAi));

  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta) chiudi(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            {tr("Nuovo modello di sopralluogo")}
          </DialogTitle>
          <DialogDescription>
            {tr("Parti da zero o da un modello di serie e personalizzalo.")}
          </DialogDescription>
        </DialogHeader>

        {/* Mode picker */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setMode("blank")}
            aria-pressed={mode === "blank"}
            className={cn(
              "flex items-center gap-2 rounded-lg border p-3 text-left transition-colors sm:block",
              mode === "blank" ? "border-primary bg-primary/5" : "border-muted hover:border-primary/40",
            )}
          >
            <FileEdit className="h-5 w-5 text-primary mb-1" />
            <p className="font-semibold text-sm">{tr("Da zero")}</p>
            <p className="text-[11px] text-muted-foreground">{tr("Modello vuoto: aggiungi tu sezioni, campi e foto")}</p>
          </button>
          <button
            type="button"
            onClick={() => setMode("clone")}
            aria-pressed={mode === "clone"}
            className={cn(
              "flex items-center gap-2 rounded-lg border p-3 text-left transition-colors sm:block",
              mode === "clone" ? "border-primary bg-primary/5" : "border-muted hover:border-primary/40",
            )}
          >
            <Copy className="h-5 w-5 text-primary mb-1" />
            <p className="font-semibold text-sm">{tr("Parti da uno di serie")}</p>
            <p className="text-[11px] text-muted-foreground">{tr("Copia un modello di serie (Infissi, Bagno…) e cambialo")}</p>
          </button>
          <button
            type="button"
            onClick={() => setMode("ai")}
            aria-pressed={mode === "ai"}
            className={cn(
              "flex items-center gap-2 rounded-lg border p-3 text-left transition-colors sm:block",
              mode === "ai" ? "border-primary bg-primary/5" : "border-muted hover:border-primary/40",
            )}
          >
            <Sparkles className="h-5 w-5 text-primary mb-1" />
            <p className="font-semibold text-sm">{tr("Descrivilo all'AI")}</p>
            <p className="text-[11px] text-muted-foreground">{tr("Racconta cosa si rileva: l'AI propone sezioni, campi e righe di preventivo")}</p>
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <Label htmlFor="nuovo-modello-nome" className="text-xs">{tr("Nome del nuovo modello")}</Label>
            <Input
              id="nuovo-modello-nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("Es. Rilievo Infissi Personalizzato")}
            />
          </div>

          {(mode === "blank" || mode === "ai") && (
            <>
              <div>
                <Label htmlFor="nuovo-modello-categoria" className="text-xs">{tr("Categoria")}</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="nuovo-modello-categoria"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[
                      ["custom", "📋 Altro"],
                      ["infissi", "🪟 Infissi"],
                      ["bagno", "🛁 Bagno"],
                      ["fotovoltaico", "☀️ Fotovoltaico"],
                      ["ristrutturazione", "🏗️ Ristrutturazione"],
                      ["cucina", "🍳 Cucina"],
                      ["cappotto", "🏠 Cappotto"],
                      ["tetto", "🏘️ Tetto"],
                      ["impianti", "⚡ Impianti"],
                      ["pavimentazioni", "🪜 Pavimentazioni"],
                      ["porte_interne", "🚪 Porte interne"],
                      ["climatizzazione", "❄️ Climatizzazione"],
                      ["pergole", "⛱️ Pergole e tende"],
                      ["piscine", "🏊 Piscine"],
                    ].map(([v, l]) => (
                      <SelectItem key={v} value={v}>{tr(l)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="nuovo-modello-descrizione" className="text-xs">{tr("Descrizione (facoltativa)")}</Label>
                <Textarea
                  id="nuovo-modello-descrizione"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder={tr("Cosa si rileva con questo modello e quando usarlo")}
                />
              </div>
            </>
          )}

          {mode === "ai" && <GeneraModelloAi categoria={category} esito={modelloAi} onEsito={setModelloAi} />}

          {mode === "clone" && (
            <div>
              <Label htmlFor="nuovo-modello-origine" className="text-xs">{tr("Modello di serie da copiare")}</Label>
              <Select value={sourceId} onValueChange={setSourceId}>
                <SelectTrigger id="nuovo-modello-origine"><SelectValue placeholder={tr("Scegli un modello…")} /></SelectTrigger>
                <SelectContent>
                  {systemTemplates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                {tr("Ne verrà creata una copia completa che potrai modificare.")}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={chiudi}>{tr("Annulla")}</Button>
          <Button
            onClick={crea}
            disabled={!canSubmit || createMut.isPending}
            className="gap-1.5"
          >
            {createMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {mode === "clone" ? tr("Copia e modifica") : tr("Crea e modifica")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CloneDialog({
  source, puoModificare, onClose, onCloned,
}: {
  source: TemplateWithSettings;
  puoModificare: boolean;
  onClose: () => void;
  onCloned: (newId: string) => void;
}) {
  const t = useT();
  const nomeIniziale = t("Copia di {nome}", { nome: source.name });
  const [name, setName] = useState(nomeIniziale);
  const confermaUscita = useSettingsDraftGuard(name !== nomeIniziale);
  const cloneMut = useMutation({
    mutationFn: () => cloneTemplate(source.id, name),
    onSuccess: (newId) => {
      toast.success(t("Modello copiato: ora puoi personalizzarlo"));
      onCloned(newId);
    },
    onError: (e) => toast.error(t("Copia non riuscita"), {
      description: motivo(e, t("Non sono riuscito a copiare il modello. Riprova."), t),
    }),
  });

  const chiudi = () => {
    if (cloneMut.isPending) return;
    if (confermaUscita()) onClose();
  };

  const copia = () => {
    if (rifiutaSolaLettura(puoModificare, t)) return;
    cloneMut.mutate();
  };

  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta) chiudi(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Copy className="h-4 w-4 text-primary" />
            {t("Copia «{nome}»", { nome: source.name })}
          </DialogTitle>
          <DialogDescription>
            {t("Fai una copia che puoi modificare: campi, foto richieste, sezioni.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="copia-modello-nome" className="text-xs">{t("Nome del nuovo modello")}</Label>
            <Input
              id="copia-modello-nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("Es. Rilievo Infissi Personalizzato")}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={chiudi}>{t("Annulla")}</Button>
          <Button
            onClick={copia}
            disabled={!name.trim() || cloneMut.isPending}
            className="gap-1.5"
          >
            {cloneMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {t("Copia e crea")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
