/**
 * Il campo di un numero scritto all'italiana: la colonna «Oggi» dell'avanzamento del giorno e le
 * righe del rendiconto giornaliero (22/12/2026).
 *
 * Mostra il TESTO com'è stato battuto, e chi lo usa ne ricava il numero con `numeroScritto`. Nella
 * griglia lo stato teneva il numero e lo riscriveva a ogni tasto: la virgola appena battuta
 * spariva, e «12,5» si salvava 125. Un testo che non si legge resta qui, col motivo sotto: chi usa
 * il campo deve fermare il salvataggio, perché un numero ignorato in silenzio non si vede.
 *
 * Il motivo è un fratello del campo, non un riquadro: lo impagina chi lo contiene.
 */
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { cn } from "@/lib/utils";

interface Props {
  testo: string;
  onTesto: (testo: string) => void;
  etichetta: string;
  className?: string;
  disabled?: boolean;
}

export function CampoNumeroIT({ testo, onTesto, etichetta, className, disabled }: Props) {
  const t = useT();
  const motivo = useId();
  const illeggibile = Number.isNaN(numeroScritto(testo));
  return (
    <>
      <Input inputMode="decimal" aria-label={etichetta} disabled={disabled} value={testo}
        aria-invalid={illeggibile || undefined} aria-describedby={illeggibile ? motivo : undefined}
        className={cn(className, illeggibile && "border-destructive")}
        onChange={(e) => onTesto(e.target.value)} />
      {illeggibile && (
        <span id={motivo} role="alert" className="campo-numero-motivo block whitespace-nowrap text-[10px] leading-tight text-destructive">
          {t("Numero non valido")}
        </span>
      )}
    </>
  );
}
