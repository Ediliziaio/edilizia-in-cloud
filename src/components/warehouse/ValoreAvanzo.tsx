/** Un avanzo vale ancora qualcosa? Da riutilizzare = il costo passa al magazzino; recupero = entra a 0 € e il costo resta alla commessa. */
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export function ValoreAvanzo({ nome, senzaValore, disabled, onCambia }: {
  nome: string; senzaValore: boolean; disabled: boolean; onCambia: (senzaValore: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="w-full">
      <div role="group" aria-label={t("Valore di {nome}", { nome })} className="flex w-full gap-1 sm:w-auto">
        {([[false, t("Riutilizzabile")], [true, t("Recupero senza valore")]] as const).map(([valore, testo]) => (
          <Button key={String(valore)} type="button" size="sm" variant="outline" disabled={disabled} aria-pressed={senzaValore === valore}
            className={cn("h-auto min-h-8 whitespace-normal py-1 text-xs max-md:min-h-11 max-sm:flex-1", senzaValore === valore ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}
            onClick={() => { if (senzaValore !== valore) onCambia(valore); }}>{testo}</Button>
        ))}
      </div>
      {senzaValore && <p className="mt-1 text-xs text-muted-foreground">{t("Entra a 0 €: il costo resta alla commessa.")}</p>}
    </div>
  );
}
