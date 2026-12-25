import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check, Copy, Loader2, Lock, Trash2, UserRound, Variable, X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { ComandiScheda } from "@/components/admin/settings/SchedaAperta";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BUILTIN_FIELDS,
  FIELD_TYPES,
  FOLDER_LABELS,
  GROUP_OPTIONS,
  OBJECT_NAME_MAP,
  type UnifiedField,
  toSnakeCase,
} from "@/components/settings/CustomFieldsConfig";
import { formatError } from "@/lib/errors";
import { cn } from "@/lib/utils";

interface PlatformField {
  id: string;
  name: string;
  fieldType: string;
  namespace: string;
  folder: string;
  createdAt: string;
}

const SETTINGS_KEY = "platform_email_custom_fields";
const QUERY_KEY = ["platform-email-custom-fields"] as const;

const ADMIN_OBJECTS = [
  { value: "user", label: "Utente destinatario" },
  { value: "recipient", label: "Destinatario email" },
  { value: "platform", label: "Piattaforma" },
  { value: "admin", label: "Superadmin" },
  { value: "company", label: "Azienda cliente" },
  { value: "plan", label: "Piano / Abbonamento" },
  { value: "billing", label: "Billing" },
  { value: "partner", label: "Partner / Referral" },
  { value: "support", label: "Supporto" },
  { value: "sales", label: "Vendite" },
];

const CUSTOM_ADMIN_OBJECTS = ADMIN_OBJECTS.filter(
  (item) => item.value !== "user" && item.value !== "recipient",
);

// `UnifiedField` lo pretende per la pagina dell'azienda; qui l'oggetto è testo in colonna, senza colore.
const SENZA_COLORE = "bg-muted text-muted-foreground";

// Helper preset factory — DRY rispetto al precedente duplicato
function makeAccessUserField(id: string, name: string, varKey: string): UnifiedField {
  return {
    id,
    name,
    object: "Utente destinatario",
    folder: "user",
    folderColor: SENZA_COLORE,
    uniqueKey: `{{ ${varKey} }}`,
    createdAt: "2024-01-01",
    isSystem: true,
    fieldType: "text",
  };
}

function makeRecipientField(id: string, name: string, varKey: string): UnifiedField {
  return {
    id,
    name,
    object: "Destinatario email",
    folder: "recipient",
    folderColor: SENZA_COLORE,
    uniqueKey: `{{ ${varKey} }}`,
    createdAt: "2024-01-01",
    isSystem: true,
    fieldType: "text",
  };
}

const ACCESS_USER_FIELD_PRESETS: UnifiedField[] = [
  makeAccessUserField("sys_access_user_first_name",  "Nome utente",          "user.first_name"),
  makeAccessUserField("sys_access_user_last_name",   "Cognome utente",       "user.last_name"),
  makeAccessUserField("sys_access_user_full_name",   "Nome completo utente", "user.full_name"),
  makeAccessUserField("sys_access_user_email",       "Email utente",         "user.email"),
  makeAccessUserField("sys_access_user_role",        "Ruolo utente",         "user.role_label"),
  makeAccessUserField("sys_access_user_login_url",   "Link accesso utente",  "user.login_url"),
  makeRecipientField("sys_recipient_first_name",     "Nome destinatario",    "recipient.first_name"),
  makeRecipientField("sys_recipient_email",          "Email destinatario",   "recipient.email"),
];

// Label dell'oggetto per namespace admin (ADMIN_OBJECTS è la sorgente di verità).
const ADMIN_OBJECT_LABEL: Record<string, string> = Object.fromEntries(
  ADMIN_OBJECTS.map((o) => [o.value, o.label]),
);

// Factory DRY per i preset di sistema admin: id, label oggetto, tono cartella e
// variabile {{ namespace.key }} derivati in modo coerente dal namespace.
function makeAdminPreset(
  namespace: string,
  key: string,
  name: string,
  fieldType: string = "text",
): UnifiedField {
  return {
    id: `sys_${namespace}_${key}`,
    name,
    object: ADMIN_OBJECT_LABEL[namespace] ?? namespace,
    folder: namespace,
    folderColor: SENZA_COLORE,
    uniqueKey: `{{ ${namespace}.${key} }}`,
    createdAt: "2024-01-01",
    isSystem: true,
    fieldType,
  };
}

