import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Trash2, Plus, FolderPlus, Copy, Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { useAutomationFieldDefinitions } from "@/hooks/useAutomationFieldDefinitions";
import {
  type TriggerFilters,
  type TriggerCondition,
  type TriggerConditionGroup,
  type TriggerFieldDef,
  isConditionGroup,
  getFieldsForCategory,
  getOperatorsForType,
  NO_VALUE_OPERATORS,
} from "@/types/automationBuilder";
import { ConditionValueInput } from "./ConditionValueInput";
import { filterConditionError, filterErrors } from "../../../../supabase/functions/_shared/automationFilters";
import { AUTOMATION_CUSTOM_OBJECTS,CUSTOM_TRIGGER_OBJECTS,customFilterType } from "../../../../supabase/functions/_shared/automationFieldContract";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  triggerCategory: string;
  filters: TriggerFilters;
  onChange: (filters: TriggerFilters) => void;
  errors?: Set<string>;
  companyId?: string;
}

function genId() {
  return crypto.randomUUID().slice(0, 8);
}

// Map marketing_custom_fields field_type to our FieldType
function mapCustomFieldType(fieldType: string): TriggerFieldDef["type"] {
  return customFilterType(fieldType);
}

export function TriggerConditionBuilder({ triggerCategory, filters, onChange, errors, companyId }: Props) {
  const t = useT();
  const baseFields = getFieldsForCategory(triggerCategory);
  // Solo gli oggetti che il motore sa leggere: gli altri farebbero fallire il flusso.
  const oggetto=CUSTOM_TRIGGER_OBJECTS[triggerCategory];
  const {data:definitions=[],isError:customError}=useAutomationFieldDefinitions(companyId,oggetto&&AUTOMATION_CUSTOM_OBJECTS.has(oggetto)?oggetto:null);
  const customFields:TriggerFieldDef[]=definitions.map(f=>({key:`custom_field.${f.id}`,label:f.name,type:mapCustomFieldType(f.field_type),group:"Campi personalizzati",options:f.options?.map(v=>({value:v,label:v}))}));

  const fields = [...baseFields, ...customFields];

  const addCondition = () => {
    onChange({
      ...filters,
      conditions: [
        ...filters.conditions,
        { id: genId(), field: "", operator: "", value: "" } as TriggerCondition,
      ],
    });
  };

  const addGroup = () => {
    onChange({
      ...filters,
      conditions: [
        ...filters.conditions,
        { id: genId(), logic: "AND", conditions: [{ id: genId(), field: "", operator: "", value: "" }] } as TriggerConditionGroup,
      ],
    });
  };

  const updateLogic = (logic: "AND" | "OR") => {
    onChange({ ...filters, logic });
  };

  const updateConditions = (newConditions: (TriggerCondition | TriggerConditionGroup)[]) => {
    onChange({ ...filters, conditions: newConditions });
  };

  const removeAt = (index: number) => {
    updateConditions(filters.conditions.filter((_, i) => i !== index));
  };

  const duplicateAt = (index: number) => {
    const item = filters.conditions[index];
    const clone = JSON.parse(JSON.stringify(item));
    const regenIds = (obj: any) => {
      if (obj.id) obj.id = genId();
      if (obj.conditions) obj.conditions.forEach(regenIds);
    };
    regenIds(clone);
    const newConds = [...filters.conditions];
    newConds.splice(index + 1, 0, clone);
    updateConditions(newConds);
  };

  const updateItemAt = (index: number, updated: TriggerCondition | TriggerConditionGroup) => {
    const newConds = [...filters.conditions];
    newConds[index] = updated;
    updateConditions(newConds);
  };

  if (filters.conditions.length === 0) {
    return (
      <div className="space-y-2">
        {customError&&<p role="alert" className="text-xs text-destructive">{t("Impossibile leggere i campi personalizzati. Riprova prima di pubblicare.")}</p>}
        <p className="text-xs text-muted-foreground">{t("Nessun filtro. Aggiungi una condizione per scegliere in quali casi il flusso parte.")}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="text-xs h-7" onClick={addCondition}>
            <Plus className="h-3 w-3 mr-1" /> {t("Aggiungi Filtro")}
          </Button>
          <Button variant="outline" size="sm" className="text-xs h-7" onClick={addGroup}>
            <FolderPlus className="h-3 w-3 mr-1" /> {t("Aggiungi Gruppo")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {customError&&<p role="alert" className="text-xs text-destructive">{t("Impossibile leggere i campi personalizzati. Riprova prima di pubblicare.")}</p>}
      <p className="text-xs text-muted-foreground">
        {filters.logic === "OR" ? t("Il flusso parte se almeno una condizione è vera.") : t("Il flusso parte solo se tutte le condizioni sono vere.")}
        {" "}{t("Date e giorni sono valutati nel fuso orario del flusso (predefinito: Italia).")}
      </p>
      {filterErrors(filters).length > 0 && <p role="status" className="text-xs text-orange-700">{t("Completa i filtri evidenziati prima di pubblicare.")}</p>}
      {filters.conditions.map((item, index) => (
        <div key={isConditionGroup(item) ? item.id : (item as TriggerCondition).id}>
          {index > 0 && (
            <div className="flex justify-center my-1.5">
              <LogicToggle value={filters.logic} onChange={updateLogic} />
            </div>
          )}
          {isConditionGroup(item) ? (
            <GroupRow
              group={item}
              fields={fields}
              triggerCategory={triggerCategory}
              companyId={companyId}
              onUpdate={(g) => updateItemAt(index, g)}
              onRemove={() => removeAt(index)}
              onDuplicate={() => duplicateAt(index)}
              errors={errors}
            />
          ) : (
            <ConditionRow
              condition={item as TriggerCondition}
              fields={fields}
              companyId={companyId}
              onUpdate={(c) => updateItemAt(index, c)}
              onRemove={() => removeAt(index)}
              errors={errors}
            />
          )}
        </div>
      ))}
      <div className="flex gap-2 pt-1">
        <Button variant="outline" size="sm" className="text-xs h-7" onClick={addCondition}>
          <Plus className="h-3 w-3 mr-1" /> {t("Aggiungi Filtro")}
        </Button>
        <Button variant="outline" size="sm" className="text-xs h-7" onClick={addGroup}>
          <FolderPlus className="h-3 w-3 mr-1" /> {t("Aggiungi Gruppo")}
        </Button>
      </div>
    </div>
  );
}

// ── Logic Toggle ──
function LogicToggle({ value, onChange }: { value: "AND" | "OR"; onChange: (v: "AND" | "OR") => void }) {
  const t = useT();
  return (
    <div className="inline-flex rounded-md border border-border overflow-hidden text-[10px]">
      <button
        className={cn("px-2 py-0.5 transition-colors", value === "AND" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-background hover:bg-muted")}
        onClick={() => onChange("AND")}
      >
        {t("Tutte (E)")}
      </button>
      <button
        className={cn("px-2 py-0.5 transition-colors", value === "OR" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "bg-background hover:bg-muted")}
        onClick={() => onChange("OR")}
      >
        {t("Almeno una (O)")}
      </button>
    </div>
  );
}

// ── Single Condition Row ──
function ConditionRow({
  condition,
  fields,
  companyId,
  onUpdate,
  onRemove,
  errors,
}: {
  condition: TriggerCondition;
  fields: TriggerFieldDef[];
  companyId?: string;
  onUpdate: (c: TriggerCondition) => void;
  onRemove: () => void;
  errors?: Set<string>;
}) {
  const t = useT();
  const legacyField = condition.field?.startsWith("custom_field.")
    ? fields.find(f => f.group === "Campi personalizzati" && f.label === condition.field.slice(13)) : undefined;
  const selectedField = fields.find((f) => f.key === condition.field) ?? (legacyField ? { ...legacyField, key: condition.field } : undefined);
  const visibleFields = selectedField && !fields.some(f => f.key === selectedField.key) ? [...fields, selectedField] : fields;
  const operators = selectedField ? getOperatorsForType(selectedField.type) : [];
  const selectedOp = operators.find((o) => o.value === condition.operator);
  const validationError = filterConditionError(condition);
  const hasFieldErr = errors?.has(condition.id + "_field");
  const hasOpErr = errors?.has(condition.id + "_op");
  const hasValErr = errors?.has(condition.id + "_val");

  // Group fields
  const grouped = visibleFields.reduce<Record<string, TriggerFieldDef[]>>((acc, f) => {
    (acc[f.group] = acc[f.group] || []).push(f);
    return acc;
  }, {});

  return (
    <div className={cn("flex flex-col gap-1.5 p-2 rounded-md border bg-muted/30", condition.negate && "border-destructive/40 bg-destructive/5")}>
      <div className="flex gap-1.5 items-start">
        {/* NOT toggle */}
        <Button
          variant={condition.negate ? "destructive" : "ghost"}
          size="icon"
          className={cn("h-7 w-7 shrink-0 text-[9px] font-bold", !condition.negate && "text-muted-foreground")}
          onClick={() => onUpdate({ ...condition, negate: !condition.negate })}
          aria-pressed={!!condition.negate}
          aria-label={condition.negate ? t("Togli il «non»") : t("Vale il contrario: «non»")}
          title={condition.negate ? t("Togli il «non»") : t("Vale il contrario: «non»")}
        >
          <Ban className="h-3 w-3" />
        </Button>

        {/* Field select */}
        <Select
          value={condition.field || ""}
          onValueChange={(v) => {
            const nextField = fields.find(f => f.key === v);
            onUpdate({ ...condition, field: v, fieldType: nextField?.type, operator: getOperatorsForType(nextField?.type ?? "text")[0].value, value: "" });
          }}
        >
          <SelectTrigger className={cn("h-8 text-xs flex-1 min-w-0", hasFieldErr && "border-destructive")}>
            <SelectValue placeholder={t("Campo...")} />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(grouped).map(([group, gFields]) => (
              <div key={group}>
                <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{group}</div>
                {gFields.map((f) => (
                  <SelectItem key={f.key} value={f.key} className="text-xs">{t(f.label)}</SelectItem>
                ))}
              </div>
            ))}
          </SelectContent>
        </Select>

        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={onRemove} aria-label={t("Rimuovi condizione")}>
          <Trash2 className="h-3.5 w-3.5 text-destructive" />
        </Button>
      </div>

      {/* Negate badge */}
      {condition.negate && (
        <Badge variant="secondary" className="h-5 w-fit text-xs">{t("NON")}</Badge>
      )}

      {condition.field && (
        <Select
          value={condition.operator || ""}
          onValueChange={(v) => {
            const needsVal = !NO_VALUE_OPERATORS.includes(v);
            onUpdate({ ...condition, operator: v, value: needsVal ? condition.value : "" });
          }}
        >
          <SelectTrigger className={cn("h-8 text-xs", hasOpErr && "border-destructive")}>
            <SelectValue placeholder={t("Operatore...")} />
          </SelectTrigger>
          <SelectContent>
            {operators.map((op) => (
              <SelectItem key={op.value} value={op.value} className="text-xs">{selectedField?.type === "tags" ? (op.value === "contains" ? t("Contiene tutti i tag selezionati") : t("Non contiene nessuno dei tag selezionati")) : t(op.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {condition.field && condition.operator && selectedOp?.needsValue && (
        <ConditionValueInput
          field={selectedField}
          operator={condition.operator}
          value={condition.value}
          onChange={(v) => onUpdate({ ...condition, value: v })}
          hasError={hasValErr}
          companyId={companyId}
        />
      )}
      {validationError && <p className="text-[11px] text-orange-700" role="status">{validationError}</p>}
    </div>
  );
}

// ── Group Row ──
function GroupRow({
  group,
  fields,
  triggerCategory,
  companyId,
  onUpdate,
  onRemove,
  onDuplicate,
  errors,
}: {
  group: TriggerConditionGroup;
  fields: TriggerFieldDef[];
  triggerCategory: string;
  companyId?: string;
  onUpdate: (g: TriggerConditionGroup) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  errors?: Set<string>;
}) {
  const t = useT();
  const addCondition = () => {
    onUpdate({
      ...group,
      conditions: [...group.conditions, { id: genId(), field: "", operator: "", value: "" } as TriggerCondition],
    });
  };

  const addSubGroup = () => {
    onUpdate({
      ...group,
      conditions: [
        ...group.conditions,
        { id: genId(), logic: "AND", conditions: [{ id: genId(), field: "", operator: "", value: "" }] } as TriggerConditionGroup,
      ],
    });
  };

  const removeAt = (index: number) => {
    const newConds = group.conditions.filter((_, i) => i !== index);
    if (newConds.length === 0) {
      onRemove();
    } else {
      onUpdate({ ...group, conditions: newConds });
    }
  };

  const updateItemAt = (index: number, updated: TriggerCondition | TriggerConditionGroup) => {
    const newConds = [...group.conditions];
    newConds[index] = updated;
    onUpdate({ ...group, conditions: newConds });
  };

  return (
    <div className="border-l-2 border-primary/40 pl-3 py-1 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{t("Gruppo")}</span>
        <div className="flex gap-0.5">
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onDuplicate} aria-label={t("Duplica gruppo")} title={t("Duplica gruppo")}>
            <Copy className="h-3 w-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onRemove} aria-label={t("Elimina gruppo")} title={t("Elimina gruppo")}>
            <Trash2 className="h-3 w-3 text-destructive" />
          </Button>
        </div>
      </div>

      {group.conditions.map((item, index) => (
        <div key={isConditionGroup(item) ? item.id : (item as TriggerCondition).id}>
          {index > 0 && (
            <div className="flex justify-center my-1">
              <LogicToggle value={group.logic} onChange={(v) => onUpdate({ ...group, logic: v })} />
            </div>
          )}
          {isConditionGroup(item) ? (
            <GroupRow
              group={item}
              fields={fields}
              triggerCategory={triggerCategory}
              companyId={companyId}
              onUpdate={(g) => updateItemAt(index, g)}
              onRemove={() => removeAt(index)}
              onDuplicate={() => {
                const clone = JSON.parse(JSON.stringify(item));
                const regenIds = (obj: any) => { if (obj.id) obj.id = genId(); if (obj.conditions) obj.conditions.forEach(regenIds); };
                regenIds(clone);
                const newConds = [...group.conditions];
                newConds.splice(index + 1, 0, clone);
                onUpdate({ ...group, conditions: newConds });
              }}
              errors={errors}
            />
          ) : (
            <ConditionRow
              condition={item as TriggerCondition}
              fields={fields}
              companyId={companyId}
              onUpdate={(c) => updateItemAt(index, c)}
              onRemove={() => removeAt(index)}
              errors={errors}
            />
          )}
        </div>
      ))}

      <div className="flex gap-2 pt-0.5">
        <Button variant="ghost" size="sm" className="text-[10px] h-6 px-2" onClick={addCondition}>
          <Plus className="h-3 w-3 mr-0.5" /> {t("Condizione")}
        </Button>
        <Button variant="ghost" size="sm" className="text-[10px] h-6 px-2" onClick={addSubGroup}>
          <FolderPlus className="h-3 w-3 mr-0.5" /> {t("Sotto-gruppo")}
        </Button>
      </div>
    </div>
  );
}
