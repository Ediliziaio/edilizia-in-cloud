/**
 * FieldRenderer — renderizza UN campo del template basato su field.type
 *
 * Supporta: text, textarea, number, dimension, select, multiselect, boolean,
 * compound_boolean (con nested_fields), date, color, currency, wall_points (PuntiPareteInput).
 *
 * Gestisce: show_if (visibility), required (validation), width (grid-12), help.
 */
import { useMemo } from "react";
import type { FieldDefinition } from "@/types/surveys";
import { isVisible } from "./evalConditions";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PuntiPareteInput } from "./PuntiPareteInput";

export interface FieldRendererProps {
  field: FieldDefinition;
  value: unknown;
  /** Tutti i valori del form, per valutare show_if */
  allValues: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  showErrors?: boolean;
  /** Avviso già tradotto sul valore scritto (misura improbabile): si legge sotto il campo e non blocca niente. */
  avviso?: string;
}

const WIDTH_TO_CLASS: Record<number, string> = {
  3: "col-span-12 md:col-span-3",
  4: "col-span-12 md:col-span-4",
  6: "col-span-12 md:col-span-6",
  8: "col-span-12 md:col-span-8",
  12: "col-span-12",
};

export function FieldRenderer({ field, value, allValues, onChange, showErrors, avviso }: FieldRendererProps) {
  const t = useT();
  const visible = useMemo(() => isVisible(field.show_if, allValues), [field.show_if, allValues]);
  if (!visible) return null;

  // Sul telefono ogni campo prende la riga; `mobile_width: 6` affianca due misure brevi (es. Parete A | Parete B).
  const widthClass = cn(
    field.width ? WIDTH_TO_CLASS[field.width] : "col-span-12",
    field.mobile_width === 6 && "max-md:col-span-6",
  );
  // Campo obbligatorio non compilato: vale anche per multiselect con array vuoto
  // (prima un multiselect required senza selezioni NON veniva segnalato).
  const hasError =
    showErrors &&
    field.required &&
    (value == null || value === "" || (Array.isArray(value) && value.length === 0));

  return (
    <div className={cn(widthClass, "space-y-1.5")}>
      {field.type !== "boolean" && field.type !== "compound_boolean" && (
        <Label className="text-xs flex items-center gap-1">
          {t(field.label)}
          {field.required && <span className="text-rose-500">*</span>}
        </Label>
      )}
      <FieldInput field={field} value={value} allValues={allValues} onChange={onChange} hasError={hasError} />
      {field.help && field.type !== "boolean" && (
        <p className="text-[11px] text-muted-foreground">{t(field.help)}</p>
      )}
      {avviso && <p role="alert" className="text-xs font-medium text-orange-800 dark:text-orange-300">{avviso}</p>}
      {hasError && (
        <p className="text-[11px] text-rose-600">{t("Campo obbligatorio")}</p>
      )}
    </div>
  );
}

