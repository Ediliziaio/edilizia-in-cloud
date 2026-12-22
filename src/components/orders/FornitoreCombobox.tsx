import { useMemo, useState } from "react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Check, ChevronsUpDown } from "lucide-react";
import { emailPerOrdini } from "@/lib/suppliers/anagraficaFornitore";
import type { FornitoreDocumento } from "@/lib/documentiOperativi/fornitore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { filtroRicercaComando } from "@/lib/search/commandFilter";
export function FornitoreCombobox({
  fornitori,
  value,
  onChange,
  isLoading = false,
  isError = false,
  onRetry,
  etichetta,
}: {
  fornitori: FornitoreDocumento[];
  value: string;
  onChange: (id: string) => void;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  /** Per chi usa il lettore di schermo, quando in pagina ce n'è più di uno. */
  etichetta?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const scelto = fornitori.find((s) => s.id === value);
  // Testo, righe ed esito vuoto dipendono dallo stesso stato React, anche quando
  // l'anagrafica arriva dopo che la persona ha già cominciato a scrivere.
  const risultati = useMemo(() => fornitori
    .filter((s) => s.is_active !== false)
    .map((s) => {
      const email = emailPerOrdini({ ...s, email: s.email ?? null });
      const testo = [s.name, email, s.email, s.vat_number].filter(Boolean).join(" ");
      return { s, email, score: filtroRicercaComando(testo, ricerca) };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score), [fornitori, ricerca]);
  const chiudi = () => { setOpen(false); setRicerca(""); };
  return (
    <Popover open={open} onOpenChange={(aperto) => {
      setOpen(aperto);
      if (!aperto) setRicerca("");
    }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-label={etichetta ?? t("Fornitore")}
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className="truncate">
            {scelto?.name || t("Cerca fornitore registrato")}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={ricerca}
            onValueChange={setRicerca}
            aria-label={t("Cerca nome, email o partita IVA…")}
            placeholder={t("Cerca nome, email o partita IVA…")}
          />
          <CommandList aria-busy={isLoading}>
            {isLoading ? (
              <p role="status" className="py-6 text-center text-sm">{t("Caricamento fornitori…")}</p>
            ) : isError ? (
              <div role="alert" className="p-3 text-sm">
                {t("Elenco fornitori non disponibile.")}
                {onRetry && <Button type="button" variant="link" size="sm" onClick={onRetry} onKeyDown={(event) => {
                  // Invio deve attivare il bottone, non la selezione delle voci di cmdk.
                  if (event.key === "Enter") event.stopPropagation();
                }}>{t("Riprova fornitori")}</Button>}
              </div>
            ) : risultati.length === 0 ? (
              <p role="status" className="py-6 text-center text-sm">{t("Nessun fornitore trovato.")}</p>
            ) : (
              <CommandGroup>
                {risultati.map(({ s, email }) => (
                  <CommandItem
                    key={s.id}
                    value={s.id}
                    onSelect={() => {
                      onChange(s.id);
                      chiudi();
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{s.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {email || t("Email non registrata")}
                      </span>
                    </span>
                    {s.id === value && <Check className="ml-auto h-4 w-4" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
