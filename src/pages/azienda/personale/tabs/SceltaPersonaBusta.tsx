import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ProfiloPerAbbinamento } from "@/lib/paghe/lettoreBustePaga";

export interface Profilo extends ProfiloPerAbbinamento {
  attivo: boolean | null;
  matricola: string | null;
}

export function SceltaPersonaBusta({ profili, valore, scegli, obbligatorio }: {
  profili: Profilo[]; valore: string | null; scegli: (id: string | null) => void; obbligatorio: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [testo, setTesto] = useState("");
  const scelto = profili.find(p => p.id === valore);
  const nome = (p: Profilo) => [p.cognome, p.nome].filter(Boolean).join(" ");
  const label = (p: Profilo) => [
    nome(p), p.matricola ? t("Matricola {n}", { n: p.matricola }) : null,
    p.codice_fiscale ? "CF ••••" + p.codice_fiscale.slice(-4) : !p.matricola ? p.id.slice(-8) : null,
    p.attivo === false && t("Cessato"),
  ].filter(Boolean).join(" · ");
  const normalizza = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const parole = normalizza(testo.trim()).split(/\s+/);
  const risultati = open ? profili.filter(p => {
    const chiave = normalizza([nome(p), p.matricola, p.codice_fiscale?.slice(-4)].join(" "));
    return parole.every(x => chiave.includes(x));
  }).sort((a,b) => Number(a.attivo === false) - Number(b.attivo === false)) : [];
  function seleziona(id: string | null) {
    scegli(id);
    setOpen(false);
    setTesto("");
  }
  return <Popover modal open={open} onOpenChange={v => { setOpen(v); setTesto(""); }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" role="combobox" aria-expanded={open}
        className={`h-auto min-h-9 w-64 justify-between whitespace-normal text-left text-xs ${!valore && obbligatorio ? "border-amber-400" : ""}`}>
        {scelto ? label(scelto) : t("Scegli la persona")}<ChevronsUpDown className="size-4 shrink-0" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[min(25rem,90vw)] p-0">
      <Command shouldFilter={false}>
        <CommandInput value={testo} onValueChange={setTesto} placeholder={t("Nome, matricola o ultimi 4 caratteri del CF")} />
        <CommandList>
          {risultati.map(p => <CommandItem key={p.id} value={p.id} onSelect={() => seleziona(p.id)}>{label(p)}</CommandItem>)}
          {!risultati.length && <p className="p-3 text-sm">{t("Nessuna persona trovata")}</p>}
          {!testo && <CommandItem value="nessuno" onSelect={() => seleziona(null)}>{t("Nessuno")}</CommandItem>}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