function FieldInput({
  field, value, allValues, onChange, hasError,
}: FieldRendererProps & { hasError?: boolean }) {
  const t = useT();
  const errClass = hasError ? "border-rose-500 focus-visible:ring-rose-500" : "";
  const etichetta = t(field.label);
  const segnaposto = field.placeholder ? t(field.placeholder) : undefined;

  switch (field.type) {
    case "text":
      return (
        <Input
          aria-label={etichetta}
          type={field.input_mode ?? "text"}
          inputMode={field.input_mode}
          autoComplete={field.input_mode ? "off" : undefined}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={segnaposto}
          maxLength={field.max_length}
          className={cn("h-9 max-md:h-11 max-md:text-base", errClass)}
        />
      );

    case "textarea":
      return (
        <Textarea
          aria-label={etichetta}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={segnaposto}
          rows={4}
          className={errClass}
        />
      );

    case "number":
    case "dimension":
    case "currency": {
      const isCurrency = field.type === "currency";
      const isDim = field.type === "dimension";
      return (
        <div className="relative">
          {isCurrency && <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">€</span>}
          <Input
            type="number"
            inputMode="decimal"
            aria-label={etichetta}
            value={value == null ? "" : String(value)}
            onChange={(e) => {
              const raw = e.target.value;
              onChange(field.key, raw === "" ? null : Number(raw));
            }}
            placeholder={segnaposto}
            min={field.min}
            max={field.max}
            step={field.step ?? (field.decimals ? 1 / Math.pow(10, field.decimals) : 1)}
            className={cn("h-9 max-md:h-11 max-md:text-base", errClass, isCurrency && "pl-6", isDim && field.unit && "pr-12")}
          />
          {isDim && field.unit && (
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
              {field.unit}
            </span>
          )}
        </div>
      );
    }

    case "select": {
      const opts = field.options ?? [];
      // Radio group se ≤4 opzioni; altrimenti dropdown
      if (opts.length <= 4) {
        return (
          <RadioGroup
            aria-label={etichetta}
            aria-required={field.required || undefined}
            aria-invalid={hasError || undefined}
            value={(value as string) ?? ""}
            onValueChange={(v) => onChange(field.key, v)}
            className="grid grid-cols-2 items-stretch gap-2"
          >
            {opts.map((o) => (
              <label
                key={o.value}
                htmlFor={`${field.key}-${o.value}`}
                className={cn(
                  "flex min-h-12 min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors motion-reduce:transition-none focus-within:ring-2 focus-within:ring-blue-500/30 focus-within:ring-offset-2",
                  value === o.value ? "border-blue-500 bg-blue-50/70 text-blue-950 dark:bg-blue-500/15 dark:text-blue-100" : "border-border bg-card text-foreground hover:border-slate-300 hover:bg-muted/50",
                  hasError && "border-rose-500",
                )}
              >
                <RadioGroupItem
                  value={o.value}
                  id={`${field.key}-${o.value}`}
                  className="h-4 w-4 min-h-0 min-w-0 shrink-0 self-center border-slate-300 text-blue-600 data-[state=checked]:border-blue-600"
                />
                <span className="min-w-0 break-words text-sm font-medium leading-snug">{t(o.label)}</span>
              </label>
            ))}
          </RadioGroup>
        );
      }
      return (
        <Select value={(value as string) ?? ""} onValueChange={(v) => onChange(field.key, v)}>
          <SelectTrigger aria-label={etichetta} className={cn("h-9 text-xs max-md:h-11 max-md:text-base", errClass)}>
            <SelectValue placeholder={segnaposto ?? t("Seleziona…")} />
          </SelectTrigger>
          <SelectContent>
            {opts.map((o) => (
              <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    case "multiselect": {
      const opts = field.options ?? [];
      // Se value è undefined (campo mai toccato) E c'è un default_value
      // di tipo array, usa quello come stato iniziale.
      // Esempio Infissi: "Lati con Z" ha default ["alto","basso","dx","sx"]
      // → tutti i lati spuntati di default, utente toglie quelli senza Z.
      const arrSource = value !== undefined
        ? value
        : (Array.isArray(field.default_value) ? field.default_value : []);
      const arr = Array.isArray(arrSource) ? arrSource as string[] : [];
      return (
        // Scelte corte (Parete A, Muffa, Scale…): due per riga anche sul telefono, metà dello scorrimento.
        <div className={cn("grid sm:grid-cols-2 gap-1.5", opts.every((o) => o.label.length <= 14) ? "grid-cols-2" : "grid-cols-1")}>
          {opts.map((o) => {
            const checked = arr.includes(o.value);
            return (
              <label
                key={o.value}
                className={cn(
                  "flex items-center gap-2 border rounded-md px-2.5 py-1.5 cursor-pointer text-xs",
                  checked && "border-orange-500 bg-orange-50 dark:bg-orange-500/15",
                )}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(v) => {
                    if (v) onChange(field.key, [...arr, o.value]);
                    else onChange(field.key, arr.filter((x) => x !== o.value));
                  }}
                />
                {t(o.label)}
              </label>
            );
          })}
        </div>
      );
    }

    case "boolean":
      // Sì / No espliciti (24/11/2026): con l'interruttore, lasciato spento voleva dire «non risposto» e per dire
      // «No» a una domanda obbligatoria bisognava accenderlo e rispegnerlo. Un tocco su «No» è una risposta.
      return (
        <div className={cn("flex flex-wrap items-center justify-between gap-2 border rounded-md p-2.5", hasError && "border-rose-400")}>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium">{etichetta}{field.required && <span className="ms-1 text-rose-500">*</span>}</p>
            {field.help && <p className="text-[11px] text-muted-foreground mt-0.5">{t(field.help)}</p>}
          </div>
          <div role="group" aria-label={t(field.label)} className="flex shrink-0 gap-1.5">
            {([true, false] as const).map(v => (
              <button key={String(v)} type="button" aria-pressed={value === v}
                onClick={() => onChange(field.key, value === v && !field.required ? undefined : v)}
                className={cn("min-h-10 min-w-14 max-md:min-h-11 rounded-full border px-4 text-sm font-semibold",
                  value === v ? (v ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-700 bg-slate-700 text-white") : "bg-background")}>
                {v ? t("Sì") : t("No")}
              </button>
            ))}
          </div>
        </div>
      );

    case "compound_boolean": {
      const isOn = !!value;
      // value può essere boolean (false) o object (true con nested values)
      const nested = (typeof value === "object" && value !== null) ? (value as Record<string, unknown>) : {};
      return (
        <div className="border rounded-md overflow-hidden">
          <div className="flex items-center justify-between p-2.5 bg-muted/30">
            <p className="text-sm font-medium">{field.toggle_label ? t(field.toggle_label) : etichetta}</p>
            <Switch
              checked={isOn}
              onCheckedChange={(v) => onChange(field.key, v ? (nested ?? {}) : false)}
            />
          </div>
          {isOn && (field.nested_fields?.length ?? 0) > 0 && (
            <div className="p-3 bg-muted/10 grid grid-cols-12 gap-3">
              {field.nested_fields!.map((nf) => (
                <FieldRenderer
                  key={nf.key}
                  field={nf}
                  value={nested[nf.key]}
                  allValues={{ ...allValues, ...nested }}
                  onChange={(k, v) => {
                    const newNested = { ...nested, [k]: v };
                    onChange(field.key, newNested);
                  }}
                />
              ))}
            </div>
          )}
        </div>
      );
    }

    case "wall_points":
      return <PuntiPareteInput field={field} value={value} onChange={(punti) => onChange(field.key, punti)} />;

    case "date":
      return (
        <Input
          type="date"
          aria-label={etichetta}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          className={cn("h-9 max-md:h-11 max-md:text-base", errClass)}
        />
      );

    case "color":
      return (
        <div className="flex items-center gap-2">
          <Input
            type="color"
            aria-label={etichetta}
            value={(value as string) ?? "#ffffff"}
            onChange={(e) => onChange(field.key, e.target.value)}
            className="h-9 w-14 p-1 cursor-pointer max-md:h-11"
          />
          <Input
            aria-label={t("{etichetta} (codice)", { etichetta })}
            value={(value as string) ?? ""}
            onChange={(e) => onChange(field.key, e.target.value)}
            placeholder="RAL 9010 / #ffffff"
            className={cn("h-9 flex-1 max-md:h-11 max-md:text-base", errClass)}
          />
        </div>
      );

    default:
      return (
        <Input
          aria-label={etichetta}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(field.key, e.target.value)}
          className={cn("h-9 max-md:h-11 max-md:text-base", errClass)}
        />
      );
  }
}
