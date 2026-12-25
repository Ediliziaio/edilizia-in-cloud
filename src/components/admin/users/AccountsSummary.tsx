import { useState } from "react";
import { BarChart3 } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SENZA_AZIENDA } from "@/lib/admin/userDirectory";
import type { AccountsOverview } from "@/hooks/superadmin/useCompanyGroups";

/** Numeri generali: informazione di contorno, in un pannello che non sposta l'elenco. */
export function AccountsSummary({ overview, onAzienda }: { overview: AccountsOverview; onAzienda: (id: string) => void }) {
  const [aperto, setAperto] = useState(false);
  const numeri = [
    ["account totali", overview.accounts],
    ["con profilo in elenco", overview.with_profile],
    ["senza profilo", overview.without_profile],
    ["account portale clienti", overview.portal],
  ] as const;
  return (
    <Sheet open={aperto} onOpenChange={setAperto}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className={BOTTONE_SECONDARIO} title="Riepilogo degli account">
          <BarChart3 aria-hidden="true" />Riepilogo
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Riepilogo degli account</SheetTitle>
          <SheetDescription>
            Ogni account è contato una volta. Il filtro azienda include anche gli accessi condivisi.
            Gli account senza profilo non compaiono nell’elenco.
          </SheetDescription>
        </SheetHeader>
        <ul aria-label="Riepilogo account" className="my-4 grid grid-cols-2 gap-2 text-sm">
          {numeri.map(([testo, n]) => (
            <li key={testo} className="rounded-md border p-2"><strong className="text-base">{n.toLocaleString("it-IT")}</strong> {testo}</li>
          ))}
        </ul>
        <h3 className="mb-1 text-sm font-semibold">Ripartizione per azienda principale</h3>
        <ul className="divide-y text-sm">
          {overview.companies.filter((c) => c.accounts > 0).map((c) => (
            <li key={c.id ?? "senza"}>
              <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left hover:bg-muted/50"
                onClick={() => { setAperto(false); onAzienda(c.id ?? SENZA_AZIENDA); }}>
                <span className="min-w-0 truncate text-primary" title={c.name}>{c.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{c.accounts} account · {c.portal} portale</span>
              </button>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
