import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { CalendarIcon, X, Check, ChevronsUpDown } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import type { TriggerFieldDef } from "@/types/automationBuilder";
import { NO_VALUE_OPERATORS } from "@/types/automationBuilder";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { filterRange } from "../../../../supabase/functions/_shared/automationFilters";
import { useQuery } from "@tanstack/react-query";
import { multipleFieldValues } from "@/lib/custom-fields/values";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  field: TriggerFieldDef | undefined;
  operator: string;
  value: any;
  onChange: (value: any) => void;
  hasError?: boolean;
  companyId?: string;
}

export function ConditionValueInput({ field, operator, value, onChange, hasError, companyId }: Props) {
  const t = useT();
  if (!field || !operator || NO_VALUE_OPERATORS.includes(operator)) {
    return null;
  }

  const errorClass = hasError ? "border-destructive" : "";
  if (["pipeline", "pipeline_id", "stage", "stage_id", "calendar", "calendar_id"].includes(field.key)) {
    return <EntityFilterSelect field={field.key} value={value} onChange={onChange} companyId={companyId} hasError={hasError} />;
  }

  // Date: "between" needs two dates
  if (field.type === "date" && operator === "between") {
    const [from, to] = filterRange(value);
    const dates = { from: String(from ?? ""), to: String(to ?? "") };
    return (
      <div className="flex gap-1.5">
        <DatePickerInput
          value={dates.from}
          onChange={(d) => onChange({ ...dates, from: d })}
          placeholder={t("Da")}
          hasError={hasError}
        />
        <DatePickerInput
          value={dates.to}
          onChange={(d) => onChange({ ...dates, to: d })}
          placeholder="A"
          hasError={hasError}
        />
      </div>
    );
  }

  // Date: in_last_x_days / in_next_x_days
  if (field.type === "date" && (operator === "in_last_x_days" || operator === "in_next_x_days")) {
    return (
      <Input
        type="number"
        min={0}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("Giorni...")}
        className={cn("h-8 text-xs", errorClass)}
      />
    );
  }

  // Date: single picker
  if (field.type === "date") {
    return <DatePickerInput value={value} onChange={onChange} hasError={hasError} />;
  }

  // Number: "between"
  if (field.type === "number" && operator === "between") {
    const [from, to] = filterRange(value);
    const vals = { from: String(from ?? ""), to: String(to ?? "") };
    return (
      <div className="flex gap-1.5">
        <Input
          type="number"
          value={vals.from ?? ""}
          onChange={(e) => onChange({ ...vals, from: e.target.value })}
          placeholder={t("Da")}
          className={cn("h-8 text-xs", errorClass)}
        />
        <Input
          type="number"
          value={vals.to ?? ""}
          onChange={(e) => onChange({ ...vals, to: e.target.value })}
          placeholder="A"
          className={cn("h-8 text-xs", errorClass)}
        />
      </div>
    );
  }

  // Number
  if (field.type === "number") {
    return (
      <Input
        type="number"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("Valore...")}
        className={cn("h-8 text-xs", errorClass)}
      />
    );
  }

  // Select
  if (field.type === "select" && field.options?.length) {
    return (
      <Select value={value || ""} onValueChange={onChange}>
        <SelectTrigger className={cn("h-8 text-xs", errorClass)}>
          <SelectValue placeholder={t("Seleziona...")} />
        </SelectTrigger>
        <SelectContent>
          {field.options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value} className="text-xs">
              {t(opt.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  // Tags – multi-select from marketing_tags
  if (field.type === "tags") {
    if(field.key.startsWith("custom_field.")&&field.options){
      const selected=multipleFieldValues(value);
      return <fieldset className="flex flex-wrap gap-2" aria-label={t("Scelte del campo personalizzato")}>{field.options.map(o=><label key={o.value} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={selected.includes(o.value)} onChange={e=>onChange(e.target.checked?[...selected,o.value]:selected.filter(v=>v!==o.value))}/>{o.label}</label>)}</fieldset>;
    }
    return <TagMultiSelect value={value} onChange={onChange} companyId={companyId} hasError={hasError} />;
  }

  // User – select from profiles
  if (field.type === "user") {
    return <UserSelect value={value} onChange={onChange} companyId={companyId} hasError={hasError} />;
  }

  // Default: text input
  return (
    <Input
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t("Valore...")}
      className={cn("h-8 text-xs", errorClass)}
    />
  );
}

// ── Tag Multi-Select ──
function EntityFilterSelect({ field, value, onChange, companyId, hasError }: { field: string; value: any; onChange: (value: string) => void; companyId?: string; hasError?: boolean }) {
  const t = useT();
  const { data: options = [], isLoading, error } = useQuery({
    queryKey: ["automation-filter-options", companyId, field],
    enabled: !!companyId,
    queryFn: async () => {
      const calendar = field.startsWith("calendar");
      const { data, error } = await supabase.from(calendar ? "marketing_calendars" : "marketing_pipelines")
        .select("id, name").eq("company_id", companyId!).order("name");
      if (error) throw error;
      if (!field.startsWith("stage")) return data ?? [];
      if (!data?.length) return [];
      const { data: stages, error: stageError } = await supabase.from("marketing_pipeline_stages")
        .select("id, name, pipeline_id").in("pipeline_id", data.map(p => p.id)).order("position");
      if (stageError) throw stageError;
      return (stages ?? []).map(s => ({ id: s.id, name: `${data.find(p => p.id === s.pipeline_id)?.name} · ${s.name}` }));
    },
  });
  return <div className="space-y-1">
    <Select value={value || ""} onValueChange={onChange} disabled={isLoading || !!error}>
      <SelectTrigger aria-label={t("Valore del filtro")} className={cn("h-8 text-xs", hasError && "border-destructive")}>
        <SelectValue placeholder={isLoading ? t("Caricamento…") : t("Seleziona…")} />
      </SelectTrigger>
      <SelectContent>
        {value && !options.some(o => o.id === value) && <SelectItem value={value}>{t("Selezione non più disponibile")}</SelectItem>}
        {options.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
      </SelectContent>
    </Select>
    {error && <p role="alert" className="text-xs text-destructive">{t("Impossibile caricare le opzioni.")}</p>}
    {!error && !isLoading && !options.length && <p className="text-xs text-muted-foreground">{t("Nessuna opzione disponibile per questa azienda.")}</p>}
  </div>;
}

function TagMultiSelect({ value, onChange, companyId, hasError }: { value: any; onChange: (v: any) => void; companyId?: string; hasError?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const {data:tags=[],isError}=useQuery({
    queryKey:["automation-filter-tags",companyId],enabled:open&&!!companyId,staleTime:60_000,
    queryFn:async()=>{
      const {data,error}=await supabase.from("marketing_tags").select("id,name,color").eq("company_id",companyId!).order("name");
      if(error)throw error;
      return data??[];
    },
  });
  const [search, setSearch] = useState("");

  const selectedTags: string[] = Array.isArray(value) ? value : value ? [value] : [];


  const toggleTag = (tagName: string) => {
    const next = selectedTags.includes(tagName)
      ? selectedTags.filter((t) => t !== tagName)
      : [...selectedTags, tagName];
    onChange(next.length > 0 ? next : []);
  };

  const removeTag = (tagName: string) => {
    const next = selectedTags.filter((t) => t !== tagName);
    onChange(next.length > 0 ? next : []);
  };

  const filtered = tags.filter((t) => t.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-1">
      {isError&&<p role="alert" className="text-xs text-destructive">{tr("Impossibile leggere i tag. Riprova.")}</p>}
      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selectedTags.map((tag) => (
            <Badge key={tag} variant="secondary" className="text-[10px] h-5 gap-0.5 pr-1">
              {tag}
              <button type="button" aria-label={tr("Togli {nome}", { nome: tag })} onClick={() => removeTag(tag)} className="ml-0.5 hover:text-destructive">
                <X className="h-2.5 w-2.5" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn("h-8 text-xs w-full justify-between font-normal", hasError && "border-destructive")}
          >
            {tr("Seleziona tag...")}
            <ChevronsUpDown className="h-3 w-3 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[200px] p-0" align="start">
          <Command>
            <CommandInput placeholder={tr("Cerca tag...")} value={search} onValueChange={setSearch} className="h-8 text-xs" />
            <CommandList>
              <CommandEmpty className="text-xs p-2 text-center text-muted-foreground">{tr("Nessun tag trovato")}</CommandEmpty>
              <CommandGroup>
                <ScrollArea className="max-h-[160px]">
                  {filtered.map((tag) => (
                    <CommandItem key={tag.id} value={tag.name} onSelect={() => toggleTag(tag.name)} className="text-xs">
                      <Check className={cn("h-3 w-3 mr-1.5", selectedTags.includes(tag.name) ? "opacity-100" : "opacity-0")} />
                      <span
                        className="w-2 h-2 rounded-full mr-1.5 shrink-0"
                        style={{ backgroundColor: tag.color || "hsl(var(--primary))" }}
                      />
                      {tag.name}
                    </CommandItem>
                  ))}
                </ScrollArea>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

// ── User Select ──
function UserSelect({ value, onChange, companyId, hasError }: { value: any; onChange: (v: any) => void; companyId?: string; hasError?: boolean }) {
  const t = useT();
  const { data: users = [] } = useCompanyStaffUsers(companyId);

  return (
    <Select value={value || ""} onValueChange={onChange}>
      <SelectTrigger className={cn("h-8 text-xs", hasError && "border-destructive")}>
        <SelectValue placeholder={t("Seleziona utente...")} />
      </SelectTrigger>
      <SelectContent>
        {users.map((u) => (
          <SelectItem key={u.id} value={u.id} className="text-xs">
            {[u.first_name, u.last_name].filter(Boolean).join(" ") || u.id}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DatePickerInput({ value, onChange, placeholder, hasError }: { value: string; onChange: (v: string) => void; placeholder?: string; hasError?: boolean }) {
  const t = useT();
  const parsed = value ? new Date(value.length === 10 ? value + "T12:00:00" : value) : undefined;
  const date = parsed && Number.isFinite(parsed.getTime()) ? parsed : undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            "h-8 text-xs justify-start font-normal min-w-[120px]",
            !date && "text-muted-foreground",
            hasError && "border-destructive"
          )}
        >
          <CalendarIcon className="h-3 w-3 mr-1" />
          {date ? format(date, "dd/MM/yyyy", { locale: dateFnsCampo() }) : placeholder || t("Seleziona...")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={date}
          onSelect={(d) => onChange(d ? format(d, "yyyy-MM-dd") : "")}
          className="p-3 pointer-events-auto"
        />
      </PopoverContent>
    </Popover>
  );
}
