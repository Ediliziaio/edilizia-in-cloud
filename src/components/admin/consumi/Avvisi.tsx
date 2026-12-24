import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Avviso } from "./dati";

const primi = 4;

/** Una riga per avviso, tutta cliccabile. Senza avvisi non occupa spazio. */
export function Avvisi({ avvisi }: { avvisi: Avviso[] }) {
  const { search } = useLocation();
  // Un avviso che cerca in questa pagina tiene periodo e ordine già scelti.
  const verso = (dove: string) => {
    if (!dove.startsWith("?")) return dove;
    const uniti = new URLSearchParams(search);
    new URLSearchParams(dove).forEach((valore, nome) => uniti.set(nome, valore));
    return "?" + uniti;
  };
  const [tutti, mostraTutti] = useState(false);
  if (!avvisi.length) return null;
  return (
    <section aria-label="Da guardare" className="overflow-hidden rounded-xl border bg-card">
      <h2 className="border-b px-4 py-2 text-sm font-semibold sm:px-5">Da guardare <span className="font-normal text-muted-foreground">({avvisi.length})</span></h2>
      <ul className="divide-y text-sm">
        {(tutti ? avvisi : avvisi.slice(0, primi)).map((a) => (
          <li key={a.chiave}>
            <Link to={verso(a.dove)} className="flex items-center gap-2 px-4 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">
              <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", a.grave ? "bg-destructive" : "bg-orange-500")} />
              <span className="min-w-0 flex-1 lg:flex lg:gap-3">
                <span className="block truncate font-medium lg:w-56 lg:shrink-0"><span className="sr-only">{a.grave ? "Fermo: " : "Attenzione: "}</span>{a.chi}</span>{" "}
                <span className="block min-w-0 text-muted-foreground lg:truncate">{a.testo}</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      {avvisi.length > primi && <div className="border-t px-2 py-1">
        <Button type="button" size="sm" variant="ghost" aria-expanded={tutti} onClick={() => mostraTutti(!tutti)}>{tutti ? "Mostra meno" : "Mostra tutti"}</Button>
      </div>}
    </section>
  );
}
