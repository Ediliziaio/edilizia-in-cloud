import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { filtroRicercaComando } from "@/lib/search/commandFilter";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface ManutenzioneScelta {
  id: string; customer_id: string; codice: string | null; tipo_impianto: string;
  marca: string | null; modello: string | null; attivo: boolean | null;
  customer: { first_name: string | null; last_name: string | null } | null;
}
const nomeManutenzione = (m: ManutenzioneScelta) => [m.codice,
  [m.customer?.first_name, m.customer?.last_name].filter(Boolean).join(" "),
  [m.tipo_impianto.replace(/_/g, " "), m.marca, m.modello].filter(Boolean).join(" "),
].filter(Boolean).join(" · ");

/** Legge tutte le pagine prima di filtrare: anche un cliente oltre i primi 1.000 è trovabile. */
export function ManutenzioneCombobox({ value, onChange }: { value: ManutenzioneScelta | null; onChange: (v: ManutenzioneScelta) => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [open, setOpen] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const lettura = useQuery({
    queryKey: ["manutenzione-documento-scelta", effectiveCompany?.id],
    enabled: open && !!effectiveCompany?.id,
    staleTime: 60_000,
    queryFn: async () => {
      const righe: ManutenzioneScelta[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from("impianti_cliente")
          .select("id,customer_id,codice,tipo_impianto,marca,modello,attivo,customer:profiles!impianti_cliente_customer_id_fkey(first_name,last_name)")
          .eq("company_id", effectiveCompany!.id).order("id").range(offset, offset + 499);
        if (error) throw error;
        righe.push(...(data ?? []) as ManutenzioneScelta[]);
        if ((data?.length ?? 0) < 500) return righe;
      }
    },
  });
  const risultati = (lettura.data ?? []).map((m) => ({ m, punteggio: filtroRicercaComando(nomeManutenzione(m), ricerca) }))
    .filter((r) => r.punteggio > 0).sort((a, b) => b.punteggio - a.punteggio);
  return <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setRicerca(""); }}>
    <PopoverTrigger asChild><Button type="button" variant="outline" role="combobox" aria-label={t("Manutenzione")} aria-expanded={open} className="w-full justify-between font-normal">
      <span className="truncate">{value ? nomeManutenzione(value) : t("Scegli la manutenzione")}</span><ChevronsUpDown className="ml-2 h-4 w-4 shrink-0" />
    </Button></PopoverTrigger>
    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
      <Command label={t("Cerca manutenzione per cliente o codice")} shouldFilter={false}>
        <CommandInput aria-label={t("Cerca manutenzione per cliente o codice")} placeholder={t("Cerca manutenzione per cliente o codice")} value={ricerca} onValueChange={setRicerca} />
        <CommandList>
          {lettura.isFetching ? <p role="status" className="p-3 text-sm">{t("Caricamento manutenzioni…")}</p>
            : lettura.isError ? <div role="alert" className="p-3 text-sm">{t("Manutenzioni non caricate.")} <Button type="button" variant="link" onKeyDown={(e) => { if (e.key === "Enter") e.stopPropagation(); }} onClick={() => void lettura.refetch()}>{t("Riprova")}</Button></div>
            : !risultati.length ? <p role="status" className="p-3 text-sm">{t("Nessuna manutenzione trovata.")}</p>
            : <CommandGroup>{risultati.slice(0, 50).map(({ m }) => <CommandItem key={m.id} value={m.id} className="max-sm:min-h-11" onSelect={() => { onChange(m); setOpen(false); setRicerca(""); }}>
              <span className="min-w-0 flex-1 break-words">{nomeManutenzione(m)}{m.attivo === false && <span className="ml-1 text-muted-foreground">· {t("Archiviata")}</span>}</span>{value?.id === m.id && <Check className="h-4 w-4" />}
            </CommandItem>)}</CommandGroup>}
        </CommandList>
        {risultati.length > 50 && <p className="p-2 text-xs text-muted-foreground">{t("Scrivi per restringere la ricerca.")}</p>}
      </Command>
    </PopoverContent>
  </Popover>;
}
