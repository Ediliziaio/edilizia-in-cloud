/**
 * «Segna l'arrivo» dalla scheda dei materiali: apre la finestra di arrivo dell'ordine d'acquisto giusto. Con un ordine
 * solo si apre subito; con più ordini si sceglie quale.
 */
import { PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { OrdineInArrivo } from "@/lib/distinta/ordiniInArrivo";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const dataBreve = (d: string) => {
  const [a, m, g] = d.slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, g).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit" });
};

export function SegnaArrivo({ ordini, onApri, nomeFornitore, oggi, articolo, conteggio, className }: {
  ordini: OrdineInArrivo[];
  onApri: (odaId: string) => void;
  nomeFornitore: (id: string | null) => string | null;
  oggi: string;
  /** Sulla riga di un materiale: il pulsante è piccolo e a voce dice di chi. */
  articolo?: string;
  conteggio?: boolean;
  className?: string;
}) {
  const t = useT();
  if (!ordini.length) return null;
  const pulsante = (onClick?: () => void) => (
    <Button type="button" size="sm" variant="outline" onClick={onClick} className={cn("tap-compact bg-card", articolo && "h-7 px-2 text-xs max-sm:px-1.5 max-sm:[&_svg]:hidden", className)}
      aria-label={articolo ? t("Segna l'arrivo di {nome}", { nome: articolo }) : undefined}>
      <PackageCheck className="h-3.5 w-3.5" aria-hidden />{articolo ? t("Arrivato?") : t("Segna l'arrivo")}{conteggio ? ` (${ordini.length})` : ""}
    </Button>
  );
  if (ordini.length === 1) return pulsante(() => onApri(ordini[0].id));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{pulsante()}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("Quale ordine è arrivato?")}</DropdownMenuLabel>
        {ordini.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => onApri(o.id)} className="flex-col items-start gap-0">
            <span className="flex w-full items-baseline justify-between gap-2 text-sm font-medium tabular-nums">
              {o.numero}
              {o.arrivo && <span className={cn("text-xs font-normal", o.arrivo.slice(0, 10) < oggi ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>{t("arrivo {data}", { data: dataBreve(o.arrivo) })}</span>}
            </span>
            <span className="w-full truncate text-xs text-muted-foreground">
              {nomeFornitore(o.fornitoreId) ? `${nomeFornitore(o.fornitoreId)} · ` : ""}{t(o.articoli.length === 1 ? "{n} materiale" : "{n} materiali", { n: o.articoli.length })}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
