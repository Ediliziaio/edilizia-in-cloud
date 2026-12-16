/** «Crea»: l'azione arancio del gestionale. Se in alto non c'è un cliente scelto, lo chiede voce per voce: si crea sempre dentro l'azienda di qualcuno. */
import { Link } from "react-router-dom";
import { ListChecks, Loader2, Plus } from "lucide-react";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { CREA } from "@/lib/agenzia/strumenti";

export function CreaMenu() {
  const { aziende, scelto } = useClienteScelto();
  const { apri, inApertura } = useApriCliente();
  if (aziende.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="sm" className={BOTTONE_NUOVO} disabled={inApertura !== null}>{inApertura ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Plus aria-hidden="true" className="size-3.5" />}Crea</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem asChild><Link to={`/agenzia/attivita?${new URLSearchParams({ nuova: "1", ...(scelto ? { per: scelto.id, cliente: scelto.id } : {}) })}`}><ListChecks aria-hidden="true" className="mr-2 size-4" />Attività dell’agenzia</Link></DropdownMenuItem><DropdownMenuSeparator />
        <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{scelto ? `Dentro ${scelto.nome}` : "Nell’azienda del cliente"}</DropdownMenuLabel>
        {CREA.map(({ nome, pagina, icona: Icona }) => scelto
          ? <DropdownMenuItem key={nome} onSelect={() => void apri(scelto.id, pagina)}><Icona aria-hidden="true" className="mr-2 size-4" />{nome}</DropdownMenuItem>
          : <DropdownMenuSub key={nome}><DropdownMenuSubTrigger><Icona aria-hidden="true" className="mr-2 size-4" />{nome}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">{aziende.map((a) => <DropdownMenuItem key={a.id} onSelect={() => void apri(a.id, pagina)}><span className="truncate">{a.nome}</span></DropdownMenuItem>)}</DropdownMenuSubContent></DropdownMenuSub>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