// Catalogo completo delle variabili di sistema esclusive del superadmin,
// organizzato per dominio. Sono variabili "advertised" da inserire nei template:
// la risoluzione a invio viene collegata progressivamente per namespace.
const ADMIN_FIELD_PRESETS: UnifiedField[] = [
  // Piattaforma / marketing piattaforma
  makeAdminPreset("platform", "name", "Nome piattaforma"),
  makeAdminPreset("platform", "legal_name", "Ragione sociale piattaforma"),
  makeAdminPreset("platform", "support_email", "Email supporto piattaforma"),
  makeAdminPreset("platform", "website_url", "Sito web"),
  makeAdminPreset("platform", "login_url", "Link di accesso"),
  makeAdminPreset("platform", "logo_url", "Logo (URL)"),
  makeAdminPreset("platform", "address", "Indirizzo"),
  makeAdminPreset("platform", "phone", "Telefono"),
  makeAdminPreset("platform", "privacy_url", "Informativa privacy"),
  makeAdminPreset("platform", "unsubscribe_url", "Link disiscrizione"),
  makeAdminPreset("platform", "current_year", "Anno corrente"),

  // Superadmin mittente
  makeAdminPreset("admin", "first_name", "Nome superadmin"),
  makeAdminPreset("admin", "last_name", "Cognome superadmin"),
  makeAdminPreset("admin", "full_name", "Nome completo superadmin"),
  makeAdminPreset("admin", "email", "Email superadmin"),
  makeAdminPreset("admin", "role_label", "Ruolo"),
  makeAdminPreset("admin", "signature", "Firma email"),

  // NB: il profilo "Azienda cliente" (namespace company.*) è già fornito dal
  // dizionario di sistema (oggetto "Azienda" in BUILTIN_FIELDS): non va
  // duplicato qui. I dati a livello account stanno nel namespace plan.* sotto.

  // Piano / Abbonamento (livello account/abbonamento dell'azienda cliente)
  makeAdminPreset("plan", "name", "Nome piano"),
  makeAdminPreset("plan", "price", "Prezzo", "number"),
  makeAdminPreset("plan", "billing_cycle", "Ciclo di fatturazione"),
  makeAdminPreset("plan", "seats", "Postazioni incluse", "number"),
  makeAdminPreset("plan", "status", "Stato abbonamento"),
  makeAdminPreset("plan", "trial_end_date", "Fine periodo di prova", "date"),
  makeAdminPreset("plan", "renewal_date", "Prossimo rinnovo", "date"),
  makeAdminPreset("plan", "started_at", "Inizio abbonamento", "date"),

  // Billing / fatturazione
  makeAdminPreset("billing", "mrr", "MRR azienda", "number"),
  makeAdminPreset("billing", "trial_end_date", "Scadenza prova", "date"),
  makeAdminPreset("billing", "amount_due", "Importo dovuto", "number"),
  makeAdminPreset("billing", "currency", "Valuta"),
  makeAdminPreset("billing", "next_invoice_date", "Prossima fattura", "date"),
  makeAdminPreset("billing", "last_payment_date", "Ultimo pagamento", "date"),
  makeAdminPreset("billing", "payment_method", "Metodo di pagamento"),
  makeAdminPreset("billing", "invoice_url", "Link ultima fattura"),

  // Partner / Referral
  makeAdminPreset("partner", "referrer_name", "Nome referrer"),
  makeAdminPreset("partner", "referral_code", "Codice referral"),
  makeAdminPreset("partner", "referral_url", "Link invito"),
  makeAdminPreset("partner", "tier", "Livello partner"),
  makeAdminPreset("partner", "commission_rate", "% commissione", "number"),
  makeAdminPreset("partner", "commission_earned", "Commissioni maturate", "number"),
  makeAdminPreset("partner", "referrals_count", "Inviti totali", "number"),
  makeAdminPreset("partner", "conversions_count", "Conversioni", "number"),
  makeAdminPreset("partner", "payout_pending", "Payout in attesa", "number"),

  // Vendite
  makeAdminPreset("sales", "owner_name", "Commerciale assegnato"),
  makeAdminPreset("sales", "owner_email", "Email commerciale"),
  makeAdminPreset("sales", "owner_phone", "Telefono commerciale"),
  makeAdminPreset("sales", "demo_url", "Link demo"),
  makeAdminPreset("sales", "quote_url", "Link preventivo"),

  // Supporto
  makeAdminPreset("support", "agent_name", "Operatore supporto"),
  makeAdminPreset("support", "email", "Email supporto"),
  makeAdminPreset("support", "ticket_url", "Link ticket"),
  makeAdminPreset("support", "help_center_url", "Centro assistenza"),
  makeAdminPreset("support", "sla", "SLA di risposta"),
];

