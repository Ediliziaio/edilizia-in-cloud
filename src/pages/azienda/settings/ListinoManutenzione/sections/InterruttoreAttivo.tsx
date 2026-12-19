/**
 * La prima colonna delle tabelle di Manutenzione, come in «Manodopera e servizi»: un interruttore che accende o spegne
 * la riga senza aprire la finestra. Chi può solo consultare lo vede spento al tatto (disabled), con lo stato a parole.
 */
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  nome: string;
  attivo: boolean;
  puoModificare: boolean;
  onCambia: (attivo: boolean) => void;
}

export function InterruttoreAttivo({ nome, attivo, puoModificare, onCambia }: Props) {
  const tr = useT();
  const etichetta = puoModificare
    ? (attivo ? tr("Disattiva {nome}", { nome }) : tr("Riattiva {nome}", { nome }))
    : (attivo ? tr("{nome}: attivo", { nome }) : tr("{nome}: disattivato", { nome }));
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center">
            <Switch checked={attivo} disabled={!puoModificare} aria-label={etichetta} onCheckedChange={onCambia} />
          </div>
        </TooltipTrigger>
        <TooltipContent>{puoModificare ? (attivo ? tr("Disattiva") : tr("Riattiva")) : attivo ? tr("Attivo") : tr("Disattivato")}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
