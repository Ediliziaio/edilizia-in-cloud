import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/formatters";
import { configStatoPreventivo } from "@/lib/quoteStatus";
import { FileText, ChevronsUpDown, Loader2 } from "lucide-react";
import { leggiPreventiviImportabili } from "@/lib/preventivi/leggiPreventiviImportabili";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * ImportFromQuotePicker — selettore in pagina "Crea commessa" per importare un
 * preventivo vinto e mai usato (27/12/2026: prima c'erano anche bozze, scaduti e già convertiti). Carica la lista solo quando aperto (lazy), filtra per
 * numero/cliente/titolo, e su scelta chiama onSelect(quoteId): la commessa
 * eredita righe, prezzi e — per gli articoli su misura — la spina misure.
 *
 * Con `customerId` (14/11/2026, lavoro del committente): solo i preventivi di quel cliente.
 */

interface ImportFromQuotePickerProps {
  onSelect: (quoteId: string) => void;
  disabled?: boolean;
  /** Solo i preventivi accettati e liberi di questo cliente. */
  customerId?: string | null;
}

export function ImportFromQuotePicker({ onSelect, disabled, customerId }: ImportFromQuotePickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const companyId = useEffectiveCompanyId();

  const { data: quotes, isLoading, isError } = useQuery({
    queryKey: ["importable-quotes", companyId, customerId ?? null],
    enabled: open && !!companyId, // fetch solo all'apertura
    staleTime: 0, // un preventivo appena usato non deve restare in elenco
    queryFn: () => leggiPreventiviImportabili(companyId!, { customerId }),
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled} className="h-11 gap-1.5 text-xs md:h-9">
          <FileText className="h-4 w-4" />
          {t("Importa da preventivo")}
          <ChevronsUpDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(92vw,460px)] p-0" align="start">
        <Command
          filter={(value, search) =>
            value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder={t("Cerca per numero, cliente, titolo…")} />
          <CommandList>
            {isLoading && (
              <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> {t("Carico i preventivi…")}
              </div>
            )}
            {!isLoading && isError && <p role="alert" className="px-3 py-6 text-sm text-destructive">{t("Elenco non disponibile: riprova tra poco.")}</p>}
            {!isLoading && !isError && <CommandEmpty>{quotes?.length ? t("Niente da mostrare.") : customerId ? t("Nessun preventivo accettato e non ancora usato per questo committente.") : t("Nessun preventivo vinto da importare. Qui trovi solo quelli accettati e non ancora usati per una commessa.")}</CommandEmpty>}
            <CommandGroup>
              {(quotes ?? []).map((q) => {
                const cfg = configStatoPreventivo(q.status);
                const searchable = [q.quote_number, q.client_name, q.title]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <CommandItem
                    key={q.id}
                    value={`${searchable} ${q.id}`}
                    onSelect={() => {
                      onSelect(q.id);
                      setOpen(false);
                    }}
                    className="flex items-center gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">
                          {q.quote_number}
                          {q.client_name ? ` · ${q.client_name}` : ""}
                        </span>
                        {cfg && (
                          <Badge variant="outline" className={`text-[10px] ${cfg.className}`}>
                            {t(cfg.label)}
                          </Badge>
                        )}
                      </div>
                      {q.title && (
                        <p className="truncate text-xs text-muted-foreground">{q.title}</p>
                      )}
                    </div>
                    {q.total != null && (
                      <span className="shrink-0 text-xs font-medium">
                        {formatCurrency(q.total)}
                      </span>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
