/**
 * Il campo di un numero scritto all'italiana: la colonna «Oggi» dell'avanzamento del giorno, le righe
 * del rendiconto giornaliero (22/12/2026), incassi, fatture, costi e listino (23/12/2026). Chi tiene il
 * numero invece del testo usa `CampoDecimale`, che passa da qui.
 *
 * Mostra il TESTO com'è stato battuto, e chi lo usa ne ricava il numero con `leggi`. Nella griglia lo
 * stato teneva il numero e lo riscriveva a ogni tasto: la virgola appena battuta spariva, e «12,5» si
 * salvava 125. Un testo che non si legge resta qui, col motivo sotto: chi usa il campo deve fermare il
 * salvataggio, perché un numero ignorato in silenzio non si vede.
 *
 * Il motivo è un fratello del campo, non un riquadro: lo impagina chi lo contiene. In una colonna stretta
 * va a capo: su una riga sola, quantità e prezzo sbagliati insieme si scrivevano uno sopra l'altro.
 */
import { useId, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { cn } from "@/lib/utils";

/** Il riquadro di un importo col suo «€»: se il numero non si legge il motivo va a capo dentro, e il bordo diventa rosso. */
export const CON_MOTIVO_SOTTO = "flex flex-wrap items-center has-[[aria-invalid=true]]:border-destructive [&>.campo-numero-motivo]:order-last [&>.campo-numero-motivo]:mb-1 [&>.campo-numero-motivo]:mt-0 [&>.campo-numero-motivo]:basis-full";

interface Props extends Omit<ComponentProps<typeof Input>, "type" | "inputMode" | "value" | "onChange"> {
  testo: string;
  onTesto: (testo: string) => void;
  /** Il numero scritto; `NaN` quando non si legge. */
  leggi?: (testo: string) => number | null;
}

export function CampoNumeroIT({ testo, onTesto, leggi = numeroScritto, className, ...rest }: Props) {
  const t = useT();
  const motivo = useId();
  const illeggibile = Number.isNaN(leggi(testo));
  return (
    <>
      <Input {...rest} {...(illeggibile && { "aria-invalid": true, "aria-describedby": motivo })}
        type="text" inputMode="decimal" value={testo}
        className={cn(className, illeggibile && "border-destructive")}
        onChange={(e) => onTesto(e.target.value)} />
      {illeggibile && (
        <span id={motivo} role="alert" className="campo-numero-motivo mt-1 block text-[10px] leading-tight text-destructive">
          {t("Numero non valido")}
        </span>
      )}
    </>
  );
}