// Filtro aggregato dietro la KPI "Campi sistema admin": i preset di sistema admin
// sono distribuiti su più oggetti (Piattaforma, Piano, Billing, Partner…), quindi
// l'oggetto "Superadmin" da solo ne mostrerebbe solo una parte. Questo gruppo li raccoglie tutti.
const ADMIN_SYSTEM_GROUP = "admin-system";
const ADMIN_PRESET_IDS = new Set(ADMIN_FIELD_PRESETS.map((field) => field.id));

function parseFields(value: string | null): PlatformField[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((field): field is PlatformField => {
      return (
        typeof field?.id === "string" &&
        typeof field?.name === "string" &&
        typeof field?.fieldType === "string" &&
        typeof field?.namespace === "string" &&
        typeof field?.folder === "string" &&
        typeof field?.createdAt === "string"
      );
    });
  } catch {
    return [];
  }
}

function fieldObjectLabel(value: string): string {
  return ADMIN_OBJECTS.find((item) => item.value === value)?.label ?? OBJECT_NAME_MAP[value] ?? value;
}

// Chiavi snake_case riservate dal sistema — non usabili per campi custom
const RESERVED_KEYS = new Set(["id", "type", "created_at", "updated_at"]);

// Type cast helper centralizzato — evita la ripetizione del pattern fragile
type SettingsRow = { value: string | null };
type SupabaseUntyped = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => Promise<{
          data: SettingsRow | null;
          error: { message: string } | null;
        }>;
      };
    };
    upsert: (
      rows: Array<{ key: string; value: string }>,
      opts: { onConflict: string },
    ) => Promise<{ error: { message: string } | null }>;
  };
};
const sb = supabase as unknown as SupabaseUntyped;

