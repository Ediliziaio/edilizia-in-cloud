import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Activity, AlertCircle, CheckCircle2, Loader2, Pencil, Play, Plus, Trash2, Workflow } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import {
  usePlaybooksList,
  usePlaybookExecutions,
  useCreatePlaybook,
  useUpdatePlaybook,
  useDeletePlaybook,
  useTogglePlaybook,
  useRunPlaybooksNow,
} from "@/hooks/superadmin/usePlaybooks";
import type {
  Playbook,
  PlaybookAction,
  PlaybookExecution,
  CreatePlaybookPayload,
} from "@/hooks/superadmin/usePlaybooks";

// ─── Costanti eventi trigger ──────────────────────────────

const TRIGGER_EVENTI: Array<{ value: Playbook["trigger_event"]; label: string }> = [
  { value: "trial_started", label: "Prova iniziata" },
  { value: "trial_expiring_7d", label: "Prova in scadenza (7 giorni)" },
  { value: "trial_expired", label: "Prova scaduta" },
  { value: "payment_failed", label: "Pagamento fallito" },
  { value: "payment_recovered", label: "Pagamento recuperato" },
  // NB: upgrade/downgrade non sono ancora valutati dall'executor cron-based
  // (serve un evento webhook Stripe): etichettati come "in arrivo".
  { value: "plan_upgraded", label: "Piano superiore (in arrivo)" },
  { value: "plan_downgraded", label: "Piano inferiore (in arrivo)" },
  { value: "account_suspended", label: "Azienda sospesa" },
  { value: "churned", label: "Cliente perso" },
  { value: "reactivated", label: "Azienda riattivata" },
];

const TIPI_AZIONE: Array<{ value: PlaybookAction["type"]; label: string; requires: keyof PlaybookAction }> = [
  { value: "send_email", label: "Invia email", requires: "template_id" },
  { value: "add_tag", label: "Aggiungi tag", requires: "tag" },
  { value: "notify_superadmin", label: "Avvisa il superadmin", requires: "message" },
  { value: "update_flag", label: "Aggiorna flag", requires: "flag" },
];

const nomeEvento = (evento: string) => TRIGGER_EVENTI.find((e) => e.value === evento)?.label ?? evento;

const STATI: Record<string, { nome: string; tono: TonoNumero }> = {
  pending: { nome: "In attesa", tono: "spento" },
  running: { nome: "In esecuzione", tono: "attenzione" },
  completed: { nome: "Completata", tono: "buono" },
  failed: { nome: "Fallita", tono: "critico" },
};

// ─── Validation helper ────────────────────────────────────

function validateAction(a: PlaybookAction): string | null {
  if (a.type === "send_email" && !a.template_id?.trim()) return "template_id mancante";
  if (a.type === "add_tag" && !a.tag?.trim()) return "tag mancante";
  if (a.type === "notify_superadmin" && !a.message?.trim()) return "messaggio mancante";
  if (a.type === "update_flag" && !a.flag?.trim()) return "nome flag mancante";
  return null;
}

// ID locale stabile per le action durante l'editing — evita key={index} bug
// quando si rimuove un'azione (prima React riassegnava state agli index sbagliati).
type EditableAction = PlaybookAction & { _localId: string };
function addLocalId(a: PlaybookAction): EditableAction {
  return { ...a, _localId: crypto.randomUUID() };
}

// ─── Card singola azione ──────────────────────────────────

