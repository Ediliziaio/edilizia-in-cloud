import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Un numero delle impostazioni che si salva da solo quando si esce dal campo (o con Invio).
 * Vuoto non è mai zero: dove si può lasciare vuoto vuol dire «vale il predefinito» (null), altrove si torna al
 * valore di prima. Un numero fuori scala non si salva e lo si dice; se il salvataggio fallisce torna quello vero.
 */
export function CampoNumero(props: {
  id: string;
  valore: number | null;
  unita: string;
  min: number;
  max: number;
  intero?: boolean;
  /** Il numero che vale quando il campo è vuoto. Senza, il campo non può restare vuoto. */
  predefinito?: number;
  etichetta?: string;
  disabled?: boolean;
  onSalva: (n: number | null, ripristina: () => void) => void;
}) {
  // Quando il valore salvato cambia, il campo riparte da quello.
  return <Campo key={String(props.valore)} {...props} />;
}

function Campo({ id, valore, unita, min, max, intero, predefinito, etichetta, disabled, onSalva }: Parameters<typeof CampoNumero>[0]) {
  const t = useT();
  const salvato = valore == null ? "" : String(valore).replace(".", ",");
  const [testo, setTesto] = useState(salvato);

  const esci = () => {
    // «1.500» sono millecinquecento, non uno e mezzo.
    const scritto = testo.trim();
    const pulito = (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(scritto) ? scritto.replace(/\./g, "") : scritto).replace(",", ".");
    if (pulito === "") {
      if (predefinito === undefined) setTesto(salvato);
      else if (valore !== null) onSalva(null, () => setTesto(salvato));
      return;
    }
    const n = Number(pulito);
    if (!Number.isFinite(n) || n < min || n > max || (intero && !Number.isInteger(n))) {
      setTesto(salvato);
      toast.error(intero
        ? t("Scrivi un numero intero da {min} a {max}", { min, max: max.toLocaleString("it-IT") })
        : t("Scrivi un numero da {min} a {max}", { min, max: max.toLocaleString("it-IT") }), { description: t("È rimasto il valore di prima.") });
      return;
    }
    if (n !== valore) onSalva(n, () => setTesto(salvato));
  };

  return (
    <span className="flex items-center gap-1.5">
      <Input
        id={id}
        inputMode={intero ? "numeric" : "decimal"}
        className="h-10 w-16 text-right tabular-nums sm:h-8"
        aria-label={etichetta}
        aria-describedby={etichetta ? undefined : `${id}-descrizione`}
        placeholder={predefinito === undefined ? undefined : String(predefinito).replace(".", ",")}
        value={testo}
        disabled={disabled}
        onChange={(e) => setTesto(e.target.value)}
        onBlur={esci}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
      <span className="min-w-4 text-xs text-muted-foreground">{unita}</span>
    </span>
  );
}