export function PlatformCustomFieldsPanel() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState("all");
  const [name, setName] = useState("");
  const [fieldType, setFieldType] = useState("text");
  const [namespace, setNamespace] = useState("platform");
  const [deleteTarget, setDeleteTarget] = useState<UnifiedField | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fieldsQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async (): Promise<PlatformField[]> => {
      const { data, error } = await sb
        .from("platform_settings")
        .select("value")
        .eq("key", SETTINGS_KEY)
        .maybeSingle();
      if (error) throw new Error(error.message || "Errore caricamento campi");
      return parseFields(data?.value ?? null);
    },
    staleTime: 30_000,
  });

  const customFields = useMemo(() => fieldsQuery.data ?? [], [fieldsQuery.data]);

  const allFields = useMemo<UnifiedField[]>(() => {
    const adminCustom: UnifiedField[] = customFields.map((field) => ({
      id: field.id,
      name: field.name,
      object: fieldObjectLabel(field.namespace),
      folder: field.folder,
      folderColor: SENZA_COLORE,
      uniqueKey: `{{ ${field.namespace}.${toSnakeCase(field.name)} }}`,
      createdAt: field.createdAt,
      isSystem: false,
      fieldType: field.fieldType,
    }));
    return [...ACCESS_USER_FIELD_PRESETS, ...BUILTIN_FIELDS, ...ADMIN_FIELD_PRESETS, ...adminCustom];
  }, [customFields]);

  const filtered = useMemo(() => {
    let result = allFields;
    if (groupBy === ADMIN_SYSTEM_GROUP) {
      result = result.filter((field) => ADMIN_PRESET_IDS.has(field.id));
    } else if (groupBy !== "all") {
      const target = OBJECT_NAME_MAP[groupBy] ?? fieldObjectLabel(groupBy);
      result = result.filter((field) => field.object === target || field.folder === groupBy);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((field) =>
        field.name.toLowerCase().includes(q) ||
        field.object.toLowerCase().includes(q) ||
        field.uniqueKey.toLowerCase().includes(q) ||
        (FOLDER_LABELS[field.folder] ?? field.folder).toLowerCase().includes(q),
      );
    }
    return result;
  }, [allFields, groupBy, search]);

  const saveFields = useMutation({
    mutationFn: async (nextFields: PlatformField[]) => {
      const { error } = await sb
        .from("platform_settings")
        .upsert([{ key: SETTINGS_KEY, value: JSON.stringify(nextFields) }], { onConflict: "key" });
      if (error) throw new Error(error.message || "Errore salvataggio");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => toast.error(`Errore campi personalizzati: ${formatError(err)}`),
  });

  const computedKey = useMemo(() => toSnakeCase(name.trim() || ""), [name]);

  // Chiavi normalizzate ("ns.key") di TUTTI i preset di sistema: un campo
  // custom non deve mai collidere con un preset, altrimenti la stessa
  // variabile {{ ns.key }} avrebbe due definizioni e risoluzione ambigua.
  const systemFieldKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const field of [...ACCESS_USER_FIELD_PRESETS, ...BUILTIN_FIELDS, ...ADMIN_FIELD_PRESETS]) {
      keys.add(field.uniqueKey.replace(/[{}\s]/g, ""));
    }
    return keys;
  }, []);

  const validationError = useMemo(() => {
    const cleanName = name.trim();
    if (!cleanName) return null; // niente messaggio finché vuoto
    if (cleanName.length < 2) return "Minimo 2 caratteri";
    if (cleanName.length > 60) return "Massimo 60 caratteri";
    if (!computedKey) return "Nome non valido (almeno una lettera o un numero)";
    if (RESERVED_KEYS.has(computedKey)) return `"${computedKey}" è una chiave riservata di sistema`;
    if (systemFieldKeys.has(`${namespace}.${computedKey}`)) {
      return `{{ ${namespace}.${computedKey} }} è già un campo di sistema`;
    }
    const exists = customFields.some(
      (field) => field.namespace === namespace && toSnakeCase(field.name) === computedKey,
    );
    if (exists) return "Esiste già un campo con questa chiave nella stessa area";
    return null;
  }, [name, namespace, customFields, computedKey, systemFieldKeys]);

  const addField = () => {
    const cleanName = name.trim();
    // Guard anche su isPending: l'Enter nel campo nome non passa dal bottone
    // disabilitato e senza guard creava doppi submit ravvicinati.
    if (!cleanName || validationError || saveFields.isPending) return;
    // ID uuid per evitare collisioni anche su inserimenti ravvicinati
    const uuid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const next: PlatformField[] = [
      ...customFields,
      {
        id: `platform-field-${uuid}`,
        name: cleanName,
        fieldType,
        namespace,
        folder: namespace,
        createdAt: new Date().toISOString(),
      },
    ];
    saveFields.mutate(next, {
      onSuccess: () => {
        toast.success("Campo admin aggiunto", {
          description: `Variabile: {{ ${namespace}.${computedKey} }}`,
        });
        setDialogOpen(false);
        setName("");
        setFieldType("text");
        setNamespace("platform");
      },
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    saveFields.mutate(
      customFields.filter((field) => field.id !== deleteTarget.id),
      {
        onSuccess: () => {
          toast.success("Campo admin eliminato", {
            description: "I template che usano questa variabile mostreranno la chiave non risolta.",
          });
          setDeleteTarget(null);
        },
        onError: () => setDeleteTarget(null),
      },
    );
  };

  const copyKey = (key: string) => {
    const cleanKey = key.trim();
    navigator.clipboard.writeText(cleanKey).then(
      () => {
        setCopiedKey(cleanKey);
        toast.success("Variabile copiata");
        setTimeout(() => setCopiedKey((curr) => (curr === cleanKey ? null : curr)), 1500);
      },
      () => toast.error("Impossibile copiare negli appunti"),
    );
  };

  const handleClearFilters = () => {
    setSearch("");
    setGroupBy("all");
  };

  const hasActiveFilters = search.trim() !== "" || groupBy !== "all";
  const isInitialLoad = fieldsQuery.isLoading && customFields.length === 0;

  return (
    <div className="space-y-3">
      <ComandiScheda nuovo={{ etichetta: "Aggiungi campo admin", breve: "Aggiungi", onClick: () => setDialogOpen(true), disabled: fieldsQuery.isError }} />
      <NumeriPagina titolo="Campi" icona={Variable} numeri={[
        { nome: "Utente che riceve accesso", valore: ACCESS_USER_FIELD_PRESETS.length, onClick: () => setGroupBy("user"), attivo: groupBy === "user" },
        { nome: "Campi sistema azienda", valore: BUILTIN_FIELDS.length, onClick: () => setGroupBy("all"), attivo: groupBy === "all" },
        { nome: "Campi sistema admin", valore: ADMIN_FIELD_PRESETS.length, onClick: () => setGroupBy(ADMIN_SYSTEM_GROUP), attivo: groupBy === ADMIN_SYSTEM_GROUP },
        { nome: "Campi admin creati", valore: customFields.length },
      ]} />

      <BarraElenco label="Cerca e filtra i campi">
        <CampoRicerca etichetta="Cerca campo, oggetto o variabile" placeholder="Cerca campo, oggetto o variabile (es. user.email)" valore={search} onCambia={setSearch} />
        <Select value={groupBy} onValueChange={setGroupBy}>
          <SelectTrigger aria-label="Gruppo" className={TENDINA_STATO_BARRA}><SelectValue placeholder="Raggruppa per" /></SelectTrigger>
          <SelectContent>
            {[
              ...GROUP_OPTIONS,
              { value: ADMIN_SYSTEM_GROUP, label: `Tutti i campi admin (${ADMIN_FIELD_PRESETS.length})` },
              ...ADMIN_OBJECTS.filter((item) => !GROUP_OPTIONS.some((group) => group.value === item.value)),
            ].map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={handleClearFilters} className="h-8 gap-1 px-2 text-xs">
            <X className="h-3 w-3" /> Pulisci filtri
          </Button>
        )}
      </BarraElenco>

      {/* ── Tabella ──────────────────────────────────────────────────── */}
      <Card className="overflow-hidden"><CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campo</TableHead>
              <TableHead>Oggetto</TableHead>
              <TableHead>Cartella</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Variabile email</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isInitialLoad ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  Caricamento campi…
                </TableCell>
              </TableRow>
            ) : fieldsQuery.isError ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm">
                  <div className="flex flex-col items-center gap-2 text-destructive">
                    <span>Errore caricamento: {formatError(fieldsQuery.error)}</span>
                    <Button variant="outline" size="sm" onClick={() => fieldsQuery.refetch()}>
                      Riprova
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  {hasActiveFilters ? (
                    <div className="space-y-2">
                      <p>Nessun campo corrisponde ai filtri.</p>
                      <Button variant="outline" size="sm" onClick={handleClearFilters}>
                        Pulisci filtri
                      </Button>
                    </div>
                  ) : (
                    <p>Nessun campo configurato. Aggiungi il primo campo admin.</p>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((field) => {
                const cleanKey = field.uniqueKey.trim();
                const isCopied = copiedKey === cleanKey;
                return (
                  <TableRow key={field.id} className="group whitespace-nowrap">
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {field.isSystem ? (
                          field.folder === "user" || field.folder === "recipient" ? (
                            <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Campo di sistema" />
                          )
                        ) : (
                          <Variable className="h-3.5 w-3.5 text-primary" aria-label="Campo personalizzato" />
                        )}
                        <span className="font-medium">{field.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{field.object}</TableCell>
                    <TableCell className="text-muted-foreground">{FOLDER_LABELS[field.folder] ?? fieldObjectLabel(field.folder)}</TableCell>
                    <TableCell className="text-muted-foreground">{field.fieldType ?? "text"}</TableCell>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => copyKey(cleanKey)}
                        className={cn(
                          "inline-flex items-center gap-2 rounded px-2 py-1 font-mono text-xs transition-colors",
                          isCopied ? "bg-orange-50 text-orange-800 dark:bg-orange-950/30 dark:text-orange-300" : "bg-muted hover:bg-muted/70",
                        )}
                        aria-label={`Copia variabile ${cleanKey}`}
                        title={`Copia ${cleanKey} negli appunti`}
                      >
                        {field.uniqueKey}
                        {isCopied
                          ? <Check className="h-3.5 w-3.5" />
                          : <Copy className="h-3.5 w-3.5 text-muted-foreground" />}
                      </button>
                    </TableCell>
                    <TableCell>
                      {!field.isSystem && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={() => setDeleteTarget(field)}
                          disabled={saveFields.isPending}
                          aria-label={`Elimina campo ${field.name}`}
                          title="Elimina campo"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent></Card>

      {/* ── Dialog Aggiungi Campo ────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={(o) => {
        setDialogOpen(o);
        if (!o) {
          setName("");
          setFieldType("text");
          setNamespace("platform");
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuovo campo personalizzato admin</DialogTitle>
            <DialogDescription>
              Crea una nuova variabile email che potrai usare nei template.
              La chiave snake_case viene generata dal nome.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Area <span className="text-destructive">*</span></Label>
              <Select value={namespace} onValueChange={setNamespace}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CUSTOM_ADMIN_OBJECTS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="custom-field-name">Nome campo <span className="text-destructive">*</span></Label>
              <Input
                id="custom-field-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !validationError && name.trim()) {
                    e.preventDefault();
                    addField();
                  }
                }}
                placeholder="es. Owner customer success"
                maxLength={60}
                className={validationError ? "border-destructive" : ""}
                aria-invalid={!!validationError}
                aria-describedby="custom-field-help"
              />
              <div id="custom-field-help" className="space-y-1">
                {name.trim() && !validationError && (
                  <p className="text-xs text-muted-foreground">
                    Variabile generata: <code className="bg-muted px-1.5 py-0.5 rounded">{`{{ ${namespace}.${computedKey} }}`}</code>
                  </p>
                )}
                {validationError && (
                  <p className="text-xs text-destructive">{validationError}</p>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Tipo <span className="text-destructive">*</span></Label>
              <Select value={fieldType} onValueChange={setFieldType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saveFields.isPending}>
              Annulla
            </Button>
            <Button
              onClick={addField}
              disabled={!name.trim() || !!validationError || saveFields.isPending}
            >
              {saveFields.isPending ? "Aggiunta…" : "Aggiungi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm Dialog Delete ────────────────────────────────────── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare il campo?</AlertDialogTitle>
            <AlertDialogDescription>
              Stai per eliminare il campo <strong>{deleteTarget?.name}</strong>{" "}
              (<code>{deleteTarget?.uniqueKey}</code>).
              <br /><br />
              <strong>Attenzione</strong>: i template email che già usano questa variabile
              continueranno a contenerla, ma <strong>non verrà più sostituita</strong> con un valore
              al momento dell'invio. Verifica i template prima di procedere.
              <br /><br />
              Questa azione è irreversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saveFields.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={saveFields.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {saveFields.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Elimina campo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
