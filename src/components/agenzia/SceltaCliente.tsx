/** La scelta del cliente in alto, come il cambio azienda del gestionale: vale per tutta l'area, non solo per una pagina. */
import { useState } from "react";
import { Check, ChevronsUpDown, Search, UsersRound } from "lucide-react";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { cn } from "@/lib/utils";

const Tutti = ({ className }: { className?: string }) => <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border border-sidebar-border bg-sidebar-primary/10 text-sidebar-primary", className)}><UsersRound aria-hidden="true" className="size-4" /></span>;

export function SceltaCliente({ stretta = false, aperta, onAperta, onScelto, className }: { stretta?: boolean; aperta: boolean; onAperta: (a: boolean) => void; onScelto?: () => void; className?: string }) {
  const { aziende, scelto, scegli } = useClienteScelto();
  const [cerca, setCerca] = useState("");
  if (aziende.length === 0) return null;
  const trovate = aziende.filter((a) => a.nome.toLowerCase().includes(cerca.trim().toLowerCase()));
  const prendi = (id: string) => { setCerca(""); onAperta(false); scegli(id); onScelto?.(); };
  const voce = "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <Popover open={aperta} onOpenChange={onAperta}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" aria-label={`Scegli il cliente: ${scelto?.nome ?? "tutti i clienti"}`} title="Scegli il cliente"
          className={cn("h-11 min-w-0 justify-start gap-2 rounded-xl border border-sidebar-border/70 bg-background/70 px-2 text-sidebar-foreground shadow-sm hover:bg-sidebar-accent/70", stretta ? "w-10 justify-center px-0" : "w-full", className)}>
          {scelto ? <LogoCliente nome={scelto.nome} logo={scelto.logo} /> : <Tutti />}
          {!stretta && <>
            <span className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold leading-tight">{scelto?.nome ?? "Tutti i clienti"}</span>
              <span className="block truncate text-[11px] font-normal leading-tight text-sidebar-foreground/70">{scelto ? "Cliente" : `${aziende.length} ${aziende.length === 1 ? "azienda" : "aziende"}`}</span></span>
            <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-sidebar-foreground/50" />
          </>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side={stretta ? "right" : "bottom"} sideOffset={8} className="w-[20rem] max-w-[calc(100vw-1rem)] p-2">
        <p className="px-2 pb-2 pt-1 text-sm font-semibold">Scegli il cliente</p>
        {aziende.length > 6 && <div className="relative mb-2 px-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca fra i clienti" placeholder="Cerca cliente" className="h-9 pl-8 text-sm" value={cerca} onChange={(e) => setCerca(e.target.value)} /></div>}
        <ul className="max-h-[min(24rem,60vh)] space-y-0.5 overflow-y-auto">
          {!cerca.trim() && <li><button type="button" className={cn(voce, !scelto && "bg-accent")} onClick={() => prendi("")}><Tutti /><span className="flex-1 font-medium">Tutti i clienti</span>{!scelto && <Check aria-hidden="true" className="size-4 text-primary" />}</button></li>}
          {trovate.map((a) => <li key={a.id}><button type="button" className={cn(voce, scelto?.id === a.id && "bg-accent")} onClick={() => prendi(a.id)}><LogoCliente nome={a.nome} logo={a.logo} /><span className="min-w-0 flex-1 truncate font-medium">{a.nome}</span>{scelto?.id === a.id && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}</button></li>)}
          {trovate.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nessun cliente con questo nome.</li>}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
