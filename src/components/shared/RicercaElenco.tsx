import { useRef } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
}

export function RicercaElenco({ value, onChange, placeholder, label, className }: Props) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const cancella = () => {
    onChange("");
    input.current?.focus();
  };
  return (
    <div className="relative w-full min-w-0">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={value}
        enterKeyHint="search"
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key !== "Escape" || !value || event.nativeEvent.isComposing || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          cancella();
        }}
        className={cn("h-8 pl-8 sm:text-xs max-sm:h-9", className, value && "pr-9")}
      />
      {value && (
        <button type="button" onClick={cancella} aria-label={t("Cancella ricerca")} title={t("Cancella ricerca")}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
}
