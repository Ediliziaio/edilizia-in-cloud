import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Variable, Zap, Sparkles } from "lucide-react";
import { TRIGGER_MAP } from "@/lib/flow-node-catalog";
import { buildVariableCategories } from "./emailVariableCatalog";
import { emailCustomFieldKey } from "../../../../supabase/functions/_shared/automationEmail";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface VarEntry {
  key: string;
  label: string;
}

interface VarGroup {
  label: string;
  icon?: "trigger" | "custom";
  vars: VarEntry[];
}

const CONTACT_VARIABLES: VarEntry[] = [
  { key: "contatto.full_name", label: "Nome completo" },
  { key: "contact.first_name", label: "Nome contatto" },
  { key: "contact.last_name", label: "Cognome contatto" },
  { key: "contact.email", label: "Email contatto" },
  { key: "contact.phone", label: "Telefono contatto" },
  { key: "contact.city", label: "Città" },
  { key: "contact.province", label: "Provincia" },
  { key: "contact.region", label: "Regione" },
  { key: "contact.address", label: "Indirizzo" },
  { key: "contact.postal_code", label: "CAP" },
  { key: "contact.company_name", label: "Azienda contatto" },
  { key: "contact.source", label: "Fonte contatto" },
];

const OTHER_VARIABLES: VarEntry[] = [
  { key: "opportunity.name", label: "Nome opportunità" },
  { key: "opportunity.value", label: "Valore opportunità" },
  { key: "appointment.date", label: "Data appuntamento" },
  { key: "appointment.time", label: "Ora appuntamento" },
  { key: "system.today", label: "Data odierna" },
  { key: "system.company_name", label: "Nome azienda" },
];

interface VariablePickerProps {
  onInsert: (variable: string) => void;
  /** Item id del trigger del flusso: le sue variabili di output compaiono in cima. */
  triggerItemId?: string;
  /** Azienda corrente: abilita il gruppo "Campi personalizzati" del contatto. */
  companyId?: string;
  purpose?: "email" | "recipient";
  extraVariables?: VarEntry[];
  allowCustomFields?: boolean;
}

export function VariablePicker({ onInsert, triggerItemId, companyId, purpose, extraVariables = [], allowCustomFields = true }: VariablePickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  // Email: identificatori stabili; gli altri pannelli mantengono gli alias legacy.
  const { data: customFields = [] } = useQuery({
    queryKey: ["variable-picker-custom-fields", companyId],
    enabled: open && !!companyId && allowCustomFields,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_custom_fields")
        .select("id, name, field_type")
        .eq("company_id", companyId!)
        .eq("object_type", "contact")
        .is("deleted_at", null)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const groups = useMemo<VarGroup[]>(() => {
    if (purpose) {
      const availableCustom = allowCustomFields ? customFields.filter((f: { field_type?: string }) => purpose !== "recipient" || f.field_type === "email") : [];
      const categories = buildVariableCategories([...extraVariables, ...availableCustom.map((f: { id: string; name: string }) => ({ key: emailCustomFieldKey(f.id), label: f.name }))], triggerItemId);
      return categories.map(c => ({ label: t(c.label), vars: c.variables.filter(v => purpose !== "recipient" || /(?:^|\.)(?:email|client_email)$/.test(v.key) || v.key.startsWith("contact.custom_")) })).filter(g => g.vars.length > 0);
    }
    const out: VarGroup[] = [];
    // Le variabili del TRIGGER sono le più utili (si risolvono sempre dal
    // payload dell'evento) → in cima, senza dover scrollare.
    const trigger = triggerItemId ? TRIGGER_MAP[triggerItemId] : undefined;
    if (trigger?.outputVariables?.length) {
      out.push({
        label: t("Da ciò che l'ha fatta partire: {nome}", { nome: t(trigger.label) }),
        icon: "trigger",
        // I codici interni (tipo uuid) non servono a chi scrive un messaggio: restano usabili a mano.
        vars: trigger.outputVariables.filter((v) => v.type !== "uuid").map((v) => ({ key: v.id, label: t(v.label) })),
      });
    }
    out.push({ label: t("Contatto"), vars: CONTACT_VARIABLES.map((v) => ({ ...v, label: t(v.label) })) });
    if (allowCustomFields && customFields.length > 0) {
      out.push({
        label: t("Campi personalizzati"),
        icon: "custom",
        vars: customFields.map((f: { id: string; name: string }) => ({
          key: emailCustomFieldKey(f.id),
          label: f.name,
        })),
      });
    }
    out.push({ label: t("Altro"), vars: OTHER_VARIABLES.map((v) => ({ ...v, label: t(v.label) })) });
    return out;
  }, [triggerItemId, customFields, purpose, extraVariables, allowCustomFields, t]);

  const q = search.trim().toLowerCase();
  const filtered = groups
    .map((g) => ({
      ...g,
      vars: q
        ? g.vars.filter((v) => v.label.toLowerCase().includes(q) || v.key.toLowerCase().includes(q))
        : g.vars,
    }))
    .filter((g) => g.vars.length > 0);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-6 w-6" title={t("Inserisci variabile")} aria-label={t("Inserisci variabile")}>
          <Variable className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <div className="border-b p-2">
          <Input
            autoFocus
            placeholder={t("Cerca variabile… (es. nome, città, campagna)")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.map((g) => (
            <div key={g.label} className="mb-1.5">
              <p className="sticky top-0 z-10 flex items-center gap-1 bg-popover px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {g.icon === "trigger" && <Zap className="h-3 w-3 text-emerald-600" />}
                {g.icon === "custom" && <Sparkles className="h-3 w-3 text-violet-600" />}
                {g.label}
              </p>
              {g.vars.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  aria-label={`${v.label} {{${v.key}}}`}
                  onClick={() => { onInsert(`{{${v.key}}}`); setOpen(false); }}
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent transition-colors"
                >
                  <span className="truncate">{v.label}</span>
                  <code className="shrink-0 text-[10px] text-muted-foreground">{`{{${v.key}}}`}</code>
                </button>
              ))}
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">{t("Nessuna variabile trovata")}</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
