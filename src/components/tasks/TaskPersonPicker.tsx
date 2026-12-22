import { useState } from "react";
import { Check, ChevronDown, UserRound } from "lucide-react";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
  CommandEmpty,
} from "@/components/ui/command";
import { filtroRicercaComando } from "@/lib/search/commandFilter";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Option = { value: string; label: string };
function Person({ option }: { option: Option }) {
  const t = useT();
  const initials = option.label
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary"
      >
        {option.value &&
        option.label !== t("Me stesso") &&
        option.label !== t("Io") ? (
          initials
        ) : (
          <UserRound size={14} />
        )}
      </span>
      <span className="truncate" title={option.label}>
        {option.label}
      </span>
    </span>
  );
}
export function TaskPersonPicker({
  id,
  label,
  value,
  options,
  disabled,
  onValueChange,
}: {
  id?: string;
  label: string;
  value: string;
  options: Option[];
  disabled?: boolean;
  onValueChange: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const placeholder = t("Scegli una persona");
  const current = options.find((o) => o.value === value);
  if (options.length <= 5)
    return (
      <OfficeSelect
        id={id}
        label={label}
        value={current?.value ?? ""}
        options={options.map((o) => ({ ...o, label: <Person option={o} /> }))}
        placeholder={placeholder}
        disabled={disabled || !options.length}
        onValueChange={onValueChange}
        className="h-10 w-full [&>span]:min-w-0"
      />
    );
  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={disabled}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className="flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-xl border bg-background px-3 text-sm shadow-sm hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
        >
          <Person option={current ?? { value: "", label: placeholder }} />
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        collisionPadding={12}
        className="w-[max(16rem,var(--radix-popover-trigger-width))] max-w-[calc(100vw-24px)] rounded-xl p-0"
      >
        <Command
          label={label}
          filter={(_, query, keywords) =>
            filtroRicercaComando(keywords?.[0] ?? "", query)
          }
          loop
          className="max-h-[var(--radix-popover-content-available-height)] rounded-xl"
        >
          <CommandInput
            placeholder={t("Cerca per nome")}
            aria-label={t("Cerca per nome")}
          />
          <CommandList className="max-h-60 overscroll-contain p-1">
            <CommandEmpty>{t("Nessun risultato")}</CommandEmpty>
            {options.map((o) => (
              <CommandItem
                key={o.value}
                value={o.value || "__none__"}
                keywords={[o.label]}
                aria-label={o.label}
                className="min-h-11 cursor-pointer justify-between gap-2 rounded-lg"
                onSelect={() => {
                  setOpen(false);
                  if (o.value !== value) onValueChange(o.value);
                }}
              >
                <Person option={o} />
                {o.value === value && (
                  <Check className="size-4 shrink-0 text-primary" />
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
