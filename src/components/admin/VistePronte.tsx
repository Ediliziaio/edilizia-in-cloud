import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PULSANTE_BARRA, PULSANTE_BARRA_SCELTO } from "@/components/admin/vistePronteStile";
import { cn } from "@/lib/utils";

export interface VistaPronta<K extends string> {
  id: K;
  label: string;
  spiega?: string;
  /** Assente finché non è certo: mai uno zero inventato. */
  numero?: number | null;
}

const conta = (numero?: number | null) => (numero == null ? "" : numero.toLocaleString("it-IT"));

/**
 * Le viste pronte di un elenco in una tendina, ognuna col suo numero (Elenco clienti e Utenti). Prima erano una fila di
 * pillole colorate che prendeva mezza barra. `vuota` è la vista che non filtra niente: con quella il pulsante resta neutro.
 */
export function VistePronte<K extends string>({ nome, viste, altre = [], scelta, vuota, onScegli, onApri }: {
  nome: string; viste: VistaPronta<K>[]; altre?: VistaPronta<K>[]; scelta: K | null; vuota: K; onScegli: (id: K) => void; onApri?: () => void;
}) {
  const attuale = [...viste, ...altre].find((v) => v.id === scelta);
  const testo = attuale?.label ?? "Vista personalizzata";
  const voci = (elenco: VistaPronta<K>[]) => elenco.map(({ id, label, spiega, numero }) => (
    <DropdownMenuCheckboxItem key={id} checked={scelta === id} title={spiega} onCheckedChange={() => onScegli(id)}>
      <span className="flex-1">{label}</span>{numero != null && <span className="ml-4 text-xs tabular-nums text-muted-foreground">{conta(numero)}</span>}
    </DropdownMenuCheckboxItem>
  ));
  return (
    <DropdownMenu onOpenChange={(aperto) => { if (aperto) onApri?.(); }}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className={cn(PULSANTE_BARRA, "max-sm:min-w-0 max-sm:flex-1", scelta !== vuota && PULSANTE_BARRA_SCELTO)} aria-label={`${nome}: ${testo}`} title={attuale?.spiega}>
          <span className="truncate">{testo}</span>
          {attuale?.numero != null && <span className="tabular-nums text-muted-foreground">{conta(attuale.numero)}</span>}
          <ChevronDown aria-hidden="true" className="ml-auto opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[230px]">
        {voci(viste)}
        {altre.length > 0 && <><DropdownMenuSeparator />{voci(altre)}</>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