function ActionCard({
  azione, indice, onUpdate, onRimuovi, errore,
}: {
  azione: EditableAction;
  indice: number;
  onUpdate: (indice: number, updates: Partial<EditableAction>) => void;
  onRimuovi: (indice: number) => void;
  errore?: string | null;
}) {
  return (
    <div className={cn("space-y-3 rounded-lg border p-3", errore && "border-red-300 bg-red-50/30")}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1">
          <Label className="text-xs text-muted-foreground">Tipo azione</Label>
          <Select value={azione.type} onValueChange={(v) => onUpdate(indice, { type: v as PlaybookAction["type"] })}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIPI_AZIONE.map((t) => (
                <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-28">
          <Label className="text-xs text-muted-foreground" title="Il ritardo della singola azione non è ancora applicato: le azioni partono insieme">Ritardo (min)</Label>
          <Input
            type="number"
            min={0}
            className="h-8 text-sm"
            value={azione.delay_minutes}
            onChange={(e) => onUpdate(indice, { delay_minutes: Number(e.target.value) })}
          />
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="mt-4 h-8 w-8 text-destructive hover:text-destructive"
          onClick={() => onRimuovi(indice)}
          title="Rimuovi azione"
          aria-label="Rimuovi azione"
        >
          <Trash2 />
        </Button>
      </div>

      {azione.type === "send_email" && (
        <div>
          <Label className="text-xs text-muted-foreground">Codice del modello email *</Label>
          <Input
            className="h-8 text-sm"
            placeholder="es. welcome_trial"
            value={azione.template_id ?? ""}
            onChange={(e) => onUpdate(indice, { template_id: e.target.value })}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Il codice (o l’id) di un modello email già esistente: se non c’è, l’invio viene saltato.
          </p>
        </div>
      )}

      {azione.type === "add_tag" && (
        <div>
          <Label className="text-xs text-muted-foreground">Tag da aggiungere *</Label>
          <Input
            className="h-8 text-sm"
            placeholder="es. trial-scaduto"
            value={azione.tag ?? ""}
            onChange={(e) => onUpdate(indice, { tag: e.target.value })}
          />
        </div>
      )}

      {azione.type === "notify_superadmin" && (
        <div>
          <Label className="text-xs text-muted-foreground">Messaggio notifica *</Label>
          <Textarea
            className="text-sm min-h-[60px]"
            rows={2}
            placeholder="es. Azienda {{name}} ha fatto churn"
            value={azione.message ?? ""}
            onChange={(e) => onUpdate(indice, { message: e.target.value })}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Segnaposto: <code>{"{{name}}"}</code>, <code>{"{{plan}}"}</code>, <code>{"{{days}}"}</code>
          </p>
        </div>
      )}

      {azione.type === "update_flag" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-xs text-muted-foreground">Nome flag *</Label>
            <Input
              className="h-8 text-sm"
              placeholder="es. is_churned"
              value={azione.flag ?? ""}
              onChange={(e) => onUpdate(indice, { flag: e.target.value })}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Valore</Label>
            <div className="flex items-center gap-2 h-8">
              <Switch
                checked={azione.value === true || azione.value === "true"}
                onCheckedChange={(v) => onUpdate(indice, { value: v })}
                aria-label="Valore del flag"
              />
              <span className="text-xs text-muted-foreground">
                {azione.value === true || azione.value === "true" ? "sì" : "no"}
              </span>
            </div>
          </div>
        </div>
      )}

      {errore && (
        <p className="text-xs text-red-600 flex items-center gap-1">
          <AlertCircle className="h-3 w-3" /> {errore}
        </p>
      )}
    </div>
  );
}

// ─── Editor playbook inline ───────────────────────────────

function EditorPlaybook({ playbook, onChiudi }: { playbook: Playbook; onChiudi: () => void }) {
  const [nome, setNome] = useState(playbook.name);
  const [triggerEvent, setTriggerEvent] = useState<Playbook["trigger_event"]>(playbook.trigger_event);
  const [delayHours, setDelayHours] = useState(playbook.delay_hours);
  const [isActive, setIsActive] = useState(playbook.is_active);
  const [azioni, setAzioni] = useState<EditableAction[]>(() => playbook.actions.map(addLocalId));
  const [showValidation, setShowValidation] = useState(false);

  const { mutate: salva, isPending: salvando } = useUpdatePlaybook();

  function aggiungiAzione() {
    setAzioni((prev) => [...prev, addLocalId({ type: "send_email", delay_minutes: 0 })]);
  }
  function aggiornaAzione(indice: number, updates: Partial<EditableAction>) {
    setAzioni((prev) => prev.map((a, i) => (i === indice ? { ...a, ...updates } : a)));
  }
  function rimuoviAzione(indice: number) {
    setAzioni((prev) => prev.filter((_, i) => i !== indice));
  }

  // Validazione
  const erroriAzioni = useMemo(() => azioni.map(validateAction), [azioni]);
  const hasErrors = erroriAzioni.some(Boolean) || !nome.trim();
  const erroreNome = !nome.trim() ? "Nome obbligatorio" : null;

  function handleSalva() {
    if (hasErrors) {
      setShowValidation(true);
      return;
    }
    // Rimuove _localId prima di persistere
    const cleanActions: PlaybookAction[] = azioni.map(({ _localId, ...rest }) => rest);
    salva(
      {
        id: playbook.id,
        name: nome.trim(),
        trigger_event: triggerEvent,  // BUG FIX: prima veniva ignorato
        is_active: isActive,
        delay_hours: delayHours,
        actions: cleanActions,
      },
      { onSuccess: onChiudi },
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <Label>Nome *</Label>
        <Input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className={cn("mt-1", showValidation && erroreNome && "border-red-500")}
        />
        {showValidation && erroreNome && (
          <p className="text-xs text-red-600 mt-1">{erroreNome}</p>
        )}
      </div>

      <div>
        <Label>Quando parte</Label>
        <Select value={triggerEvent} onValueChange={(v) => setTriggerEvent(v as Playbook["trigger_event"])}>
          <SelectTrigger className="mt-1">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TRIGGER_EVENTI.map((e) => (
              <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex gap-4 items-end">
        <div className="flex-1">
          <Label>Ritardo esecuzione (ore)</Label>
          <Input
            type="number"
            min={0}
            className="mt-1"
            value={delayHours}
            onChange={(e) => setDelayHours(Number(e.target.value))}
          />
        </div>
        <div className="flex items-center gap-2 pb-1">
          <Switch checked={isActive} onCheckedChange={setIsActive} aria-label="Automazione attiva" />
          <Label>{isActive ? "Attiva" : "Spenta"}</Label>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <Label>Azioni ({azioni.length})</Label>
          {showValidation && erroriAzioni.filter(Boolean).length > 0 && (
            <span className="text-xs text-red-600">
              {erroriAzioni.filter(Boolean).length} errori di validazione
            </span>
          )}
        </div>
        <div className="space-y-2">
          {azioni.map((az, i) => (
            <ActionCard
              key={az._localId}   // BUG FIX: key stabile (prima era `key={i}`)
              azione={az}
              indice={i}
              onUpdate={aggiornaAzione}
              onRimuovi={rimuoviAzione}
              errore={showValidation ? erroriAzioni[i] : null}
            />
          ))}
        </div>

        <Button variant="outline" size="sm" className="mt-2" onClick={aggiungiAzione}><Plus /> Aggiungi azione</Button>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onChiudi}>Chiudi</Button>
        <Button onClick={handleSalva} disabled={salvando}>
          {salvando && <Loader2 className="animate-spin" />}
          Salva
        </Button>
      </DialogFooter>
    </div>
  );
}

// ─── Dialog: nuovo playbook ───────────────────────────────

// ─── Libreria playbook prebuilt ───────────────────────────

type LibraryPlaybook = {
  id: string;
  name: string;
  description: string;
  trigger: Playbook["trigger_event"];
  delay_hours: number;
  actions: PlaybookAction[];
};

const PLAYBOOK_LIBRARY: LibraryPlaybook[] = [
  {
    id: "welcome_trial",
    name: "Benvenuto trial (welcome flow)",
    description: "Email di benvenuto + tag + delay + email follow-up dopo 3 giorni",
    trigger: "trial_started",
    delay_hours: 0,
    actions: [
      { type: "add_tag", tag: "trial-attivo", delay_minutes: 0 },
      { type: "send_email", template_id: "welcome_trial", delay_minutes: 5 },
      { type: "send_email", template_id: "tips_week_1", delay_minutes: 60 * 24 * 3 },
      { type: "notify_superadmin", message: "Nuova azienda in trial: {{name}}", delay_minutes: 0 },
    ],
  },
  {
    id: "trial_ending_nurture",
    name: "Trial in scadenza (nurture)",
    description: "Email warning 7gg + suggerimento upgrade + tag segmentazione",
    trigger: "trial_expiring_7d",
    delay_hours: 0,
    actions: [
      { type: "send_email", template_id: "trial_ending_warning", delay_minutes: 0 },
      { type: "add_tag", tag: "trial-in-scadenza", delay_minutes: 0 },
      { type: "send_email", template_id: "trial_upgrade_offer", delay_minutes: 60 * 24 * 3 },
    ],
  },
  {
    id: "trial_expired_recovery",
    name: "Trial scaduto (recovery)",
    description: "Email recovery + tag + notifica admin per azione manuale",
    trigger: "trial_expired",
    delay_hours: 2,
    actions: [
      { type: "add_tag", tag: "trial-scaduto", delay_minutes: 0 },
      { type: "send_email", template_id: "trial_expired_recovery", delay_minutes: 0 },
      { type: "notify_superadmin", message: "Trial scaduto per {{name}}, considera chiamata personale", delay_minutes: 0 },
      { type: "update_flag", flag: "needs_attention", value: true, delay_minutes: 0 },
    ],
  },
  {
    id: "dunning_escalation",
    name: "Pagamento fallito (dunning)",
    description: "Sequenza recupero: email immediato + reminder 3gg + 7gg + notifica admin",
    trigger: "payment_failed",
    delay_hours: 0,
    actions: [
      { type: "add_tag", tag: "pagamento-fallito", delay_minutes: 0 },
      { type: "send_email", template_id: "payment_failed_first", delay_minutes: 60 },
      { type: "send_email", template_id: "payment_failed_reminder_3d", delay_minutes: 60 * 24 * 3 },
      { type: "send_email", template_id: "payment_failed_final", delay_minutes: 60 * 24 * 7 },
      { type: "notify_superadmin", message: "Dunning 7gg: {{name}} ancora non pagante", delay_minutes: 60 * 24 * 7 },
    ],
  },
  {
    id: "payment_recovered_thanks",
    name: "Pagamento recuperato (thank-you)",
    description: "Email di ringraziamento + rimozione tag dunning + notifica",
    trigger: "payment_recovered",
    delay_hours: 0,
    actions: [
      { type: "send_email", template_id: "payment_recovered_thanks", delay_minutes: 0 },
      { type: "update_flag", flag: "needs_attention", value: false, delay_minutes: 0 },
      { type: "notify_superadmin", message: "✅ Pagamento recuperato: {{name}}", delay_minutes: 0 },
    ],
  },
  {
    id: "upgrade_congrats",
    name: "Upgrade piano (congratulazioni)",
    description: "Email di ringraziamento per upgrade + onboarding feature nuove",
    trigger: "plan_upgraded",
    delay_hours: 0,
    actions: [
      { type: "add_tag", tag: "upgraded", delay_minutes: 0 },
      { type: "send_email", template_id: "upgrade_thanks", delay_minutes: 5 },
      { type: "send_email", template_id: "new_features_guide", delay_minutes: 60 * 24 },
      { type: "notify_superadmin", message: "🎉 Upgrade: {{name}}", delay_minutes: 0 },
    ],
  },
  {
    id: "churn_winback",
    name: "Churn (winback)",
    description: "Email winback + offerta sconto + notifica per outreach personale",
    trigger: "churned",
    delay_hours: 24,
    actions: [
      { type: "add_tag", tag: "churned", delay_minutes: 0 },
      { type: "send_email", template_id: "winback_offer", delay_minutes: 0 },
      { type: "notify_superadmin", message: "Contatto per churn: {{name}}, valuta chiamata", delay_minutes: 0 },
    ],
  },
  {
    id: "reactivation_welcome_back",
    name: "Riattivazione (welcome back)",
    description: "Email welcome back + rimozione tag churned + tag re-attivato",
    trigger: "reactivated",
    delay_hours: 0,
    actions: [
      { type: "add_tag", tag: "reactivated", delay_minutes: 0 },
      { type: "send_email", template_id: "welcome_back", delay_minutes: 0 },
      { type: "notify_superadmin", message: "✅ Riattivazione: {{name}}", delay_minutes: 0 },
    ],
  },
];

function DialogNuovoPlaybook({ aperto, onChiudi }: { aperto: boolean; onChiudi: () => void }) {
  const [tab, setTab] = useState<"library" | "custom">("library");
  const [nome, setNome] = useState("");
  const [evento, setEvento] = useState<Playbook["trigger_event"]>("trial_started");
  const [selectedLib, setSelectedLib] = useState<LibraryPlaybook | null>(null);
  const [libFilter, setLibFilter] = useState<Playbook["trigger_event"] | "all">("all");
  const { mutate: crea, isPending: creando } = useCreatePlaybook();

  const filteredLib = useMemo(
    () => libFilter === "all" ? PLAYBOOK_LIBRARY : PLAYBOOK_LIBRARY.filter(p => p.trigger === libFilter),
    [libFilter],
  );

  function handleCreaCustom() {
    if (!nome.trim()) return;
    const payload: CreatePlaybookPayload = { name: nome.trim(), trigger_event: evento };
    crea(payload, { onSuccess: onChiudi });
  }

  function handleCreaFromLibrary() {
    if (!selectedLib) return;
    const payload: CreatePlaybookPayload = {
      name: selectedLib.name,
      trigger_event: selectedLib.trigger,
      delay_hours: selectedLib.delay_hours,
      actions: selectedLib.actions,
    };
    crea(payload, { onSuccess: onChiudi });
  }

  return (
    <Dialog open={aperto} onOpenChange={onChiudi}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nuova automazione</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="library">Modelli pronti ({PLAYBOOK_LIBRARY.length})</TabsTrigger>
            <TabsTrigger value="custom">Crea da zero</TabsTrigger>
          </TabsList>

          <TabsContent value="library" className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs text-muted-foreground">
                Già pronte per i casi più comuni. Si possono cambiare dopo la creazione.
              </p>
              <Select value={libFilter} onValueChange={(v) => setLibFilter(v as Playbook["trigger_event"] | "all")}>
                <SelectTrigger aria-label="Filtra per evento" className="h-8 w-[220px] text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti gli eventi</SelectItem>
                  {TRIGGER_EVENTI.map(e => (
                    <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {filteredLib.map((lib) => {
                const isSelected = selectedLib?.id === lib.id;
                return (
                  <button
                    key={lib.id}
                    type="button"
                    onClick={() => setSelectedLib(lib)}
                    aria-pressed={isSelected}
                    className={cn("rounded-lg border p-3 text-left transition-colors", isSelected ? "border-orange-300 bg-orange-50 dark:bg-orange-950/40" : "hover:border-orange-200 hover:bg-muted/40")}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm truncate">{lib.name}</div>
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{lib.description}</p>
                      </div>
                      {isSelected && <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{nomeEvento(lib.trigger)}</span> · {lib.actions.length} azioni{lib.delay_hours > 0 && ` · dopo ${lib.delay_hours} ore`}
                    </p>
                  </button>
                );
              })}
            </div>

            {filteredLib.length === 0 && (
              <div className="text-center py-8 text-sm text-muted-foreground">
                Nessun modello pronto per questo evento. Usa «Crea da zero».
              </div>
            )}

            {/* Preview azioni selezionate */}
            {selectedLib && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <p className="text-xs font-semibold">Azioni del modello</p>
                <ol className="space-y-1.5 text-xs">
                  {selectedLib.actions.map((a, i) => {
                    const typeLabel = TIPI_AZIONE.find(t => t.value === a.type)?.label ?? a.type;
                    return (
                      <li key={i} className="flex items-start gap-2">
                        <span className="w-4 shrink-0 tabular-nums text-muted-foreground">{i + 1}.</span>
                        <div className="flex-1">
                          <span className="font-medium">{typeLabel}</span>
                          {a.template_id && <span className="text-muted-foreground"> — <code>{a.template_id}</code></span>}
                          {a.tag && <span className="text-muted-foreground"> — tag: <code>{a.tag}</code></span>}
                          {a.flag && <span className="text-muted-foreground"> — flag: <code>{a.flag}</code> → <code>{String(a.value)}</code></span>}
                          {a.message && <span className="text-muted-foreground"> — "{a.message.slice(0, 40)}..."</span>}
                          {a.delay_minutes > 0 && (
                            <span className="ml-2 text-orange-700 dark:text-orange-300">
                              dopo {a.delay_minutes < 60 ? `${a.delay_minutes} min` : a.delay_minutes < 60*24 ? `${Math.round(a.delay_minutes/60)} ore` : `${Math.round(a.delay_minutes/60/24)} giorni`}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </TabsContent>

          <TabsContent value="custom" className="mt-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              Crea un’automazione vuota, poi aggiungi le azioni.
            </p>
            <div>
              <Label>Nome *</Label>
              <Input className="mt-1" placeholder="es. Benvenuto alla prova" value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>
            <div>
              <Label>Quando parte</Label>
              <Select value={evento} onValueChange={(v) => setEvento(v as Playbook["trigger_event"])}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRIGGER_EVENTI.map((e) => (
                    <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={onChiudi}>Annulla</Button>
          {tab === "library" ? (
            <Button onClick={handleCreaFromLibrary} disabled={creando || !selectedLib}>
              {creando && <Loader2 className="animate-spin" />}
              {selectedLib ? `Usa "${selectedLib.name.slice(0, 30)}"` : "Seleziona un modello"}
            </Button>
          ) : (
            <Button onClick={handleCreaCustom} disabled={creando || !nome.trim()}>
              {creando && <Loader2 className="animate-spin" />}
              Crea vuota
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Esecuzioni ───────────────────────────────────────────

const secondi = (ex: PlaybookExecution) => ex.completed_at ? Math.round((new Date(ex.completed_at).getTime() - new Date(ex.started_at).getTime()) / 1000) : null;

function Esecuzioni() {
  const [statusFilter, setStatusFilter] = useState<PlaybookExecution["status"] | "all">("all");
  const [search, setSearch] = useState("");
  const { data: esecuzioni, isLoading } = usePlaybookExecutions({ status: statusFilter, limit: 100 });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return esecuzioni ?? [];
    return (esecuzioni ?? []).filter(e =>
      (e.company_name ?? "").toLowerCase().includes(q) ||
      (e.playbook_name ?? "").toLowerCase().includes(q) ||
      e.trigger_event.toLowerCase().includes(q) || nomeEvento(e.trigger_event).toLowerCase().includes(q)
    );
  }, [esecuzioni, search]);

  return (
    <>
      <BarraElenco label="Filtra le esecuzioni" destra={esecuzioni && <span className="text-xs text-muted-foreground">{filtered.length} di {esecuzioni.length}</span>}>
        <CampoRicerca etichetta="Cerca esecuzione" placeholder="Azienda, regola o evento" valore={search} onCambia={setSearch} />
        <TendinaBarra etichetta="Stato esecuzione" valore={statusFilter} onCambia={(v) => setStatusFilter(v as typeof statusFilter)}>
          <option value="all">Ogni stato</option>
          {Object.entries(STATI).map(([id, { nome }]) => <option key={id} value={id}>{nome}</option>)}
        </TendinaBarra>
      </BarraElenco>

      {isLoading ? <Skeleton className="h-40 w-full rounded-lg" /> : (
        <Card className="overflow-hidden">
          {filtered.length === 0 ? (
            <StatoVuoto icona={Activity} titolo={esecuzioni && esecuzioni.length > 0 ? "Nessun risultato per i filtri" : "Nessuna esecuzione registrata"} />
          ) : (
            <ElencoTabella nome="Registro esecuzioni" righe={filtered} chiave={(ex) => ex.id} colonne={[
              { titolo: "Azienda", cella: (ex) => ex.company_name ?? <span className="text-muted-foreground" title={ex.company_id}>{ex.company_id.slice(0, 8)}…</span>, classe: "max-w-64 truncate", suggerimento: (ex) => ex.company_name },
              { titolo: "Regola", cella: (ex) => ex.playbook_name ?? "—", classe: "max-w-72 truncate", suggerimento: (ex) => ex.playbook_name },
              { titolo: "Evento", cella: (ex) => nomeEvento(ex.trigger_event) },
              { titolo: "Stato", telefono: "destra", cella: (ex) => <Stato tono={STATI[ex.status]?.tono}>{STATI[ex.status]?.nome ?? ex.status}</Stato> },
              { titolo: "Iniziata", numero: true, cella: (ex) => format(new Date(ex.started_at), "dd/MM HH:mm", { locale: it }) },
              { titolo: "Durata", numero: true, cella: (ex) => { const durata = secondi(ex); return durata == null ? "—" : durata < 60 ? `${durata} s` : `${Math.round(durata / 60)} min`; } },
            ]} />
          )}
        </Card>
      )}
    </>
  );
}

// ─── Pagina principale ────────────────────────────────────

export default function PlaybooksPage() {
  const [vista, setVista] = useState<"regole" | "esecuzioni">("regole");
  const [dialogAperto, setDialogAperto] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Playbook | null>(null);
  const [search, setSearch] = useState("");
  const [filterEvent, setFilterEvent] = useState<Playbook["trigger_event"] | "all">("all");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");

  const { data: playbooks = [], isLoading, isError, refetch } = usePlaybooksList();
  const playbookSelezionato = playbooks.find((playbook) => playbook.id === selectedId);
  const { data: executions = [], dataUpdatedAt } = usePlaybookExecutions({ limit: 200 });
  const { mutate: elimina, isPending: eliminando } = useDeletePlaybook();
  const { mutate: toggle } = useTogglePlaybook();
  const { mutate: runNow, isPending: runningNow } = useRunPlaybooksNow();

  // Filtro + search playbooks
  const filteredPlaybooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return playbooks.filter((p) => {
      if (filterEvent !== "all" && p.trigger_event !== filterEvent) return false;
      if (filterStatus === "active" && !p.is_active) return false;
      if (filterStatus === "inactive" && p.is_active) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.trigger_event.toLowerCase().includes(q);
    });
  }, [playbooks, search, filterEvent, filterStatus]);

  const settimana = useMemo(() => {
    const ultime = executions.filter((e) => new Date(e.started_at).getTime() > dataUpdatedAt - 7 * 86_400_000);
    const riuscite = ultime.filter((e) => e.status === "completed").length;
    return { totale: ultime.length, riuscite, fallite: ultime.filter((e) => e.status === "failed").length };
  }, [executions, dataUpdatedAt]);
  const attive = playbooks.filter((p) => p.is_active).length;
  const azzera = () => { setSearch(""); setFilterEvent("all"); setFilterStatus("all"); };

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuova automazione", breve: "Nuova", onClick: () => setDialogAperto(true) }}
        azioni={vista === "esecuzioni" && (
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label="Esegui ora"
            disabled={runningNow || playbooks.every((p) => !p.is_active)}
            onClick={() => { if (window.confirm("Eseguire le regole attive? Le azioni possono inviare comunicazioni reali ai clienti.")) runNow(); }}
            title="Valuta ed esegue le regole attive, al massimo una volta per azienda e regola">
            {runningNow ? <Loader2 className="animate-spin" /> : <Play />}<span className="max-sm:hidden">Esegui ora</span>
          </Button>
        )} />
      <AccantoPagina>
        <VisteElenco<"regole" | "esecuzioni"> label="Sezioni automazioni" valore={vista} onCambia={setVista}
          viste={[{ id: "regole", nome: `Regole${playbooks.length ? ` (${playbooks.length})` : ""}` }, { id: "esecuzioni", nome: `Esecuzioni${executions.length ? ` (${executions.length})` : ""}` }]} />
      </AccantoPagina>

      <NumeriPagina titolo="Risultati" inAttesa={isLoading} numeri={[
        { nome: "Regole", valore: playbooks.length },
        { nome: "Attive", valore: attive },
        { nome: "Esecuzioni", valore: settimana.totale, spiega: "Negli ultimi 7 giorni" },
        { nome: "Riuscite", valore: settimana.totale ? `${Math.round((settimana.riuscite / settimana.totale) * 100)}%` : "—", spiega: settimana.totale ? `${settimana.riuscite} su ${settimana.totale} negli ultimi 7 giorni` : "Nessuna esecuzione negli ultimi 7 giorni" },
        { nome: "Errori", valore: settimana.fallite, spiega: "Negli ultimi 7 giorni", tono: "critico" },
      ]} />

      {vista === "esecuzioni" ? <Esecuzioni /> : (
        <>
          {isError && <Avviso critico azioni={<Button variant="outline" size="sm" onClick={() => void refetch()}>Riprova</Button>}>Impossibile caricare le automazioni.</Avviso>}
          {isLoading && <Skeleton className="h-40 w-full rounded-lg" />}
          {!isLoading && !isError && playbooks.length === 0 && (
            <Card><StatoVuoto icona={Workflow} titolo="Nessuna automazione configurata" azione={<Button size="sm" variant="outline" onClick={() => setDialogAperto(true)}>Esplora i modelli disponibili</Button>} /></Card>
          )}
          {playbooks.length > 0 && (
            <>
              <BarraElenco label="Filtra le automazioni" classeFiltri={FILTRI_A_CAPO}>
                <CampoRicerca rigaIntera etichetta="Cerca automazione" placeholder="Cerca automazione…" valore={search} onCambia={setSearch} />
                <TendinaBarra etichetta="Stato automazione" valore={filterStatus} onCambia={(v) => setFilterStatus(v as typeof filterStatus)}>
                  <option value="all">Tutte ({playbooks.length})</option>
                  <option value="active">Attive ({attive})</option>
                  <option value="inactive">Spente ({playbooks.length - attive})</option>
                </TendinaBarra>
                <TendinaBarra etichetta="Evento di avvio" valore={filterEvent} onCambia={(v) => setFilterEvent(v as typeof filterEvent)}>
                  <option value="all">Tutti gli eventi</option>
                  {TRIGGER_EVENTI.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
                </TendinaBarra>
              </BarraElenco>
              <Card className="overflow-hidden">
                {filteredPlaybooks.length === 0 ? (
                  <StatoVuoto icona={Workflow} titolo="Nessun risultato" azione={<Button size="sm" variant="outline" onClick={azzera}>Azzera filtri</Button>} />
                ) : (
                  <ElencoTabella nome="Automazioni" righe={filteredPlaybooks} chiave={(pb) => pb.id} onRiga={(pb) => setSelectedId(pb.id)} colonne={[
                    { titolo: "Regola", cella: (pb) => pb.name, classe: "max-w-md truncate", suggerimento: (pb) => pb.name },
                    { titolo: "Quando parte", telefono: "intera", cella: (pb) => nomeEvento(pb.trigger_event) },
                    { titolo: "Azioni", numero: true, cella: (pb) => pb.actions.length },
                    { titolo: "Ritardo", numero: true, cella: (pb) => pb.delay_hours > 0 ? `${pb.delay_hours} ore` : "—" },
                    { titolo: "Attiva", telefono: "destra", cella: (pb) => <Switch checked={pb.is_active} onCheckedChange={(val) => toggle({ id: pb.id, is_active: val })} className="scale-75" aria-label={`Attiva ${pb.name}`} /> },
                  ]} comandi={(pb) => <>
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="Modifica" aria-label={`Modifica ${pb.name}`} onClick={() => setSelectedId(pb.id)}><Pencil /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" title="Elimina" aria-label={`Elimina ${pb.name}`} onClick={() => setDeleteConfirm(pb)}><Trash2 /></Button>
                  </>} />
                )}
              </Card>
            </>
          )}
        </>
      )}

      <Dialog open={!!playbookSelezionato} onOpenChange={(open) => { if (!open) setSelectedId(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Modifica automazione</DialogTitle></DialogHeader>
          {playbookSelezionato && <EditorPlaybook key={playbookSelezionato.id} playbook={playbookSelezionato} onChiudi={() => setSelectedId(null)} />}
        </DialogContent>
      </Dialog>

      {/* Dialog nuovo playbook */}
      {dialogAperto && <DialogNuovoPlaybook aperto onChiudi={() => setDialogAperto(false)} />}

      {/* Confirm dialog delete — BUG FIX: prima deletava senza conferma */}
      <AlertDialog open={!!deleteConfirm} onOpenChange={(open) => { if (!open) setDeleteConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare "{deleteConfirm?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Il playbook verrà rimosso definitivamente insieme a tutte le sue azioni configurate.
              {deleteConfirm && deleteConfirm.actions.length > 0 && (
                <> Contiene <strong>{deleteConfirm.actions.length}</strong> {deleteConfirm.actions.length === 1 ? "azione" : "azioni"}.</>
              )}
              {" "}Le esecuzioni storiche rimarranno come log. Operazione irreversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteConfirm) {
                  elimina(deleteConfirm.id, {
                    onSuccess: () => {
                      setSelectedId((id) => id === deleteConfirm.id ? null : id);
                      setDeleteConfirm(null);
                    },
                  });
                }
              }}
              disabled={eliminando}
            >
              {eliminando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Elimina playbook
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
