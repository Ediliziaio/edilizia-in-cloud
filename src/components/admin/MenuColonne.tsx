import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Scelta delle colonne di un elenco. Usata da Elenco clienti e Utenti. */
export function MenuColonne<K extends string>({ colonne, scelta, className }: {
  className?: string;
  colonne: { key: K; label: string }[];
  scelta: { visibili: K[]; personalizzate: boolean; cambia: (key: K) => void; ripristina: () => void };
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className={cn("h-9 px-2.5", className)} title="Colonne visibili" aria-label="Colonne visibili">
          <SlidersHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Colonne visibili</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {colonne.map(({ key, label }) => (
          <DropdownMenuCheckboxItem key={key} checked={scelta.visibili.includes(key)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => scelta.cambia(key)}>
            {label}
          </DropdownMenuCheckboxItem>
        ))}
        {scelta.personalizzate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={scelta.ripristina}>Scegli da solo in base allo schermo</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
