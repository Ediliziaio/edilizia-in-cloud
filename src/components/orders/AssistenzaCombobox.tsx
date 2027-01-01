import { useDebounce } from "@/hooks/useDebounce";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface AssistenzaScelta { id: string; subject: string; order_id: string | null; impianto_id?: string | null }

export function AssistenzaCombobox({ value, onChange, impiantoId }: { value: AssistenzaScelta | null; onChange: (v: AssistenzaScelta) => void; impiantoId?: string }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [open, setOpen] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const cercata = useDebounce(ricerca.trim());
  const lettura = useQuery({
    queryKey: ["assistenza-documento-scelta", effectiveCompany?.id, impiantoId ?? null, cercata],
    enabled: open && !!effectiveCompany?.id,
    queryFn: async () => {
      let q = supabase.from("tickets").select("id,subject,order_id,impianto_id")
        .eq("company_id", effectiveCompany!.id).order("created_at", { ascending: false }).limit(50);
      if (impiantoId) q = q.eq("impianto_id", impiantoId);
      else q = q.is("impianto_id", null);
      // È un filtro singolo, non una clausola .or(): virgole e parentesi fanno
      // parte del titolo e non vanno cancellate. Si proteggono solo i jolly SQL.
      const testo = cercata.replace(/\\/g, "\\\\").replace(/[%_]/g, "\\$&");
      if (testo) q = q.ilike("subject", `%${testo}%`);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as AssistenzaScelta[];
    },
  });
  return <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setRicerca(""); }}>
    <PopoverTrigger asChild><Button type="button" variant="outline" role="combobox" aria-label={impiantoId ? t("Intervento di manutenzione") : t("Assistenza")} aria-expanded={open} className="w-full justify-between font-normal">
      <span className="truncate">{value?.subject ?? (impiantoId ? t("Scegli l’intervento") : t("Scegli l’assistenza"))}</span><ChevronsUpDown className="ml-2 h-4 w-4 shrink-0" />
    </Button></PopoverTrigger>
    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
      <Command label={impiantoId ? t("Cerca intervento") : t("Cerca assistenza")} shouldFilter={false}><CommandInput aria-label={impiantoId ? t("Cerca intervento") : t("Cerca assistenza")} placeholder={impiantoId ? t("Cerca intervento") : t("Cerca assistenza…")} value={ricerca} onValueChange={setRicerca} />
        <CommandList>
          {lettura.isFetching ? <p role="status" className="p-3 text-sm">{impiantoId ? t("Caricamento interventi…") : t("Caricamento assistenze…")}</p>
            : lettura.isError ? <div role="alert" className="p-3 text-sm">{impiantoId ? t("Interventi non caricati.") : t("Assistenze non caricate.")} <Button type="button" variant="link" onKeyDown={(e) => { if (e.key === "Enter") e.stopPropagation(); }} onClick={() => void lettura.refetch()}>{t("Riprova")}</Button></div>
            : !lettura.data?.length ? <p role="status" className="p-3 text-sm">{impiantoId ? t("Nessun intervento registrato.") : t("Nessuna assistenza trovata.")}</p>
            : <CommandGroup>{lettura.data.map((a) => <CommandItem key={a.id} value={a.id} className="max-sm:min-h-11" onSelect={() => { onChange(a); setOpen(false); setRicerca(""); }}>
              <span className="min-w-0 flex-1 truncate">{a.subject}</span>{value?.id === a.id && <Check className="h-4 w-4" />}
            </CommandItem>)}</CommandGroup>}
        </CommandList>
        {(lettura.data?.length ?? 0) === 50 && <p className="p-2 text-xs text-muted-foreground">{impiantoId ? t("Scrivi per restringere la ricerca.") : t("Ultime 50 assistenze: scrivi per restringere la ricerca.")}</p>}
      </Command>
    </PopoverContent>
  </Popover>;
}
